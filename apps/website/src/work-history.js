import { validDate } from "./date-ranges.js?v=4";
import { svgNode } from "./metric-explorer.js?v=13";

const pageSize = 24;
const number = new Intl.NumberFormat("en-US");
const dateLabel = new Intl.DateTimeFormat("en-US", {
  weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
});
const commitUrl = /^https:\/\/github\.com\/[a-z0-9-]+\/[a-z0-9_.-]+\/commit\/[0-9a-f]{40,64}$/i;
const labels = { commit: "Commit", push: "Push" };
export function gitDescription(event) {
  if (event.kind === "commit") return event.subject || "Commit";
  switch (event.gitKind) {
    case "force_push": return "Force push";
    case "branch_creation": return "Branch created";
    case "branch_deletion": return "Branch deleted";
    default: return event.subject || "Push observed";
  }
}
const measures = [["tokens", "Local tokens"], ["agents", "Agents"], ["subagents", "Subagents"]];
const measured = value => Number.isSafeInteger(value) && value >= 0;

function dailyMeasures(day) {
  return measures.map(([key, label]) => {
    const partial = day.partialMetrics?.includes(key) || (key === "tokens" && day.tokensKnowledge === "partial");
    const value = measured(day[key]) ? number.format(day[key]) + (partial ? " (partial)" : "") : "unavailable";
    const description = key === "tokens" && day.tokenSource === "account" ? "Account tokens" : label;
    return { key, description, value };
  });
}

function staleCodex(day) {
  return measures.some(([key]) => day.staleMetrics?.includes(key));
}

function dailySummary(day) {
  const counts = dailyMeasures(day).map(({ description, value }) => description + " " + value);
  if (staleCodex(day)) counts.push("Stale report");
  return counts.join(" · ");
}

// Git observations arrive deduplicated. Keep distinct pushes, even those with identical public text.
export function historyRows({ months, days }) {
  const rows = [];
  for (const month of months) {
    for (const project of month.projects) {
      for (const event of project.activity) {
        const { date, kind, occurredAt, url } = event;
        if (!validDate(date) || !["commit", "push"].includes(kind)) continue;
        const instant = typeof occurredAt === "string" && /T.*Z$/.test(occurredAt)
          && validDate(occurredAt.slice(0, 10)) ? Date.parse(occurredAt) : NaN;
        const row = {
          date, kind, project: project.name, subject: gitDescription(event),
          at: Number.isFinite(instant) ? instant : null,
        };
        if (kind === "commit" && typeof url === "string" && commitUrl.test(url)) row.url = url;
        rows.push(row);
      }
    }
  }
  for (const day of days) {
    if (!measures.some(([key]) => measured(day[key]))) continue;
    rows.push({ date: day.date, kind: "codex", subject: dailySummary(day), at: null });
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date)
    || (a.kind === "codex") - (b.kind === "codex")
    || (b.at ?? -Number.MAX_VALUE) - (a.at ?? -Number.MAX_VALUE));
}

export function filterHistory(rows, { date, kind, query = "" }) {
  const text = query.trim().toLowerCase();
  return rows.filter(row => (!date || row.date === date) && (!kind || row.kind === kind)
    && (!text || [row.project, row.id, row.subject, row.kind].some(value => value?.toLowerCase().includes(text))));
}

export function historyUrl(href, date) {
  const url = new URL(href);
  if (validDate(date)) {
    url.searchParams.set("day", date);
    url.hash = "work-history";
  } else url.searchParams.delete("day");
  return url;
}

function node(tag, className, text) {
  const item = document.createElement(tag);
  item.className = className;
  if (text != null) item.textContent = text;
  return item;
}

// Adjacent Git events can share a display row without assuming which commit a push contained.
export function historyMoments(rows) {
  const moments = [];
  for (const row of rows) {
    const last = moments.at(-1);
    const first = last?.[0];
    if (Number.isFinite(row.at) && Number.isFinite(first?.at)
      && row.kind !== "codex" && first.kind !== "codex" && row.date === first.date
      && (row.id ?? row.project) === (first.id ?? first.project)
      && Math.floor(row.at / 60000) === Math.floor(first.at / 60000)) last.push(row);
    else moments.push([row]);
  }
  return moments;
}

// Use the same wall clock as the event list. A repeated hour shares slots on the 24-hour axis.
function quarterHour(timeZone) {
  const clock = new Intl.DateTimeFormat("en-US", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone });
  return at => {
    const [hour, minute] = clock.format(at).split(":").map(Number);
    return hour * 4 + Math.floor(minute / 15);
  };
}

export function historyBins(rows, timeZone) {
  const index = quarterHour(timeZone);
  const bins = Array.from({length: 96}, () => ({ commits: 0, pushes: 0 }));
  for (const row of rows) {
    if (!Number.isFinite(row.at) || row.kind === "codex") continue;
    bins[index(row.at)][row.kind === "commit" ? "commits" : "pushes"]++;
  }
  return bins;
}

const paths = {
  commit: "M2 12h5m10 0h5M7 12a5 5 0 1 0 10 0 5 5 0 1 0-10 0",
  push: "M12 16V3m-6 6 6-6 6 6M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4",
  lock: "M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3",
  open: "M6 18 18 6M7 6h11v11",
  expand: "m8 5 7 7-7 7",
};
function icon(name) {
  const svg = svgNode("svg", { viewBox: "0 0 24 24", "aria-hidden": true });
  svg.append(svgNode("path", { d: paths[name] }));
  return svg;
}

const series = { commit: "commits", push: "pushes", codex: "tokens" };
function countLabel(kind, n) {
  return number.format(n) + " " + (n === 1 ? kind : series[kind]);
}

function counts(rows, partial = []) {
  const wrap = node("span", "history-counts");
  for (const kind of ["commit", "push"]) {
    const n = rows.filter(row => row.kind === kind).length;
    if (!n) continue;
    const badge = node("span", "history-badge");
    badge.dataset.series = series[kind];
    badge.append(icon(kind), number.format(n), node("span", "history-unit", n === 1 ? kind : series[kind]));
    if (partial.includes(series[kind])) {
      const mark = node("sup", "", "*");
      mark.title = "Partial count";
      badge.append(mark);
    }
    wrap.append(badge);
  }
  return wrap;
}

function dayPlot(rows, timeZone) {
  const plot = node("div", "history-plot");
  const bins = historyBins(rows, timeZone);
  const peak = Math.max(...bins.flatMap(b => [b.commits, b.pushes]));
  plot.setAttribute("role", "img");
  plot.setAttribute("aria-label", "Timed Git events in 15-minute intervals, commits above and pushes below.");
  bins.forEach((bin, index) => {
    const slot = node("span", "history-slot");
    const hour = Math.floor(index / 4);
    const minute = String(index % 4 * 15).padStart(2, "0");
    slot.dataset.slot = index;
    slot.dataset.time = (hour % 12 || 12) + ":" + minute + (hour < 12 ? " AM" : " PM");
    slot.dataset.counts = ["commit", "push"].filter(kind => bin[series[kind]])
      .map(kind => countLabel(kind, bin[series[kind]])).join(" · ");
    for (const key of ["commits", "pushes"]) {
      if (!bin[key]) continue;
      const bar = node("i");
      bar.dataset.series = key;
      bar.style.setProperty("--level", bin[key] / peak);
      slot.append(bar);
    }
    plot.append(slot);
  });
  const axis = node("div", "history-axis");
  for (const label of ["12 AM", "6 AM", "12 PM", "6 PM", "12 AM"]) axis.append(node("span", "", label));
  plot.append(axis);
  return plot;
}

function dayGroup(date, rows, day, timeZone) {
  const group = node("div", "history-group");
  group.dataset.date = date;
  const header = node("div", "history-day-head");
  const heading = node("h3", "history-date");
  const time = node("time", "", dateLabel.format(new Date(date + "T00:00:00Z")));
  time.dateTime = date;
  heading.append(time);
  header.append(heading);
  const git = rows.filter(row => row.kind !== "codex");
  if (git.length) {
    header.append(counts(git, day?.partialMetrics));
    const timed = git.filter(row => row.at !== null);
    if (timed.length) {
      header.append(dayPlot(timed, timeZone));
      if (timed.length < git.length) {
        header.append(node("span", "history-gaps", number.format(git.length - timed.length) + " without timestamps"));
      }
    } else header.append(node("span", "history-untimed", "Times unavailable"));
  } else group.classList.add("history-daily");
  group.append(header, node("ol", "history-events"));
  return group;
}

function timestamp(row, clock) {
  if (row.at === null) return node("span", "history-at", row.kind === "codex" ? "Daily" : "No time");
  const time = node("time", "history-at", clock.format(row.at));
  time.dateTime = new Date(row.at).toISOString();
  return time;
}

function hasDetail(row) {
  return row.url || row.subject !== (row.kind === "commit" ? "Commit" : "Push observed");
}

function subject(row) {
  const label = node(row.url ? "a" : "span", "event-subject", row.subject);
  if (row.url) {
    label.href = row.url;
    label.append(icon("open"));
  }
  return label;
}

function dailyMetrics(day) {
  const list = node("span", "history-metrics");
  for (const { key, description, value } of dailyMeasures(day)) {
    const item = node("span");
    item.dataset.series = key;
    item.append(node("span", "", description), " ", node("b", "", value));
    list.append(item);
  }
  if (staleCodex(day)) list.append(node("span", "history-stale", "Stale report"));
  return list;
}

function momentItem(moment, clock, seconds, day) {
  const [row] = moment;
  const item = node("li", "history-event");
  const multiple = moment.length > 1;
  const line = node(multiple ? "summary" : "div", "history-line");
  line.append(timestamp(row, clock));
  const marker = node("span", "history-node");
  marker.dataset.series = moment.some(r => r.kind === "commit") ? "commits" : series[row.kind];
  if (multiple && moment.some(r => r.kind !== row.kind)) marker.classList.add("history-mixed");
  line.append(marker);
  if (row.kind === "codex") {
    line.append(node("strong", "history-codex", "Codex"), dailyMetrics(day));
  } else {
    const project = node("strong", "history-project", row.project);
    if (row.id.startsWith("Private project ")) {
      project.append(icon("lock"));
      project.setAttribute("aria-label", row.project + " (private)");
      project.title = "Private project";
    }
    line.append(project);
    const preview = moment.find(hasDetail);
    if (preview) line.append(multiple ? node("span", "event-subject", preview.subject) : subject(preview));
    line.append(counts(moment));
  }
  if (multiple) {
    const details = node("details", "history-stack");
    line.append(icon("expand"));
    const list = node("ol", "history-records");
    for (const event of moment) {
      const record = node("li");
      const kind = node("span", "history-kind", labels[event.kind]);
      kind.dataset.series = series[event.kind];
      kind.prepend(icon(event.kind));
      record.append(timestamp(event, seconds), kind);
      if (hasDetail(event)) record.append(subject(event));
      list.append(record);
    }
    details.append(line, list);
    item.append(details);
  } else item.append(line);
  return item;
}

export function createWorkHistory(container, timeZone, projectLabel = name => name) {
  const format = { hour: "numeric", minute: "2-digit", timeZone };
  const clock = new Intl.DateTimeFormat("en-US", format);
  const slotIndex = quarterHour(timeZone);
  const seconds = new Intl.DateTimeFormat("en-US", { ...format, second: "2-digit" });
  container.setAttribute("aria-labelledby", "work-history-title");
  container.innerHTML = `
    <div class="dashboard-heading">
      <h2 class="dashboard-title" id="work-history-title">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4v6h6M3.4 10a9 9 0 1 1 .6 6M12 7v5l3.5 2"/></svg>
        Work history
      </h2>
      <span id="history-count" role="status"></span>
      <div class="panel-segments" id="history-kind" role="group" aria-label="Activity">
        <button type="button" data-kind="" aria-pressed="true">All</button>
        <button type="button" data-kind="commit" data-series="commits" aria-pressed="false">Commits</button>
        <button type="button" data-kind="push" data-series="pushes" aria-pressed="false">Pushes</button>
        <button type="button" data-kind="codex" data-series="tokens" aria-pressed="false">Codex</button>
      </div>
      <label class="field history-search">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
        <input type="search" id="history-query" aria-label="Search projects, commits or activity" placeholder="Search history">
      </label>
      <input type="date" id="history-day" aria-label="Filter history by day">
      <button type="button" id="history-clear" aria-label="Clear filters" title="Clear filters">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4v6h6M3.4 10a9 9 0 1 1 .6 6"/></svg>
      </button>
    </div>
    <div class="history-meta"><span id="history-zone"></span><span id="history-quality"></span></div>
    <div class="history-groups" id="history-results"></div>
    <div class="history-pagination">
      <button type="button" id="history-more" aria-controls="history-results" hidden></button>
      <button type="button" id="history-less" aria-controls="history-results" hidden>Show less</button>
    </div>`;
  const $ = selector => container.querySelector(selector);
  const query = $("#history-query"), date = $("#history-day"), kinds = $("#history-kind");
  const groups = $(".history-groups"), more = $("#history-more"), less = $("#history-less");
  less.append(icon("expand"));
  let rows = [], moments = [], days = new Map(), byDate = new Map();
  let source = "", range, historyOptions;
  let kind = "", shown = 0, entries = 0, total = 0;

  function appendPage(limit = pageSize) {
    const start = shown;
    let first;
    for (const moment of moments.slice(start, start + limit)) {
      const day = moment[0].date;
      let group = groups.lastElementChild;
      if (group?.dataset.date !== day) {
        group = dayGroup(day, byDate.get(day), days.get(day), timeZone);
        groups.append(group);
      }
      const item = momentItem(moment, clock, seconds, days.get(day));
      if (moment[0].at !== null) item.dataset.slot = slotIndex(moment[0].at);
      if (item.firstElementChild.matches("details")) {
        item.dataset.moment = JSON.stringify([day, moment[0].id, moment[0].at]);
      }
      first ??= item;
      group.lastElementChild.append(item);
      entries += moment.length;
      shown++;
    }
    more.hidden = shown === moments.length;
    less.hidden = shown <= pageSize;
    more.replaceChildren("Show more · " + number.format(total - entries) + " remaining", icon("expand"));
    $("#history-count").textContent = number.format(total) + (total === 1 ? " entry" : " entries");
    if (start && first) {
      first.tabIndex = -1;
      first.focus();
    }
  }

  function refresh(keepPage = false) {
    const limit = keepPage ? Math.max(1, Math.ceil(shown / pageSize)) * pageSize : pageSize;
    const matches = filterHistory(rows, { query: query.value, date: date.value, kind });
    // Daily totals and plots describe all matches, even when the list spans pages.
    byDate = new Map();
    for (const row of matches) {
      if (!byDate.has(row.date)) byDate.set(row.date, []);
      byDate.get(row.date).push(row);
    }
    moments = historyMoments(matches);
    total = matches.length;
    shown = entries = 0;
    for (const button of kinds.children) button.setAttribute("aria-pressed", String(kind === button.dataset.kind));
    $("#history-clear").disabled = !(kind || date.value || query.value);
    const partial = matches.some(row => row.project && days.get(row.date)?.partialMetrics?.includes(series[row.kind]));
    const period = date.value ? dateLabel.format(new Date(date.value)) : historyOptions.period;
    $("#history-zone").textContent = [period, historyOptions.filters, timeZone,
      kind === "codex" ? source + " · Daily active sessions" : "15 min intervals"].filter(Boolean).join(" · ");
    const gitKeys = kind ? [series[kind]] : ["commits", "pushes"];
    const staleGit = [...days.values()].some(day => gitKeys.some(key => day.staleMetrics?.includes(key)));
    $("#history-quality").textContent = [partial && "* Partial counts", kind !== "codex" && staleGit && "Stale GitHub report"]
      .filter(Boolean).join(" · ");
    const expanded = new Map();
    if (keepPage) {
      for (const details of groups.querySelectorAll("details[open], details:focus-within")) {
        expanded.set(details.parentElement.dataset.moment, {
          open: details.open, restoreFocus: details.contains(document.activeElement),
        });
      }
    }
    groups.replaceChildren();
    if (!matches.length) groups.append(node("p", "history-empty", "No published entries for these filters."));
    appendPage(limit);
    if (expanded.size) {
      for (const details of groups.querySelectorAll("details")) {
        const state = expanded.get(details.parentElement.dataset.moment);
        if (!state) continue;
        details.open = state.open;
        if (state.restoreFocus) details.querySelector("summary").focus({ preventScroll: true });
      }
    }
  }

  // A day link inspects a calendar date without rewriting the dashboard's
  // range. Clearing the date restores that range, including a rolling window.
  function showDate(day, keepPage = false) {
    date.value = day;
    const scope = day ? historyOptions.selectDay(day) : range;
    source = scope.days.some(d => d.tokenSource === "account") ? "Codex account dates" : "Local token observations";
    rows = historyRows(scope).map(row => row.project ? { ...row, project: projectLabel(row.project), id: row.project } : row);
    days = new Map(scope.days.map(d => [d.date, d]));
    refresh(keepPage);
  }
  function resetFilters(day) {
    query.value = kind = "";
    showDate(day);
  }

  // Link a quarter-hour in the day overview to every visible event in that interval.
  function highlight(target) {
    const item = target?.closest?.("[data-slot]");
    const group = item?.closest(".history-group");
    for (const active of groups.querySelectorAll(".history-highlight")) active.classList.remove("history-highlight");
    if (!group) return;
    for (const match of group.querySelectorAll('[data-slot="' + item.dataset.slot + '"]')) {
      match.classList.add("history-highlight");
    }
  }
  groups.addEventListener("pointerover", event => highlight(event.target));
  groups.addEventListener("pointerleave", () => highlight(document.activeElement));
  groups.addEventListener("focusin", event => highlight(event.target));
  groups.addEventListener("focusout", () => highlight(null));

  more.addEventListener("click", () => appendPage());
  less.addEventListener("click", () => {
    refresh();
    container.focus({ preventScroll: true });
    container.scrollIntoView({ block: "start" });
  });
  query.addEventListener("input", () => refresh());
  kinds.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button) return;
    kind = button.dataset.kind;
    refresh();
  });
  date.addEventListener("change", () => {
    if (!date.reportValidity()) return;
    history.replaceState(history.state, "", historyUrl(location.href, date.value));
    showDate(date.value);
  });
  $("#history-clear").addEventListener("click", () => {
    history.replaceState(history.state, "", historyUrl(location.href, ""));
    const focused = document.activeElement === $("#history-clear");
    resetFilters("");
    if (focused) query.focus({ preventScroll: true });
  });
  return {
    render(scope, options, keepPage = false) {
      range = scope;
      historyOptions = options;
      date.min = options.earliest;
      date.max = options.latest;
      const day = new URL(location.href).searchParams.get("day");
      const valid = validDate(day) && day >= date.min && day <= date.max;
      if (day && !valid) history.replaceState(history.state, "", historyUrl(location.href, ""));
      showDate(valid ? day : "", keepPage);
    },
    openDate(day) {
      if (!validDate(day)) return;
      const url = historyUrl(location.href, day);
      if (url.href !== location.href) history.pushState(history.state, "", url);
      resetFilters(day);
      container.focus({ preventScroll: true });
      container.scrollIntoView({ block: "start" });
    },
  };
}
