import { compareMetric } from "./comparison.js?v=1";
import { curvePath, svgNode } from "./metric-explorer.js?v=13";
import { metricDefinitions } from "./metric-series.js?v=6";
import { buildOverviewSeries, metricKeys, overviewInterval, overviewSelection, peak } from "./overview-series.js?v=3";

const keys = ["overall", ...metricKeys];
const full = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const short = n => n == null ? "—" : (n >= 10000 ? compact : full).format(n);
const dateTick = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const monthTick = new Intl.DateTimeFormat("en-US", { month: "short", year: "2-digit", timeZone: "UTC" });

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.textContent = text;
  return node;
}

function scale(max) {
  const target = Math.max(1, max / 4);
  const unit = 10 ** Math.floor(Math.log10(target));
  const step = [1, 2, 2.5, 3, 4, 5, 6, 8, 10].find(n => n * unit >= target && Number.isInteger(n * unit));
  return step * unit * 4;
}

function drawBars(svg, coords, left, right, bottom, key) {
  const width = Math.min(40, (right - left) / coords.length * .58);
  const layer = svgNode("g", { class: "overview-main overview-columns" });
  for (const { x, y, partial } of coords) {
    if (y === null) continue;
    layer.append(svgNode("rect", { x: x - width / 2, y, width, height: bottom - y, fill: `url(#overview-fill-${key})`, rx: Math.min(5, width / 3) }));
    if (width >= 7) {
      layer.append(svgNode("circle", { cx: x, cy: y, r: 3.5, class: partial ? "overview-dot partial" : "overview-dot" }));
    } else {
      layer.append(svgNode("line", { x1: x - width / 2, x2: x + width / 2, y1: y, y2: y }));
    }
  }
  svg.append(layer);
}

// Each run starts and ends on an observation. Never bridge an unknown interval.
function trace(svg, coords, key, bottom, primary) {
  const layer = svgNode("g", { "data-series": key, class: primary ? "overview-main" : "overview-secondary" });
  const run = [];
  function finish() {
    if (!run.length) return;
    const d = curvePath(run);
    if (primary) {
      layer.append(svgNode("path", { d: d + ` L${run.at(-1).x},${bottom} H${run[0].x} Z`, fill: `url(#overview-fill-${key})` }),
        svgNode("path", { d, class: "overview-glow" }));
    }
    layer.append(svgNode("path", { d, class: "overview-stroke" }));
    for (const point of run) {
      if (run.length > 1 && (!primary || (coords.length > 65 && point !== run.at(-1)))) continue;
      const last = point === coords.at(-1);
      const pos = { cx: point.x, cy: point.y };
      if (last && primary) layer.append(svgNode("circle", { ...pos, r: 11, class: "overview-halo" }));
      layer.append(svgNode("circle", { ...pos, r: last && primary ? 4.8 : coords.length > 24 ? 2.6 : 3.7,
        class: point.partial ? "overview-dot partial" : "overview-dot" }));
    }
    run.length = 0;
  }
  for (const point of coords) {
    if (point.y === null) finish();
    else run.push(point);
  }
  finish();
  svg.append(layer);
}

export function createOverview(root) {
  root.innerHTML = `
    <div class="overview-metrics" role="group" aria-label="Activity totals and chart lines">
      <div class="overview-active"><span>Active Git days</span><strong id="active-days"></strong></div>
    </div>
    <div id="overview-panel">
      <div class="overview-tools">
        <div class="overview-selection" role="group" aria-label="Select chart lines">
          <button type="button" aria-label="Select all lines" data-lines="all">All</button>
          <span aria-hidden="true">/</span>
          <button type="button" aria-label="Deselect all lines" data-lines="none">None</button>
        </div>
        <button type="button" id="overview-overall" data-series="overall" aria-controls="overview-panel" class="overview-label">Overall index</button>
        <span id="overview-unit"></span>
        <button type="button" class="overview-info" aria-label="How to read the chart" aria-expanded="false" aria-controls="overview-help">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.6"/></svg>
        </button>
        <span id="overview-quality">* Partial totals</span>
        <label class="field overview-group">
          <select aria-label="Overview interval"><option value="day">Daily</option><option value="week">Weekly</option><option value="month">Monthly</option></select>
        </label>
        <button type="button" class="overview-bars" aria-pressed="false" aria-label="Bar chart" title="Bar chart" hidden>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19v-6m5 6V6m6 13V9m5 10V3" stroke-width="3"/></svg>
        </button>
        <button type="button" class="overview-explore" aria-controls="metric-explorer" aria-expanded="false">Explore <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19 19 5M6 5h13v13"/></svg></button>
      </div>
      <p id="overview-help" hidden>Active Git days count dates with a commit or push. Toggle metrics above to compare lines. When comparing lines, 100 represents each metric’s own peak in the selected range. The overall index averages all available metrics, including hidden ones. A measured zero counts as zero. Missing values leave gaps and drop out of the average. Hollow dots mark partial values. A dash means unavailable. Pushes include branch creation and deletion. Leave one metric on for counts. Open Explore to choose a metric, view a table or export CSV.</p>
      <div class="overview-plot">
        <svg class="overview-svg" tabindex="0" role="group" aria-describedby="overview-instructions"></svg>
        <p class="overview-empty" role="status" hidden></p>
        <div class="overview-tip" hidden></div>
      </div>
      <p id="overview-instructions" class="panel-sr">Left and right arrows inspect dates. Home and End jump to the first and last. Escape dismisses details.</p>
    </div>`;
  const find = selector => root.querySelector(selector);
  const svg = find(".overview-svg");
  const metrics = find(".overview-metrics");
  const panel = find("#overview-panel");
  const group = find(".overview-group select");
  const info = find(".overview-info");
  const help = find("#overview-help");
  const bars = find(".overview-bars");
  const explore = find(".overview-explore");
  const empty = find(".overview-empty");
  const tip = find(".overview-tip");
  const enabled = new Set(keys);
  let selection, series, range, coordinates, cursor, position = 0, pinned = false;
  let top, bottom, preferredGroup;
  const label = key => {
    if (key === "overall") return "Overall index";
    if (key === "tokens") return range.headline.label === "Observed" ? "Local tokens" : "Account tokens";
    return metricDefinitions[key].label;
  };
  const toggles = metricKeys.map((key, index) => {
    const button = element("button", "");
    button.type = "button";
    button.id = "overview-" + key;
    button.dataset.series = key;
    button.setAttribute("aria-controls", panel.id);
    button.addEventListener("click", () => {
      toggleLine(key);
    });
    button.addEventListener("keydown", event => {
      const i = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: metricKeys.length - 1 }[event.key];
      if (i === undefined) return;
      event.preventDefault();
      const next = (i + metricKeys.length) % metricKeys.length;
      toggles[next].focus();
    });
    metrics.append(button);
    return button;
  });

  const overall = find("#overview-overall");
  overall.addEventListener("click", () => toggleLine("overall"));
  function toggleLine(key) {
    if (enabled.has(key)) enabled.delete(key);
    else enabled.add(key);
    updateSelection();
  }

  for (const button of root.querySelectorAll("[data-lines]")) {
    button.addEventListener("click", () => {
      enabled.clear();
      if (button.dataset.lines === "all") keys.forEach(key => enabled.add(key));
      updateSelection();
    });
  }

  function refresh({ selected, bounds, comparison, active, projectCount, headline, preservePoint }) {
    const inspected = preservePoint && pinned ? series.overall[position].date : null;
    const rolling = bounds.mode === "today";
    if (range?.bounds.start !== bounds.start || range?.bounds.end !== bounds.end) {
      const maxWeeklyDays = root.clientWidth < 540 ? 180 : 540;
      preferredGroup = selected.days.length > maxWeeklyDays ? "month" : selected.days.length > 60 ? "week" : "day";
    }
    group.parentElement.hidden = rolling || bounds.start === bounds.end;
    range = { selected, bounds, headline };
    const activeDays = find("#active-days");
    activeDays.textContent = short(active);
    if (active == null) activeDays.setAttribute("aria-label", "Unavailable");
    else activeDays.removeAttribute("aria-label");
    if (active != null && selected.partialMetrics.some(key => key === "commits" || key === "pushes")) {
      activeDays.append(element("sup", "*"));
    }
    const totals = { ...selected.totals, projects: projectCount, tokens: headline.value };
    toggles.forEach((button, i) => {
      const key = metricKeys[i], value = totals[key];
      const partial = value != null && (key === "tokens" ? headline.partial : selected.partialMetrics.includes(key));
      const amount = element("strong", short(value));
      if (partial) amount.append(element("sup", "*"));
      const total = value == null ? "Unavailable" : (partial ? "Partial · " : "") + full.format(value);
      button.title = total;
      const title = label(key);
      button.replaceChildren(element("span", title, "overview-label"), amount);
      let description = title + ", " + button.title;
      if (key === "tokens" && headline.label === "Lifetime") {
        button.append(element("small", "Lifetime", "overview-change"));
        description += ", lifetime";
      }
      if (comparison) {
        const prior = comparison.values[key];
        const change = compareMetric(value, prior, { partial: partial || comparison.partial.includes(key) || (key === "tokens" && headline.stale), open: comparison.open });
        button.append(element("small", change, "overview-change"));
        description += ", " + change;
        button.title += " · Previous period " + (prior == null ? "unavailable" : full.format(prior));
      }
      button.setAttribute("aria-label", description);
    });
    find("#overview-quality").hidden = !metrics.querySelector("sup");
    updateSelection(true);
    if (inspected && empty.hidden) {
      const index = series.overall.findIndex(point => point.date === inspected);
      if (index >= 0) {
        pinned = true;
        inspect(index);
      }
    }
  }

  function updateSelection(refresh = false) {
    const { group: next, locked } = overviewInterval(range.selected, range.bounds, enabled, preferredGroup);
    group.disabled = locked;
    if (refresh || group.value !== next) {
      group.value = next;
      series = buildOverviewSeries(range.selected, range.bounds, next);
      position = series.overall.length - 1;
    }
    selection = overviewSelection(series, enabled);
    const key = selection.singleMetric;
    overall.setAttribute("aria-pressed", String(enabled.has("overall")));
    toggles.forEach((button, i) => button.setAttribute("aria-pressed", String(enabled.has(metricKeys[i]))));
    panel.dataset.series = key ?? "overall";
    find("#overview-unit").textContent = key ? label(key) : "Relative activity";
    bars.hidden = !key || series.overall.length === 1;
    explore.dataset.explorerMetric = key ?? "commits";
    explore.dataset.explorerGroup = group.value;
    explore.setAttribute("aria-label", "Explore " + (key ? label(key).toLowerCase() : "metrics") + " and export CSV");
    explore.setAttribute("aria-expanded", String(document.querySelector("#metric-explorer")?.hidden === false));
    draw();
  }

  function dismiss() {
    pinned = false;
    tip.hidden = true;
    cursor?.replaceChildren();
    svg.setAttribute("aria-label", selection.visible.map(label).join(", ") + " over time");
  }

  function draw() {
    if (!series || !root.clientWidth) return;
    dismiss();
    const points = series.overall;
    const { singleMetric, visible, missing } = selection;
    const single = points.length === 1;
    const columns = singleMetric && (single || bars.getAttribute("aria-pressed") === "true");
    empty.hidden = !missing && !(single && !singleMetric);
    empty.textContent = !visible.length ? "Choose metrics above to plot activity."
      : missing ? "No observations for this selection."
      : group.value !== "day" && !group.disabled ? "Choose a shorter interval to see trends."
      : "Choose a longer range to see trends.";
    svg.toggleAttribute("hidden", !empty.hidden);
    bars.disabled = !empty.hidden;
    svg.replaceChildren();
    if (!empty.hidden) return;
    const width = svg.clientWidth, height = svg.clientHeight;
    const left = singleMetric ? 54 : 37;
    const right = width - (width < 500 ? 14 : 20);
    top = 18; bottom = height - 36;
    const inset = columns ? (right - left) / (2 * points.length) : 0;
    const x = i => single ? (left + right) / 2 : left + inset + (right - left - 2 * inset) * i / (points.length - 1);
    const ceiling = singleMetric ? scale(peak(series[singleMetric])) : 100;
    const y = (value, max) => bottom - value / max * (bottom - top);
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    const defs = svgNode("defs");
    const highlights = visible.length <= 3 ? visible : visible.filter(key => key === "overall");
    for (const key of highlights) {
      const fill = svgNode("linearGradient", { id: "overview-fill-" + key, "data-series": key, x1: 0, y1: 0, x2: 0, y2: 1 });
      const strength = columns ? .85 : highlights.length > 1 ? .14 : .26;
      for (const [offset, opacity] of [[0, strength], [1, columns ? .08 : .012]]) {
        fill.append(svgNode("stop", { offset, "stop-color": "var(--series)", "stop-opacity": opacity }));
      }
      defs.append(fill);
    }
    svg.append(defs);
    for (let i = 0; i <= 4; i++) {
      const value = ceiling * i / 4, cy = y(value, ceiling);
      svg.append(svgNode("line", { x1: left, x2: right, y1: cy, y2: cy, class: "overview-grid" }),
        svgNode("text", { x: left - 10, y: cy + 4, "text-anchor": "end" }, short(value)));
    }
    const ticks = Math.min(points.length, Math.max(3, Math.floor((right - left) / 88)));
    for (let i = 0; i < ticks; i++) {
      const index = Math.round(i * (points.length - 1) / Math.max(1, ticks - 1));
      const date = new Date(points[index].date);
      const tick = group.value === "month" ? monthTick.format(date).replace(" ", " ’") : dateTick.format(date);
      const anchor = single || inset > 27 ? "middle" : i === 0 ? "start" : i === ticks - 1 ? "end" : "middle";
      svg.append(svgNode("text", { x: x(index), y: height - 8, "text-anchor": anchor },
        range.bounds.mode === "today" ? "Last 24 hours" : tick));
    }
    coordinates = {};
    svg.classList.toggle("overview-comparing", visible.length > 1 && (visible.length <= 3 || !enabled.has("overall")));
    for (const key of visible) {
      const max = singleMetric || key === "overall" ? ceiling : peak(series[key]) || 1;
      coordinates[key] = series[key].map((p, i) => ({ x: x(i), y: p.value == null ? null : y(p.value, max), partial: p.partial }));
      if (columns) drawBars(svg, coordinates[key], left, right, bottom, key);
      else trace(svg, coordinates[key], key, bottom, highlights.includes(key));
    }
    cursor = svgNode("g", { class: "overview-cursor" });
    svg.append(cursor);
  }

  function inspect(index) {
    const points = series.overall;
    position = Math.min(points.length - 1, Math.max(0, index));
    const point = points[position];
    const x = coordinates[selection.visible[0]][position].x;
    cursor.replaceChildren(svgNode("line", { x1: x, x2: x, y1: top, y2: bottom }));
    tip.replaceChildren(element("strong", point.label));
    const messages = [point.label];
    let partial = false, stale = false;
    for (const key of keys) {
      if (!enabled.has(key)) continue;
      const p = series[key][position], coord = coordinates[key][position];
      partial ||= p.partial;
      stale ||= p.stale;
      if (coord.y != null) cursor.append(svgNode("circle", { cx: x, cy: coord.y, r: selection.visible.length <= 3 || key === "overall" ? 5 : 3, "data-series": key }));
      const row = element("div", "");
      row.dataset.series = key;
      const amount = p.value == null ? "Unavailable" : full.format(p.value) + (p.partial ? "*" : "");
      row.append(element("span", label(key), "overview-label"), element("b", amount));
      tip.append(row);
      messages.push(label(key) + " " + amount + (p.partial ? " partial" : "") + (p.stale ? " stale" : ""));
    }
    if (partial || stale) tip.append(element("small", [partial && "* Partial", stale && "Stale"].filter(Boolean).join(" · ")));
    svg.setAttribute("aria-label", messages.join(", "));
    tip.hidden = false;
    const width = tip.offsetWidth;
    const target = x + 16 + width > svg.clientWidth ? x - 16 - width : x + 16;
    tip.style.left = Math.max(0, Math.min(svg.clientWidth - width, target)) + "px";
  }

  function inspectPointer(event) {
    const points = coordinates[selection.visible[0]];
    const fraction = (event.clientX - svg.getBoundingClientRect().left - points[0].x) / (points.at(-1).x - points[0].x || 1);
    inspect(Math.round(fraction * (series.overall.length - 1)));
  }
  svg.addEventListener("pointermove", event => {
    if (event.pointerType === "touch") {
      pinned = true;
      svg.focus({ preventScroll: true });
      inspectPointer(event);
    } else if (!pinned) inspectPointer(event);
  });
  svg.addEventListener("pointerleave", () => { if (!pinned) dismiss(); });
  svg.addEventListener("click", event => {
    svg.focus({ preventScroll: true });
    const prior = position;
    inspectPointer(event);
    if (pinned && prior === position) dismiss();
    else pinned = true;
  });
  svg.addEventListener("blur", dismiss);
  svg.addEventListener("keydown", event => {
    if (event.key === "Escape") return dismiss();
    const index = { ArrowLeft: position - 1, ArrowRight: position + 1, Home: 0, End: series.overall.length - 1 }[event.key];
    if (index !== undefined) {
      event.preventDefault();
      pinned = true;
      inspect(index);
    }
  });
  group.addEventListener("change", () => {
    preferredGroup = group.value;
    updateSelection(true);
  });
  info.addEventListener("click", () => {
    help.hidden = !help.hidden;
    info.setAttribute("aria-expanded", String(!help.hidden));
  });
  bars.addEventListener("click", () => {
    bars.setAttribute("aria-pressed", String(bars.getAttribute("aria-pressed") !== "true"));
    draw();
  });
  new ResizeObserver(draw).observe(find(".overview-plot"));
  return { refresh };
}
