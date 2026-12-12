import { initializeGtaReport } from "./gta-report.js?v=5";
import { usageRemaining, windowLabel } from "./usage-remaining.js?v=1";
import { selectToday } from "./today-range.js?v=2";
import { attachPlotScrollbar } from "./plot-scrollbar.js?v=1";
import { mergeTokenDays, tokenDaySources, resolveRange, selectRange } from "./date-ranges.js?v=3";
import { weekOf, tokenRecap } from "./week-recap.js?v=2";
import { buildMetricSeries } from "./metric-series.js?v=4";
import { mergeGitHubHistory } from "./github-history.js?v=2";
import { heatmapValue, isPartialActivity } from "./heatmap-metrics.js?v=1";

import { createMetricExplorer } from "./metric-explorer.js?v=9";

const status = document.querySelector("#status");
const dashboard = document.querySelector("#dashboard");
const updated = document.querySelector("#updated");
const syncDevices = document.querySelector("#sync-devices");
const syncCaption = document.querySelector("#sync-caption");
const period = document.querySelector("#period");
const chartMetric = document.querySelector("#chart-metric");
const chartPeriod = document.querySelector("#chart-period");
const chart = document.querySelector("#chart");
const chartDetail = document.querySelector("#chart-detail");
const heatmapGrid = document.querySelector("#heatmap-grid");
const heatmapDetail = document.querySelector("#heatmap-detail");
const heatmapMetrics = [...document.querySelectorAll(".heatmap-metrics button")];
const search = document.querySelector("#search");
const projectsContainer = document.querySelector("#projects");
const projectCount = document.querySelector("#project-count");
const metrics = document.querySelector("#metrics");
const number = new Intl.NumberFormat("en-US");
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const monthFormat = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
const dayFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const heatmapDateFormat = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const chartLabels = { commits: "Commits", pushes: "Pushes", agents: "Agents", subagents: "Subagents" };
const githubCommitUrl = /^https:\/\/github\.com\/[a-z0-9-]+\/[a-z0-9_.-]+\/commit\/[0-9a-f]{40,64}$/i;
const heatmapDayCount = 90;
const staleAfterMinutes = 35;

function initializePalette() {
  const switcher = document.querySelector(".palette-switcher");
  if (!switcher) return;

  const buttons = [...switcher.querySelectorAll("[data-palette-option]")];
  const root = document.documentElement;
  const themeColor = document.querySelector('meta[name="theme-color"]');
  const storageKey = "worklog.palette";
  function selectPalette(name) {
    root.dataset.palette = name;
    buttons.forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.paletteOption === name)));
    themeColor.content = getComputedStyle(root).getPropertyValue("--canvas").trim();
  }

  let saved;
  try {
    saved = localStorage.getItem(storageKey);
  } catch {
    // Palette changes still work when browser storage is restricted.
  }
  if (buttons.some((button) => button.dataset.paletteOption === saved)) selectPalette(saved);
  for (const button of buttons) {
    button.addEventListener("click", () => {
      const name = button.dataset.paletteOption;
      selectPalette(name);
      try {
        localStorage.setItem(storageKey, name);
      } catch {
        // Keep the current page's selection if storage is restricted.
      }
    });
  }
  switcher.hidden = false;
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function initializeUsageRemaining(report, timeZone) {
  const container = document.querySelector("#usage-remaining");
  if (!container) return;
  const dateFormat = new Intl.DateTimeFormat("en-US", {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone,
  });
  const percent = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
  function render() {
    const windows = usageRemaining(report);
    container.replaceChildren(element("span", "Usage remaining", "usage-label"));
    if (!windows.length) {
      container.append(element("span", "Unavailable", "usage-unavailable"));
      return;
    }
    for (const window of windows) {
      const label = windowLabel(window.durationMinutes);
      const item = element("div", undefined, "usage-window");
      const gauge = element("meter");
      gauge.min = 0; gauge.max = 100; gauge.value = window.remainingPercent;
      gauge.setAttribute("aria-label", `${label} usage remaining`);
      const value = element("strong", `${percent.format(window.remainingPercent)}%`);
      const reset = element("time", `Resets ${dateFormat.format(new Date(window.resetsAt))}`);
      reset.dateTime = window.resetsAt;
      item.append(element("span", label), value, gauge, reset);
      container.append(item);
    }
    const checked = element("time", `Updated ${dateFormat.format(new Date(report.observedAt))}`, "usage-checked");
    checked.dateTime = report.observedAt;
    checked.title = timeZone;
    container.append(checked);
  }
  render();
  setInterval(render, 60_000); // Expire old reports and passed resets even on an idle page.
  async function refresh() {
    if (document.hidden) return;
    try {
      const response = await fetch(new URL("./activity.json", import.meta.url), { cache: "no-cache" });
      if (!response.ok) throw new Error("Usage report unavailable");
      const data = await response.json();
      report = data.schemaVersion === 1 ? data.usageRemaining : null;
    } catch { report = null; }
    render();
  }
  setInterval(refresh, 5 * 60_000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
}

function monthLabel(month) {
  return monthFormat.format(new Date(`${month}-01T00:00:00Z`));
}

function dayLabel(day) {
  return dayFormat.format(new Date(`${day}T00:00:00Z`));
}

function valueLabel(value) {
  return value === null ? "—" : number.format(value);
}

function sumObserved(values) {
  const measured = values.filter((value) => value !== null);
  return measured.length ? measured.reduce((total, value) => total + value, 0) : null;
}

function combineProjects(months) {
  const projects = new Map();
  for (const month of months) {
    for (const project of month.projects) {
      const combined = projects.get(project.name) ?? { name: project.name, commits: 0, pushes: 0, activity: [] };
      combined.commits += project.commits;
      combined.pushes += project.pushes;
      combined.activity.push(...project.activity);
      projects.set(project.name, combined);
    }
  }
  return [...projects.values()].sort((a, b) => b.commits - a.commits || b.pushes - a.pushes || a.name.localeCompare(b.name));
}

let showAllProjects = false;
function renderProjects(projects) {
  const query = search.value.trim().toLowerCase();
  const matches = projects.flatMap((project) => {
    if (project.name.toLowerCase().includes(query)) return [project];
    const activity = project.activity.filter((event) => event.subject.toLowerCase().includes(query));
    return activity.length ? [{ ...project, activity }] : [];
  });
  projectCount.textContent = query
    ? `${matches.length} of ${projects.length} projects`
    : `${projects.length} ${projects.length === 1 ? "project" : "projects"}`;
  const visible = query || showAllProjects ? matches : matches.slice(0, 8);
  const showProjects = document.querySelector("#show-projects");
  showProjects.hidden = Boolean(query) || matches.length <= 8;
  showProjects.textContent = showAllProjects ? "Show fewer projects" : `Show all ${matches.length} projects`;
  showProjects.setAttribute("aria-expanded", String(showAllProjects));
  const largest = Math.max(1, ...matches.map(project => project.commits + project.pushes));
  projectsContainer.replaceChildren(...visible.map((project) => {
    const item = element("details", undefined, "project");
    const summary = element("summary");
    summary.append(
      element("strong", project.name),
      element("span", `${number.format(project.commits)} ${project.commits === 1 ? "commit" : "commits"}`, "repo-stats"),
      element("span", `${number.format(project.pushes)} ${project.pushes === 1 ? "push" : "pushes"}`, "repo-stats"),
    );
    const volume = element("span", undefined, "project-volume");
    volume.setAttribute("aria-hidden", "true");
    for (const key of ["commits", "pushes"]) {
      const bar = element("i", undefined, key);
      bar.style.width = `${100 * project[key] / largest}%`;
      volume.append(bar);
    }
    summary.append(volume);
    item.append(summary);
    item.addEventListener("toggle", () => {
      if (!item.open || item.querySelector("ol")) return;
      const list = element("ol");
      for (const event of project.activity) {
        const row = element("li");
        const date = element("time", dayLabel(event.date));
        date.dateTime = event.date;
        date.title = event.date;
        const linked = event.kind === "commit" && typeof event.url === "string" && githubCommitUrl.test(event.url);
        const subject = element(linked ? "a" : "span", event.subject, "event-subject");
        if (linked) subject.href = event.url;
        row.append(date, element("span", event.kind === "commit" ? "Commit" : "Push", "event-kind"), subject);
        list.append(row);
      }
      item.append(list);
    });
    return item;
  }));
  if (!matches.length) projectsContainer.append(element("p", query ? "No matching activity." : "No GitHub activity in this period.", "empty"));
}

function makeMonthlySeries(month, agentCoverage, through, tokenDays) {
  const dates = new Map(month.agentDays.map((day) => [day.localDate, day]));
  const [year, numberOfMonth] = month.month.split("-").map(Number);
  const length = new Date(Date.UTC(year, numberOfMonth, 0)).getUTCDate();
  const series = [];
  for (let day = 1; day <= length; day += 1) {
    const date = `${month.month}-${String(day).padStart(2, "0")}`;
    if (date > through.today) break;
    const hasAgents = agentCoverage.some(({ from, to }) => from && date >= from && date <= to);
    series.push({
      date,
      label: dayLabel(date),
      ...(tokenDays === null ? {} : {
        ...(tokenDays.get(date) ?? { tokens: null, tokensKnowledge: "unknown" }),
        partialMetrics: tokenDays.get(date)?.tokensKnowledge === "partial" ? ["tokens"] : [],
      }),
      tick: day === 1 || day % 5 === 0 ? String(day) : "",
      commits: through.commits && date <= through.commits ? 0 : null,
      pushes: through.pushes && date <= through.pushes ? 0 : null,
      agents: dates.get(date)?.agents ?? (hasAgents ? 0 : null),
      subagents: dates.get(date)?.subagents ?? (hasAgents ? 0 : null),
    });
  }
  const byDate = new Map(series.map((day) => [day.date, day]));
  for (const project of month.projects) {
    for (const event of project.activity) {
      const day = byDate.get(event.date);
      if (!day) continue;
      const key = event.kind === "commit" ? "commits" : "pushes";
      day[key] = (day[key] ?? 0) + 1;
    }
  }
  return series;
}

function totalsForSeries(series) {
  return Object.fromEntries(Object.keys(chartLabels).map((key) => [key, sumObserved(series.map((item) => item[key]))]));
}

function renderDayDetails(container, heading, item) {
  const totals = element("dl");
  for (const [key, label] of Object.entries(chartLabels)) {
    const group = element("div");
    group.append(element("dt", label), element("dd", item[key] === null ? "Unavailable" : valueLabel(item[key])));
    totals.append(group);
  }
  container.replaceChildren(...(heading ? [heading] : []), totals);
}

function tokenLabel({ tokens, tokensKnowledge }) {
  if (tokens == null) return "Unavailable";
  return number.format(tokens) + (tokensKnowledge === "partial" ? " (partial)" : "");
}

function renderHeatmap(daySeries, latestDate, timeZone) {
  // Cached visits can briefly have the previous HTML while assets are deployed.
  if (!heatmapGrid) return;
  const byDate = new Map(daySeries.map((day) => [day.date, day]));
  const cursor = new Date(`${latestDate}T00:00:00Z`);
  cursor.setUTCDate(cursor.getUTCDate() - heatmapDayCount + 1);
  const offset = (cursor.getUTCDay() + 6) % 7;
  const weeks = Math.ceil((offset + heatmapDayCount) / 7);
  const days = Array.from({ length: heatmapDayCount }, () => {
    const date = cursor.toISOString().slice(0, 10);
    const day = byDate.get(date) ?? { date, commits: null, pushes: null, agents: null, subagents: null };
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    return day;
  });
  heatmapGrid.style.setProperty("--weeks", weeks);
  const labels = new Map();
  const weekday = ["Mon", "", "Wed", "", "Fri", "", ""];
  const weekdayLabels = weekday.map((name, index) => {
    const label = element("span", name, "heatmap-weekday");
    label.style.gridRow = index + 2;
    label.setAttribute("aria-hidden", "true");
    return label;
  });
  const dates = days.map(({ date }) => heatmapDateFormat.format(new Date(`${date}T00:00:00Z`)));
  let selected = days.length - 1;
  function select(index) {
    buttons[selected].setAttribute("aria-pressed", "false");
    buttons[selected].tabIndex = -1;
    selected = index;
    buttons[index].setAttribute("aria-pressed", "true");
    buttons[index].tabIndex = 0;
    const day = days[index];
    const date = document.querySelector("#day-date") ?? element("time");
    date.textContent = dates[index];
    date.dateTime = day.date;
    renderDayDetails(heatmapDetail, date.id ? null : date, day);
    const tokens = element("div", undefined, "day-tokens");
    tokens.append(element("dt", "Observed tokens"), element("dd", tokenLabel(day)));
    const totals = heatmapDetail.querySelector("dl");
    totals.setAttribute("aria-label", dates[index]);
    totals.append(tokens);

    if (date.id) {
      document.querySelector("#day-previous").disabled = index === 0;
      document.querySelector("#day-next").disabled = index === days.length - 1;
      const week = weekOf(day.date);
      const end = week.end < latestDate ? week.end : latestDate;
      const recap = tokenRecap(daySeries, week.start, end);
      document.querySelector("#week-dates").textContent = dayLabel(week.start) + " – " + dayLabel(end);
      document.querySelector("#week-tokens").textContent = "Observed tokens · " + tokenLabel(recap);
      document.querySelector("#week-coverage").textContent =
        `${recap.measuredDays} of ${recap.totalDays} days measured · ${timeZone}`;
    }
  }

  const buttons = days.map((day, index) => {
    const column = 2 + Math.floor((offset + index) / 7);
    const row = (offset + index) % 7;
    if (index === 0 || day.date.endsWith("-01")) {
      labels.set(column, monthLabel(day.date.slice(0, 7)).slice(0, 3));
    }
    const button = element("button", undefined, "heatmap-day");
    button.type = "button";
    button.style.gridColumn = column;
    button.style.gridRow = row + 2;
    button.setAttribute("aria-pressed", "false");
    button.tabIndex = -1;
    button.addEventListener("click", () => select(index));
    button.addEventListener("keydown", (event) => {
      const next = {
        ArrowLeft: index - 7,
        ArrowRight: index + 7,
        ArrowUp: index - (row > 0 ? 1 : 0),
        ArrowDown: index + (row < 6 ? 1 : 0),
        Home: 0,
        End: days.length - 1,
      }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      if (next < 0 || next >= days.length) return;
      select(next);
      buttons[next].focus();
    });
    return button;
  });
  const monthLabels = Array.from(labels, ([column, name]) => {
    const label = element("span", name, "heatmap-month");
    label.style.gridColumn = column;
    label.setAttribute("aria-hidden", "true");
    return label;
  });
  heatmapGrid.replaceChildren(...monthLabels, ...weekdayLabels, ...buttons);

  function showMetric(key) {
    const max = Math.max(1, ...days.map((day) => heatmapValue(day, key) ?? 0));
    heatmapMetrics.forEach((control) => control.setAttribute("aria-pressed", String(control.dataset.metric === key)));
    buttons.forEach((button, index) => {
      const value = heatmapValue(days[index], key);
      button.dataset.level = value > 0 ? Math.ceil(4 * Math.sqrt(value / max)) : 0;
      button.classList.toggle("heatmap-missing", value === null);
      const name = key === "all" ? "All activity" : key === "both" ? "Commits + pushes" : chartLabels[key];
      const partial = key === "all" && isPartialActivity(days[index]) ? " (partial)" : "";
      const label = `${dates[index]} · ${name} ${value === null ? "unavailable" : valueLabel(value)}${partial}`;
      button.title = label;
      button.setAttribute("aria-label", label);
    });
  }

  heatmapMetrics.forEach((control) => {
    control.addEventListener("click", () => showMetric(control.dataset.metric));
  });
  document.querySelector("#day-previous")?.addEventListener("click", () => select(Math.max(0, selected - 1)));
  document.querySelector("#day-next")?.addEventListener("click", () => select(Math.min(days.length - 1, selected + 1)));
  document.querySelector("#day-today")?.addEventListener("click", () => select(days.length - 1));
  showMetric("all");
  select(selected);
  const scroll = heatmapGrid.parentElement;
  scroll.scrollLeft = scroll.scrollWidth;
}

function renderChart(series) {
  const key = chartMetric.value;
  const label = chartLabels[key];
  const largest = Math.max(1, ...series.map((item) => item[key] ?? 0));
  const buttons = [];
  const select = (index) => {
    const item = series[index];
    buttons.forEach((button, position) => {
      button.setAttribute("aria-pressed", String(position === index));
      button.tabIndex = position === index ? 0 : -1;
    });
    renderDayDetails(chartDetail, element("strong", item.label), item);
  };
  for (const [index, item] of series.entries()) {
    const button = element("button");
    button.type = "button";
    const description = `${item.label}, ${item[key] === null ? `${label.toLowerCase()} unavailable` : `${valueLabel(item[key])} ${label.toLowerCase()}`}`;
    button.setAttribute("aria-label", description);
    button.title = description;
    if (item[key] === null) button.dataset.missing = "";
    const bar = element("span", undefined, "bar");
    bar.style.setProperty("--height", `${100 * (item[key] ?? 0) / largest}%`);
    const tick = element("span", item.tick, "tick");
    tick.setAttribute("aria-hidden", "true");
    button.append(bar, tick);
    button.addEventListener("click", () => select(index));
    button.addEventListener("keydown", (event) => {
      const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: series.length - 1 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      const target = Math.max(0, Math.min(next, series.length - 1));
      select(target);
      buttons[target].focus();
    });
    buttons.push(button);
  }
  chart.style.setProperty("--points", Math.max(1, buttons.length));
  chart.replaceChildren(...buttons);
  if (buttons.length) {
    select(buttons.length - 1);
    const scroll = chart.parentElement;
    scroll.scrollLeft = scroll.scrollWidth;
  } else {
    chartDetail.textContent = "No activity dates in this period.";
  }
}

function renderMetrics(totals, tokens, projects, partialMetrics = [], projectCount = projects.length, trends = {}) {
  const metricsData = [
    ["Projects", projectCount, "projects"],
    ["Commits", totals.commits, "commits"],
    ["Pushes", totals.pushes, "pushes"],
    ["Tokens", tokens, "tokens"],
    ["Sessions", totals.agents, "agents"],
    ["Subagents", totals.subagents, "subagents"],
  ];
  metrics.replaceChildren(...metricsData.map(([label, value, key]) => {
    const group = element("div");
    const amount = element("dd", value !== null && value >= 100_000 ? compact.format(value) : valueLabel(value));
    amount.title = value === null ? "Data unavailable" : `${partialMetrics.includes(key) ? "Partial observed total: " : ""}${valueLabel(value)}`;
    amount.toggleAttribute("data-unavailable", value === null);
    const title = element("dt");
    const button = element("button", label, "metric-launch");
    button.type = "button";
    button.dataset.explorerMetric = key;
    button.setAttribute("aria-controls", "metric-explorer");
    button.setAttribute("aria-expanded", "false");
    button.setAttribute("aria-label", `Explore ${label.toLowerCase()} over time`);
    title.append(button);
    group.append(title, amount);
    if (value === null || partialMetrics.includes(key)) group.append(element("span", value === null ? "Unavailable" : "Partial", "metric-note"));
    const values = trends[key] ?? [];
    if (value !== null && values.some(point => point.value !== null)) {
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", `0 0 ${Math.max(1, values.length) * 8} 28`);
      svg.setAttribute("preserveAspectRatio", "none");
      svg.setAttribute("aria-hidden", "true");
      svg.classList.add("metric-sparkline");
      const max = Math.max(1, ...values.map(point => point.value ?? 0));
      values.forEach((point, index) => {
        if (point.value === null) return;
        const bar = document.createElementNS(svg.namespaceURI, "rect");
        const height = Math.max(1, 26 * point.value / max);
        for (const [name, val] of Object.entries({x:index * 8, y:28-height, width:5, height})) bar.setAttribute(name, val);
        const tip = document.createElementNS(svg.namespaceURI, "title");
        tip.textContent = `${point.label}: ${valueLabel(point.value)}${point.partial ? " (partial)" : ""}`;
        bar.append(tip); svg.append(bar);
      });
      group.append(svg);
    }
    return group;
  }));
}

function dateInZone(value, timeZone) {
  if (!value) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date(value));
  return ["year", "month", "day"].map((type) => parts.find((part) => part.type === type).value).join("-");
}

async function loadDevices(timeZone) {
  try {
    const response = await fetch(new URL("./codex-devices.json", import.meta.url), {
      cache: "no-cache", signal: AbortSignal.timeout(5000),
    });
    if (response.status === 404) return { devices: [], available: true };
    if (!response.ok) throw new Error("Device activity request failed");
    const feed = await response.json();
    if (feed.schemaVersion !== 1 || feed.timeZone !== timeZone || !feed.devices) {
      throw new Error("Unsupported device activity file");
    }
    return { devices: Object.entries(feed.devices), available: true };
  } catch {
    return { devices: [], available: false };
  }
}

function renderSyncStatus(primary, devices, timeZone) {
  if (!syncDevices || !syncCaption) return;
  const now = Date.now();
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone, month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  });
  const zone = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longGeneric" })
    .formatToParts(now).find(({ type }) => type === "timeZoneName")?.value ?? timeZone;
  syncCaption.textContent = `Last successful reports in ${zone}. Stale after ${staleAfterMinutes} minutes.`;

  const labels = new Map([["windows-pc", "Windows PC"], ["mac-mini", "Mac mini"]]);
  const additional = new Map([["windows-pc", null], ...devices]);
  const rows = [
    ["MacBook Pro", primary.commitsAt, primary.pushesAt, primary.agentsAt],
    ...Array.from(additional, ([key, device]) => [
      labels.get(key) ?? key.replaceAll("-", " "), device?.git?.commitsAt, device?.git?.pushesAt, device?.syncedAt,
    ]),
  ];
  syncDevices.replaceChildren(...rows.map(([name, ...instants]) => {
    const row = element("tr");
    const device = element("th", name);
    device.scope = "row";
    row.append(device);
    for (const instant of instants) {
      const timestamp = Date.parse(instant);
      const cell = element("td");
      const state = !Number.isFinite(timestamp) ? "Unavailable"
        : now - timestamp >= staleAfterMinutes * 60_000 ? "Stale" : "Current";
      const label = element("span", state, "sync-state");
      label.dataset.state = state.toLowerCase();
      cell.append(label);
      if (Number.isFinite(timestamp)) {
        const time = element("time", format.format(timestamp), "sync-time");
        time.dateTime = instant;
        time.title = new Date(timestamp).toISOString();
        cell.append(time);
      }
      row.append(cell);
    }
    return row;
  }));
  const syncLink = document.querySelector('a[href="#sync-title"]');
  if (syncLink && syncDevices.querySelector('[data-state="stale"]')) {
    syncLink.textContent = "Data status · Stale";
    syncLink.classList.add("stale-link");
  }
}

function combineDeviceMonths(primaryMonths, devices) {
  const months = new Map(primaryMonths.map((month) => [month.month, month]));
  for (const [, device] of devices) {
    for (const { month, tokens, agentDays } of device.months) {
      const previous = months.get(month) ?? { month, tokens: null, agentDays: [], projects: [] };
      const days = new Map(previous.agentDays.map((day) => [day.localDate, day]));
      for (const day of agentDays) {
        const before = days.get(day.localDate);
        days.set(day.localDate, {
          localDate: day.localDate,
          agents: (before?.agents ?? 0) + day.agents,
          subagents: (before?.subagents ?? 0) + day.subagents,
        });
      }
      months.set(month, {
        ...previous,
        tokens: sumObserved([previous.tokens, tokens]),
        agentDays: [...days.values()],
      });
    }
  }
  const git = mergeGitHubHistory([primaryMonths, ...devices.flatMap(([, device]) => device.git ? [device.git.months] : [])]);
  for (const [month, projects] of git) {
    months.set(month, { ...(months.get(month) ?? { month, tokens: null, agentDays: [] }), projects });
  }
  return [...months.values()].sort((a, b) => b.month.localeCompare(a.month));
}

async function showDashboard() {
  const response = await fetch(new URL("./activity.json", import.meta.url), { cache: "no-cache" });
  if (!response.ok) throw new Error("Activity request failed");
  const data = await response.json();
  if (data.schemaVersion !== 1 || !Array.isArray(data.months) || !data.months.length) {
    throw new Error("Unsupported activity file");
  }
  initializeUsageRemaining(data.usageRemaining, data.timeZone);
  const { devices, available: deviceFeedAvailable } = await loadDevices(data.timeZone);
  const windows = devices.find(([id]) => id === "windows-pc")?.[1];
  const missingDevice = !deviceFeedAvailable || !windows;
  const calendarToday = dateInZone(Date.now(), data.timeZone);
  const staleSources = [data.coverage.agentsAt, ...devices.map(([, device]) => device.syncedAt)]
    .some(at => !Number.isFinite(Date.parse(at)) || Date.now() - Date.parse(at) >= staleAfterMinutes * 60_000);
  const tokenDays = mergeTokenDays(tokenDaySources(data.months, devices, deviceFeedAvailable),
    staleSources ? calendarToday : undefined);
  const missingWindowsTokens = !windows?.months.some(month => Array.isArray(month.tokenDays));
  const monthsWithActivity = combineDeviceMonths(data.months, devices);
  const newest = (instants) => instants.reduce((latest, instant) =>
    instant && (!latest || Date.parse(instant) > Date.parse(latest)) ? instant : latest, null);
  const deviceGit = devices.flatMap(([, device]) => device.git ? [device.git] : []);
  const commitsAt = newest([data.coverage.commitsAt, ...deviceGit.map((git) => git.commitsAt)]);
  const pushesAt = newest([data.coverage.pushesAt, ...deviceGit.map((git) => git.pushesAt)]);
  const latest = newest([data.generatedAt, commitsAt, pushesAt, ...devices.flatMap(([, device]) => [device.syncedAt, device.generatedAt])]);
  const through = {
    today: dateInZone(latest, data.timeZone),
    commits: dateInZone(commitsAt, data.timeZone),
    pushes: dateInZone(pushesAt, data.timeZone),
  };
  const agentCoverage = [{ agentsFrom: data.coverage.agentsFrom, syncedAt: data.coverage.agentsAt },
    ...devices.map(([, device]) => device)].map(({ agentsFrom, syncedAt }) => ({
    from: agentsFrom, to: dateInZone(syncedAt, data.timeZone),
  }));
  const updateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: data.timeZone });
  const updateDate = element("time", updateFormat.format(new Date(latest)));
  updateDate.dateTime = latest;
  updated.replaceChildren("Updated ", updateDate);
  updated.title = data.timeZone;
  updated.hidden = false;
  renderSyncStatus(data.coverage, devices, data.timeZone);
  period.append(new Option("Select month…", ""), ...monthsWithActivity.map((month) => new Option(monthLabel(month.month), month.month)));
  const byMonth = new Map(monthsWithActivity.map((month) => {
    const days = makeMonthlySeries(month, agentCoverage, through, tokenDays);
    return [month.month, { days, totals: totalsForSeries(days) }];
  }));
  const allDays = [...byMonth.values()].flatMap(({ days }) => days);
  const earliest = `${monthsWithActivity.at(-1).month}-01`;
  const presets = [...document.querySelectorAll("[data-period]")];
  const custom = document.querySelector("#custom-range");
  const startInput = document.querySelector("#range-start");
  const endInput = document.querySelector("#range-end");
  const error = document.querySelector("#range-error");
  const caption = document.querySelector("#range-caption");
  for (const input of [startInput, endInput]) { input.min = earliest; input.max = through.today; }
  const todayView = selectToday(monthsWithActivity, data, devices, data.timeZone);
  if (missingDevice) {
    todayView.partialMetrics = [...new Set([...todayView.partialMetrics, "agents", "subagents", "tokens"])];
    if (todayView.tokens !== null) todayView.tokensKnowledge = "partial";
  }
  todayView.tokenDescription = todayView.dailyCounters ? "Tokens count observed usage during this window."
    : "Legacy tokens cover sessions started during this window.";
  todayView.stale = Date.now() - Date.parse(todayView.bounds.endAt) > staleAfterMinutes * 60_000;
  todayView.label = `${todayView.stale ? "Reported 24-hour window (stale)" : "Last 24 hours"} · ${updateFormat.format(new Date(todayView.bounds.startAt))} – ${updateFormat.format(new Date(todayView.bounds.endAt))}`;
  const resolveSelection = (next, start, end) => next === "24h" ? todayView.bounds
    : next === "today" ? resolveRange("today", earliest, calendarToday)
    : resolveRange(next, earliest, through.today, start, end);
  let selection = "all";
  let bounds = resolveSelection("all");
  const params = new URLSearchParams(location.search);
  try {
    if (params.has("start") || params.has("end")) {
      bounds = resolveSelection("custom", params.get("start"), params.get("end"));
      selection = "custom";
    } else {
      const requested = params.get("range") ?? params.get("month") ?? "all";
      bounds = resolveSelection(requested);
      selection = requested;
    }
  } catch {
    // Invalid or outdated links fall back to all recorded history.
  }
  const chartViewport = document.querySelector(".activity .plot-scroll");
  if (chartViewport) attachPlotScrollbar(chartViewport, "Activity over time");
  const explorer = createMetricExplorer({
    months: monthsWithActivity, days: allDays, latestDate: calendarToday, metrics, today: todayView,
    charts: document.querySelector(".charts"),
  });
  let projects = [];
  let series = [];
  function renderPeriod() {
    const isToday = selection === "24h";
    const selected = isToday ? todayView : selectRange(monthsWithActivity, allDays, bounds, through.today);
    projects = combineProjects(selected.months);
    const monthly = selection === "all" || selected.days.length > 93;
    if (monthly) {
      const grouped = new Map();
      for (const day of selected.days) {
        const key = day.date.slice(0, 7);
        const days = grouped.get(key) ?? [];
        days.push(day); grouped.set(key, days);
      }
      series = [...grouped].map(([month, days]) => ({
        ...totalsForSeries(days), label: monthLabel(month), tick: monthLabel(month).slice(0, 3),
      }));
    } else series = selected.days;
    const label = isToday
      ? todayView.label
      : selection === "today" ? `Today · ${dayLabel(calendarToday)} · ${data.timeZone}`
      : `${heatmapDateFormat.format(new Date(`${bounds.start}T00:00:00Z`))} – ${heatmapDateFormat.format(new Date(`${bounds.end}T00:00:00Z`))}`;
    const partial = selected.partialMetrics?.length ? ` · Partial reports: ${selected.partialMetrics.map((key) => key === "tokens" ? "tokens" : chartLabels[key]?.toLowerCase() ?? key).join(", ")}.` : "";
    const freshness = selection === "today" && (missingDevice || staleSources) ? " · Some device reports are stale or unavailable" : "";
    const coverage = !selected.dailyTokens ? (selected.coversMonths ? " · Monthly tokens only" : " · Daily tokens unavailable")
      : selected.tokens === null ? " · No token observations"
      : missingWindowsTokens ? " · Windows daily tokens unavailable" : partial;
    caption.textContent = isToday
      ? `${label}${selected.reason ? ` · ${selected.reason}` : partial} · ${todayView.tokenDescription}`
      : `${label}${freshness}${coverage}`;
    chartPeriod.textContent = `${monthly ? "Monthly" : "Daily"} totals`;
    period.value = monthsWithActivity.some(({ month }) => month === selection) ? selection : "";
    for (const button of presets) {
      button.setAttribute("aria-pressed", String(button.dataset.period === selection));
      if (button.dataset.period === "custom") button.setAttribute("aria-expanded", String(selection === "custom"));
    }
    custom.hidden = selection !== "custom";
    startInput.value = bounds.start; endInput.value = bounds.end;
    const trends = Object.fromEntries(Object.keys(chartLabels).map(key => [key,
      series.map(point => ({ label: point.label, value: point[key] ?? null }))]));
    const monthTrends = [...selected.months].sort((a, b) => a.month.localeCompare(b.month));
    trends.tokens = isToday || selected.tokens === null ? [] : selected.dailyTokens
      ? buildMetricSeries({ days: selected.days }, "tokens", { ...bounds, group: monthly ? "month" : "day" })
      : monthTrends.map(month => ({ label: monthLabel(month.month), value: month.tokens }));
    trends.projects = monthTrends.map(month => ({ label: monthLabel(month.month), value: month.projects.length }));
    renderMetrics(selected.totals, selected.tokens, projects, selected.partialMetrics, isToday ? todayView.projectCount : projects.length, trends);
    explorer.refresh(bounds);
    renderChart(series);
    renderProjects(projects);
  }
  function applyPeriod(next, start, end) {
    try {
      const nextBounds = resolveSelection(next, start, end);
      selection = next; bounds = nextBounds; error.textContent = "";
      const url = new URL(location.href);
      for (const key of ["month", "range", "start", "end"]) url.searchParams.delete(key);
      if (selection === "custom") {
        url.searchParams.set("start", bounds.start); url.searchParams.set("end", bounds.end);
      } else if (["all", "today", "24h", "7", "30", "90", "year"].includes(selection)) url.searchParams.set("range", selection);
      else if (selection !== "all") url.searchParams.set("month", selection);
      history.replaceState(null, "", url);
      renderPeriod();
    } catch (reason) { error.textContent = reason.message; }
  }
  for (const button of presets) button.addEventListener("click", () => {
    if (button.dataset.period === "custom") {
      custom.hidden = false;
      button.setAttribute("aria-expanded", "true");
      startInput.focus();
    } else applyPeriod(button.dataset.period);
  });
  period.addEventListener("change", () => { if (period.value) applyPeriod(period.value); });
  custom.addEventListener("submit", (event) => {
    event.preventDefault(); applyPeriod("custom", startInput.value, endInput.value);
  });
  chartMetric.addEventListener("change", () => renderChart(series));
  search.addEventListener("input", () => renderProjects(projects));
  document.querySelector("#show-projects").addEventListener("click", () => {
    showAllProjects = !showAllProjects; renderProjects(projects);
  });
  dashboard.hidden = false;
  renderPeriod();
  const explore = document.querySelector("#explore");
  if (explore) {
    explore.open = ["range", "start", "end", "month"].some(key => params.has(key)) || location.hash === "#explore";
    document.querySelector('a[href="#explore"]')?.addEventListener("click", () => { explore.open = true; });
  }
  renderHeatmap(allDays, calendarToday, data.timeZone);
  initializeGtaReport(allDays, through.today, chartLabels);
  status.hidden = true;
  document.querySelectorAll("[data-dashboard-link]").forEach((link) => { link.hidden = false; });
  if (["#gta-report", "#history-title", "#sync-title"].includes(location.hash)) {
    document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }
}

initializePalette();
showDashboard().catch(() => {
  dashboard.hidden = true;
  status.textContent = "Work history is temporarily unavailable.";
});

const dataStatus = document.querySelector("#data-status");
function revealDataStatus() {
  if (location.hash === "#sync-title" && dataStatus) dataStatus.open = true;
}
document.querySelector('a[href="#sync-title"]')?.addEventListener("click", () => {
  if (dataStatus) dataStatus.open = true;
});
window.addEventListener("hashchange", revealDataStatus);
revealDataStatus();
