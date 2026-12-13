import { mergeTokenDays, validDate } from "./date-ranges.js?v=4";
import { deviceName, projectRows, unassigned } from "./scope.js?v=1";

const measured = value => Number.isSafeInteger(value) && value >= 0;
const number = new Intl.NumberFormat("en-US");
const day = 86_400_000;

function localDate(at, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(at);
  return ["year", "month", "day"].map(key => parts.find(part => part.type === key).value).join("-");
}

// A device can report measured Codex counts, never the origin of GitHub work.
export function deviceTotals(source, { bounds, project, timeZone, now = Date.now() }) {
  const { start, end } = bounds;
  const days = (Date.parse(end) - Date.parse(start)) / day + 1;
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
  for (const month of months) {
    for (const row of month.agentDays ?? []) {
      if (!validDate(row.localDate) || !row.localDate.startsWith(month.month + "-")
        || row.localDate < start || row.localDate > end) continue;
      for (const key of ["agents", "subagents"]) {
        if (measured(row[key])) agents[key] = (agents[key] ?? 0) + row[key];
      }
    }
  }
  const stale = state !== "Current" && end >= through;
  return {
    ...agents, state, days, measuredDays, tokens: tokenTotal,
    tokensPartial: tokenTotal !== null && (partial || measuredDays < days || stale),
    agentsPartial: !covered || start < from || end > through || stale,
  };
}

function node(tag, className, text) {
  const item = document.createElement(tag);
  item.className = className;
  if (text != null) item.textContent = text;
  return item;
}

export function renderDevices(container, { sources, bounds, project, timeZone, rolling, onSelect, device }) {
  const heading = node("h2", "", "Codex by device");
  heading.id = "devices-title";
  container.setAttribute("aria-labelledby", heading.id);
  const header = node("div", "section-header");
  const link = node("a", "device-link", "Data status");
  link.href = "#sync-title";
  header.append(heading, link);
  const caption = node("p", "caption");
  container.replaceChildren(header, caption);
  if (rolling) {
    caption.textContent = "Choose a calendar range to compare devices. Last 24 hours uses a shared reporting window.";
    return;
  }
  const date = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  const range = date.formatRange(Date.parse(bounds.start), Date.parse(bounds.end));
  caption.textContent = [range, project, "GitHub counts are shared across devices"].filter(Boolean).join(" · ");
  const time = new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });
  const grid = node("div", "device-grid");
  for (const source of sources) {
    const totals = deviceTotals(source, { bounds, project, timeZone });
    const name = deviceName(source.id);
    const selected = device === source.id;
    const card = node("article", "device-card");
    const button = node("button", "device-toggle", selected ? "Show all" : "Filter");
    button.type = "button";
    button.dataset.device = source.id;
    button.setAttribute("aria-label", selected ? "Show all Codex devices" : "Filter Codex activity to " + name);
    button.addEventListener("click", () => {
      onSelect(selected ? "" : source.id);
      // Applying a filter re-renders every card. Keep keyboard focus on this device.
      [...container.querySelectorAll(".device-toggle")].find(el => el.dataset.device === source.id)?.focus({ preventScroll: true });
    });
    const top = node("div", "device-header");
    top.append(node("h3", "", name), button);
    const stamp = node("p", "device-stamp");
    stamp.dataset.state = totals.state;
    stamp.append(node("strong", "", totals.state));
    if (totals.state !== "Unavailable") {
      const instant = node("time", "", time.format(Date.parse(source.syncedAt)));
      instant.dateTime = source.syncedAt;
      stamp.append(" · ", instant);
    }
    const values = node("dl", "device-values");
    for (const [key, title] of [["tokens", "Tokens"], ["agents", "Agents"], ["subagents", "Subagents"]]) {
      const field = node("div", "");
      const value = totals[key];
      const amount = node("dd", "", value === null ? "Unavailable" : number.format(value));
      if (value === null) amount.className = "device-unknown";
      else if (key === "tokens" ? totals.tokensPartial : totals.agentsPartial) {
        amount.append(node("span", "", "Partial"));
      }
      field.append(node("dt", "", title), amount);
      values.append(field);
    }
    const coverage = node("div", "device-coverage");
    const label = totals.measuredDays + " of " + totals.days + " days with token data";
    const track = node("span", "device-track");
    const ink = node("span", "");
    ink.style.width = 100 * totals.measuredDays / totals.days + "%";
    track.append(ink);
    coverage.append(track, label);
    card.toggleAttribute("data-selected", selected);
    card.append(top, stamp, values, coverage);
    grid.append(card);
  }
  container.append(grid);
}

export function setupReports() {
  const section = document.querySelector("#reports");
  if (!section || section.querySelector(".report-scope")) return;
  const report = section.querySelector("#gta-report");
  if (!report) return;
  const scope = node("p", "caption report-scope",
    "All projects and devices · Sep 19 – Nov 18, 2026 compared with Nov 19 onward · Independent of dashboard filters");
  report.before(scope);
  const top = node("a", "device-link report-return", "Back to overview ↑");
  top.href = "#summary-title";
  section.append(top);
}
