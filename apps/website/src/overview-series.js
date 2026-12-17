import { buildMetricSeries, metricDefinitions } from "./metric-series.js?v=6";

export const metricKeys = Object.keys(metricDefinitions);

// Keep raw counts for inspection. Only the overlay uses a common scale.
export function peak(points) {
  return points.reduce((max, point) => Math.max(max, point.value ?? 0), 0);
}

// A monthly token source limits only views that include that line.
export function overviewInterval(selected, bounds, enabled, preferred) {
  if (bounds.mode === "today" || bounds.start === bounds.end) return { group: "day", locked: true };
  if (!selected.dailyTokens && selected.tokens != null && enabled.has("tokens")) {
    return { group: "month", locked: true };
  }
  return { group: preferred, locked: false };
}

export function buildOverviewSeries(selected, bounds, group) {
  const series = {};
  for (const key of metricKeys) {
    if (bounds.mode === "today") {
      // Rolling 24h has exact window totals, not a set of complete calendar days.
      const value = key === "projects" ? selected.projectCount : key === "tokens" ? selected.tokens : selected.totals[key];
      series[key] = [{ date: bounds.start, endDate: bounds.end, label: "Last 24 hours",
        value, partial: selected.partialMetrics.includes(key), stale: selected.stale }];
    } else if (key === "tokens" && !selected.days.some(day => Object.hasOwn(day, "tokensKnowledge"))
        && (group !== "month" || !selected.coversMonths || selected.tokens == null || selected.dailyTokens)) {
      series.tokens = series.commits.map(({ date, endDate, label }) => ({ date, endDate, label, value: null }));
    } else {
      series[key] = buildMetricSeries(selected, key, { ...bounds, group });
    }
  }
  const peaks = metricKeys.map(key => peak(series[key]) || 1);
  series.overall = series.commits.map(({ date, endDate, label }, index) => {
    const points = metricKeys.map(key => series[key][index]);
    const measured = points.filter(point => point.value !== null).length;
    const sum = points.reduce((total, point, i) => total + (point.value ?? 0) / peaks[i], 0);
    return {
      date, endDate, label, value: measured ? 100 * sum / measured : null,
      partial: measured > 0 && points.some(point => point.value === null || point.partial),
      stale: points.some(point => point.stale),
    };
  });
  return series;
}

// Visibility changes the plot, never the underlying overall calculation.
export function overviewSelection(series, enabled) {
  const visible = metricKeys.filter(key => enabled.has(key));
  if (enabled.has("overall")) visible.push("overall");
  return {
    visible,
    singleMetric: visible.length === 1 && visible[0] !== "overall" ? visible[0] : null,
    missing: visible.every(key => series[key].every(point => point.value == null)),
  };
}
