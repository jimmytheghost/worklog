#!/usr/bin/env python3
"""Send the public Worklog data feed to the web host through an existing SSH alias."""

import argparse
from datetime import date, datetime, timezone
import inspect
import math
from hashlib import sha256
import json
import re
import shlex
import subprocess
import threading
from urllib.error import HTTPError, URLError
from urllib.request import urlopen


def read_local(path, timeout=30):
    with urlopen(f"http://127.0.0.1:4317{path}", timeout=timeout) as response:
        return json.load(response)


def public_usage(snapshot, now=None):
    """Publish only current default-Codex percentages, window lengths, and resets."""
    now = now or datetime.now(timezone.utc)
    try:
        account = snapshot["codexAccount"]
        source = next(row for row in snapshot["sources"] if row["sourceSystem"] == "codex_account")
        if source.get("status") != "connected" or source.get("freshness") != "fresh":
            return None
        observed = datetime.fromisoformat(account["observedAt"].replace("Z", "+00:00"))
        age = (now - observed).total_seconds()
        if not 0 <= age < 35 * 60:
            return None
        buckets = [bucket for bucket in account["rateLimits"] if bucket.get("limitId") == "codex"]
        if len(buckets) != 1:
            return None
        windows = []
        for key in ("primary", "secondary"):
            window = buckets[0].get(key)
            if not isinstance(window, dict):
                continue
            used = window.get("usedPercent")
            duration = window.get("windowDurationMinutes")
            if type(used) not in (int, float) or not math.isfinite(used) or not 0 <= used <= 100:
                continue
            if type(duration) is not int or duration <= 0:
                continue
            reset = datetime.fromisoformat(window["resetsAt"].replace("Z", "+00:00"))
            if reset <= now:
                continue
            windows.append({"durationMinutes": duration, "remainingPercent": 100 - used,
                            "resetsAt": reset.isoformat().replace("+00:00", "Z")})
        return {"observedAt": observed.isoformat().replace("+00:00", "Z"), "windows": windows} if windows else None
    except (KeyError, TypeError, ValueError, StopIteration, AttributeError):
        return None


def github_digest(value):
    return sha256(value.encode("utf-8")).hexdigest()


def records(value):
    if isinstance(value, list):
        yield from (item for item in value if isinstance(item, dict))


def project_days(month, public_names=None):
    """Limit device and primary exports to the same public daily fields."""
    rows = []
    for day in records(month.get("projectDays")):
        name = day.get("name")
        if name is not None and (not isinstance(name, str) or not re.fullmatch(r"[A-Za-z0-9-]+/[A-Za-z0-9_.-]+", name)):
            name = None
        if public_names is not None and name not in public_names:
            name = None
        date = day.get("localDate")
        if not valid_date(date):
            continue
        if any(type(day.get(key)) is not int or day[key] < 0 for key in ("agents", "subagents")):
            continue
        tokens, knowledge = day.get("tokens"), day.get("tokensKnowledge")
        if type(tokens) is not int or tokens < 0 or knowledge not in ("complete", "partial"):
            tokens, knowledge = None, "unknown"
        rows.append(dict(localDate=date, name=name, agents=day["agents"], subagents=day["subagents"],
                         tokens=tokens, tokensKnowledge=knowledge))
    return rows


def instant(value):
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:[.]\d{1,6})?Z", value):
        return None
    try:
        return datetime.fromisoformat(value[:-1] + "+00:00")
    except ValueError:
        return None


def primary_history(snapshot):
    return allowance_samples(snapshot.get("usageHistory"), historical=True)


def allowance_samples(samples, *, historical):
    history = []
    for sample in records(samples):
        observed = instant(sample.get("observedAt"))
        if not observed:
            continue
        windows = []
        for window in records(sample.get("windows")):
            reset = instant(window.get("resetsAt"))
            minutes, remaining = window.get("durationMinutes"), window.get("remainingPercent")
            if (reset and reset > observed and type(minutes) is int and minutes > 0
                    and type(remaining) in (float, int) and 0 <= remaining <= 100):
                projected = dict(durationMinutes=minutes, remainingPercent=remaining, resetsAt=window["resetsAt"])
                # The bank balance stays local. Only historical windows can carry a redemption.
                if historical and window.get("bankedResetUsed") is True:
                    projected["bankedResetUsed"] = True
                windows.append(projected)
        if windows:
            history.append(dict(observedAt=sample["observedAt"], windows=windows))
    return history


def valid_date(value):
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
        return False
    try:
        date.fromisoformat(value)
    except ValueError:
        return False
    return True


def count(value):
    return value if type(value) is int and 0 <= value <= 9007199254740991 else None


def suno_credits(source, generated):
    """Project one signed-in balance without billing or other account details."""
    if not isinstance(source, dict):
        return None
    scope = source.get("scope")
    remaining = count(source.get("remaining"))
    observed = instant(source.get("observedAt"))
    if (scope not in ("monthly", "balance") or remaining is None
            or not observed or not generated or observed > generated):
        return None
    result = dict(scope=scope, remaining=remaining, observedAt=source["observedAt"])
    if scope == "monthly":
        allowance = count(source.get("allowance"))
        if not allowance or remaining > allowance:
            return None
        result["allowance"] = allowance
        reset = instant(source.get("resetsAt"))
        if reset and reset > observed:
            result["resetsAt"] = source["resetsAt"]
        elif valid_date(source.get("estimatedResetDate")):
            # Compare to the UTC observation date with a day of timezone leeway.
            # Reject unrelated dates such as an annual billing renewal.
            estimate = source["estimatedResetDate"]
            if -1 <= (date.fromisoformat(estimate) - observed.date()).days <= 32:
                result["estimatedResetDate"] = estimate
    return result


def public_suno(snapshot, generated):
    """Shared monthly observations belong to the same connection as the current reading."""
    if "sunoCredits" not in snapshot:
        return {}
    current = suno_credits(snapshot["sunoCredits"], generated)
    result = {"sunoCredits": current}
    if not current or not isinstance(snapshot.get("sunoHistory"), list):
        return result
    latest = instant(current["observedAt"])
    history = {}
    for row in records(snapshot["sunoHistory"]):
        sample = suno_credits(row, latest)
        if sample and sample["scope"] == "monthly":
            history[instant(sample["observedAt"])] = sample
    if current["scope"] == "monthly":
        history[latest] = current
    if history:
        result["sunoHistory"] = [history[t] for t in sorted(history)]
    return result


def suno_proof(proof, credits):
    """Bind the separate loopback proof to the exact reading being sent."""
    if not isinstance(proof, dict) or not credits:
        return None
    digest = proof.get("binding")
    if (isinstance(digest, str) and re.fullmatch("[0-9a-f]{64}", digest)
            and instant(proof.get("observedAt")) == instant(credits["observedAt"])):
        return {"binding": digest, "observedAt": credits["observedAt"]}


def local_suno_proof(credits, device):
    """A refresh can finish between reads. Retry the whole export on a race."""
    error = "Suno account proof unavailable or changed; keeping the published data"
    if not credits:
        raise SystemExit(error)
    try:
        proof = suno_proof(read_local("/api/website/suno-binding", timeout=5), credits)
    except HTTPError as exc:
        if exc.code == 404 and not device:
            return None  # Legacy primary with no pairing interface.
        raise SystemExit(error) from exc
    except (URLError, TimeoutError, ValueError, OSError) as exc:
        raise SystemExit(error) from exc
    if not proof:
        raise SystemExit(error)
    return proof


def merge_suno(reports):
    """Observations are account snapshots, never additive usage deltas."""
    latest = None
    history = {}
    # Stable tie break for simultaneous readings. The primary uses the empty key.
    for device in sorted(reports):
        report = reports[device]
        clean = public_suno(report, instant(report["generatedAt"]))
        current = clean.get("sunoCredits")
        if not current:
            continue
        if not latest or instant(current["observedAt"]) > instant(latest["observedAt"]):
            latest = current
        for row in clean.get("sunoHistory", [current]):
            if row["scope"] == "monthly":
                history.setdefault(instant(row["observedAt"]), row)
    result = {"sunoCredits": latest}
    if history:
        result["sunoHistory"] = [history[t] for t in sorted(history)]
    return result


def update_suno(state, device, snapshot, proof):
    """Only a primary publication can establish or change Suno pairing.

    Retain each opted-in machine's public projection privately so its samples
    can be withdrawn independently and subsequent transfers can reuse blocks.
    """
    import hmac
    generated = snapshot["generatedAt"]
    offered = public_suno(snapshot, instant(generated))
    credits = offered.get("sunoCredits")
    proof = suno_proof(proof, credits)
    if device and snapshot.get("sunoCredits") is not None and not proof:
        return state, None
    matched = proof and hmac.compare_digest(state.get("binding", ""), proof["binding"])
    reports = dict(state.get("reports", {}))
    if device:
        if not reports or "sunoCredits" not in snapshot:
            return state, None  # No paired primary, or a legacy secondary.
        if not matched:
            if device not in reports:
                return state, None
            # Explicit withdrawal or a different account must undo this
            # device's contribution, including a newer current balance.
            del reports[device]
            return {**state, "reports": reports}, merge_suno(reports)
    elif not proof:
        # Legacy primary-only reports remain supported, without any pairing.
        return {}, offered if credits else {}
    elif not matched:
        reports.clear()
    prior = reports.get(device)
    if not prior or instant(credits["observedAt"]) >= instant(prior["sunoCredits"]["observedAt"]):
        reports[device] = {**offered, "generatedAt": generated}
    elif not device:
        reports[device] = {**prior, "generatedAt": generated}
    return {"binding": proof["binding"], "reports": reports}, merge_suno(reports)


def account_tokens(source):
    """Only account facts and provider-labeled dates. Never infer a date from a timestamp."""
    if not isinstance(source, dict) or not instant(source.get("observedAt")):
        return None
    facts = {key: count(source.get(key)) for key in (
        "lifetimeTokens", "peakDailyTokens", "currentStreakDays", "longestStreakDays"
    ) if key in source}
    facts["observedAt"] = source["observedAt"]
    if "daily" in source:
        facts["daily"] = None
        if isinstance(source["daily"], list):
            by_day = {}
            for row in records(source["daily"]):
                label = row.get("date")
                if valid_date(label):
                    # A repeated date in a single response is ambiguous, even if the counts match.
                    by_day[label] = None if label in by_day else count(row.get("tokens"))
            facts["daily"] = [{"date": day, "tokens": amount} for day, amount in sorted(by_day.items())
                              if amount is not None]
    return facts


def public_projects(projects, allowed=None):
    """Service v2 explicitly authorizes named Git projects. Recheck secondary names against the primary."""
    result = []
    for project in projects:
        name = project["name"]
        key = project.get("key")
        if not isinstance(key, str) or not re.fullmatch(r"[a-f0-9]{64}", key):
            if allowed is None:
                raise ValueError("Invalid public project key")
            key = github_digest("legacy:" + name)
        public = (allowed is None or allowed.get(key) == name) and re.fullmatch(
            r"[A-Za-z0-9-]+/[A-Za-z0-9_.-]+", name)
        rows = []
        for event in project["activity"]:
            kind = event["kind"]
            if kind not in ("commit", "push") or not valid_date(event["date"]):
                raise ValueError("Invalid Git event")
            row = {"date": event["date"], "kind": kind}
            if instant(event.get("occurredAt")):
                row["occurredAt"] = event["occurredAt"]
            event_key = event.get("key")
            if isinstance(event_key, str) and re.fullmatch(r"[a-f0-9]{64}", event_key):
                row["key"] = event_key
            if kind == "push":
                row["subject"] = "Push observed"
                if event.get("gitKind") in ("push", "force_push", "branch_creation", "branch_deletion"):
                    row["gitKind"] = event["gitKind"]
            else:
                row["subject"] = "Private commit"
                url = event.get("url") or ""
                match = re.fullmatch(r"https://github\.com/" + re.escape(name) + r"/commit/([a-fA-F0-9]{40,64})", url)
                if match:
                    row.setdefault("key", github_digest(key + ":" + match[1].lower()))
                    if public:
                        row["url"] = url
                if public:
                    row["subject"] = event.get("subject") if isinstance(event.get("subject"), str) else "Commit"
            rows.append(row)
        commits = sum(r["kind"] == "commit" for r in rows)
        result.append(dict(key=key, name=name if public else "Private project " + key[:12],
                           commits=commits, pushes=len(rows) - commits, activity=rows))
    return result


def daily_rows(rows, counters):
    result = []
    for row in rows:
        if not valid_date(row.get("localDate")):
            raise ValueError("Invalid public date")
        clean = {"localDate": row["localDate"]}
        for field in counters:
            clean[field] = count(row.get(field))
        if "tokens" in counters:
            clean.update(token_value(row))
        result.append(clean)
    return result


def token_value(row):
    tokens, knowledge = count(row.get("tokens")), row.get("tokensKnowledge")
    if "tokensKnowledge" not in row:
        return {"tokens": tokens}
    if tokens is None or knowledge not in ("complete", "partial"):
        return {"tokens": None, "tokensKnowledge": "unknown"}
    return {"tokens": tokens, "tokensKnowledge": knowledge}


def rolling_windows(windows):
    return [{"start": window["start"], "end": window["end"], **token_value(window),
             "agents": count(window.get("agents")), "subagents": count(window.get("subagents")),
             "agentDays": daily_rows(window["agentDays"], ("agents", "subagents"))}
            for window in windows if instant(window.get("start")) and instant(window.get("end"))]


def monthly_rows(months, public_names=None):
    result = []
    for month in months:
        if not valid_date(month["month"] + "-01"):
            raise ValueError("Invalid public month")
        projected = {"month": month["month"]}
        if "tokens" in month:
            projected.update(token_value(month))
        if "agentDays" in month:
            projected["agentDays"] = daily_rows(month["agentDays"], ("agents", "subagents"))
        if "tokenDays" in month:
            projected["tokenDays"] = daily_rows(month["tokenDays"], ("tokens",))
        if "projectDays" in month:
            projected["projectDays"] = project_days(month, public_names)
        result.append(projected)
    return result


def timestamp(row, key):
    return row.get(key) if instant(row.get(key)) else None


def public_snapshot(snapshot):
    if snapshot.get("schemaVersion") != 1 or not snapshot.get("months") or not instant(snapshot.get("generatedAt")):
        raise ValueError("Invalid Worklog export")
    # Pre-v2 exports include private subjects and names, even when formatted like public GitHub records.
    if snapshot.get("publicProjectionVersion") != 2 and any(
            m.get("projects") or m.get("projectDays") for m in snapshot["months"]):
        raise ValueError("Update the Worklog service to the privacy-aware projection before publishing")
    source = snapshot["coverage"]
    coverage = {key: timestamp(source, key) for key in ("commitsAt", "pushesAt", "agentsAt")}
    coverage["agentsFrom"] = source.get("agentsFrom") if valid_date(source.get("agentsFrom")) else None
    months = monthly_rows(snapshot["months"])
    for row, original in zip(months, snapshot["months"]):
        row["projects"] = public_projects(original["projects"])
    data = {"schemaVersion": 1, "publicProjectionVersion": 2, "timeZone": snapshot["timeZone"],
            "generatedAt": snapshot["generatedAt"], "coverage": coverage, "months": months}
    if "rolling24Hours" in snapshot:
        data["rolling24Hours"] = rolling_windows(snapshot["rolling24Hours"])
    if "accountTokens" in snapshot:
        data["accountTokens"] = account_tokens(snapshot["accountTokens"])
    data.update(public_suno(snapshot, instant(snapshot["generatedAt"])))
    if "usageHistory" in snapshot:
        data["usageHistory"] = primary_history(snapshot)
    return data


def device_activity(snapshot):
    public = public_snapshot(snapshot)
    coverage = public["coverage"]
    git_months = [{"month": row["month"], "projects": row.pop("projects")} for row in public["months"]]
    entry = {
        "timeZone": public["timeZone"], "generatedAt": public["generatedAt"],
        "syncedAt": coverage["agentsAt"], "agentsFrom": coverage["agentsFrom"],
        "git": {"commitsAt": coverage["commitsAt"], "pushesAt": coverage["pushesAt"], "months": git_months},
        "months": public["months"],
    }
    if "rolling24Hours" in public:
        entry["rolling24Hours"] = public["rolling24Hours"]
    return entry


def scrub_device(entry, primary):
    """Reproject installed pre-v2 device data without trusting old names, URLs or subjects."""
    allowed = {}
    names = set()
    if primary.get("publicProjectionVersion") == 2:
        for month in primary["months"]:
            for p in month["projects"]:
                if "/" in p["name"]:
                    allowed[p["key"]] = p["name"]
            names.update(day["name"] for day in month.get("projectDays", []) if day.get("name"))
    names.update(allowed.values())
    result = {"generatedAt": entry["generatedAt"], "syncedAt": timestamp(entry, "syncedAt"),
              "agentsFrom": entry.get("agentsFrom") if valid_date(entry.get("agentsFrom")) else None,
              "months": monthly_rows(entry["months"], names)}
    if "git" in entry:
        git = entry["git"]
        result["git"] = {
            "commitsAt": timestamp(git, "commitsAt"), "pushesAt": timestamp(git, "pushesAt"),
            "months": [{"month": row["month"], "projects": public_projects(row["projects"], allowed)}
                       for row in git["months"] if valid_date(row["month"] + "-01")],
        }
    if "rolling24Hours" in entry:
        result["rolling24Hours"] = rolling_windows(entry["rolling24Hours"])
    return result


def compact(data):
    return json.dumps(data, separators=(",", ":"), sort_keys=True, allow_nan=False).encode("utf-8")


def map_blocks(data, visit, decoding=False):
    """The delta format is internal to SSH. Hosts still serve ordinary static JSON."""
    out = dict(data)
    if "months" in data:
        out["months"] = [visit(row) for row in data["months"]]
    if "git" in data:
        out["git"] = {**data["git"], "months": [visit(row) for row in data["git"]["months"]]}
    if data.get("accountTokens") and data["accountTokens"].get("daily") is not None:
        out["accountTokens"] = {**data["accountTokens"], "daily": visit(data["accountTokens"]["daily"])}
    for key in ("usageHistory", "sunoHistory"):
        if key not in data:
            continue
        rows = data[key]
        if decoding:
            out[key] = [row for block in rows for row in visit(block)]
        else:
            out[key] = [visit(rows[n:n+128]) for n in range(0, len(rows), 128)]
    return out


def available_blocks(data):
    blocks = {}

    def remember(value):
        blocks[sha256(compact(value)).hexdigest()] = value

    map_blocks(data, remember)
    return blocks


def pack(data, known):
    def reference(value):
        key = sha256(compact(value)).hexdigest()
        return key if key in known else value

    return map_blocks(data, reference)


def unpack(data, blocks):
    return map_blocks(data, lambda item: blocks[item] if isinstance(item, str) else item, decoding=True)


def atomic_write(path, payload, mode=0o644):
    import os
    import tempfile
    if path.is_symlink():
        raise SystemExit("Unexpected symlink at Worklog destination")
    with tempfile.NamedTemporaryFile(dir=path.parent, prefix=".worklog-", delete=False) as temporary:
        try:
            temporary.write(payload)
            temporary.flush()
            os.fchmod(temporary.fileno(), mode)
            os.fsync(temporary.fileno())
            os.replace(temporary.name, path)
        finally:
            if os.path.exists(temporary.name):
                os.unlink(temporary.name)


def device_paths(directory):
    import os
    path = directory / "codex-devices.json"
    target = directory / "codex-devices-v2.json"
    if target.is_symlink() or (path.is_symlink() and os.readlink(path) != target.name):
        raise SystemExit("Unexpected device feed symlink")
    return path, target


def install_devices(directory, devices, guard, changed):
    import os
    from pathlib import Path
    import tempfile
    path, target = device_paths(directory)
    # Pre-v2 publishers refuse to follow a symlink. Opt in only on hosts serving relative links.
    if guard == "guard" and not path.is_symlink():
        if target.exists() and target.read_bytes() != compact(devices):
            raise SystemExit("Reserved guarded device file already exists")
        atomic_write(target, compact(devices))
        with tempfile.TemporaryDirectory(dir=directory) as temporary:
            link = os.path.join(temporary, "link")
            os.symlink(target.name, link)
            os.replace(link, path)
    elif guard == "unguard" and path.is_symlink():
        with tempfile.TemporaryDirectory(dir=directory) as temporary:
            regular = Path(temporary) / "feed"
            atomic_write(regular, compact(devices))
            os.replace(regular, path)
        target.unlink()
    elif changed:
        atomic_write(target if path.is_symlink() else path, compact(devices))


def account_time(snapshot):
    return instant((snapshot.get("accountTokens") or {}).get("observedAt"))


def install_remote():
    import fcntl
    import hmac
    import sys
    from pathlib import Path

    directory, device, guard = Path(sys.argv[1]), sys.argv[2], sys.argv[3]
    primary_path = directory / "activity.json"
    lock_path = directory / ".codex-devices.lock"
    binding_path = Path.home() / ".worklog-account-binding"
    suno_path = Path.home() / ".worklog-suno-binding"
    if (not (directory / "index.html").is_file() or primary_path.is_symlink() or lock_path.is_symlink()
            or any(p.is_symlink() or directory.resolve() in p.resolve().parents
                   for p in (binding_path, suno_path))):
        raise SystemExit("Unsafe Worklog destination")

    # Existing Windows writers use this lock too. Keep the advertised hashes valid through installation.
    with lock_path.open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        path, _ = device_paths(directory)
        previous = json.loads(primary_path.read_bytes()) if primary_path.exists() else {}
        feed = json.loads(path.read_bytes()) if path.exists() else {}
        if feed and (feed.get("schemaVersion") != 1 or not isinstance(feed.get("devices"), dict)):
            raise SystemExit("Invalid existing device feed")
        entries = dict(feed.get("devices", {}))
        old = entries.get(device, {}) if device else previous
        suno_state = json.loads(suno_path.read_bytes()) if suno_path.exists() else {}
        reports = suno_state.get("reports", {})
        # Legacy primary writes invalidate any previous opt-in. A secondary
        # must never recreate credits cleared by another publisher.
        if reports and (not previous.get("sunoCredits") or
                        reports[""]["generatedAt"] != previous.get("generatedAt")):
            suno_state, reports = {}, {}
        blocks = available_blocks(old)
        if device in reports:
            blocks.update(available_blocks(reports[device]))
        print(json.dumps(list(blocks)), flush=True)
        packet = json.load(sys.stdin)
        snapshot = unpack(packet["snapshot"], blocks)
        generated = instant(snapshot.get("generatedAt"))
        if not generated or not snapshot.get("months"):
            raise SystemExit("Invalid Worklog update")
        if old and generated <= instant(old["generatedAt"]):
            # Explicit guard/rollback must still work when the service is serving a cached snapshot.
            if guard and previous.get("publicProjectionVersion") == 2:
                cleaned = {"schemaVersion": 1, "timeZone": previous["timeZone"], "devices": {
                    name: scrub_device(entry, previous) for name, entry in entries.items()
                }}
                install_devices(directory, cleaned, guard, cleaned != feed)
            return
        zone = snapshot["timeZone"]
        if any(existing and existing["timeZone"] != zone for existing in (feed, previous)):
            raise SystemExit("Worklog reporting timezone mismatch")

        # The binding never enters a public document, command line or access log.
        binding = packet.get("binding")
        if "accountTokens" in snapshot:
            snapshot["accountTokens"] = account_tokens(snapshot["accountTokens"])
        # Keep the last verified balance while the upgraded primary verifies
        # its legacy grant. Other collectors can still publish independently.
        if snapshot.pop("sunoUnavailable", False) is True and not device:
            next_suno = suno_state
            if reports:
                next_suno = {**suno_state, "reports": {
                    **reports, "": {**reports[""], "generatedAt": snapshot["generatedAt"]},
                }}
                suno = merge_suno(next_suno["reports"])
            else:
                suno = public_suno(previous, instant(previous.get("generatedAt")))
        else:
            next_suno, suno = update_suno(suno_state, device, snapshot, packet.get("sunoProof"))
        snapshot.pop("sunoProof", None)
        snapshot.pop("sunoHistory", None)
        snapshot.pop("sunoCredits", None)
        new_time = account_time(snapshot)
        if new_time and new_time > generated:
            raise SystemExit("Account observation is newer than the publication")
        if snapshot.get("usageRemaining"):
            samples = allowance_samples([snapshot["usageRemaining"]], historical=False)
            current = samples[0] if samples else None
            if new_time and current and new_time != instant(current["observedAt"]):
                current = None
            snapshot["usageRemaining"] = current
        if not new_time or not isinstance(binding, str) or not re.fullmatch("[0-9a-f]{64}", binding):
            binding = None
        stored = binding_path.read_text() if binding_path.exists() else ""
        matched = binding is not None and hmac.compare_digest(stored, binding)
        old_time = account_time(previous)
        if device:
            entries[device] = snapshot
            primary = previous
            if matched and previous and new_time and (not old_time or new_time > old_time):
                primary = {**previous, "accountTokens": snapshot["accountTokens"],
                           "usageRemaining": snapshot.get("usageRemaining")}
                # This is not a Mac sync. Leave Mac timestamps, local metrics and allowance history alone.
        else:
            primary = snapshot
            if matched and old_time and (not new_time or new_time < old_time):
                primary["accountTokens"] = previous["accountTokens"]
                primary["usageRemaining"] = previous.get("usageRemaining")
            if not matched and binding_path.exists():
                binding_path.unlink()
        if suno is not None:
            primary = {**primary, **suno}
            if "sunoHistory" not in suno:
                primary.pop("sunoHistory", None)
        devices = {"schemaVersion": 1, "timeZone": zone, "devices": {
            name: scrub_device(entry, primary) for name, entry in entries.items()
        }}
        if not next_suno and suno_path.exists():
            suno_path.unlink()
        elif next_suno != suno_state:
            atomic_write(suno_path, compact(next_suno), 0o600)
        install_devices(directory, devices, guard, bool(entries) and devices != feed)
        if primary and primary != previous:
            atomic_write(primary_path, compact(primary))
        if not device and binding and not matched:
            atomic_write(binding_path, binding.encode("ascii"), 0o600)


def remote_source():
    # Keep one deployable file. Share the sanitizers with the POSIX installer.
    functions = (github_digest, records, valid_date, project_days, instant, count, timestamp,
                 account_tokens, suno_credits, public_suno, suno_proof, merge_suno, update_suno, allowance_samples,
                 token_value, daily_rows, monthly_rows, public_projects, rolling_windows, scrub_device,
                 compact, map_blocks, available_blocks, unpack, atomic_write, device_paths, install_devices,
                 account_time, install_remote)
    return ("from datetime import date, datetime\nfrom hashlib import sha256\nimport re, json\n"
            + "\n".join(inspect.getsource(func) for func in functions) + "\ninstall_remote()\n")


def exchange(command, snapshot, binding, suno=None):
    # A single SSH connection exchanges only block hashes, changed blocks and fresh metadata.
    with subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                          creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)) as child:
        watchdog = threading.Timer(45, child.kill)
        watchdog.start()
        try:
            offer = child.stdout.readline()
            if not offer:
                raise SystemExit("Worklog host could not verify the installed feeds")
            known = set(json.loads(offer))
            payload = compact({"snapshot": pack(snapshot, known), "binding": binding, "sunoProof": suno})
            child.communicate(input=payload, timeout=45)
            if child.returncode:
                raise SystemExit("Worklog host did not confirm installation")
        finally:
            watchdog.cancel()
            if child.poll() is None:
                child.kill()


def publish(args, snapshot, binding, suno=None):
    remote = shlex.join(["python3", "-c", remote_source(), args.directory, args.device or "", args.guard or ""])
    exchange(["ssh", "-C", "-T", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes",
              "-o", "ConnectTimeout=10", args.host, remote], snapshot, binding, suno)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("host", help="existing SSH host alias")
    parser.add_argument("directory", help="absolute directory holding the deployed Worklog index.html")
    parser.add_argument("--device", help="additional device slug (e.g. windows-pc)")
    protection = parser.add_mutually_exclusive_group()
    protection.add_argument("--guard-legacy-devices", dest="guard", action="store_const", const="guard",
                            help="after host verification, reject old publishers via a guarded device file")
    protection.add_argument("--unguard-legacy-devices", dest="guard", action="store_const", const="unguard",
                            help="replace the guarded device link with the scrubbed regular file")
    args = parser.parse_args()
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*", args.host):
        parser.error("host must be an SSH alias")
    if not args.directory.startswith("/"):
        parser.error("directory must be absolute")
    if args.device and (args.guard or not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", args.device)):
        parser.error("use a lowercase device slug and manage the legacy guard from the primary only")

    try:
        source = read_local("/api/website")
    except (URLError, TimeoutError) as error:
        raise SystemExit("The local Worklog export is unavailable; keeping the published data") from error
    snapshot = device_activity(source) if args.device else public_snapshot(source)
    official = account_tokens(source.get("accountTokens"))
    if not official and not any(source["coverage"].get(key) for key in ("agentsAt", "commitsAt", "pushesAt")):
        raise SystemExit("No successful source sync to publish")
    suno_packet = None
    if source.get("sunoUnavailable") is True and not args.device:
        snapshot["sunoUnavailable"] = True
    elif "sunoCredits" in source:
        suno = public_suno(source, instant(source["generatedAt"])) if args.device else snapshot
        if source["sunoCredits"] is not None:
            suno_packet = local_suno_proof(suno.get("sunoCredits"), args.device)
        if args.device:
            # A null balance is an explicit withdrawal. A proof lookup
            # failure above never changes the installed reports.
            snapshot.update(suno)
    binding = None
    if official:
        try:
            proof = read_local("/api/website/account-binding", timeout=5)
            if (instant(proof.get("observedAt")) == instant(official["observedAt"])
                    and isinstance(proof.get("binding"), str) and re.fullmatch("[a-f0-9]{64}", proof["binding"])):
                binding = proof["binding"]
        except (URLError, TimeoutError, ValueError, OSError, AttributeError):
            pass
    if not args.device or binding:
        try:
            usage = public_usage(read_local("/api/snapshot", timeout=5))
        except (URLError, TimeoutError, ValueError, OSError):
            usage = None
        if usage and official and instant(usage["observedAt"]) != instant(official["observedAt"]):
            usage = None
        snapshot["usageRemaining"] = usage
        if args.device:
            # Offered privately over SSH only. The device projection never stores account data.
            snapshot["accountTokens"] = official
    publish(args, snapshot, binding, suno=suno_packet)


if __name__ == "__main__":
    main()
