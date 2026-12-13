import { validDate } from "./date-ranges.js?v=4";

const dayMs = 86_400_000;
const utc = date => Date.parse(date + "T00:00:00Z");
const iso = instant => new Date(instant).toISOString().slice(0, 10);
const observed = value => Number.isSafeInteger(value) && value >= 0;
const amount = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 });

/** Calendar dates only. An open period can show a baseline, never a full-day delta. */
export function previousRange({ start, end }, selection, today, earliest) {
  if (selection === "all" || selection === "24h" || ![start, end, today, earliest].every(validDate)
    || start < earliest || start > end || end > today) return null;
  const open = end === today;
  const length = utc(end) - utc(start) + dayMs;
  let previousEnd = iso(utc(start) - dayMs);
  let previousStart = iso(utc(start) - length);

  if (/^\d{4}-\d{2}$/.test(selection)) {
    if (start !== selection + "-01" || !end.startsWith(selection)) return null;
    previousStart = previousEnd.slice(0, 7) + "-01";
    if (open || iso(utc(end) + dayMs).startsWith(selection)) {
      // A month in progress may already be longer than the preceding month.
      const matchingEnd = iso(utc(previousStart) + length - dayMs);
      if (matchingEnd > previousEnd) return null;
      previousEnd = matchingEnd;
    }
  }
  if (previousStart < earliest) return null;
  return { start: previousStart, end: previousEnd, open };
}

/** For partial or in-progress reports, the card already shows the current value. */
export function compareMetric(currentValue, priorValue, { partial = false, open = false } = {}) {
  if (!observed(priorValue)) return "Prior unavailable";
  if (!observed(currentValue) || partial || open) return "Prior " + amount.format(priorValue);
  const delta = currentValue - priorValue;
  if (delta === 0) return "No change";
  const sign = delta > 0 ? "+" : "−";
  const change = sign + amount.format(Math.abs(delta));
  if (priorValue === 0) return change;
  const ratio = Math.abs(delta) / priorValue;
  return ratio < 0.0005 ? change + " · <0.1%" : change + " · " + sign + percent.format(ratio);
}

/** Match the native Git metric. One commit and four pushes on a date count once. */
export function activeDays(days) {
  const active = new Set();
  let measured = false;
  for (const { date, commits, pushes } of days) {
    if (!observed(commits) && !observed(pushes)) continue;
    measured = true;
    if ((observed(commits) && commits > 0) || (observed(pushes) && pushes > 0)) active.add(date);
  }
  return measured ? active.size : null;
}
