import { svgNode } from "./metric-explorer.js?v=13";
import { isSunoRefill, sunoCycles } from "./suno-cycles.js?v=1";
import { renderSunoRemaining, sunoRemaining, sunoResetLabel as resetLabel } from "./suno-remaining.js?v=2";
import { usageRemaining, windowLabel } from "./usage-remaining.js?v=1";

const freshnessMs = 35 * 60_000;
const labels = { tokens: "Tokens", agents: "Agents", subagents: "Subagents" };
const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const format = value => value == null ? "Unavailable" : number.format(value);
const node = (tag, text, className) => {
  const item = document.createElement(tag);
  if (className) item.className = className;
  if (text != null) item.textContent = text;
  return item;
};

function button(label, text, className) {
  const control = node("button", text, className);
  control.type = "button";
  control.setAttribute("aria-label", label);
  return control;
}

// Validate each historical observation at its own timestamp. A reset that has
// since passed does not invalidate what was observed at the time.
function samplesInRange(history, bounds, timeZone, includeEarlier = false) {
  const calendar = new Intl.DateTimeFormat("sv-SE", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const samples = new Map();
  const bounded = bounds.startAt && bounds.endAt;
  const start = bounded && Date.parse(bounds.startAt);
  const end = bounded && Date.parse(bounds.endAt);
  for (const sample of Array.isArray(history) ? history : []) {
    if (typeof sample?.observedAt !== "string") continue;
    const time = Date.parse(sample.observedAt);
    if (!Number.isFinite(time)) continue;
    const date = bounded ? time : calendar.format(time);
    if (bounded ? date >= end : date > bounds.end) continue;
    const earlier = date < (bounded ? start : bounds.start);
    if (!earlier || includeEarlier) samples.set(time, [time, sample, earlier]);
  }
  return [...samples.values()].sort(([a], [b]) => a - b);
}

export function allowanceSeries(history, bounds, timeZone) {
  const series = new Map();
  const previousByDuration = new Map();
  let lastTime;
  // Use earlier observations to validate the first visible marker. Never
  // include them in the selected range's line, scale, counts or cycle rows.
  for (const [time, sample, earlier] of samplesInRange(history, bounds, timeZone, true)) {
    const windows = usageRemaining(sample, time);
    for (const { durationMinutes, remainingPercent, resetsAt, bankedResetUsed } of windows) {
      if (windows.filter(w => w.durationMinutes === durationMinutes).length > 1) continue;
      const previous = previousByDuration.get(durationMinutes);
      const reset = Date.parse(resetsAt);
      const rise = previous != null && remainingPercent > previous.remainingPercent;
      const scheduled = rise && time >= previous.reset;
      const boost = rise && !scheduled && bankedResetUsed === true;
      previousByDuration.set(durationMinutes, { time, reset, remainingPercent });
      if (earlier) continue;
      const rows = series.get(durationMinutes) ?? [];
      const connected = rows.length > 0 && !rise && previous.time === lastTime && previous.reset === reset
        && time - previous.time < freshnessMs;
      rows.push({ time, reset, remainingPercent, connected, boost, scheduled });
      series.set(durationMinutes, rows);
    }
    lastTime = time;
  }
  return series;
}

// A legacy feed may have only the latest reading. Give it priority over
// any history entry at the same instant, and never join different cycles.
export function sunoSeries(history, credits, bounds, timeZone, now = Date.now()) {
  const latest = sunoRemaining(credits, now);
  if (!latest) return [];
  const end = Date.parse(latest.observedAt);
  const calendar = new Intl.DateTimeFormat("sv-SE", { timeZone });
  const reports = Array.isArray(history) ? [...history, credits] : [credits];
  const points = [];
  let previous;
  for (const [time, report] of samplesInRange(reports, bounds, timeZone)) {
    if (time > end) break;
    const reading = sunoRemaining(report, time);
    if (!reading?.allowance) {
      previous = undefined;
      continue;
    }
    const { remaining, allowance, resetsAt, estimatedResetDate } = reading;
    const connected = previous != null && time - previous.time < freshnessMs
      && previous.reading.allowance === allowance && previous.reading.remaining >= remaining
      && previous.reading.resetsAt === resetsAt && previous.reading.estimatedResetDate === estimatedResetDate;
    const boost = isSunoRefill(previous?.reading, reading, calendar);
    previous = { time, reading, connected, boost, latest: time === end, remainingPercent: remaining * 100 / allowance };
    points.push(previous);
  }
  return points;
}

export function sunoLabels(point, timeZone, now = Date.now()) {
  const { resetsAt, estimatedResetDate } = point.reading;
  const expired = resetsAt != null && Date.parse(resetsAt) <= now;
  const stale = now - point.time >= freshnessMs;
  const caption = !point.latest || expired ? "at reading" : stale ? "stale reading" : "remaining";
  const label = resetLabel({ resetsAt, estimatedResetDate, expired }, timeZone, now);
  const reset = point.latest ? label : label?.split(" · ")[0];
  return { caption, reset: reset ?? "Reset time unavailable" };
}

export function allowanceLabels(point, latest, timeZone, now = Date.now()) {
  const reset = now >= point.reset;
  const current = latest && !reset && now >= point.time && now - point.time < freshnessMs;
  const label = resetLabel({ resetsAt: point.reset, expired: reset }, timeZone, now);
  return { caption: current ? "remaining" : "at reading", reset: current ? label : label.split(" · ")[0] };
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
  function update(percent) {
    value.replaceChildren(format(percent), node("small", "%"));
    ticks.forEach((tick, i) => tick.classList.toggle("ai-lit", i < Math.round(percent)));
    progress.setAttribute("stroke-dasharray", percent + " 100");
    const [x, y] = polar(percent / 100, 84);
    marker.setAttribute("cx", x);
    marker.setAttribute("cy", y);
  }
  return { face, update, caption };
}

// Use three whole percentage ticks even when a window stays flat.
export function allowanceScale(points) {
  const low = Math.floor(points.reduce((n, p) => Math.min(n, p.remainingPercent), 100));
  const high = Math.ceil(points.reduce((n, p) => Math.max(n, p.remainingPercent), 0));
  const step = Math.max(1, Math.ceil((high - low) / 2));
  const mid = Math.max(step, Math.min(100 - step, Math.round((high + low) / 2)));
  return [mid - step, mid, mid + step];
}

function historyChart(points, timeZone, priorTime) {
  const chart = node("div", null, "ai-history");
  const svg = svgNode("svg", { viewBox: "0 0 800 120", preserveAspectRatio: "none", "aria-hidden": "true" });
  const ticks = allowanceScale(points);
  const y = value => (ticks[2] - value) / (ticks[2] - ticks[0]);
  for (const tick of ticks) {
    const guide = node("div", null, "ai-guide");
    guide.append(node("span", tick + "%"));
    guide.style.top = y(tick) * 100 + "%";
    chart.append(guide);
  }

  // Space by reading to match the slider. Start a new area at every gap or reset.
  const x = i => points.length === 1 ? .5 : i / (points.length - 1);
  let line = "", fill = "", dots = "", start = 0;
  points.forEach((point, i) => {
    const at = `${x(i) * 800} ${y(point.remainingPercent) * 120}`;
    if (!point.connected) start = i;
    line += (point.connected ? "L" : "M") + at;
    fill += (point.connected ? "L" : "M") + at;
    dots += "M" + at + "h.01";
    if (!points[i + 1]?.connected) fill += `V120H${x(start) * 800}Z`;
  });
  const fade = svgNode("linearGradient", { id: "ai-fade", x2: 0, y2: 1 });
  fade.append(svgNode("stop", { offset: 0, "stop-color": "currentColor", "stop-opacity": .19 }),
    svgNode("stop", { offset: 1, "stop-color": "currentColor", "stop-opacity": .015 }));
  svg.append(fade, svgNode("path", { d: fill, stroke: "none", fill: "url(#ai-fade)" }),
    svgNode("path", { d: line }), svgNode("path", { d: dots, class: "ai-dots" }));
  const cursor = node("span", null, "ai-cursor");
  chart.append(svg, cursor);
  // Anchor the burst to the first higher reading. Keep both paths broken
  // so the marker never invents samples or an exact refill time.
  const boosts = new Map();
  points.forEach((point, i) => {
    if (point.scheduled) {
      const marker = node("span", "↻", "ai-scheduled");
      marker.setAttribute("aria-hidden", "true");
      marker.style.left = x(i) * 100 + "%";
      marker.style.top = y(point.remainingPercent) * 100 + "%";
      chart.append(marker);
    }
    if (!point.boost) return;
    const beam = node("span", null, "ai-boost");
    beam.setAttribute("aria-hidden", "true");
    const top = y(point.remainingPercent);
    beam.style.left = x(i) * 100 + "%";
    beam.style.top = top * 100 + "%";
    if (i > 0) beam.style.height = (y(points[i - 1].remainingPercent) - top) * 100 + "%";
    beam.append(node("span", null, "ai-bolt"));
    boosts.set(i, beam);
    chart.append(beam);
  });

  const labels = node("div", null, "ai-times");
  const clock = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" });
  const day = new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric" });
  const dateAxis = points.at(-1).time - points[0].time >= 86400000;
  const count = points.length < 10 ? Math.min(points.length, 3) : 5;
  for (let t = 0; t < count; t++) {
    const index = count === 1 ? 0 : Math.round(t * (points.length - 1) / (count - 1));
    const time = points[index].time;
    const end = t === 0 || t === count - 1;
    const label = node("span", dateAxis ? day.format(time) : clock.format(time));
    if (end && !dateAxis && day.format(points[0].time) !== day.format(points.at(-1).time)) {
      label.prepend(day.format(time) + " ");
    }
    label.style.left = x(index) * 100 + "%";
    labels.append(label);
  }
  chart.append(labels);
  let selected;
  function highlight(index) {
    const boost = boosts.get(index);
    if (selected !== boost) {
      selected?.classList.remove("is-charging");
      if (points[index].time !== priorTime) boost?.classList.add("is-charging");
      selected = boost;
    }
    priorTime = undefined;
    cursor.style.left = x(index) * 100 + "%";
    cursor.style.setProperty("--height", y(points[index].remainingPercent) * 100 + "%");
  }
  return { chart, highlight };
}

// The public chart covers the monthly allocation only. Private overage and
// extra credits never enter the displayed usage, even if a cycle is exhausted.
export function sunoCycleRows(points, timeZone) {
  const day = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "short", day: "numeric" });
  return sunoCycles(points.map(point => point.reading), timeZone).map(cycle => ({
    dates: day.formatRange(Date.parse(cycle.firstObservedAt), Date.parse(cycle.lastObservedAt)),
    readings: cycle.readings,
    used: cycle.allowance - cycle.remaining,
    allowance: cycle.allowance,
    remaining: cycle.remaining,
  }));
}

// Group only observed windows. A corrected deadline or missing sample alone
// does not imply a refill, and percentages from different checks never add up.
export function allowanceCycleRows(points, timeZone) {
  const day = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "short", day: "numeric" });
  const rows = [];
  let row, previous;
  for (const point of points) {
    if (!previous || point.boost || point.time >= previous.reset) {
      row = { first: point.time, readings: 0, event: allowanceEvent(point) };
      rows.push(row);
    }
    row.readings++;
    row.last = point.time;
    row.remaining = point.remainingPercent;
    previous = point;
  }
  return rows.reverse().map(row => ({
    dates: day.formatRange(row.first, row.last), readings: row.readings, event: row.event,
    used: 100 - row.remaining, remaining: row.remaining, allowance: 100,
  }));
}

function allowanceEvent(point) {
  if (point.boost) return "Power-up";
  if (point.scheduled) return "Scheduled reset";
  return "";
}

function cycleHistory(points, timeZone, duration, open) {
  const suno = duration === "monthly";
  const rows = suno ? sunoCycleRows(points, timeZone) : allowanceCycleRows(points, timeZone);
  const title = suno ? "Monthly usage" : windowLabel(duration) + " usage";
  const details = node("details", null, "ai-cycles");
  details.open = Boolean(open);
  const summary = node("summary", title);
  summary.setAttribute("aria-label", title + (suno ? " for Suno" : " for OpenAI"));
  const unit = rows.length === 1 ? "cycle" : "cycles";
  summary.append(node("span", format(rows.length) + (suno ? " " : " observed ") + unit));
  const table = node("table");
  table.setAttribute("aria-label", suno ? "Suno monthly song credits" : "OpenAI allowance percentages");
  const heading = node("tr");
  for (const title of ["Observed", "Used", "Left"]) heading.append(node("th", title));
  const body = node("tbody");
  for (const row of rows) {
    const line = node("tr");
    const dates = node("th", row.dates);
    dates.scope = "row";
    if (row.event) dates.append(node("small", row.event));
    dates.append(node("small", format(row.readings) + (row.readings === 1 ? " reading" : " readings")));
    const usage = node("td", suno ? format(row.used) + " of " + format(row.allowance) : format(row.used) + "%");
    const bar = node("span", null, "ai-cycle-bar");
    bar.style.setProperty("--used", row.used * 100 / row.allowance + "%");
    usage.append(bar);
    line.append(dates, usage, node("td", format(row.remaining) + (suno ? "" : "%")));
    body.append(line);
  }
  const head = node("thead");
  head.append(heading);
  table.append(head, body);
  const note = "Dates cover shared readings in this range. Amounts reflect the last check in each cycle. Later usage may be missing.";
  details.append(summary, table, node("p", suno ? note : note + " Older readings may lack banked reset history."));
  return details;
}

function renderAllowance(panel, heading, suno, options, prior) {
  const { usageHistory, sunoHistory, sunoCredits, bounds, timeZone } = options;
  const series = suno ? new Map() : allowanceSeries(usageHistory, bounds, timeZone);
  let updateSummary;
  if (suno) {
    const points = sunoSeries(sunoHistory, sunoCredits, bounds, timeZone);
    if (points.length) series.set("monthly", points);
    const latest = sunoRemaining(sunoCredits);
    if (latest && !latest.allowance && samplesInRange([sunoCredits], bounds, timeZone).length) {
      // A balance may include purchased credits. It has no percentage scale.
      const summary = node("div", null, "ai-empty ai-summary");
      panel.append(summary);
      updateSummary = () => renderSunoRemaining(summary, sunoCredits, timeZone);
      updateSummary();
      if (!points.length) return updateSummary;
    }
  }
  if (!series.size) {
    const scope = suno ? "Suno credit" : "OpenAI allowance";
    panel.append(node("p", "No " + scope + " readings for this period.", "ai-empty"));
    return;
  }
  const stamp = new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const exact = new Intl.DateTimeFormat("en-US", { timeZone, dateStyle: "medium", timeStyle: "short" });
  const durations = [...series.keys()].sort((a, b) => a - b);
  const plot = node("div", null, "ai-window-plot");
  const gauge = dial();
  let age, cycles;

  function show(duration, savedTime) {
    plot.dataset.duration = duration;
    const points = series.get(duration);
    const text = node("span");
    const reset = node("p", null, "ai-reset");
    const count = node("strong", null, "ai-credits");
    const { chart, highlight } = historyChart(points, timeZone, prior?.selectedTime);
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
    const latest = button("Jump to latest allowance reading", "Latest", "ai-latest");
    // Refresh only these labels on the dashboard clock, preserving the slider and its focus.
    age = () => {
      const i = Number(picker.value);
      const point = points[i];
      const labels = suno ? sunoLabels(point, timeZone) : allowanceLabels(point, i === points.length - 1, timeZone);
      gauge.caption.textContent = labels.caption;
      const [date, countdown] = labels.reset.split(" · ");
      reset.replaceChildren(node("span", date));
      if (countdown) reset.append(" ", node("span", countdown));
      const value = suno ? count.textContent : format(point.remainingPercent) + "%";
      const event = suno ? (point.boost ? "Refill observed" : "") : allowanceEvent(point);
      picker.setAttribute("aria-valuetext", `${event ? event + ". " : ""}${value} left on ${text.title}. ${labels.reset}`);
    };
    function update() {
      const i = Number(picker.value);
      const point = points[i];
      gauge.update(point.remainingPercent);
      text.textContent = stamp.format(point.time);
      text.title = exact.format(point.time) + " · " + timeZone;
      if (suno) {
        const { remaining, allowance, resetsAt, estimatedResetDate } = point.reading;
        count.textContent = format(remaining) + " of " + format(allowance) + " credits";
        reset.title = resetsAt ? exact.format(new Date(resetsAt)) + " · " + timeZone : estimatedResetDate ?? "";
      } else {
        count.textContent = format(100 - point.remainingPercent) + "% of limit used";
        reset.title = exact.format(point.reset) + " · " + timeZone;
      }
      picker.dataset.time = point.time;
      age();
      highlight(i);
      latest.disabled = i === points.length - 1;
      previous.disabled = i === 0;
      next.disabled = i === points.length - 1;
    }
    previous.onclick = () => { picker.stepDown(); update(); };
    next.onclick = () => { picker.stepUp(); update(); };
    picker.oninput = update;
    latest.onclick = () => { picker.value = picker.max; update(); };
    if (points.length > 1) {
      chart.append(picker);
      reading.append(previous, text, next, latest);
    } else reading.append(text);
    update();
    const balance = node("div", null, "ai-balance");
    balance.append(gauge.face, count, reset);
    const readings = node("div", null, "ai-samples");
    const head = node("div", null, "ai-chart-heading");
    head.append(node("h3", suno ? "Credit history" : "Allowance history"), reading);
    const note = node("p", `${format(points.length)} ${points.length === 1 ? "reading" : "readings"} · ${timeZone}`, "ai-note");
    if (points.some(point => point.boost)) {
      const key = node("span", null, "ai-boost-key");
      key.title = suno ? "First higher reading after a reset. Breaks show gaps or resets."
        : "A banked reset was used and the allowance rose before the scheduled reset.";
      key.append(node("span", null, "ai-bolt"), suno ? "Refill" : "Power-up");
      note.append(key);
    }
    if (points.some(point => point.scheduled)) {
      const key = node("span", null, "ai-scheduled-key");
      key.title = "The allowance rose after the previous reset deadline.";
      const icon = node("span", "↻");
      icon.setAttribute("aria-hidden", "true");
      key.append(icon, "Scheduled reset");
      note.append(key);
    }
    if (!note.childElementCount && points.some((point, i) => i && !point.connected)) {
      note.append(node("span", suno ? "Breaks show gaps or resets" : "Breaks show gaps or allowance changes"));
    }
    readings.append(head, chart, note);
    plot.replaceChildren(balance, readings);
    const nextCycles = cycleHistory(points, timeZone, duration, cycles?.open ?? prior?.cyclesOpen);
    if (cycles) cycles.replaceWith(nextCycles);
    else panel.append(nextCycles);
    cycles = nextCycles;
  }
  const duration = series.has(prior?.duration) ? prior.duration : durations[0];
  if (suno) heading.append("Monthly song credits");
  else if (durations.length > 1) {
    const select = node("select");
    select.setAttribute("aria-label", "Allowance window");
    for (const duration of durations) select.add(new Option(windowLabel(duration), duration));
    select.value = String(duration);
    select.onchange = () => show(Number(select.value));
    const field = node("label", null, "field");
    field.append(select);
    heading.append(node("span", "Allowance"), field);
  } else heading.append(node("span", windowLabel(durations[0]) + " account allowance"));
  panel.append(plot);
  show(duration, prior?.duration === duration ? prior.time : undefined);
  return () => { updateSummary?.(); age(); };
}

export function renderAI(container, options) {
  if (!container) return;
  const picker = container.querySelector(".ai-history input");
  const duration = container.querySelector(".ai-window-plot")?.dataset.duration;
  const prior = {
    duration: options.refresh ? (duration === "monthly" ? duration : Number(duration)) : undefined,
    cyclesOpen: container.querySelector(".ai-cycles")?.open,
    selectedTime: Number(picker?.dataset.time),
    time: picker && picker.value !== picker.max ? Number(picker.dataset.time) : undefined,
  };
  const section = node("div", null, "ai-allowance");
  const heading = node("div", null, "dashboard-heading ai-window-heading");
  heading.innerHTML = `
    <h2 class="dashboard-title" id="ai-title">
      <svg viewBox="0 0 26 24" aria-hidden="true"><path d="M11 3c1 7 2 9 9 10-7 1-8 2-9 10-1-8-2-9-9-10 7-1 8-3 9-10ZM21 1v7m-3.5-3.5h7"/></svg>
      AI usage
    </h2>`;
  section.append(heading);
  const tabs = node("div", null, "panel-segments ai-tabs");
  tabs.setAttribute("role", "tablist");
  tabs.setAttribute("aria-label", "AI provider");
  const scope = node("div", null, "ai-scope");
  heading.append(tabs, scope, node("span", options.periodLabel, "ai-range"));
  const providers = ["OpenAI", "Suno"].map(name => {
    const tab = button(name, name);
    const panel = node("div");
    tab.id = "ai-tab-" + name.toLowerCase();
    panel.id = "ai-panel-" + name.toLowerCase();
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-controls", panel.id);
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("aria-labelledby", tab.id);
    panel.tabIndex = 0;
    tabs.append(tab);
    section.append(panel);
    return { name, tab, panel };
  });
  let age;
  function select(provider, saved) {
    container.dataset.provider = provider.name;
    for (const { name, tab, panel } of providers) {
      const active = provider.name === name;
      tab.tabIndex = active ? 0 : -1;
      tab.setAttribute("aria-selected", String(active));
      panel.hidden = !active;
      panel.replaceChildren();
    }
    scope.replaceChildren();
    age = renderAllowance(provider.panel, scope, provider.name === "Suno", options, saved);
  }
  for (const provider of providers) {
    provider.tab.onclick = () => {
      if (container.dataset.provider !== provider.name) select(provider, { cyclesOpen: section.querySelector(".ai-cycles")?.open });
    };
    provider.tab.onkeydown = event => {
      const { key } = event;
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(key)) return;
      event.preventDefault();
      const target = key === "Home" ? providers[0] : key === "End" ? providers.at(-1)
        : providers.find(item => item !== provider);
      target.tab.click();
      target.tab.focus();
    };
  }
  select(providers.find(item => item.name === container.dataset.provider) ?? providers[0], prior);
  container.replaceChildren(section);
  return () => age?.();
}

export function projectStats({ aiDays = [], aiPartialMetrics = [], aiStaleMetrics = [] }) {
  if (!aiDays.length) return null;
  const totals = { partialMetrics: [], staleMetrics: [] };
  for (const key of Object.keys(labels)) {
    const known = aiDays.map(row => key === "tokens" && row.tokensKnowledge === "unknown" ? null : row[key])
      .filter(value => Number.isSafeInteger(value) && value >= 0);
    totals[key] = known.length ? known.reduce((a, b) => a + b, 0) : null;
    if (known.length && (aiPartialMetrics.includes(key) || known.length < aiDays.length ||
        aiDays.some(row => row.partialMetrics?.includes(key) || (key === "tokens" && row.tokensKnowledge === "partial")))) {
      totals.partialMetrics.push(key);
    }
    if (aiStaleMetrics.includes(key) || aiDays.some(row => row.stale || row.staleMetrics?.includes(key))) {
      totals.staleMetrics.push(key);
    }
  }
  return totals;
}

export function addProjectAI(summary, project) {
  const stats = projectStats(project);
  const line = node("span", null, "project-ai");
  if (!stats) line.textContent = "AI activity unavailable";
  else {
    for (const [key, label] of Object.entries(labels)) {
      const value = node("span", `${label} ${format(stats[key])}`);
      if (stats.partialMetrics.includes(key)) value.append(node("span", " (partial)", "ai-flags"));
      if (stats.staleMetrics.includes(key)) value.append(node("span", " Stale", "ai-flags"));
      line.append(value);
    }
  }
  summary.append(line);
}
