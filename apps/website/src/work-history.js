import { validDate } from "./date-ranges.js?v=4";

const pageSize = 24;
const number = new Intl.NumberFormat("en-US");
const dateLabel = new Intl.DateTimeFormat("en-US", {
  weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
});
const commitUrl = /^https:\/\/github\.com\/[a-z0-9-]+\/[a-z0-9_.-]+\/commit\/[0-9a-f]{40,64}$/i;
const labels = { commit: "Commit", push: "Push", codex: "Codex" };
export function gitDescription(event) {
  if (event.kind === "commit") return event.subject || "Commit";
  switch (event.gitKind) {
    case "force_push": return "Force push";
    case "branch_creation": return "Branch created";
    case "branch_deletion": return "Branch deleted";
    default: return event.subject || "Push observed";
  }
}
const measures = [["tokens", "Tokens"], ["agents", "Agents"], ["subagents", "Subagents"]];
const measured = value => Number.isSafeInteger(value) && value >= 0;

function dailySummary(day) {
  const counts = measures.map(([key, label]) => {
    const partial = day.partialMetrics?.includes(key) || (key === "tokens" && day.tokensKnowledge === "partial");
    const value = measured(day[key]) ? number.format(day[key]) + (partial ? " (partial)" : "") : "unavailable";
    const description = key === "tokens" && day.tokenSource === "account" ? "Account tokens" : label;
    return description + " " + value;
  });
  if (day.staleMetrics?.length) counts.push("Stale report");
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

export function createWorkHistory(container, timeZone, projectLabel = name => name) {
  const clock = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone });
  container.setAttribute("aria-labelledby", "work-history-title");
  container.innerHTML = `
    <div class="section-header">
      <h2 id="work-history-title">Work history</h2>
      <p class="caption" id="history-count" role="status"></p>
    </div>
    <div class="history-filters">
      <label class="field">Search <input type="search" id="history-query" placeholder="Project, commit or activity"></label>
      <label class="field">Day <input type="date" id="history-day"></label>
      <label class="field">Activity <select id="history-kind">
        <option value="">All activity</option><option value="commit">Commits</option>
        <option value="push">Pushes</option><option value="codex">Codex summaries</option>
      </select></label>
      <button type="button" id="history-clear">Clear filters</button>
    </div>
    <p class="caption" id="history-zone"></p>
    <div class="history-groups"></div>
    <button type="button" id="history-more" hidden></button>`;
  const $ = selector => container.querySelector(selector);
  const query = $("#history-query"), date = $("#history-day"), kind = $("#history-kind");
  const groups = $(".history-groups"), more = $("#history-more");
  let rows = [], matches = [], shown = 0;

  function appendPage(limit = pageSize) {
    const start = shown;
    let first;
    for (const row of matches.slice(start, start + limit)) {
      let group = groups.lastElementChild;
      if (group?.dataset.date !== row.date) {
        group = node("div", "history-group");
        group.dataset.date = row.date;
        const heading = node("h3", "history-date");
        const time = node("time", "", dateLabel.format(new Date(row.date + "T00:00:00Z")));
        time.dateTime = row.date;
        heading.append(time);
        group.append(heading, node("ol", "history-events"));
        groups.append(group);
      }
      const item = node("li", "history-event");
      first ??= item;
      const label = node("span", "history-kind", labels[row.kind]);
      if (row.at !== null) {
        const time = node("time", "history-at", clock.format(row.at));
        time.dateTime = new Date(row.at).toISOString();
        label.append(time);
      }
      const detail = node("div", "history-detail");
      if (row.project) detail.append(node("strong", "history-project", row.project));
      const subject = node(row.url ? "a" : "span", "event-subject", row.subject);
      if (row.url) subject.href = row.url;
      detail.append(subject);
      item.append(label, detail);
      group.lastElementChild.append(item);
      shown++;
    }
    const remaining = matches.length - shown;
    more.hidden = remaining === 0;
    more.textContent = "Show " + Math.min(remaining, pageSize) + " more";
    $("#history-count").textContent = matches.length
      ? number.format(shown) + " of " + number.format(matches.length) + (matches.length === 1 ? " entry" : " entries")
      : "No matching entries";
    if (start && first) {
      first.tabIndex = -1;
      first.focus();
    }
  }

  function refresh(keepPage = false) {
    const limit = keepPage === true ? Math.max(shown, pageSize) : pageSize;
    matches = filterHistory(rows, { query: query.value, date: date.value, kind: kind.value });
    shown = 0;
    groups.replaceChildren();
    if (!matches.length) groups.append(node("p", "empty", "No published entries for these filters."));
    appendPage(limit);
  }

  function resetFilters(day) {
    date.value = day;
    query.value = kind.value = "";
    refresh();
  }

  more.addEventListener("click", () => appendPage());
  query.addEventListener("input", refresh);
  kind.addEventListener("change", refresh);
  date.addEventListener("change", () => {
    if (!date.reportValidity()) return;
    history.replaceState(history.state, "", historyUrl(location.href, date.value));
    refresh();
  });
  $("#history-clear").addEventListener("click", () => {
    history.replaceState(history.state, "", historyUrl(location.href, ""));
    resetFilters("");
  });
  return {
    render(scope, keepPage = false) {
      const source = scope.days.some(day => day.tokenSource === "account") ? "Codex account dates" : "Local token observations";
      $("#history-zone").textContent = timeZone + " · Newest first · GitHub events · " + source + " · Daily active sessions";
      rows = historyRows(scope).map(row => row.project ? { ...row, project: projectLabel(row.project), id: row.project } : row);
      date.min = scope.days[0]?.date ?? "";
      date.max = scope.days.at(-1)?.date ?? "";
      const day = new URL(location.href).searchParams.get("day");
      date.value = validDate(day) && day >= date.min && day <= date.max ? day : "";
      if (day && !date.value) history.replaceState(history.state, "", historyUrl(location.href, ""));
      refresh(keepPage);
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
