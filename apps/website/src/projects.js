import names from "./project-names.js?v=1";
import { addProjectAI, projectStats } from "./ai-view.js?v=5";
import { unassigned } from "./scope.js?v=2";
import { gitDescription } from "./work-history.js?v=3";
import { svgNode } from "./metric-explorer.js?v=12";
import { validDate } from "./date-ranges.js?v=4";

const privateProject = /^Private project ([0-9a-f]{12})$/;
const githubCommitUrl = /^https:\/\/github\.com\/[a-z0-9-]+\/[a-z0-9_.-]+\/commit\/[0-9a-f]{40,64}$/i;
const number = new Intl.NumberFormat("en-US");
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const dayLabel = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
const dateLabel = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
const labels = { commits: "Commits", pushes: "Pushes", tokens: "Tokens", agents: "Agents", subagents: "Subagents" };

// Apply names at display time only. The opaque feed label remains the identity
// for deduplication, privacy checks, query parameters and project attribution.
export function projectLabel(name, approved = names) {
  const id = privateProject.exec(name)?.[1];
  const alias = id && Object.hasOwn(approved, id) && approved[id];
  return typeof alias === "string" && alias.trim() ? alias.trim() : name;
}

const day = 86_400_000;
function interval({ start, end }) {
  const days = (Date.parse(end) - Date.parse(start)) / day + 1;
  return days <= 70 ? "Daily" : days <= 490 ? "Weekly" : "Monthly";
}

export function projectTimeline(activity, bounds) {
  const group = interval(bounds);
  const byDay = new Map();
  for (const event of activity) {
    if (!["commit", "push"].includes(event.kind)) continue;
    const counts = byDay.get(event.date) ?? { commits: 0, pushes: 0 };
    counts[event.kind === "commit" ? "commits" : "pushes"]++;
    byDay.set(event.date, counts);
  }
  const points = [];
  const end = Date.parse(bounds.end);
  for (let time = Date.parse(bounds.start); time <= end; time += day) {
    const cursor = new Date(time);
    const date = cursor.toISOString().slice(0, 10);
    if (!points.length || group === "Daily" || (group === "Weekly" ? cursor.getUTCDay() === 1 : cursor.getUTCDate() === 1)) {
      points.push({ start: date, end: date, commits: 0, pushes: 0 });
    }
    const bucket = points.at(-1);
    bucket.end = date;
    const counts = byDay.get(date);
    bucket.commits += counts?.commits ?? 0;
    bucket.pushes += counts?.pushes ?? 0;
  }
  return points;
}

function node(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text != null) el.textContent = text;
  return el;
}

function icon(path) {
  const svg = svgNode("svg", { viewBox: "0 0 24 24", "aria-hidden": true });
  svg.append(svgNode("path", { d: path }));
  return svg;
}

// Use only the published label to draw a stable project mark, even after renaming.
function projectMark(name) {
  let seed = 0;
  for (const char of name) seed = (Math.imul(seed, 31) + char.charCodeAt(0)) >>> 0;
  const colors = ["#55e3da", "#ffab76", "#bc98ff", "#78b9ff", "#f48ab4", "#9de879", "#ffdb75", "#929dff"];
  const mark = svgNode("svg", { class: "project-mark", viewBox: "-22 -22 44 44", "aria-hidden": true });
  mark.style.color = colors[((seed ^ (seed >>> 8)) >>> 0) % colors.length];
  const shape = seed >>> 8 & 7;
  if (shape === 1) {
    for (const angle of [0, 120, 240]) {
      mark.append(svgNode("path", { d: "M0 0 16-9V9L0 18Z", transform: "rotate(" + angle + ")", "fill-opacity": .18 + angle / 700 }));
    }
    return mark;
  }
  if (shape === 6) {
    for (const angle of [0, 120, 240]) {
      mark.append(svgNode("ellipse", { rx: 8, ry: 18, transform: "rotate(" + angle + ")", "fill-opacity": .12 }));
    }
    mark.append(svgNode("circle", { r: 3 }));
    return mark;
  }
  const count = [3, 5, 6, 8][seed >> 4 & 3];
  const paths = [
    "M0-18 11-4 0 2-4-6Z",
    "M0-18 8-9 0 1-8-9Z",
    "M0-19 7-8 0-4-7-8Z",
    "M0-19 5-9 0-1-5-9Z",
  ];
  for (let i = 0; i < count; i++) {
    mark.append(svgNode("path", { d: paths[seed >> 7 & 3], transform: "rotate(" + i * 360 / count + ")",
      "fill-opacity": .14 + .52 * i / count }));
  }
  return mark;
}

function identity(name) {
  const wrapper = node("span", "project-id");
  const text = node("span");
  const privateRepo = name.startsWith("Private project ");
  const [owner, repo] = name.split("/");
  const label = projectLabel(name);
  const title = node("strong", "", privateRepo ? label : repo || name);
  title.title = name;
  const sub = node("span", "project-owner");
  sub.append(icon(privateRepo ? "M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3"
    : "M4 5a2 2 0 0 1 2-2h14v14H6a2 2 0 0 0 0 4h14M4 5v14M9 6v6l2-2 2 2V6"), privateRepo ? "Private" : repo ? owner : "Public");
  text.append(title, sub);
  wrapper.append(projectMark(name), text);
  return wrapper;
}

function timeline(project, bounds, maxTotal, partial) {
  const plot = node("span", "project-plot");
  plot.setAttribute("aria-hidden", "true");
  if (!project.activity.length) {
    plot.append(node("span", "project-no-git", "No Git events"));
    return plot;
  }
  if (bounds.start === bounds.end || bounds.startAt) {
    plot.classList.add("project-volume");
    for (const key of ["commits", "pushes"]) {
      const fill = node("i");
      fill.dataset.series = key;
      fill.style.width = 100 * project[key] / maxTotal + "%";
      plot.append(fill);
    }
    return plot;
  }
  const points = projectTimeline(project.activity, bounds);
  const peak = Math.max(1, ...points.map(p => Math.max(p.commits, p.pushes)));
  for (const point of points) {
    const slot = node("span", "project-slot");
    for (const key of ["commits", "pushes"]) {
      if (!point[key]) continue;
      const bar = node("i");
      bar.dataset.series = key;
      bar.style.setProperty("--level", point[key] / peak);
      slot.append(bar);
    }
    slot.dataset.period = dateLabel.formatRange(Date.parse(point.start), Date.parse(point.end));
    slot.dataset.counts = slot.children.length
      ? ["commits", "pushes"].map(key => point[key] + (partial.includes(key) ? "*" : "") + " " + key).join(" · ")
      : "No Git events reported";
    plot.append(slot);
  }
  return plot;
}

function events(item, project, activity, limit) {
  const detail = node("div", "project-detail");
  addProjectAI(detail, project);
  const list = node("ol");
  const more = node("button", "project-more");
  more.type = "button";
  function append(size) {
    const start = list.children.length;
    for (const event of activity.slice(start, start + size)) {
      const row = node("li");
      const date = node("time", "", dayLabel.format(Date.parse(event.date)));
      date.dateTime = event.date;
      date.title = event.date;
      const commit = event.kind === "commit";
      const linked = commit && !project.name.startsWith("Private project ") && githubCommitUrl.test(event.url);
      const subject = node(linked ? "a" : "span", "event-subject", gitDescription(event));
      if (linked) subject.href = event.url;
      const kind = node("span", "event-kind", commit ? "Commit" : "Push");
      kind.dataset.series = commit ? "commits" : "pushes";
      row.append(date, kind, subject);
      list.append(row);
    }
    const remaining = activity.length - list.children.length;
    more.hidden = remaining <= 0;
    more.textContent = "Show " + Math.min(24, remaining) + " more · " + number.format(remaining) + " remaining";
    if (start && list.children[start]) {
      list.children[start].tabIndex = -1;
      list.children[start].focus();
    }
  }
  more.onclick = () => append(24);
  append(limit);
  detail.append(list, more);
  if (!activity.length) detail.append(node("p", "", "No GitHub entries in this selection."));
  item.append(detail);
}

function lastActive(project) {
  const dates = project.activity.map(event => event.date);
  for (const row of project.aiDays) {
    if (row.agents > 0 || row.subagents > 0 || row.tokens > 0) dates.push(row.localDate);
  }
  return dates.reduce((latest, value) => validDate(value) && value > latest ? value : latest, "");
}

function stat(key, value, partial) {
  const cell = node("span", "project-value");
  cell.dataset.series = key;
  cell.append(node("span", "project-unit", labels[key]));
  if (value == null) cell.append(node("span", "project-missing", "N/A"));
  else {
    const amount = node("b", "", value >= 10000 ? compact.format(value) : number.format(value));
    amount.title = number.format(value) + (partial ? " (partial)" : "");
    if (partial) amount.append(node("sup", "", "*"));
    cell.append(amount);
  }
  return cell;
}

function projectRow(entry, bounds, metric, partial, maxTotal, previouslyOpen) {
  const { project, matched, recent, stats } = entry;
  const item = node("details", "project");
  item.dataset.project = project.name;
  const summary = node("summary", "project-layout");
  const title = identity(project.name);
  if (matched !== project.activity) title.querySelector(".project-owner").append(" · " + matched.length + (matched.length === 1 ? " match" : " matches"));
  summary.append(title, timeline(project, bounds, maxTotal, partial));
  for (const key of ["commits", "pushes"]) summary.append(stat(key, project[key], partial.includes(key)));
  if (metric) {
    const amount = stat(metric, stats?.[metric], stats?.partial);
    if (stats?.stale) amount.append(node("small", "ai-flags", "Stale"));
    summary.append(amount);
  } else {
    const when = node("time", "project-last", recent ? dateLabel.format(Date.parse(recent)) : "Unavailable");
    if (recent) when.dateTime = recent;
    summary.append(when);
  }
  summary.append(icon("m8 5 7 7-7 7"));
  item.append(summary);
  const expand = () => {
    if (item.open && !item.querySelector(".project-detail")) events(item, project, matched, previouslyOpen || 24);
  };
  item.ontoggle = expand;
  if (previouslyOpen != null) {
    item.open = true;
    expand();
  }
  return item;
}

function columnHead(bounds, metric) {
  const head = node("div", "project-layout project-head");
  head.setAttribute("aria-hidden", "true");
  const label = bounds.startAt ? "Last 24 hours" : bounds.start === bounds.end ? "Git activity" : interval(bounds) + " Git activity";
  const period = node("span", "project-period", label);
  period.title = bounds.startAt || bounds.start === bounds.end ? "Recorded commits and pushes"
    : "Commits above, pushes below. Each row is scaled to its own peak.";
  if (!bounds.startAt) period.append(node("span", "", dayLabel.formatRange(Date.parse(bounds.start), Date.parse(bounds.end))));
  head.append(node("span", "", "Repository"), period);
  for (const key of ["commits", "pushes", metric]) {
    const heading = node("span", "", key ? labels[key] : "Last active");
    if (key) heading.dataset.series = key;
    head.append(heading);
  }
  return head;
}

export function createProjects(panel) {
  const list = panel.querySelector("#projects");
  const count = panel.querySelector("#project-count");
  const search = panel.querySelector("#search");
  const order = panel.querySelector("#project-order");
  const show = panel.querySelector("#show-projects");
  const note = panel.querySelector("#attribution-note");
  const filters = panel.querySelectorAll("[data-visibility]");
  let entries = [], visibility = "all", expanded = false, bounds, partial, anonymous;

  function draw(keepOpen = false) {
    const open = new Map();
    if (keepOpen) {
      for (const el of list.querySelectorAll("details[open]")) open.set(el.dataset.project, el.querySelectorAll("li").length);
    }
    for (const button of filters) button.setAttribute("aria-pressed", String(visibility === button.dataset.visibility));
    const query = search.value.trim().toLowerCase();
    const key = order.value;
    const metric = ["agents", "subagents", "tokens"].includes(key) ? key : null;
    const matches = [];
    for (const entry of entries) {
      const { project, label } = entry;
      if (visibility !== "all" && entry.visibility !== visibility) continue;
      const fullMatch = !query || label.toLowerCase().includes(query) || project.name.toLowerCase().includes(query);
      const matched = fullMatch ? project.activity : project.activity.filter(event => gitDescription(event).toLowerCase().includes(query));
      if (fullMatch || matched.length) matches.push({ ...entry, matched });
    }
    const value = entry => metric ? entry.stats?.[metric] ?? -1 : entry.project[key];
    matches.sort((a, b) => (key === "recent" ? b.recent.localeCompare(a.recent) : value(b) - value(a))
      || a.label.localeCompare(b.label));
    count.textContent = String(matches.length);
    count.setAttribute("aria-label", matches.length + " projects");
    const visible = query || expanded ? matches : matches.slice(0, 8);
    const maxTotal = Math.max(1, ...matches.map(({ project }) => project.commits + project.pushes));
    list.replaceChildren(columnHead(bounds, metric), ...visible.map(entry =>
      projectRow(entry, bounds, metric, partial, maxTotal, open.get(entry.project.name))));
    if (!matches.length) list.append(node("p", "project-empty", query || visibility !== "all"
      ? "No matching projects." : "No projects in this period."));
    show.hidden = Boolean(query) || matches.length <= 8;
    show.textContent = expanded ? "Show fewer projects" : "Show all " + matches.length + " projects";
    show.append(icon("m6 9 6 6 6-6"));
    show.setAttribute("aria-expanded", String(expanded));
    const keepUnassigned = keepOpen && note.querySelector("details[open]");
    note.replaceChildren();
    if (partial.includes("pushes") || partial.includes("commits") || metric && matches.some(row => row.stats?.partial)) {
      note.append(node("span", "", "* Partial totals"));
    }
    if (anonymous && visibility === "all" && (!query || unassigned.toLowerCase().includes(query))) {
      const unmatched = node("details", "project-unassigned");
      unmatched.open = Boolean(keepUnassigned);
      const summary = node("summary", "", "Unattributed AI activity");
      addProjectAI(summary, anonymous);
      unmatched.append(summary, node("p", "", "These observations have no confirmed public project match. They are excluded from project totals."));
      note.append(unmatched);
    }
  }

  for (const button of filters) button.onclick = () => {
    visibility = button.dataset.visibility;
    expanded = false;
    draw();
  };
  order.onchange = () => draw(true);
  search.oninput = () => draw();
  show.onclick = () => {
    expanded = !expanded;
    draw(true);
    if (expanded) list.querySelectorAll("summary")[8]?.focus();
    else panel.querySelector("#history-title").focus();
  };
  return {
    reset() {
      expanded = false;
      visibility = "all";
      order.value = "commits";
      search.value = "";
    },
    render(projects, range, partialMetrics, refresh) {
      bounds = range;
      partial = partialMetrics;
      anonymous = projects.find(p => p.name === unassigned);
      entries = projects.filter(p => p.name !== unassigned).map(project => ({
        project, label: projectLabel(project.name), recent: lastActive(project), stats: projectStats(project),
        visibility: project.name.startsWith("Private project ") ? "private" : "public",
      }));
      draw(refresh);
    },
  };
}
