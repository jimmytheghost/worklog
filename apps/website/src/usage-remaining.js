// Account limits are a current snapshot, never a sum of devices or token counters.
export function usageRemaining(report, now = Date.now()) {
  if (!report || typeof report.observedAt !== "string" || !Array.isArray(report.windows)) return [];
  const observed = Date.parse(report.observedAt);
  if (!Number.isFinite(observed) || now < observed || now - observed >= 35 * 60_000) return [];
  return report.windows.filter(window =>
    Number.isInteger(window?.durationMinutes) && window.durationMinutes > 0
    && typeof window.remainingPercent === "number" && Number.isFinite(window.remainingPercent)
    && window.remainingPercent >= 0 && window.remainingPercent <= 100
    && typeof window.resetsAt === "string" && Date.parse(window.resetsAt) > now
  );
}

export function windowLabel(minutes) {
  if (minutes === 10080) return "Weekly";
  if (minutes % 1440 === 0) return `${minutes / 1440}-day`;
  if (minutes % 60 === 0) return `${minutes / 60}-hour`;
  return `${minutes}-minute`;
}
