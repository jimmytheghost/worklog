import { mergeTokenDays, validDate } from "./date-ranges.js?v=4";
import { projectRows, unassigned } from "./scope.js?v=2";
import { svgNode } from "./metric-explorer.js?v=12";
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

const keys = Object.keys(labels);
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const short = value => value == null ? "—" : value >= 10000 ? compact.format(value) : format(value);
const dayLabel = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
const utc = date => new Date(date + "T00:00:00Z");
const metricLabel = (key, account) => key !== "tokens" ? labels[key] : account ? "Account tokens" : "Observed tokens";

function button(label, text, className) {
  const control = node("button", text, className);
  control.type = "button";
  control.setAttribute("aria-label", label);
  return control;
}

function dailySource(days, start) {
  // A missing daily report must never fall back to a monthly token counter.
  if (!days.length) return [{ date: start, tokensKnowledge: "unknown" }];
  return days.map(day => ({ ...day, tokensKnowledge: day.tokensKnowledge ?? "unknown" }));
}

function summary(points, key) {
  return { ...metricSummary(points, key), stale: points.some(point => point.stale) };
}

export function dailyStats(days, key, bounds) {
  return summary(buildMetricSeries({ days: dailySource(days, bounds.start) }, key, { ...bounds, group: "day" }), key);
}

const measured = value => Number.isSafeInteger(value) && value >= 0;

// Pair on the reporting device before combining devices. An account token
// observation and a session seen on a different machine cannot form a pair.
export function agentRatios(sources, bounds, project = "") {
  let tokens = 0, matchedAgents = 0, agents = 0, subagents = 0;
  let tokenPartial = false, agentPartial = false;
  const tokenDates = new Set(), agentDates = new Set();
  for (const { months } of sources) {
    for (const month of months) {
      if (month.month < bounds.start.slice(0, 7) || month.month > bounds.end.slice(0, 7)) continue;
      const rows = project ? projectRows(month).filter(row => (row.name ?? unassigned) === project) : month.agentDays;
      const tokenSource = project ? { month: month.month, tokenDays: rows } : month;
      const usage = mergeTokenDays([[tokenSource]]);
      for (const row of rows ?? []) {
        const { localDate, agents: count, subagents: subs } = row;
        if (!validDate(localDate) || !localDate.startsWith(month.month) || localDate < bounds.start || localDate > bounds.end) continue;
        const observed = usage?.get(localDate);
        if (measured(count) && count > 0 && measured(observed?.tokens)) {
          tokens += observed.tokens;
          matchedAgents += count;
          tokenDates.add(localDate);
          tokenPartial ||= observed.tokensKnowledge !== "complete";
        } else if (count > 0 || observed?.tokens > 0) tokenPartial = true;
        if (measured(count) && measured(subs)) {
          agents += count;
          subagents += subs;
          agentDates.add(localDate);
        } else agentPartial = true;
      }
    }
  }
  return {
    tokensPerAgent: matchedAgents ? tokens / matchedAgents : null,
    subagentsPerAgent: agents ? subagents / agents : null,
    subagentShare: agents + subagents ? subagents / (agents + subagents) : null,
    tokenDays: tokenDates.size, agentDays: agentDates.size,
    tokens, matchedAgents, agents, subagents, tokenPartial, agentPartial,
  };
}

const iso = date => date.toISOString().slice(0, 10);
const before = (date, n) => iso(new Date(+utc(date) - n * 86400000));

// In All, compare recent completed dates against the full record. For a
// filtered period the baseline stops the day before the selected range.
export function comparisonDates(bounds, earliest, all, length) {
  const start = all ? before(bounds.end, length) : earliest;
  const end = before(all ? bounds.end : bounds.start, 1);
  return start <= end ? { start, end } : null;
}

function ratioBlock(key, title, value, detail, path) {
  const block = node("div", null, "ai-ratio");
  block.dataset.series = key;
  const label = node("h3", title);
  const icon = svgNode("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" });
  icon.append(svgNode("path", { d: path }));
  label.prepend(icon);
  block.append(label, node("strong", value), node("span", detail));
  return block;
}

function renderRatios(stats, { sources, bounds, project }, help) {
  const ratios = agentRatios(sources, bounds, project);
  const { tokensPerAgent, subagentsPerAgent, subagentShare, tokenDays, agentDays } = ratios;
  const partial = stats => stats.partial || stats.missing;
  const flagged = ratios.agentPartial || partial(stats.agents) || partial(stats.subagents);
  const days = (n, label = "") => format(n) + label + (n === 1 ? " day" : " days");
  const tokenFlag = ratios.tokenPartial || partial(stats.agents) || ratios.matchedAgents < stats.agents.total;
  const group = node("div", null, "ai-ratios");
  const tokens = ratioBlock("tokens", "Tokens / agent", short(tokensPerAgent),
    tokensPerAgent == null ? "No paired reports" : "Local · " + days(tokenDays),
    "M2 6a10 4 0 1 0 20 0 10 4 0 1 0-20 0Zm0 0v12a10 4 0 0 0 20 0V6M2 12a10 4 0 0 0 20 0");
  const ratio = ratioBlock("agents", "Subagents / agent", short(subagentsPerAgent),
    subagentsPerAgent == null ? "No agent baseline" : days(agentDays, " paired"),
    "M9 2h6v6H9zM2 16h6v6H2zm14 0h6v6h-6zM12 8v4m-7 4v-4h14v4");
  const share = ratioBlock("subagents", "Subagent share",
    subagentShare == null ? "—" : number.format(Math.round(1000 * subagentShare) / 10) + "%",
    subagentShare == null ? "No activity measured" : "of agent activity",
    "M10 3a9 9 0 1 0 11 11H10zM14 2v8h8a9 9 0 0 0-8-8z");
  if (subagentShare != null) {
    const split = node("i", null, "ai-split");
    split.setAttribute("aria-hidden", "true");
    split.style.setProperty("--share", (100 * subagentShare) + "%");
    share.append(split);
  }
  for (const [block, value, flag] of [[tokens, tokensPerAgent, tokenFlag], [ratio, subagentsPerAgent, flagged], [share, subagentShare, flagged]]) {
    const amount = block.querySelector("strong");
    if (value == null) amount.setAttribute("aria-label", "Unavailable");
    else if (flag) amount.append(node("sup", "*"));
    if (stats.agents.stale || (block !== tokens && stats.subagents.stale)) amount.append(node("small", "Stale"));
    group.append(block);
  }
  help.append(node("p", "Each active session counts once per device per day. Tokens per agent divides local tokens by top-level agents on dates where the same device reported both and had at least one agent. It includes subagent work. " +
    (tokensPerAgent == null ? "No matched token and agent counts." : format(ratios.tokens) + " tokens across " + format(ratios.matchedAgents) + " agent counts.")),
    node("p", "The two subagent metrics use device dates with both counts. Subagents per agent divides subagents by top-level agents. Share divides subagents by both counts combined." +
      (agentDays ? " Matched counts include " + format(ratios.agents) + " agents and " + format(ratios.subagents) + " subagents." : "")));
  return group;
}

function statValue(stats) {
  const amount = node("strong", short(stats?.average));
  if (stats?.average != null && (stats.partial || stats.missing)) amount.append(node("sup", "*"));
  if (stats?.stale) amount.append(node("small", "Stale"));
  return amount;
}

const qualityText = stats => !stats ? "Unavailable" : [
  format(stats.average) + " per measured day",
  format(stats.available) + " of " + format(stats.available + stats.missing) + " days measured",
  stats.partial && stats.partial + " partial", stats.stale && "Stale",
].filter(Boolean).join(" · ");

function compareRow(key, stats, baseline, account, onDay) {
  const row = node("div", null, "ai-row");
  row.dataset.series = key;
  row.setAttribute("role", "row");
  const title = node("div", null, "ai-measure");
  title.setAttribute("role", "rowheader");
  const totalDays = stats.available + stats.missing;
  title.append(node("b", metricLabel(key, account)), node("span", stats.available + "/" + totalDays + (totalDays === 1 ? " day" : " days")));
  const value = statValue(stats);
  value.title = qualityText(stats);
  const comparison = statValue(baseline);
  comparison.title = qualityText(baseline);
  const bars = node("div", null, "ai-bars");
  bars.setAttribute("aria-hidden", "true");
  const max = Math.max(stats.average ?? 0, baseline?.average ?? 0);
  for (const average of [stats.average, baseline?.average]) {
    const bar = node("i");
    if (average != null) bar.style.width = (max ? 100 * average / max : 0) + "%";
    bars.append(bar);
  }
  let peak = node("span", "—", "ai-peak");
  if (stats.peak) {
    const date = utc(stats.peak.date);
    const label = `View history for ${dateLabel.format(date)}, highest observed ${labels[key].toLowerCase()}, ${format(stats.peak.value)}`;
    peak = button(label, null, "ai-peak");
    peak.title = label;
    const high = node("b", short(stats.peak.value));
    if (stats.peak.partial) high.append(node("sup", "*"));
    peak.append(high, node("span", dayLabel.format(date) + " ↗"));
    peak.onclick = () => onDay(stats.peak.date);
  }
  value.setAttribute("role", "cell");
  comparison.setAttribute("role", "cell");
  const high = node("div");
  high.setAttribute("role", "cell");
  high.append(peak);
  row.append(title, value, bars, comparison, high);
  return row;
}

function renderInsights(main, help, options, previousLength) {
  const { days, bounds, all, history, earliest, account, onDay } = options;
  const stats = Object.fromEntries(keys.map(key => [key, dailyStats(days, key, bounds)]));
  const heading = node("div", null, "ai-compare-heading");
  heading.append(node("h3", "Daily averages"));
  const choices = node("div", null, "panel-segments");
  choices.setAttribute("role", "group");
  choices.setAttribute("aria-label", "Recent activity window");
  const table = node("div", null, "ai-table");
  table.setAttribute("role", "table");
  table.setAttribute("aria-label", "Daily averages and highest measured days");
  const details = node("div");
  help.append(details);
  function show(length) {
    const reference = comparisonDates(bounds, earliest, all, length);
    const compared = all ? "Last " + length + "d" : "Earlier";
    const selected = all ? "All time" : "Selected";
    const columns = node("div", null, "ai-row ai-head");
    columns.setAttribute("role", "row");
    for (const text of ["Metric", selected, "", compared, "Daily high"]) {
      const cell = node("span", text);
      if (text) cell.setAttribute("role", "columnheader");
      else cell.setAttribute("aria-hidden", "true");
      columns.append(cell);
    }
    for (const control of choices.children) control.setAttribute("aria-pressed", String(Number(control.dataset.days) === length));
    table.replaceChildren(columns);
    const dates = range => dateLabel.formatRange(utc(range.start), utc(range.end));
    details.replaceChildren(node("p", selected + " · " + dates(bounds) + (reference ? "   /   " + compared + " · " + dates(reference) : "")));
    for (const key of keys) {
      const current = stats[key];
      const other = reference && dailyStats(history, key, reference);
      table.append(compareRow(key, current, other, account, onDay));
      const line = node("p");
      line.append(node("b", metricLabel(key, account) + "  "), format(current.total) + " total · " + qualityText(current) +
        (current.peak ? " · Daily high " + format(current.peak.value) + " on " + dateLabel.format(utc(current.peak.date)) : ""),
        node("br"), compared + " · " + qualityText(other));
      details.append(line);
    }
  }
  if (all) {
    for (const length of [7, 30, 90]) {
      const control = button("Compare last " + length + " completed days", length + "d");
      control.dataset.days = length;
      control.onclick = () => show(length);
      choices.append(control);
    }
    heading.append(choices);
  }
  show(previousLength || 7);
  main.append(renderRatios(stats, options, help), heading, table,
    node("p", "* Partial data · Averages per measured day", "ai-note"));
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

function dial() {
  const face = node("div", null, "ai-dial");
  const svg = svgNode("svg", { viewBox: "0 0 220 186", "aria-hidden": "true" });
  const polar = (fraction, radius) => {
    const angle = (140 + 260 * fraction) * Math.PI / 180;
    return [110 + radius * Math.cos(angle), 109 + radius * Math.sin(angle)];
  };
  const arc = radius => `M${polar(0, radius)} A${radius},${radius} 0 1 1 ${polar(1, radius)}`;
  const progress = svgNode("path", { d: arc(84), pathLength: 100, class: "ai-progress" });
  const marker = svgNode("circle", { r: 4, class: "ai-pointer" });
  const ticks = [];
  for (let i = 0; i < 100; i++) {
    const at = (i + .5) / 100;
    const tick = svgNode("path", { d: `M${polar(at, 92)} L${polar(at, 104)}` });
    ticks.push(tick);
    svg.append(tick);
  }
  svg.append(svgNode("path", { d: arc(84) }), progress, marker);
  const value = node("strong");
  const center = node("div", null, "ai-dial-center");
  const caption = node("span");
  center.append(value, caption);
  face.append(svg, center);
  function update(percent, historical) {
    caption.textContent = historical ? "at reading" : "remaining";
    value.replaceChildren(format(percent), node("small", "%"));
    value.classList.toggle("ai-fraction", format(percent).length > 3);
    ticks.forEach((tick, i) => tick.classList.toggle("ai-lit", i < Math.round(percent)));
    progress.setAttribute("stroke-dasharray", percent + " 100");
    const [x, y] = polar(percent / 100, 84);
    marker.setAttribute("cx", x);
    marker.setAttribute("cy", y);
  }
  return { face, update };
}

function renderAllowance(history, bounds, timeZone, prior) {
  const section = node("div", null, "ai-allowance");
  const heading = node("div", null, "ai-window-heading");
  heading.append(node("h3", "Account allowance"));
  section.append(heading);
  const series = allowanceSeries(history, bounds, timeZone);
  if (!series.size) {
    section.classList.add("ai-no-history");
    section.append(node("p", "No allowance observations for this period.", "ai-empty"));
    return section;
  }
  const stamp = new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const exact = new Intl.DateTimeFormat("en-US", { timeZone, dateStyle: "medium", timeStyle: "short" });
  const durations = [...series.keys()].sort((a, b) => a - b);
  const plot = node("div", null, "ai-window-plot");
  const gauge = dial();

  function show(duration, savedTime) {
    plot.dataset.duration = duration;
    const points = series.get(duration);
    const text = node("span");
    const reset = node("p", null, "ai-reset");
    const chart = node("div", null, "ai-history");
    const svg = svgNode("svg", { viewBox: "0 0 300 52", preserveAspectRatio: "none", "aria-hidden": "true" });
    const low = points.reduce((n, p) => Math.min(n, p.remainingPercent), 100);
    const high = points.reduce((n, p) => Math.max(n, p.remainingPercent), 0);
    // Equal spacing by observation matches the slider. Never connect a reset or gap.
    const x = i => points.length === 1 ? 150 : 6 + 288 * i / (points.length - 1);
    const y = p => high === low ? 26 : 45 - 38 * (p.remainingPercent - low) / (high - low);
    const path = points.map((p, i) => `${p.connected ? "L" : "M"}${x(i)} ${y(p)}${p.connected ? "" : "h.01"}`).join(" ");
    const marker = svgNode("path", { class: "ai-marker" });
    svg.append(svgNode("path", { d: path }), marker);
    chart.append(svg);
    const picker = node("input");
    picker.type = "range";
    picker.min = "0";
    picker.max = String(points.length - 1);
    const saved = points.findIndex(p => p.time === savedTime);
    picker.value = saved < 0 ? picker.max : String(saved);
    picker.setAttribute("aria-label", "Inspect allowance observation");
    const previous = button("Previous allowance reading", "←");
    const next = button("Next allowance reading", "→");
    const reading = node("div", null, "ai-reading");
    function update() {
      const i = Number(picker.value);
      const point = points[i];
      const now = Date.now();
      gauge.update(point.remainingPercent, now - point.time >= 35 * 60_000 || now >= point.reset || i !== points.length - 1);
      text.textContent = stamp.format(point.time);
      text.title = exact.format(point.time) + " · " + timeZone;
      reset.textContent = "Reset " + stamp.format(point.reset);
      reset.title = exact.format(point.reset) + " · " + timeZone;
      picker.dataset.time = point.time;
      picker.setAttribute("aria-valuetext", `${format(point.remainingPercent)}% left on ${text.title}. Reset ${reset.title}`);
      marker.setAttribute("d", `M${x(i)} ${y(point)}h.01`);
      previous.disabled = i === 0;
      next.disabled = i === points.length - 1;
    }
    previous.onclick = () => { picker.stepDown(); update(); };
    next.onclick = () => { picker.stepUp(); update(); };
    picker.oninput = update;
    if (points.length > 1) {
      chart.append(picker);
      reading.append(previous, text, next);
    } else reading.append(text);
    update();
    const readings = node("div", null, "ai-samples");
    readings.append(reset, chart, reading, node("p", `${format(points.length)} ${points.length === 1 ? "reading" : "readings"} · ${timeZone}`, "ai-note"));
    plot.replaceChildren(gauge.face, readings);
  }
  const duration = series.has(prior?.duration) ? prior.duration : durations[0];
  if (durations.length > 1) {
    const select = node("select");
    select.setAttribute("aria-label", "Allowance window");
    for (const duration of durations) select.add(new Option(windowLabel(duration), duration));
    select.value = String(duration);
    select.onchange = () => show(Number(select.value));
    const field = node("label", null, "field");
    field.append(select);
    heading.append(field);
  } else heading.append(node("span", windowLabel(durations[0])));
  section.append(plot);
  show(duration, prior?.duration === duration ? prior.time : undefined);
  return section;
}

function streaks(account) {
  const list = node("div", null, "ai-streaks");
  for (const [value, label, path] of [
    [account.streak, "Streak", "M12 2c1 7-6 7-4 12-3-1-3-4-3-4s-5 12 7 12c10 0 11-12 0-20Z M12 14c0 2-4 4-2 7m2-7s5 5 2 7"],
    [account.best, "Best", "M6 3h12v6a6 6 0 0 1-12 0ZM6 5H2v2a6 6 0 0 0 5 6m11-8h4v2a6 6 0 0 1-5 6m-5 2v6m-5 0h10"],
  ]) {
    if (value == null) continue;
    const item = node("span");
    const icon = svgNode("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" });
    icon.append(svgNode("path", { d: path }));
    item.append(icon, label, node("b", format(value) + (value === 1 ? " day" : " days")));
    list.append(item);
  }
  return list;
}

export function renderAI(container, options) {
  if (!container) return;
  const { usageHistory, bounds, timeZone, rolling, account, all, refresh } = options;
  const picker = container.querySelector(".ai-history input");
  const prior = refresh && {
    duration: Number(container.querySelector(".ai-window-plot")?.dataset.duration),
    time: picker && picker.value !== picker.max ? Number(picker.dataset.time) : undefined,
    length: Number(container.querySelector('.ai-compare-heading [aria-pressed="true"]')?.dataset.days),
  };
  const main = node("div", null, "ai-activity");
  const header = node("div", null, "dashboard-heading");
  header.innerHTML = `
    <h2 class="dashboard-title" id="ai-title">
      <svg viewBox="0 0 26 24" aria-hidden="true"><path d="M11 3c1 7 2 9 9 10-7 1-8 2-9 10-1-8-2-9-9-10 7-1 8-3 9-10ZM21 1v7m-3.5-3.5h7"/></svg>
      AI insights
    </h2>
    <button type="button" class="ai-info" aria-controls="ai-help" aria-expanded="false" aria-label="How to read AI insights">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.6"/></svg>
    </button>`;
  const info = header.querySelector("button");
  const help = node("div", null, "ai-help");
  help.id = "ai-help";
  help.hidden = !(refresh && container.querySelector("#ai-help:not([hidden])"));
  info.setAttribute("aria-expanded", String(!help.hidden));
  info.onclick = () => {
    help.hidden = !help.hidden;
    info.setAttribute("aria-expanded", String(!help.hidden));
  };
  if (account && all && (account.streak != null || account.best != null)) header.append(streaks(account));
  main.append(header, help);
  if (rolling) {
    main.append(node("p", "Choose a calendar range for daily peaks and averages.", "ai-empty"));
  } else {
    help.append(node("p", (account ? "Token averages use Codex reporting dates. " : "Token averages use local observations. ") +
      (all ? "Recent averages use completed calendar days through yesterday." : "Earlier averages include recorded days before the selection.") +
      " The upper bar represents the first average and the lower bar represents the second. Missing readings are excluded. Measured zeroes count."));
    if (account && all) {
      const facts = [account.lifetime != null && format(account.lifetime) + " lifetime tokens", account.peak != null && format(account.peak) + " peak daily tokens"];
      if (facts.some(Boolean)) help.append(node("p", "Codex account · " + facts.filter(Boolean).join(" · ")));
    }
    renderInsights(main, help, options, prior?.length);
  }
  help.append(node("p", "Allowance is account-wide, independent of filters for project and device. Each step is a recorded reading. Breaks indicate resets or reporting gaps."));
  container.replaceChildren(main, renderAllowance(usageHistory, bounds, timeZone, prior));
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
