import { watchFeeds } from "./feed-refresh.js?v=1";
import { accountSeries, withAccountDays, tokenHeadline, recentObservations } from "./account-tokens.js?v=1";
import { renderAI, addProjectAI } from "./ai-view.js?v=2";
import { renderDevices } from "./device-view.js?v=3";
import { initializeGtaReport } from "./gta-report.js?v=6";
import { usageRemaining, windowLabel } from "./usage-remaining.js?v=1";
import { selectToday } from "./today-range.js?v=3";
import { attachPlotScrollbar } from "./plot-scrollbar.js?v=1";
import { resolveRange, selectRange } from "./date-ranges.js?v=4";
import { weekOf, tokenRecap } from "./week-recap.js?v=2";
import { buildMetricSeries } from "./metric-series.js?v=6";
import { previousRange, compareMetric, activeDays } from "./comparison.js?v=1";
import { dashboardScope, deviceName, unassigned } from "./scope.js?v=2";
import { createWorkHistory, gitDescription } from "./work-history.js?v=2";
import { heatmapValue, isPartialActivity } from "./heatmap-metrics.js?v=2";

import { createMetricExplorer } from "./metric-explorer.js?v=11";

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
  return next => {
    report = next;
    render();
  };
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
      (combined.aiDays ??= []).push(...(project.aiDays ?? []));
      projects.set(project.name, combined);
    }
  }
  return [...projects.values()].sort((a, b) => b.commits - a.commits || b.pushes - a.pushes || a.name.localeCompare(b.name));
}

let showAllProjects = false;
const projectOrder = document.querySelector("#project-order");
function renderProjects(projects) {
  const metric = projectOrder.value;
  const value = p => p[metric] ?? sumObserved(p.aiDays.map(d => d[metric])) ?? -1;
  projects = [...projects].sort((a,b) => Number(b.name === unassigned) - Number(a.name === unassigned)
    || value(b) - value(a) || a.name.localeCompare(b.name));
  const query = search.value.trim().toLowerCase();
  const matches = projects.flatMap((project) => {
    if (project.name.toLowerCase().includes(query)) return [project];
    const activity = project.activity.filter((event) => gitDescription(event).toLowerCase().includes(query));
    return activity.length ? [{ ...project, activity }] : [];
  });
  const total = projects.filter(p => p.name !== unassigned).length;
  const anonymous = projects.find(p => p.name === unassigned);
  const amount = anonymous && sumObserved(anonymous.aiDays.map(d => d.tokens));
  projectCount.textContent = query ? matches.length + " matching groups"
    : total + (total === 1 ? " project" : " projects") + (anonymous ? " + unattributed activity" : "");
  document.querySelector("#attribution-note").textContent = amount != null
    ? number.format(amount) + " observed tokens have no public project match. Project totals show known assignments only."
    : "AI totals use confirmed public project matches only.";
  const visible = query || showAllProjects ? matches : matches.slice(0, 8);
  const showProjects = document.querySelector("#show-projects");
  showProjects.hidden = Boolean(query) || matches.length <= 8;
  showProjects.textContent = showAllProjects ? "Show fewer projects" : `Show all ${matches.length} groups`;
  showProjects.setAttribute("aria-expanded", String(showAllProjects));
  const largest = Math.max(1, ...matches.map(project => project.commits + project.pushes));
  projectsContainer.replaceChildren(...visible.map((project) => {
    const item = element("details", undefined, "project");
    item.dataset.project = project.name;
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
    if (project.name === unassigned) summary.querySelectorAll(".repo-stats").forEach(item => item.remove());
    else summary.append(volume);
    addProjectAI(summary,project);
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
        const subject = element(linked ? "a" : "span", gitDescription(event), "event-subject");
        if (linked) subject.href = event.url;
        row.append(date, element("span", event.kind === "commit" ? "Commit" : "Push", "event-kind"), subject);
        list.append(row);
      }
      if (!list.children.length) list.append(element("li", "No GitHub entries in this selection.", "caption"));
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

function renderHeatmap(daySeries, latestDate, timeZone, onDay, account, focusDay) {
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
  const tokenTitle = account ? "Account tokens" : "Observed tokens";
  let selected = days.findIndex(day => day.date === focusDay);
  if (selected < 0) selected = days.length - 1;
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
    tokens.append(element("dt", tokenTitle), element("dd", tokenLabel(day)));
    const totals = heatmapDetail.querySelector("dl");
    totals.setAttribute("aria-label", dates[index]);
    totals.append(tokens);

    if (date.id) {
      document.querySelector("#view-day").onclick = () => onDay(day.date);
      document.querySelector("#day-previous").disabled = index === 0;
      document.querySelector("#day-next").disabled = index === days.length - 1;
      const week = weekOf(day.date);
      const end = week.end < latestDate ? week.end : latestDate;
      const recap = tokenRecap(daySeries, week.start, end);
      document.querySelector("#week-dates").textContent = dayLabel(week.start) + " – " + dayLabel(end);
      document.querySelector("#week-tokens").textContent = tokenTitle + " · " + tokenLabel(recap);
      document.querySelector("#week-coverage").textContent =
        `${recap.measuredDays} of ${recap.totalDays} days measured · ${account ? "Codex dates" : timeZone}`;
    }
  }

  const buttons = days.map((day, index) => {
    const column = 2 + Math.floor((offset + index) / 7);
    const row = (offset + index) % 7;
    if (index === 0 || day.date.endsWith("-01")) {
      labels.set(column, monthLabel(day.date.slice(0, 7)).slice(0, 3));
    }
    const button = element("button", undefined, "heatmap-day");
    button.dataset.heatmapDate = day.date;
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
      const name = key === "all" ? "All activity" : key === "both" ? "Commits + pushes" : key === "tokens" ? tokenTitle : chartLabels[key];
      const partial = (key === "all" && isPartialActivity(days[index])) || days[index].partialMetrics?.includes(key)
        || (key === "both" && days[index].partialMetrics?.includes("pushes")) ? " (partial)" : "";
      const label = `${dates[index]} · ${name} ${value === null ? "unavailable" : valueLabel(value)}${partial}`;
      button.title = label;
      button.setAttribute("aria-label", label);
    });
  }

  heatmapMetrics.forEach((control) => {
    control.onclick = () => showMetric(control.dataset.metric);
  });
  document.querySelector("#day-previous").onclick = () => select(Math.max(0, selected - 1));
  document.querySelector("#day-next").onclick = () => select(Math.min(days.length - 1, selected + 1));
  document.querySelector("#day-today").onclick = () => select(days.length - 1);
  showMetric(heatmapMetrics.find(button => button.getAttribute("aria-pressed") === "true")?.dataset.metric ?? "all");
  select(selected);
  const scroll = heatmapGrid.parentElement;
  scroll.scrollLeft = scroll.scrollWidth;
}

function renderChart(series, onDay) {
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
    if (item.date && onDay) {
      const link = element("button", "View day in history →", "day-jump");
      link.type = "button";
      link.onclick = () => onDay(item.date);
      chartDetail.append(link);
    }
  };
  for (const [index, item] of series.entries()) {
    const button = element("button");
    button.type = "button";
    button.dataset.chartPoint = item.date ?? item.label;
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

function renderMetrics(totals, headline, partialMetrics, projectCount, trends, comparison) {
  const metricsData = [
    ["Projects", projectCount, "projects"],
    ["Commits", totals.commits, "commits"],
    ["Pushes", totals.pushes, "pushes"],
    ["Tokens", headline.value, "tokens"],
    ["Sessions", totals.agents, "agents"],
    ["Subagents", totals.subagents, "subagents"],
  ];
  metrics.replaceChildren(...metricsData.map(([label, value, key]) => {
    const partial = key === "tokens" ? headline.partial : partialMetrics.includes(key);
    const group = element("div");
    const amount = element("dd", value !== null && value >= 100_000 ? compact.format(value) : valueLabel(value));
    amount.title = value === null ? "Data unavailable" : `${partial ? "Partial observed total: " : ""}${valueLabel(value)}`;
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
    const flags = [];
    if (key === "tokens") flags.push(headline.label);
    if (value === null) flags.push("Unavailable");
    else if (partial) flags.push("Partial");
    if (key === "tokens" && headline.stale) flags.push("Stale");
    if (flags.length) group.append(element("span", flags.join(" · "), "metric-note"));
    if (comparison) {
      const prior = comparison.values[key];
      const note = element("span", compareMetric(value, prior, {
        partial: partial || comparison.partial.includes(key) || (key === "tokens" && headline.stale),
        open: comparison.open,
      }), "metric-compare");
      note.title = "Previous period · " + (prior == null ? "Unavailable" : number.format(prior));
      group.append(note);
    }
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

function renderSyncStatus(primary, devices, timeZone, account) {
  if (!syncDevices || !syncCaption) return;
  const now = Date.now();
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone, month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  });
  const zone = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longGeneric" })
    .formatToParts(now).find(({ type }) => type === "timeZoneName")?.value ?? timeZone;
  syncCaption.textContent = `Last successful reports in ${zone}. Stale after ${staleAfterMinutes} minutes.`;

  if (account) {
    syncCaption.textContent += " Codex account checked " + format.format(Date.parse(account.checked))
      + (account.stale ? " (stale)" : "") + (account.last ? " · Latest account date " + account.last : " · Daily dates unavailable");
  }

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
  if (syncLink) {
    const stale = Boolean(account?.stale || syncDevices.querySelector('[data-state="stale"]'));
    syncLink.textContent = stale ? "Data status · Stale" : "Data status";
    syncLink.classList.toggle("stale-link", stale);
  }
}

async function showDashboard() {
  const response = await fetch(new URL("./activity.json", import.meta.url), { cache: "no-cache" });
  if (!response.ok) throw new Error("Activity request failed");
  let data = await response.json();
  if (data.schemaVersion !== 1 || !Array.isArray(data.months) || !data.months.length) {
    throw new Error("Unsupported activity file");
  }
  let { devices, available } = await loadDevices(data.timeZone);
  let account, calendarToday, full, monthsWithActivity, through, localDays, fullDays, scope, allDays, earliest, todayView;
  const updateUsage = initializeUsageRemaining(data.usageRemaining, data.timeZone);
  const projectFilter = document.querySelector("#project-filter");
  const deviceFilter = document.querySelector("#device-filter");
  const historyView = createWorkHistory(document.querySelector("#work-history"), data.timeZone);
  const presets = [...document.querySelectorAll("[data-period]")];
  const custom = document.querySelector("#custom-range");
  const startInput = document.querySelector("#range-start");
  const endInput = document.querySelector("#range-end");
  const error = document.querySelector("#range-error");
  const caption = document.querySelector("#range-caption");
  function restoreScope(params) {
    projectFilter.value = params.get("project") ?? "";
    deviceFilter.value = params.get("device") ?? "";
    if (!projectFilter.value) projectFilter.value = "";
    if (!deviceFilter.value) deviceFilter.value = "";
  }
  const newest = (instants) => instants.reduce((latest, instant) =>
    instant && (!latest || Date.parse(instant) > Date.parse(latest)) ? instant : latest, null);
  function buildDays(scope, project) {
    const coverage = scope.sources.map(source => ({
      from:source.agentsFrom, to:dateInZone(source.syncedAt, data.timeZone),
      stale: !source.syncedAt || Date.now() - Date.parse(source.syncedAt) >= staleAfterMinutes * 60000,
    }));
    for (const m of scope.months) {
      m.stale = coverage.some(c => c.stale && (!c.to || c.to.slice(0,7) <= m.month));
      if (scope.tokenDays === null && m.tokens != null) m.tokensKnowledge = "partial";
    }
    const result = scope.months.flatMap(month =>
      makeMonthlySeries(month, project ? [] : coverage, through, scope.tokenDays));
    for (const day of result) {
      const partial = new Set(day.partialMetrics);
      if (project === unassigned) day.commits = day.pushes = null;
      if (day.pushes != null) { partial.add("pushes"); partial.add("projects"); }
      const stale = coverage.some(c => c.stale && (!c.to || c.to <= day.date));
      if (stale) {
        day.staleMetrics = ["agents", "subagents", "tokens"];
        if (day.tokens != null) day.tokensKnowledge = "partial";
      }
      if (project || stale || coverage.some(c => !c.from || c.from > day.date || c.to < day.date)) {
        for (const key of ["agents","subagents"]) if (day[key] != null) partial.add(key);
      }
      if (day.tokensKnowledge === "partial") partial.add("tokens");
      day.partialMetrics = [...partial];
    }
    return result.sort((a,b) => a.date.localeCompare(b.date));
  }
  const updateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: data.timeZone });
  // Bind event handlers once. A feed change replaces the complete view model, including
  // account history (which may have been corrected) and the separate 24-hour window.
  function loadSnapshot() {
    calendarToday = dateInZone(Date.now(), data.timeZone);
    account = accountSeries(data.accountTokens, Date.now(), staleAfterMinutes);
    full = dashboardScope(data, devices);
    monthsWithActivity = full.months;
    const projectNames = [...new Set(full.months.flatMap(m => m.projects.map(p => p.name)))].sort();
    projectFilter.replaceChildren(new Option("All projects", ""), ...projectNames.map(name => new Option(name, name)));
    deviceFilter.replaceChildren(new Option("All devices", ""), ...full.sources.map(source => new Option(deviceName(source.id), source.id)));
    restoreScope(new URLSearchParams(location.search));
    const deviceGit = devices.flatMap(([, device]) => device.git ? [device.git] : []);
    const commitsAt = newest([data.coverage.commitsAt, ...deviceGit.map((git) => git.commitsAt)]);
    const pushesAt = newest([data.coverage.pushesAt, ...deviceGit.map((git) => git.pushesAt)]);
    const latest = newest([data.generatedAt, account?.checked, commitsAt, pushesAt, ...devices.flatMap(([, device]) => [device.syncedAt, device.generatedAt])]);
    through = {
      today: calendarToday,
      commits: dateInZone(commitsAt, data.timeZone),
      pushes: dateInZone(pushesAt, data.timeZone),
    };
    const updateDate = element("time", updateFormat.format(new Date(latest)));
    updateDate.dateTime = latest;
    updated.replaceChildren("Last report ", updateDate);
    updated.title = data.timeZone;
    updated.hidden = false;
    renderSyncStatus(data.coverage, devices, data.timeZone, account);

    // A provider can retain dates from before the first local report. Never infer
    // observed Git or agent zeroes for these added months.
    localDays = buildDays(full, "");
    const dated = new Map(localDays.map(day => [day.date, day]));
    for (const date of account?.daily.keys() ?? []) {
      if (date > calendarToday || dated.has(date) || account.daily.get(date) === null) continue;
      dated.set(date, { date, label: dayLabel(date), tick: date.endsWith("-01") ? "1" : "",
        commits: null, pushes: null, agents: null, subagents: null, partialMetrics: [] });
    }
    fullDays = withAccountDays([...dated.values()].sort((a, b) => a.date.localeCompare(b.date)), account);
    const monthKeys = new Set([...monthsWithActivity.map(m => m.month), ...fullDays.map(day => day.date.slice(0, 7))]);
    monthKeys.add(calendarToday.slice(0, 7));
    const monthList = [...monthKeys].sort().reverse();
    period.replaceChildren(new Option("Select month…", ""), ...monthList.map(month => new Option(monthLabel(month), month)));
    earliest = monthList.at(-1) + "-01";
    for (const input of [startInput, endInput]) { input.min = earliest; input.max = calendarToday; }
    todayView = selectToday(monthsWithActivity, data, devices, data.timeZone);
    if (!available || !devices.some(([id]) => id === "windows-pc")) {
      todayView.partialMetrics = [...new Set([...todayView.partialMetrics, "agents", "subagents", "tokens"])];
      if (todayView.tokens !== null) todayView.tokensKnowledge = "partial";
    }
    todayView.tokenDescription = todayView.dailyCounters ? "Tokens count observed usage during this window."
      : "Legacy tokens cover sessions started during this window.";
    todayView.stale = Date.now() - Date.parse(todayView.bounds.endAt) > staleAfterMinutes * 60_000;
    todayView.label = `${todayView.stale ? "Reported 24-hour window (stale)" : "Last 24 hours"} · ${updateFormat.format(new Date(todayView.bounds.startAt))} – ${updateFormat.format(new Date(todayView.bounds.endAt))}`;
  }
  function changeScope(focusDay) {
    const project = projectFilter.value, device = deviceFilter.value;
    scope = project || device ? dashboardScope(data, devices, device, project) : full;
    allDays = scope === full ? fullDays : buildDays(scope, project);
    renderHeatmap(allDays, calendarToday, data.timeZone, openDay, scope === full && account, focusDay);
  }
  loadSnapshot();
  changeScope();
  const resolveSelection = (next, start, end) => next === "24h" ? todayView.bounds
    : next === "today" ? resolveRange("today", earliest, calendarToday)
    : resolveRange(next, earliest, calendarToday, start, end);
  let selection = "all";
  let bounds = resolveSelection("all");
  function readRange(params) {
    const requested = params.has("start") || params.has("end") ? "custom"
      : params.get("range") ?? params.get("month") ?? "all";
    try {
      bounds = resolveSelection(requested, params.get("start"), params.get("end"));
      selection = requested;
    } catch {
      selection = "all";
      bounds = resolveSelection(selection);
    }
  }
  readRange(new URLSearchParams(location.search));
  function openDay(date) {
    if (date < bounds.start || date > bounds.end || selection === "24h") applyPeriod("custom", date, date);
    historyView.openDate(date);
  }
  const chartViewport = document.querySelector(".activity .plot-scroll");
  if (chartViewport) attachPlotScrollbar(chartViewport, "Activity over time");
  const explorer = createMetricExplorer({
    months: scope.months, days: allDays, latestDate: calendarToday, metrics, today: todayView,
    onDay: openDay, onRange: applyPeriod,
    charts: document.querySelector(".charts"),
  });
  let projects = [];
  let series = [];
  let currentSelection;
  function renderPeriod(refresh = false) {
    const isToday = selection === "24h";
    const limited = scope !== full;
    if (limited && isToday) { applyPeriod("today"); return; }
    const inRange = interval => selectRange(scope.months, allDays, interval, through.today);
    const selected = isToday ? todayView : inRange(bounds);
    const official = !isToday && !limited ? account : null;
    const headline = tokenHeadline(selected, official, selection);
    const prior = previousRange(bounds, selection, calendarToday, earliest);
    const priorData = prior && inRange(prior);
    function countProjects(months, totals) {
      const n = combineProjects(months).filter(p => p.name !== unassigned && (p.activity.length ||
        p.aiDays.some(day => day.agents > 0 || day.subagents > 0 || day.tokens > 0))).length;
      return n || (totals && totals.commits == null && totals.pushes == null ? null : 0);
    }
    const comparison = prior && {
      open: prior.open, partial: priorData.partialMetrics,
      values: {...priorData.totals, tokens:priorData.tokens, projects:countProjects(priorData.months, priorData.totals)},
    };
    const scopeLabel = [projectFilter.value, deviceFilter.value ? deviceName(deviceFilter.value) + " · shared GitHub" : "All devices"].filter(Boolean).join(" · ");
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
    const stale = scope.sources.filter(s => !s.syncedAt || Date.now()-Date.parse(s.syncedAt) >= staleAfterMinutes*60000);
    // Project observations stay local, including their own quality and freshness.
    const projectDays = official ? selectRange([], localDays, bounds, calendarToday) : selected;
    for (const p of projects) {
      p.aiPartial = projectDays.partialMetrics.includes("tokens") || scope.sources.some(s => !s.months.some(m => m.projectDays));
      p.aiStale = projectDays.days.some(day => day.staleMetrics?.length);
    }
    const captions = [label];
    if (isToday) captions.push(selected.reason || todayView.tokenDescription);
    else {
      if (prior) captions.push((prior.open ? "In progress · prior dates " : "vs ") + dayLabel(prior.start) + " – " + dayLabel(prior.end));
      if (stale.length) captions.push(stale.map(s => deviceName(s.id)).join(", ") + " " + (stale[0].syncedAt ? "stale" : "unavailable"));
      if (!selected.dailyTokens && selected.tokens != null) captions.push("Monthly tokens only");
      if (projectFilter.value === unassigned) captions.push("No public project match");
      else if (projectFilter.value) captions.push("Only attributable AI activity");
      if (deviceFilter.value) captions.push("GitHub totals shared across devices");
    }
    caption.textContent = captions.join(" · ");
    const provenance = document.querySelector("#token-source");
    if (provenance) {
      provenance.replaceChildren();
      if (official) {
        provenance.append(element("strong", "Codex account"), official.last
          ? " · Reported through " + dayLabel(official.last) : " · Daily usage unavailable");
        const recent = recentObservations(localDays, official, bounds);
        if (recent) {
          const dates = recent.start === recent.end ? dayLabel(recent.start) : dayLabel(recent.start) + " – " + dayLabel(recent.end);
          const quality = [recent.partial && "partial", recent.stale && "stale"].filter(Boolean);
          provenance.append(" · ", element("span", number.format(recent.tokens) + " local tokens", "recent-usage"),
            " on " + dates + " (separate" + (quality.length ? ", " + quality.join(", ") : "") + ")");
        }
      } else {
        provenance.append(element("strong", "Local token observations"), isToday || limited ? "" : " · Account report unavailable");
      }
      provenance.append(" · Pushes include branch creation and deletion");
    }
    const active = activeDays(selected.days);
    document.querySelector("#active-days").textContent = active === null ? "Git days unavailable" : number.format(active) + " active Git " + (active === 1 ? "day" : "days");
    chartPeriod.textContent = `${monthly ? "Monthly" : "Daily"} totals`;
    period.value = /^\d{4}-\d{2}$/.test(selection) ? selection : "";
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
    trends.projects = monthTrends.map(month => ({ label: monthLabel(month.month), value: countProjects([month]) }));
    renderMetrics(selected.totals, headline, selected.partialMetrics, isToday ? todayView.projectCount : countProjects(selected.months, selected.totals), trends, comparison);
    explorer.refresh(bounds, { months:scope.months, days:allDays, today:limited ? null : todayView,
      selection, latestDate:calendarToday, scopeLabel, account:limited ? null : account, refresh });
    renderChart(series, isToday ? null : openDay);
    currentSelection = selected;
    historyView.render(selected, refresh);
    renderAI(document.querySelector("#ai-usage"), {
      days:selected.days, usageHistory:data.usageHistory, bounds, timeZone:data.timeZone, onDay:openDay, rolling:isToday, account:official, all:selection === "all",
    });
    renderDevices(document.querySelector("#devices"), {
      sources:full.sources, bounds, project:projectFilter.value, timeZone:data.timeZone, rolling:isToday,
      device:deviceFilter.value, onSelect(id) { deviceFilter.value = id; applyScope(); },
    });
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
      for (const [key, input] of [["project",projectFilter],["device",deviceFilter]]) {
        if (input.value) url.searchParams.set(key,input.value);
        else url.searchParams.delete(key);
      }
      history.replaceState(null, "", url);
      activeQuery = location.search;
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
  chartMetric.addEventListener("change", () => renderChart(series, selection === "24h" ? null : openDay));
  function applyScope(reset = false) {
    if (reset) {
      showAllProjects = false;
      projectOrder.value = "commits";
      deviceFilter.value = projectFilter.value = search.value = "";
      document.querySelector("#history-clear").click();
    }
    changeScope();
    applyPeriod(reset ? "all" : selection === "24h" ? "today" : selection, bounds.start, bounds.end);
  }
  projectFilter.onchange = deviceFilter.onchange = () => applyScope();
  document.querySelector("#clear-scope").onclick = () => applyScope(true);
  let activeQuery = location.search;
  window.addEventListener("popstate", () => {
    if (activeQuery === location.search) {
      historyView.render(currentSelection);
      return;
    }
    activeQuery = location.search;
    const params = new URLSearchParams(location.search);
    restoreScope(params);
    readRange(params);
    changeScope();
    renderPeriod();
  });
  projectOrder.onchange = () => renderProjects(projects);
  search.addEventListener("input", () => renderProjects(projects));
  document.querySelector("#show-projects").addEventListener("click", () => {
    showAllProjects = !showAllProjects; renderProjects(projects);
  });
  dashboard.hidden = false;
  renderPeriod();
  const updateReport = initializeGtaReport(fullDays, calendarToday, chartLabels);
  watchFeeds(data, devices, (next, companions, reachable = true) => {
    const focused = document.activeElement;
    const [x, y] = [scrollX, scrollY];
    const plotScroll = chartViewport?.scrollLeft;
    const chartPoint = chart.querySelector('[aria-pressed="true"]')?.dataset.chartPoint;
    const day = document.querySelector("#day-date")?.dateTime;
    const dayAtEnd = day === calendarToday;
    const openProjects = new Set([...projectsContainer.querySelectorAll("details[open]")].map(el => el.dataset.project));
    const project = focused.closest(".project")?.dataset.project;
    const draft = !custom.hidden && [startInput.value, endInput.value];
    const windowLength = document.querySelector(".ai-allowance select")?.value;
    const slider = document.querySelector(".ai-window-plot input");
    const reading = slider && slider.value !== slider.max ? slider.value : null;

    data = next;
    devices = companions;
    available = reachable;
    loadSnapshot();
    readRange(new URLSearchParams(location.search));
    changeScope(dayAtEnd ? null : day);
    renderPeriod(true);
    updateUsage?.(data.usageRemaining);
    updateReport?.(fullDays, calendarToday);

    // Reuse controls with permanent IDs. Restore the transient ones by their
    // semantic key, never by a position that might now belong to another row.
    if (draft) {
      [startInput.value, endInput.value] = draft;
      custom.hidden = false;
      document.querySelector('[data-period="custom"]').setAttribute("aria-expanded", "true");
    }
    const duration = document.querySelector(".ai-allowance select");
    if (duration && windowLength && [...duration.options].some(o => o.value === windowLength)) {
      duration.value = windowLength;
      duration.onchange();
    }
    const picker = document.querySelector(".ai-window-plot input");
    if (picker && reading !== null) {
      picker.value = reading;
      picker.oninput();
    }
    let replacement;
    for (const item of projectsContainer.querySelectorAll("details")) {
      if (openProjects.has(item.dataset.project)) item.open = true;
      if (item.dataset.project === project) replacement = item.querySelector("summary");
    }
    if (chartPoint) chart.querySelector('[data-chart-point="' + CSS.escape(chartPoint) + '"]')?.click();
    if (!focused.isConnected) {
      for (const key of ["data-device", "data-explorer-metric", "data-heatmap-date", "data-chart-point", "data-gta-metric", "href", "aria-label"]) {
        if (!focused.hasAttribute(key)) continue;
        replacement ??= document.querySelector('[' + key + '="' + CSS.escape(focused.getAttribute(key)) + '"]');
      }
      replacement?.focus({ preventScroll: true });
    }
    if (chartViewport) chartViewport.scrollLeft = plotScroll;
    window.scrollTo({ left: x, top: y, behavior: "instant" });
  }, available);
  status.hidden = true;
  document.querySelectorAll("[data-dashboard-link]").forEach((link) => { link.hidden = false; });
  if (location.hash && location.hash !== "#gta-story") {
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
