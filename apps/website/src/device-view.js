import { mergeTokenDays, validDate } from "./date-ranges.js?v=4";
import { deviceName, projectRows, unassigned } from "./scope.js?v=2";

const measured = value => Number.isSafeInteger(value) && value >= 0;
const number = new Intl.NumberFormat("en-US");
const day = 86_400_000;

function localDate(at, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(at);
  return ["year", "month", "day"].map(key => parts.find(part => part.type === key).value).join("-");
}

// A device can report measured Codex counts, never the origin of GitHub work.
function deviceReader(source, { bounds, project, timeZone, now = Date.now() }) {
  const { start, end } = bounds;
  const synced = Date.parse(source.syncedAt);
  const state = !Number.isFinite(synced) || synced > now ? "Unavailable"
    : now - synced >= 35 * 60_000 ? "Stale" : "Current";
  const through = state === "Unavailable" ? "" : localDate(synced, timeZone);
  const months = source.months.filter(m => m.month >= start.slice(0, 7) && m.month <= end.slice(0, 7))
    .map(m => {
      if (!project) return m;
      const rows = projectRows(m).filter(row => (row.name ?? unassigned) === project);
      return { month: m.month, tokenDays: rows, agentDays: rows };
    });
  const tokens = mergeTokenDays([months]);
  const activity = months.flatMap(m => (m.agentDays ?? []).filter(row =>
    validDate(row.localDate) && row.localDate.startsWith(m.month + "-")));
  return ({ start, end }) => {
    const days = (Date.parse(end) - Date.parse(start)) / day + 1;
    let tokenTotal = null, measuredDays = 0, partial = false;
    for (const [date, row] of tokens ?? []) {
      if (date < start || date > end || row.tokens === null) continue;
      measuredDays++;
      tokenTotal = (tokenTotal ?? 0) + row.tokens;
      if (row.tokensKnowledge !== "complete") partial = true;
    }
    const agents = { agents: null, subagents: null };
    // The unfiltered agent feed omits inactive dates inside its reported coverage.
    const from = source.agentsFrom;
    const covered = !project && validDate(from) && from <= through && end >= from && start <= through;
    if (covered) agents.agents = agents.subagents = 0;
    for (const row of activity) {
      if (row.localDate < start || row.localDate > end) continue;
      for (const key of ["agents", "subagents"]) {
        if (measured(row[key])) agents[key] = (agents[key] ?? 0) + row[key];
      }
    }
    const stale = state !== "Current" && end >= through;
    return {
      ...agents, state, days, measuredDays, tokens: tokenTotal,
      tokensPartial: tokenTotal !== null && (partial || measuredDays < days || stale),
      agentsPartial: !covered || start < from || end > through || stale,
    };
  };
}

export function deviceTotals(source, options) {
  return deviceReader(source, options)(options.bounds);
}

const interval = days => days <= 70 ? "Daily" : days <= 490 ? "Weekly" : "Monthly";
const date = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const tick = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const rangeLabel = ({ start, end }) => date.formatRange(Date.parse(start), Date.parse(end));
const labels = { agents: "Agents", subagents: "Subagents", tokens: "Tokens" };

// Read the same local totals for the whole selection and each aligned column.
// Cut off the first and last buckets at the actual dashboard dates.
export function deviceSeries(source, options, metric) {
  const read = deviceReader(source, options);
  const { start, end } = options.bounds;
  const period = interval(read(options.bounds).days);
  const series = [];
  for (let t = Date.parse(start); t <= Date.parse(end); t += day) {
    const cursor = new Date(t);
    const first = cursor.toISOString().slice(0, 10);
    if (period === "Weekly") cursor.setUTCDate(cursor.getUTCDate() + (7 - cursor.getUTCDay()) % 7);
    if (period === "Monthly") cursor.setUTCMonth(cursor.getUTCMonth() + 1, 0);
    t = Math.min(+cursor, Date.parse(end));
    const bounds = { start: first, end: new Date(t).toISOString().slice(0, 10) };
    const totals = read(bounds);
    const value = totals[metric];
    series.push({ ...bounds, value, partial: value !== null && (metric === "tokens" ? totals.tokensPartial : totals.agentsPartial) });
  }
  return series;
}

function node(tag, className, text) {
  const item = document.createElement(tag);
  item.className = className;
  if (text != null) item.textContent = text;
  return item;
}

// Decorative, hand-drawn hardware. Only static paths go into the SVG markup.
const notebook = `
  <g transform="matrix(.92 -.27 .12 1 8 30)">
    <rect x="-2" y="-1" width="86" height="58" rx="4" fill="#637d92"/>
    <rect width="84" height="57" rx="3" fill="#111d29" stroke="currentColor"/>
    <rect x="3" y="3" width="78" height="50" rx="1" fill="#071d32"/>
    <path fill="currentColor" opacity=".28" d="M3 28Q29 36 47 15T81 5V51H3Z"/>
    <path fill="#0b4d77" d="M3 38Q23 21 45 25T81 15V53H3Z"/>
    <path fill="#07182c" d="M3 49C27 54 51 10 81 17V53H3Z"/>
    <g fill="none" stroke="currentColor" stroke-width="1.2">
      <path d="M3 28Q29 36 47 15T81 5" opacity=".6"/>
      <path d="M3 38Q23 21 45 25T81 15" class="device-light"/>
      <path d="M3 49C27 54 51 10 81 17" stroke="#ceffff"/>
      <path d="M19 52C49 40 61 13 81 25M36 52Q69 20 81 33" opacity=".55"/>
    </g>
    <path d="M37 2h10" stroke="#060f19" stroke-width="3"/>
  </g>
  <path d="M15 87l77-23 30 18v3l-77 23-30-17Z" fill="#52667c" stroke="#83aec1"/>
  <g transform="matrix(.92 -.27 .73 .44 15 87)">
    <rect width="84" height="40" rx="2" fill="#8197ae" stroke="currentColor"/>
    <rect x="4" y="3" width="76" height="21" rx="2" fill="#091928"/>
    <path d="M6 5h72M6 9h72M6 13h72M6 17h72M6 21h72" stroke="#445b71" stroke-dasharray="4 1" stroke-width="2.6"/>
    <rect x="29" y="26" width="26" height="12" rx="1" fill="#728ba4" stroke="#475f79"/>
  </g>
  <path d="M45 105l77-23" stroke="#d9faff" stroke-width="1.5"/>
  <path d="M19 91l4 2m3 2 4 2" stroke="#0a1926" stroke-width="2"/>`;

const fan = `<circle r="12" fill="#0d0c21" stroke="currentColor" stroke-width="1.6" class="device-light"/>
  <circle r="9" fill="none" stroke="currentColor" stroke-dasharray="2 3.65" stroke-width="4" opacity=".65"/>
  <circle r="4" fill="currentColor"/>`;
const tower = `
  <path d="M25 21 59 10 104 25 70 37Z" fill="#424261" stroke="#9391c5"/>
  <path d="M34 21 59 13 93 25 69 33Z" fill="#191b32"/>
  <path d="M25 21 70 37V109L25 93Z" fill="#1f233b" stroke="#7072a1"/>
  <g transform="matrix(1 .355 0 1 25 21)">
    <rect x="3" y="4" width="39" height="62" rx="2" fill="#101123" stroke="#474162"/>
    <path d="M7 9h29v32H7z" fill="#2b2b4c"/>
    <path d="M29 13v20m4-20v20" stroke="currentColor" stroke-width="2" class="device-light"/>
    <g transform="translate(16 22) scale(.84)">${fan}</g>
    <path d="M5 39h33v7H5z" fill="#454465"/>
    <path d="M7 42h23M4 64h37" stroke="currentColor" stroke-width="1.6" class="device-light"/>
    <path d="M4 5H30L4 56Z" fill="#ffffff" opacity=".06"/>
  </g>
  <g transform="matrix(1 -.35 0 1 70 37)">
    <rect width="34" height="72" rx="1.5" fill="#191831" stroke="#8988ad"/>
    <circle cx="26" cy="6" r="1.9" fill="#e1dfff" class="device-light"/>
    <path d="M6 6h10" stroke="#636386" stroke-width="2" stroke-dasharray="4 2"/>
    <g transform="translate(17 24)">${fan}</g>
    <g transform="translate(17 53)">${fan}</g>
  </g>
  <path d="M70 37v72" stroke="currentColor"/>`;
const desktop = `
  <path d="M53 78h22l4 16H49z" fill="#4a5665"/>
  <path d="M41 94h46" stroke="currentColor" stroke-width="3"/>
  <rect x="12" y="18" width="104" height="62" rx="5" fill="#182432" stroke="currentColor"/>
  <path d="M39 39l12 9-12 9m17 0h25" fill="none" stroke="currentColor" stroke-width="3" class="device-light"/>`;

function deviceArt(id) {
  const art = node("div", "device-art");
  art.setAttribute("aria-hidden", "true");
  art.innerHTML = `<svg viewBox="0 0 128 118">
    ${id === "primary" ? notebook : id === "windows-pc" ? tower : desktop}
  </svg>`;
  return art;
}

function deviceRow(source, totals, selected, time, onSelect) {
  const name = deviceName(source.id);
  const row = node("article", "device-row");
  row.toggleAttribute("data-selected", selected);
  const identity = node("div", "device-identity");
  const stamp = node("div", "device-stamp");
  stamp.dataset.state = totals.state;
  stamp.append(node("span", "", totals.state));
  if (totals.state !== "Unavailable") {
    const instant = node("time", "", time.format(Date.parse(source.syncedAt)));
    instant.dateTime = source.syncedAt;
    stamp.append(instant);
  }
  const button = node("button", "device-toggle");
  button.type = "button";
  button.dataset.device = source.id;
  button.setAttribute("aria-label", selected ? "Show all Codex devices" : "Filter Codex activity to " + name);
  button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h18l-7 8v6l-4 2v-8Z"/></svg>';
  button.append(selected ? "Show all" : "Filter");
  button.onclick = () => onSelect(selected ? "" : source.id);
  identity.append(node("h3", "", name), stamp, button);
  const wave = node("div", "device-wave");
  const stats = node("div", "device-stats");
  const values = node("dl", "device-values");
  for (const [key, title] of Object.entries(labels)) {
    const field = node("div", "");
    field.dataset.metric = key;
    const value = totals[key];
    const amount = node("dd", "", value == null ? "N/A" : number.format(value));
    if (value == null) {
      amount.className = "device-unavailable";
      amount.setAttribute("aria-label", "Unavailable");
    } else if (key === "tokens" ? totals.tokensPartial : totals.agentsPartial) {
      const partial = node("sup", "", "*");
      partial.setAttribute("aria-label", "Partial");
      amount.append(partial);
    }
    field.append(node("dt", "", title), amount);
    values.append(field);
  }
  const coverage = node("div", "device-coverage", totals.days === 1
    ? totals.measuredDays ? "Token data recorded" : "No token data"
    : `${totals.measuredDays} of ${totals.days} days with token data`);
  stats.append(values, coverage);
  row.append(deviceArt(source.id), identity, wave, stats);
  return { row, wave, name, source };
}

// A single date has no trend. Compare the observed counts on a shared scale.
function drawMeter(wave, point, peak) {
  const meter = node("div", "device-meter");
  meter.setAttribute("aria-hidden", "true");
  if (point.value == null) meter.append(node("span", "", "Unavailable"));
  else if (peak === 0) meter.append(node("span", "", "0"));
  else {
    const fill = node("i", "");
    fill.style.width = 100 * point.value / peak + "%";
    const rail = node("div", "");
    rail.append(fill);
    meter.append(rail, node("span", "", "0"), node("span", "", number.format(peak)));
  }
  wave.replaceChildren(meter);
}

function drawWave(wave, points, peak) {
  const bars = node("div", "device-bars");
  bars.setAttribute("aria-hidden", "true");
  for (const point of points) {
    const bar = node("i", "");
    if (point.value == null) bar.className = "device-gap";
    else if (!point.value) bar.className = "device-zero";
    else {
      const fraction = point.value / peak;
      bar.style.setProperty("--level", fraction);
      if (fraction === 1) bar.className = "device-high";
    }
    bars.append(bar);
  }
  const axis = node("div", "device-axis");
  axis.setAttribute("aria-hidden", "true");
  const count = points.length <= 7 ? points.length : points.length < 15 ? 3 : 5;
  for (let i = 0; i < count; i++) {
    const index = Math.round(i * (points.length - 1) / Math.max(1, count - 1));
    const point = points[index];
    const label = node("span", "", tick.format(Date.parse(point.start)));
    label.style.setProperty("--at", 100 * (index + .5) / points.length + "%");
    axis.append(label);
  }
  wave.replaceChildren(bars, axis);
}

function compare(rows, options, metric, saved) {
  for (const row of rows) row.points = deviceSeries(row.source, options, metric);
  const points = rows[0].points;
  const peak = Math.max(...rows.flatMap(row => row.points.map(point => point.value ?? 0)));
  if (points.length === 1) {
    for (const row of rows) drawMeter(row.wave, row.points[0], peak);
    return;
  }
  const last = points.length - 1;
  const tip = node("div", "device-tip");
  tip.setAttribute("aria-hidden", "true");
  let index = points.findIndex(point => point.start === saved);
  if (index < 0) index = last;

  function inspect(active, at) {
    const next = Math.max(0, Math.min(last, at));
    if (active && active === tip.parentElement && next === index) return;
    index = next;
    const point = points[index];
    const when = rangeLabel(point);
    const description = [when, labels[metric]];
    tip.replaceChildren(node("strong", "", when + " · " + labels[metric]));
    for (const { wave, name, points, row } of rows) {
      const { value, partial } = points[index];
      const text = value == null ? "Unavailable" : number.format(value) + (partial ? " *" : "");
      const line = node("div", "", name);
      const amount = node("b", "", text);
      amount.style.color = row.style.getPropertyValue("--device");
      line.append(amount);
      tip.append(line);
      description.push(name + " " + text.replace("*", "partial"));
      wave.querySelector(".device-cursor")?.classList.remove("device-cursor");
      if (active) wave.firstChild.children[index].classList.add("device-cursor");
    }
    for (const { wave } of rows) {
      wave.setAttribute("aria-valuenow", index);
      wave.setAttribute("aria-valuetext", description.join(", "));
      wave.dataset.start = point.start;
    }
    if (active) {
      active.append(tip);
      tip.style.setProperty("--position", 100 * (index + .5) / points.length + "%");
    } else tip.remove();
  }

  for (const { wave, name, points } of rows) {
    drawWave(wave, points, peak);
    wave.tabIndex = 0;
    wave.setAttribute("role", "slider");
    wave.setAttribute("aria-label", "Compare " + labels[metric].toLowerCase() + " by date from " + name);
    wave.setAttribute("aria-valuemin", 0);
    wave.setAttribute("aria-valuemax", last);
    const scrub = event => {
      const rect = wave.getBoundingClientRect();
      inspect(wave, Math.floor((event.clientX - rect.left) / rect.width * points.length));
    };
    wave.onpointermove = scrub;
    wave.onpointercancel = () => inspect(null, index);
    wave.onpointerdown = scrub;
    wave.onpointerleave = event => {
      if (event.pointerType === "mouse") inspect(null, index);
    };
    wave.onfocus = () => inspect(wave, index);
    wave.onblur = () => inspect(null, index);
    wave.onkeydown = event => {
      const keys = { ArrowLeft: index - 1, ArrowRight: index + 1, ArrowUp: index + 1, ArrowDown: index - 1, Home: 0, End: last };
      if (event.key === "Escape") inspect(null, index);
      if (!Object.hasOwn(keys, event.key)) return;
      event.preventDefault();
      inspect(wave, keys[event.key]);
    };
  }
  inspect(null, index);
}

export function renderDevices(container, { sources, bounds, project, displayProject = project, timeZone, rolling, onSelect, device, refresh }) {
  const saved = refresh && container.querySelector(".device-wave")?.dataset.start;
  const header = node("div", "dashboard-heading");
  header.innerHTML = `
    <h2 id="devices-title" class="dashboard-title">
      <svg viewBox="0 0 26 24" aria-hidden="true"><rect x="2" y="3" width="21" height="14" rx="2"/><path d="M7 21h10m-5-4v4M7 9l2.5 2L7 13m6 0h3"/></svg>
      Codex by device
    </h2>`;
  container.setAttribute("aria-labelledby", "devices-title");
  container.replaceChildren(header);
  if (rolling) {
    container.append(node("p", "device-message", "Choose a calendar range to compare devices. Last 24 hours uses a shared reporting window."));
    return;
  }
  const options = { bounds, project, timeZone, now: Date.now() };
  const time = new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });
  const group = node("div", "panel-segments");
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", "Device chart metric");
  const period = interval((Date.parse(bounds.end) - Date.parse(bounds.start)) / day + 1);
  const controls = node("div", "device-controls");
  if (bounds.start !== bounds.end) controls.append(node("span", "", period));
  controls.append(group);
  header.append(node("span", "device-range", [rangeLabel(bounds), displayProject].filter(Boolean).join(" · ")), controls);
  const colors = ["#58ddff", "#b297ff", "#4de2bb", "#ffab81"];
  const rows = sources.map((source, i) => {
    const totals = deviceTotals(source, options);
    const item = deviceRow(source, totals, device === source.id, time, next => {
      onSelect(next);
      // The filter replaces every row. Return focus to the same device.
      [...container.querySelectorAll(".device-toggle")].find(el => el.dataset.device === source.id)?.focus({ preventScroll: true });
    });
    item.row.style.setProperty("--device", colors[i % colors.length]);
    container.append(item.row);
    return item;
  });
  const footer = node("div", "device-footer");
  const link = node("a", "device-link", "Data status ↗");
  link.href = "#sync-title";
  const legend = node("span", "device-legend");
  if (bounds.start !== bounds.end) {
    legend.append(node("span", "device-key-gap", "Unavailable"), node("span", "device-key-zero", "Zero"));
  }
  legend.append(node("span", "", "* Partial totals"));
  footer.append(node("span", "", "Local observations · GitHub counts are shared across devices"), legend, link);
  container.append(footer);
  function change(metric, start) {
    container.dataset.metric = metric;
    for (const option of group.children) option.setAttribute("aria-pressed", String(option.dataset.metric === metric));
    compare(rows, options, metric, start);
  }
  for (const [key, label] of Object.entries(labels)) {
    const option = node("button", "", label);
    option.type = "button";
    option.dataset.metric = key;
    option.setAttribute("aria-label", "Compare devices by " + label.toLowerCase());
    option.onclick = () => change(key);
    group.append(option);
  }
  change(container.dataset.metric || "agents", saved);
}
