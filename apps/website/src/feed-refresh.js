// Browser refresh never starts a collector. Read only the two public static files.
const minute = 60_000;
const timestamp = value => Date.parse(value) || 0;

export function reportAge(value, now = Date.now()) {
  const time = typeof value === "number" ? value : timestamp(value);
  if (!time) return "Time unavailable";
  const minutes = Math.max(0, Math.floor((now - time) / minute));
  if (!minutes) return "just now";
  if (minutes < 60) return minutes + " min ago";
  if (minutes < 1440) return Math.floor(minutes / 60) + " hr ago";
  const days = Math.floor(minutes / 1440);
  return days + (days === 1 ? " day ago" : " days ago");
}

function isCurrent(next, previous) {
  return timestamp(next?.generatedAt) > 0 && timestamp(next.generatedAt) >= timestamp(previous?.generatedAt);
}

function validMonths(months) {
  return Array.isArray(months) && months.every(m => /^\d{4}-\d{2}$/.test(m?.month)
    && ["projects", "agentDays", "tokenDays", "projectDays"].every(field => m[field] == null || Array.isArray(m[field]))
    && (m.projects ?? []).every(p => typeof p?.name === "string" && Array.isArray(p.activity)));
}

// Each device has an independent publication clock. A stale intermediary must not
// move a device backwards, erase a missing companion or discard a newer account.
export function mergeFeeds(data, devices, primary, companion) {
  let next = data;
  if (primary?.schemaVersion === 1 && primary.timeZone === data.timeZone && primary.coverage
      && primary.months?.length && validMonths(primary.months) && isCurrent(primary, data)
      && timestamp(primary.accountTokens?.observedAt) >= timestamp(data.accountTokens?.observedAt)) {
    next = primary;
  }
  const sources = new Map(devices);
  const valid = companion?.schemaVersion === 1 && companion.timeZone === data.timeZone
    && companion.devices && typeof companion.devices === "object" && !Array.isArray(companion.devices);
  if (valid) {
    for (const [id, entry] of Object.entries(companion.devices)) {
      if (!/^[a-z0-9][a-z0-9-]*$/.test(id) || !isCurrent(entry, sources.get(id)) || !validMonths(entry.months)
          || (entry.git && !validMonths(entry.git.months))) continue;
      sources.set(id, entry);
    }
  }
  return { data: next, devices: [...sources], available: Boolean(valid) };
}

function signature(data, devices, available, now) {
  const age = value => now - timestamp(value) >= 35 * minute;
  const day = new Intl.DateTimeFormat("sv-SE", { timeZone: data.timeZone }).format(now);
  return JSON.stringify([day, available, data.generatedAt, data.accountTokens?.observedAt, data.usageRemaining?.observedAt, data.sunoCredits?.observedAt,
    data.sunoHistory?.length, data.sunoHistory?.at?.(-1)?.observedAt,
    age(data.accountTokens?.observedAt), ...Object.values(data.coverage).map(age),
    ...devices.map(([id, d]) => [id, d.generatedAt, d.syncedAt, age(d.syncedAt), age(d.git?.commitsAt), age(d.git?.pushesAt)])]);
}

export function watchFeeds(data, devices, update, available = true) {
  let busy = false;
  let offline = !navigator.onLine;
  let last = signature(data, devices, available, Date.now());
  const responses = new Map();
  async function read(name) {
    try {
      const response = await fetch(new URL(name, import.meta.url), {
        cache: "no-cache", signal: AbortSignal.timeout(12_000),
      });
      if (response.status === 404 && name === "codex-devices.json" && !devices.length) {
        return { schemaVersion: 1, timeZone: data.timeZone, devices: {} };
      }
      if (!response.ok) return null;
      const tag = response.headers.get("etag");
      const seen = responses.get(name);
      if (tag && tag === seen?.tag) return seen.value;
      const value = await response.json();
      responses.set(name, { tag, value });
      return value;
    } catch {
      return null;
    }
  }

  function label() {
    const container = document.getElementById("updated");
    const time = container?.querySelector("time");
    if (!time) return;
    const latest = Math.max(timestamp(time.dateTime), timestamp(data.accountTokens?.observedAt));
    let age = container.querySelector(".report-age");
    if (!age) {
      age = document.createElement("span");
      age.className = "report-age";
      container.append(age);
    }
    age.textContent = " · " + reportAge(latest) + (offline ? " · Offline" : "");
  }

  async function refresh() {
    if (busy || document.hidden) return;
    busy = true;
    try {
      const [primary, companion] = await Promise.all([read("activity.json"), read("codex-devices.json")]);
      const next = mergeFeeds(data, devices, primary, companion);
      offline = !primary || next.data !== primary;
      const stamp = signature(next.data, next.devices, next.available, Date.now());
      if (stamp !== last) {
        update(next.data, next.devices, next.available);
        ({ data, devices, available } = next);
        last = stamp;
      }
    } finally {
      label();
      busy = false;
    }
  }
  label();
  document.addEventListener("visibilitychange", refresh);
  window.addEventListener("online", refresh);
  window.addEventListener("offline", () => { offline = true; label(); });
  window.addEventListener("pageshow", event => { if (event.persisted) refresh(); });
  // Reuse the dashboard's visible-tab refresh. Conditional requests use the host's ETags.
  setInterval(refresh, minute);
}
