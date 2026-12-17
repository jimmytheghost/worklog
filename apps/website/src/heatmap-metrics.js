const activityKeys = ["commits", "pushes", "agents", "subagents"];

export function heatmapValue(day, metric) {
  if (metric === "both") {
    return day.commits == null || day.pushes == null ? null : day.commits + day.pushes;
  }
  if (metric === "all") {
    const observed = activityKeys.map((key) => day[key]).filter((value) => value != null);
    return observed.length ? observed.reduce((total, value) => total + value, 0) : null;
  }
  if (metric === "tokens" && day.tokensKnowledge === "unknown") return null;
  return day[metric] ?? null;
}

export function isPartialActivity(day) {
  return activityKeys.some((key) => day[key] == null) && activityKeys.some((key) => day[key] != null);
}

/** Freshness applies even when the source has no measurement for this day. */
export function heatmapReading(day, metric) {
  const value = heatmapValue(day, metric);
  const keys = metric === "all" ? [metric, ...activityKeys] : metric === "both" ? [metric, "commits", "pushes"] : [metric];
  const partial = value !== null && (
    (metric === "all" && isPartialActivity(day)) ||
    (metric === "tokens" && day.tokensKnowledge === "partial") ||
    keys.some(key => day.partialMetrics?.includes(key))
  );
  const stale = day.stale === true || keys.some(key => day.staleMetrics?.includes(key));
  return { value, partial, stale };
}

/** Percentages of the cell's maximum diameter, corner radius and accent tint. */
export function heatmapMark(value, max) {
  if (!Number.isFinite(value) || value < 0) return null;
  const minimum = 14;
  if (value === 0) return { size: minimum, radius: 50, brightness: 0 };

  // A square root keeps quieter days visible beside outliers. At 85% of the
  // intensity scale the circle reaches the edges. Only then fill the corners.
  const intensity = Math.sqrt(Math.min(1, value / max));
  const edge = 0.85;
  const growth = Math.min(1, intensity / edge);
  const corners = Math.max(0, (intensity - edge) / (1 - edge));
  return {
    size: Math.max(minimum + 0.5, Math.round(minimum + (100 - minimum) * growth)),
    radius: Math.round(50 - 26 * corners),
    brightness: Math.max(1, Math.round(100 * intensity)),
  };
}
