import { buildMetricSeries, metricSummary } from "./metric-series.js?v=6";
import { usageRemaining, windowLabel } from "./usage-remaining.js?v=1";

const labels = { tokens: "Tokens", agents: "Agents", subagents: "Subagents" };
const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const dateLabel = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
const format = value => value == null ? "Unavailable" : number.format(value);
const node = (tag, text, className) => {
  const item = document.createElement(tag);
  if (className) item.className = className;
  if (text != null) item.textContent = text;
  return item;
};

export function dailyStats(days, key, bounds) {
  // Force the daily path even when an old publisher only has monthly counters.
  const source = key === "tokens" ? days.map(day => ({ ...day, tokensKnowledge: day.tokensKnowledge ?? "unknown" })) : days;
  const points = buildMetricSeries({ days: source }, key, { ...bounds, group: "day" });
  const stats = metricSummary(points, key);
  return { ...stats, stale: points.some(point => point.stale) };
}

function metricBlock(days, key, bounds, onDay, account) {
  const stats = dailyStats(days, key, bounds);
  const block = node("div", null, "ai-stat");
  const title = node("h3", key === "tokens" ? (account ? "Account tokens" : "Observed tokens") : labels[key]);
  const flags = [];
  if (stats.stale) flags.push("Stale");
  if (stats.available && (stats.partial || stats.missing)) {
    flags.push(account && key === "tokens" ? "Daily gaps" : "Partial");
  }
  if (flags.length) title.append(node("span", flags.join(" · "), "ai-flags"));
  const daysLabel = account && key === "tokens" ? "days reported" : "days measured";
  const coverage = node("p", `${stats.available} of ${stats.available + stats.missing} ${daysLabel}`, "caption");
  block.append(title, node("strong", format(stats.total), "ai-total"), coverage);
  if (stats.peak) {
    block.append(node("p", `${format(stats.average)} per measured day`, "ai-average"));
    const date = dateLabel.format(new Date(stats.peak.date + "T00:00:00Z"));
    const jump = node("button", `${format(stats.peak.value)} · ${date} →`, "day-jump");
    jump.type = "button";
    jump.setAttribute("aria-label", `View history for ${date}, highest observed ${labels[key].toLowerCase()}, ${format(stats.peak.value)}`);
    jump.onclick = () => onDay(stats.peak.date);
    block.append(node("p", "Highest observed", "caption"), jump);
  }
  return block;
}

// Validate each historical observation at its own timestamp. A reset that has
// since passed does not invalidate what was observed at the time.
export function allowanceSeries(history, bounds, timeZone) {
  const calendar = new Intl.DateTimeFormat("sv-SE", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const samples = new Map();
  for (const sample of Array.isArray(history) ? history : []) {
    if (typeof sample?.observedAt !== "string") continue;
    const time = Date.parse(sample.observedAt);
    if (!Number.isFinite(time)) continue;
    if (bounds.startAt && bounds.endAt) {
      if (time < Date.parse(bounds.startAt) || time >= Date.parse(bounds.endAt)) continue;
    } else {
      const date = calendar.format(time);
      if (date < bounds.start || date > bounds.end) continue;
    }
    samples.set(time, sample);
  }
  const series = new Map();
  let lastTime;
  for (const time of [...samples.keys()].sort((a, b) => a - b)) {
    const windows = usageRemaining(samples.get(time), time);
    for (const { durationMinutes, remainingPercent, resetsAt } of windows) {
      if (windows.filter(w => w.durationMinutes === durationMinutes).length > 1) continue;
      const rows = series.get(durationMinutes) ?? [];
      const previous = rows.at(-1);
      const reset = Date.parse(resetsAt);
      const connected = previous != null && previous.time === lastTime && previous.reset === reset
        && time - previous.time < 35 * 60_000;
      rows.push({ time, reset, remainingPercent, connected });
      series.set(durationMinutes, rows);
    }
    lastTime = time;
  }
  return series;
}

function renderAllowance(history, bounds, timeZone) {
  const section = node("div", null, "ai-allowance");
  const heading = node("div", null, "ai-window-heading");
  heading.append(node("h3", "Allowance history"));
  section.append(heading, node("p", "Account-wide · Independent of project and device", "caption"));
  const series = allowanceSeries(history, bounds, timeZone);
  if (!series.size) {
    section.append(node("p", "No allowance observations for this period.", "ai-empty"));
    return section;
  }

  const stamp = new Intl.DateTimeFormat("en-US", { timeZone, dateStyle: "medium", timeStyle: "short" });
  const durations = [...series.keys()].sort((a, b) => a - b);
  const plot = node("div", null, "ai-window-plot");
  function show(duration) {
    const points = series.get(duration);
    const first = points[0].time, last = points.at(-1).time;
    const namespace = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(namespace, "svg");
    svg.setAttribute("viewBox", "0 0 400 110");
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", `${windowLabel(duration)} allowance remaining, 0 to 100 percent. ${points.length} observations.`);
    const x = point => first === last ? 200 : 5 + 390 * (point.time - first) / (last - first);
    const path = document.createElementNS(namespace, "path");
    // Short strokes make isolated samples visible without bridging gaps.
    path.setAttribute("d", points.map(p =>
      `${p.connected ? "L" : "M"}${x(p).toFixed(2)} ${105 - p.remainingPercent}${p.connected ? "" : "h.01"}`).join(" "));
    const cursor = document.createElementNS(namespace, "line");
    cursor.setAttribute("y1", "0");
    cursor.setAttribute("y2", "110");
    const marker = document.createElementNS(namespace, "path");
    marker.classList.add("ai-marker");
    svg.append(cursor, path, marker);
    const text = node("p", null, "ai-reading");
    const reset = node("p", null, "caption");
    const picker = node("input");
    picker.type = "range";
    picker.min = "0";
    picker.max = String(points.length - 1);
    picker.value = picker.max;
    picker.setAttribute("aria-label", "Inspect allowance observation");
    const update = () => {
      const point = points[Number(picker.value)];
      const value = `${format(point.remainingPercent)}% left`;
      const at = stamp.format(point.time);
      text.replaceChildren(node("strong", value), node("span", at));
      reset.textContent = `Reset ${stamp.format(point.reset)} · ${timeZone}`;
      picker.setAttribute("aria-valuetext", `${value} on ${at}. ${reset.textContent}`);
      marker.setAttribute("d", `M${x(point)} ${105 - point.remainingPercent}h.01`);
      cursor.setAttribute("x1", x(point));
      cursor.setAttribute("x2", x(point));
    };
    picker.oninput = update;
    update();
    plot.replaceChildren(text, reset, svg);
    if (points.length > 1) {
      plot.append(picker, node("p", `${number.format(points.length)} observations · Breaks show resets or gaps`, "caption"));
    } else plot.append(node("p", "One observation in this period", "caption"));
  }
  if (durations.length > 1) {
    const select = node("select");
    select.setAttribute("aria-label", "Allowance window");
    for (const duration of durations) select.add(new Option(windowLabel(duration), duration));
    select.onchange = () => show(Number(select.value));
    heading.append(select);
  } else heading.append(node("span", windowLabel(durations[0]), "caption"));
  section.append(plot);
  show(durations[0]);
  return section;
}

export function renderAI(container, { days, usageHistory, bounds, timeZone, onDay, rolling, account, all }) {
  if (!container) return;
  const title = node("h2", "AI usage");
  title.id = "ai-title";
  container.setAttribute("aria-labelledby", title.id);
  const grid = node("div", null, "ai-grid");
  if (rolling) {
    grid.append(node("p", "Choose a calendar range for daily peaks and averages.", "ai-empty"));
  } else {
    const metrics = node("div", null, "ai-stats");
    for (const key of Object.keys(labels)) metrics.append(metricBlock(days, key, bounds, onDay, account));
    grid.append(metrics);
  }
  grid.append(renderAllowance(usageHistory, bounds, timeZone));
  const facts = [];
  if (account && all) {
    if (account.lifetime !== null) facts.unshift("Lifetime " + format(account.lifetime) + " tokens");
    if (account.peak !== null) facts.push("Peak day " + format(account.peak));
    if (account.streak !== null) facts.push("Current streak " + format(account.streak) + (account.streak === 1 ? " day" : " days"));
    if (account.best !== null) facts.push("Best streak " + format(account.best) + (account.best === 1 ? " day" : " days"));
  }
  facts.push("Agents and subagents count once per active day");
  container.replaceChildren(title, node("p", facts.join(" · "), "caption"), grid);
}

export function projectStats({ aiDays = [], aiPartial = false, aiStale = false }) {
  if (!aiDays.length) return null;
  const totals = {};
  let partial = aiPartial;
  for (const key of Object.keys(labels)) {
    const known = aiDays.map(row => key === "tokens" && row.tokensKnowledge === "unknown" ? null : row[key])
      .filter(value => Number.isSafeInteger(value) && value >= 0);
    partial ||= known.length < aiDays.length || aiDays.some(row => row.partialMetrics?.includes(key));
    totals[key] = known.length ? known.reduce((a, b) => a + b, 0) : null;
  }
  return {
    ...totals,
    partial: partial || aiDays.some(row => row.tokensKnowledge === "partial"),
    stale: aiStale || aiDays.some(row => row.stale),
  };
}

export function addProjectAI(summary, project) {
  const stats = projectStats(project);
  const line = node("span", null, "project-ai");
  if (!stats) line.textContent = "AI activity unavailable";
  else {
    for (const [key, label] of Object.entries(labels)) {
      line.append(node("span", `${label} ${format(stats[key])}`));
    }
    if (stats.partial) line.append(node("span", "Partial", "ai-flags"));
    if (stats.stale) line.append(node("span", "Stale", "ai-flags"));
  }
  summary.append(line);
}
