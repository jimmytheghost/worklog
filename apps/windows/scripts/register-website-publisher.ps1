[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidatePattern('^[A-Za-z0-9][A-Za-z0-9._-]*$')][string]$SshAlias,
    [Parameter(Mandatory)][ValidatePattern('^/[^"\r\n]*$')][string]$WebDirectory,
    [Parameter(Mandatory)][ValidatePattern('^[a-z0-9]+(?:-[a-z0-9]+)*$')][string]$Device
)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path "$PSScriptRoot\..\..\..").Path
$publisher = Join-Path $root 'apps\website\publish-activity.py'
# The service uses python.exe from PATH. Exercise that exact interpreter and
# projection before replacing an existing installation or disabling its old job.
$python = (Get-Command python.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
& $python -c 'import sys; assert sys.version_info >= (3, 8)'
if ($LASTEXITCODE -ne 0) { throw 'Python 3.8 or newer must be on PATH.' }
& $python $publisher $SshAlias $WebDirectory --device $Device
if ($LASTEXITCODE -ne 0) { throw 'Initial Worklog device publish failed.' }

$destination = Join-Path $HOME '.agent-dashboard\website-publisher'
New-Item -Path $destination -ItemType Directory -Force | Out-Null
$encoding = New-Object System.Text.UTF8Encoding($false)
$config = @{ host = $SshAlias; directory = $WebDirectory; device = $Device } | ConvertTo-Json -Compress

function Install-WorklogPublisherFile([string]$Name, [byte[]]$Bytes) {
    $path = Join-Path $destination $Name
    $temp = Join-Path $destination ([System.IO.Path]::GetRandomFileName())
    try {
        [System.IO.File]::WriteAllBytes($temp, $Bytes)
        if ([System.IO.File]::Exists($path)) {
            $backup = Join-Path $destination ([System.IO.Path]::GetRandomFileName())
            [System.IO.File]::Replace($temp, $path, $backup)
            [System.IO.File]::Delete($backup)
        } else {
            [System.IO.File]::Move($temp, $path)
        }
    } finally {
        if ([System.IO.File]::Exists($temp)) { [System.IO.File]::Delete($temp) }
    }
}

Install-WorklogPublisherFile 'publish-activity.py' ([System.IO.File]::ReadAllBytes($publisher))
Install-WorklogPublisherFile 'config.json' ($encoding.GetBytes($config))
$taskName = "Worklog Website Publisher ($Device)"
$legacy = Get-ScheduledTask -TaskName $taskName -TaskPath '\' -ErrorAction SilentlyContinue
if ($legacy) {
    Disable-ScheduledTask -InputObject $legacy | Out-Null
    Write-Host "Disabled the old $taskName task."
}
Write-Host 'The service will publish on refresh. Restart the updated Worklog service to load this configuration.'
