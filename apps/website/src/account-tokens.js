import { validDate } from "./date-ranges.js?v=4";

const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null;

// Provider labels are calendar dates. Never round-trip these through a time zone.
export function accountSeries(source, now = Date.now(), staleMinutes = 35) {
  if (!source || typeof source.observedAt !== "string" || !Number.isFinite(Date.parse(source.observedAt))) return null;
  const daily = new Map();
  for (const row of Array.isArray(source.daily) ? source.daily : []) {
    if (!validDate(row?.date)) continue;
    // A duplicate in the same response is ambiguous. A later response replaces this entire map.
    daily.set(row.date, daily.has(row.date) ? null : count(row.tokens));
  }
  const dates = [...daily.keys()].filter(date => daily.get(date) !== null).sort();
  const lifetime = count(source.lifetimeTokens);
  if (!dates.length && lifetime === null) return null;
  return {
    daily, lifetime, first: dates[0], last: dates.at(-1),
    checked: source.observedAt, stale: now - Date.parse(source.observedAt) >= staleMinutes * 60_000,
    peak: count(source.peakDailyTokens), streak: count(source.currentStreakDays), best: count(source.longestStreakDays),
  };
}

// The input calendar stays available for per-device details and recent local observations.
// Account values replace the token field only. Local partial/stale flags must never leak into it.
export function withAccountDays(days, account) {
  if (!account) return days;
  return days.map(day => {
    const tokens = account.daily.get(day.date) ?? null;
    const staleMetrics = (day.staleMetrics ?? []).filter(k => k !== "tokens");
    if (account.stale) staleMetrics.push("tokens");
    return {
      ...day, tokens, tokenSource: "account", tokensKnowledge: tokens === null ? "unknown" : "complete",
      partialMetrics: (day.partialMetrics ?? []).filter(k => k !== "tokens"), staleMetrics,
    };
  });
}

export function tokenHeadline(selected, account, selection) {
  if (!account || selection === "24h") {
    return { value: selected.tokens, label: "Observed", partial: selected.partialMetrics.includes("tokens"),
      stale: Boolean(selected.stale || selected.days.some(d => d.staleMetrics?.includes("tokens"))) };
  }
  if (selection === "all" && account.lifetime !== null) {
    return { value: account.lifetime, label: "Lifetime", partial: false, stale: account.stale };
  }
  return { value: selected.tokens, label: "Account", partial: selected.partialMetrics.includes("tokens"), stale: account.stale };
}

export function recentObservations(localDays, account, { start, end }) {
  if (!account?.last || end <= account.last) return null;
  const recent = localDays.filter(day => day.date > account.last && day.date >= start && day.date <= end
    && count(day.tokens) !== null && ["complete", "partial"].includes(day.tokensKnowledge));
  if (!recent.length) return null;
  return {
    tokens: recent.reduce((sum, day) => sum + day.tokens, 0),
    start: recent[0].date, end: recent.at(-1).date,
    partial: recent.some(day => day.tokensKnowledge === "partial"),
    stale: recent.some(day => day.staleMetrics?.includes("tokens")),
  };
}
