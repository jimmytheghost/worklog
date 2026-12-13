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
const interval = (start, end) => dayLabel.formatRange(utc(start), utc(end));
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

export function usageTracks(days, bounds, group) {
  const source = { days: dailySource(days, bounds.start) };
  return Object.fromEntries(keys.map(key => [key, buildMetricSeries(source, key, { ...bounds, group })]));
}

function makeTrack(key, stats, account, onDay) {
  const row = node("div", null, "ai-track");
  row.dataset.series = key;
  const meter = node("div", null, "ai-meter");
  const title = node("h3", metricLabel(key, account));
  const amount = node("strong");
  const detail = node("span");
  meter.append(title, amount, detail);
  const wave = node("div", null, "ai-wave");
  wave.setAttribute("aria-hidden", "true");
  const records = node("div", null, "ai-records");
  if (stats.peak) {
    const average = node("span", short(stats.average) + " / day");
    average.title = format(stats.average) + " per measured day";
    const date = utc(stats.peak.date);
    const jump = button(`View history for ${dateLabel.format(date)}, highest observed ${labels[key].toLowerCase()}, ${format(stats.peak.value)}`, null, "ai-peak");
    jump.title = `Highest observed · ${format(stats.peak.value)} · ${dateLabel.format(date)}`;
    jump.append(node("span", "Daily high " + short(stats.peak.value)), node("span", dayLabel.format(date) + " ↗"));
    jump.onclick = () => onDay(stats.peak.date);
    records.append(average, jump);
  }
  row.append(meter, wave, records);

  function read(point) {
    const value = point ? point.value : stats.total;
    const partial = point ? point.partial : stats.partial || stats.missing;
    const stale = point ? point.stale : stats.stale;
    amount.textContent = short(value);
    amount.title = format(value);
    if (value != null && partial) amount.append(node("sup", "*"));
    if (stale) amount.append(node("small", "Stale"));
    detail.textContent = point ? interval(point.date, point.endDate) :
      `${stats.available} / ${stats.available + stats.missing} ${stats.available + stats.missing === 1 ? "day" : "days"}`;
    const reading = [title.textContent, format(value), value != null && partial && "Partial", stale && "Stale"].filter(Boolean).join(" · ");
    amount.setAttribute("aria-label", reading);
    return reading;
  }

  function paint(points) {
    const max = points.reduce((n, p) => Math.max(n, p.value ?? 0), 0);
    wave.classList.toggle("ai-dense", points.length > 120);
    wave.replaceChildren(...points.map(point => {
      const tick = node("i");
      if (point.value == null) tick.className = "ai-gap";
      else if (!point.value) tick.className = "ai-zero";
      else {
        const intensity = Math.sqrt(point.value / max);
        tick.style.setProperty("--height", (7 + 91 * intensity) + "%");
        tick.style.setProperty("--intensity", .42 + .58 * intensity);
        if (point.value === max) tick.className = "ai-high";
      }
      return tick;
    }));
  }
  return { row, wave, paint, read };
}

function renderTracks(section, header, help, { days, bounds, account, onDay, refresh }) {
  const daily = usageTracks(days, bounds, "day");
  const length = daily.agents.length;
  const group = node("div", null, "panel-segments ai-interval");
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", "AI usage interval");
  const tracks = node("div", null, "ai-tracks");
  const rows = keys.map(key => {
    const stats = summary(daily[key], key);
    const track = makeTrack(key, stats, account, onDay);
    tracks.append(track.row);
    const exact = [format(stats.total), stats.peak && format(stats.average) + " per measured day",
      stats.peak && "daily high " + format(stats.peak.value) + " on " + dateLabel.format(utc(stats.peak.date)),
      stats.available + " of " + length + " days measured", stats.partial > 0 && stats.partial + " partial", stats.stale && "Stale"];
    const description = node("p", null);
    description.append(node("b", metricLabel(key, account) + "  "), exact.filter(Boolean).join(" · "));
    help.append(description);
    return track;
  });
  const scale = node("div", null, "ai-axis");
  const axis = node("div");
  scale.append(axis);
  const slider = rows[0].wave;
  slider.removeAttribute("aria-hidden");
  slider.setAttribute("role", "slider");
  slider.setAttribute("aria-label", "Inspect all three AI usage metrics");
  slider.setAttribute("aria-valuemin", "0");
  slider.setAttribute("aria-describedby", "ai-help");
  slider.tabIndex = 0;
  let data, points, index, pinned = false;
  function display(i) {
    const inspecting = i != null;
    index = inspecting ? Math.max(0, Math.min(points.length - 1, i)) : points.length - 1;
    const point = points[index];
    const readings = rows.map((row, j) => {
      row.wave.querySelector(".ai-selected")?.classList.remove("ai-selected");
      if (inspecting) row.wave.children[index].classList.add("ai-selected");
      return row.read(inspecting ? data[keys[j]][index] : null);
    });
    slider.setAttribute("aria-valuenow", index);
    slider.setAttribute("aria-valuetext", [inspecting ? interval(point.date, point.endDate) : "Range totals", ...readings].join(", "));
    if (pinned) slider.dataset.selected = point.date;
    else delete slider.dataset.selected;
  }
  function change(key) {
    pinned = false;
    for (const option of group.children) option.setAttribute("aria-pressed", String(option.dataset.group === key));
    data = key === "day" ? daily : usageTracks(days, bounds, key);
    points = data.agents;
    rows.forEach((row, j) => row.paint(data[keys[j]]));
    slider.setAttribute("aria-valuemax", points.length - 1);
    const count = points.length < 6 ? points.length : points.length < 10 ? 3 : 5;
    axis.replaceChildren(...Array.from({ length: count }, (_, n) => {
      const i = Math.round(n * (points.length - 1) / Math.max(count - 1, 1));
      const tick = node("span", dayLabel.format(utc(points[i].date)));
      tick.style.left = (100 * (i + .5) / points.length) + "%";
      return tick;
    }));
    display(null);
  }
  for (const [key, label] of [["day", "Daily"], ["week", "Weekly"], ["month", "Monthly"]]) {
    const option = button(label + " AI usage", label);
    option.dataset.group = key;
    option.onclick = () => change(key);
    group.append(option);
  }
  const defaultGroup = length > 700 ? "month" : length > 80 ? "week" : "day";
  change(refresh?.group ?? defaultGroup);
  if (refresh?.date) {
    const i = points.findIndex(p => p.date === refresh.date);
    if (i >= 0) { pinned = true; display(i); }
  }
  for (const { wave } of rows) {
    const locate = event => {
      const rect = wave.getBoundingClientRect();
      return Math.min(points.length - 1, Math.max(0, Math.floor((event.clientX - rect.left) * points.length / rect.width)));
    };
    wave.onmousedown = event => event.preventDefault();
    wave.onpointermove = event => {
      if (pinned || event.pointerType === "touch") return;
      const i = locate(event);
      if (i !== index || !slider.querySelector(".ai-selected")) display(i);
    };
    wave.onpointerleave = () => { if (!pinned) display(null); };
    wave.onclick = event => {
      const i = locate(event);
      pinned = !pinned || index !== i;
      slider.focus({ preventScroll: true });
      display(pinned ? i : null);
    };
  }
  slider.onblur = () => { pinned = false; display(null); };
  slider.onkeydown = event => {
    if (event.key === "Escape") { pinned = false; display(null); return; }
    const target = { ArrowRight: index + 1, ArrowUp: index + 1, ArrowLeft: index - 1, ArrowDown: index - 1, Home: 0, End: points.length - 1 }[event.key];
    if (target == null) return;
    event.preventDefault();
    pinned = true;
    display(target);
  };
  if (length > 1) header.append(group);
  section.append(tracks, scale, node("p", "* Partial totals · Agents and subagents count once per active day", "ai-note"));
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
    group: container.querySelector('.ai-interval [aria-pressed="true"]')?.dataset.group,
    date: container.querySelector(".ai-wave[data-selected]")?.dataset.selected,
  };
  const main = node("div", null, "ai-activity");
  const header = node("div", null, "dashboard-heading");
  header.innerHTML = `
    <h2 class="dashboard-title" id="ai-title">
      <svg viewBox="0 0 26 24" aria-hidden="true"><path d="M11 3c1 7 2 9 9 10-7 1-8 2-9 10-1-8-2-9-9-10 7-1 8-3 9-10ZM21 1v7m-3.5-3.5h7"/></svg>
      AI usage
    </h2>
    <button type="button" class="ai-info" aria-controls="ai-help" aria-expanded="false" aria-label="How to read AI usage">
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
    help.append(node("p", dateLabel.formatRange(utc(bounds.start), utc(bounds.end)) + " · " +
      (account ? "Tokens use Codex reporting dates. " : "Tokens use local observations. ") +
      "Each waveform uses a square-root scale relative to its own peak. Day peaks and averages use measured days in the full range. Hollow marks show missing data. Hover or tap to compare the same dates. Tap again or press Escape to return to totals."));
    if (account && all) {
      const facts = [account.lifetime != null && format(account.lifetime) + " lifetime tokens", account.peak != null && format(account.peak) + " peak daily tokens"];
      if (facts.some(Boolean)) help.append(node("p", "Codex account · " + facts.filter(Boolean).join(" · ")));
    }
    renderTracks(main, header, help, { ...options, refresh: prior });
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
