import { heatmapMark, heatmapReading } from "./heatmap-metrics.js?v=4";
import { tokenRecap, weekOf } from "./week-recap.js?v=2";

const metrics = { all: "All", commits: "Commits", pushes: "Pushes", both: "Git total", agents: "Agents", subagents: "Subagents", tokens: "Tokens" };
const details = ["commits", "pushes", "agents", "subagents", "tokens"];
const full = new Intl.NumberFormat("en-US");
const formatter = options => new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" });
const date = formatter({ weekday: "short", month: "short", day: "numeric", year: "numeric" });
const month = formatter({ month: "short" });
const shortDate = formatter({ month: "short", day: "numeric" });
const rangeDate = formatter({ month: "short", day: "numeric", year: "numeric" });
const utc = day => new Date(day + "T00:00:00Z");

// Reporting dates occupy fixed calendar cells, including dates missing from the feed.
export function heatmapCalendar(series, today, count) {
  const byDate = new Map(series.map(day => [day.date, day]));
  const cursor = utc(today);
  cursor.setUTCDate(cursor.getUTCDate() - count + 1);
  const offset = (cursor.getUTCDay() + 6) % 7;
  const days = Array.from({ length: count }, () => {
    const key = cursor.toISOString().slice(0, 10);
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    return byDate.get(key) ?? { date: key };
  });
  return { days, offset, weeks: Math.ceil((offset + count) / 7) };
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function mark(node, value, max) {
  const shape = heatmapMark(value, max);
  node.classList.toggle("heatmap-missing", !shape);
  node.classList.toggle("heatmap-zero", value === 0);
  node.classList.toggle("heatmap-peak", value > 0 && value === max);
  if (!shape) return;
  node.style.setProperty("--size", shape.size / 100);
  node.style.setProperty("--round", shape.radius + "%");
  node.style.setProperty("--tint", shape.brightness + "%");
}

function describe({ value, partial, stale }) {
  const amount = value === null ? "Unavailable" : full.format(value);
  return [amount, partial && "Partial", stale && "Stale"].filter(Boolean).join(" · ");
}

export function createHeatmap(root, onDay) {
  root.innerHTML = `
    <div class="dashboard-heading">
      <h2 class="dashboard-title" id="heatmap-title">
        <svg viewBox="0 0 24 24" aria-hidden="true" stroke="none">
          <g fill="currentColor" stroke="none">
            <circle cx="4" cy="4" r="1.6"/><circle cx="12" cy="4" r="2"/><rect x="17" y="1" width="6" height="6" rx="1.5"/>
            <circle cx="4" cy="12" r="2"/><rect x="9" y="9" width="6" height="6" rx="1.5"/><circle cx="20" cy="12" r="2"/>
            <rect x="1" y="17" width="6" height="6" rx="1.5"/><circle cx="12" cy="20" r="2"/><circle cx="20" cy="20" r="1.6"/>
          </g>
        </svg>Activity heatmap
      </h2>
      <div class="heatmap-filters">
        <div class="panel-segments heatmap-metrics" role="group" aria-label="Heatmap metric"></div>
        <label class="field heatmap-picker"><select aria-label="Heatmap metric"></select></label>
        <label class="field heatmap-range">
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4m8-4v4"/></svg>
          <select aria-label="Heatmap date range"><option value="90">90 days</option><option value="365">365 days</option></select>
        </label>
      </div>
    </div>
    <div class="heatmap-body">
      <div class="heatmap-scroll">
        <div id="heatmap-grid" role="group" aria-label="Daily activity, Monday through Sunday" aria-describedby="heatmap-help"></div>
      </div>
      <div class="heatmap-tip" aria-hidden="true" hidden></div>
      <div class="heatmap-meta">
        <span class="heatmap-dates"></span>
        <span class="heatmap-partial" hidden>* Partial totals</span>
        <div class="heatmap-legend" aria-label="Activity scale" role="group">
          0 <span class="heatmap-scale" aria-hidden="true"></span> Peak
          <i class="heatmap-missing" aria-hidden="true"></i> Unavailable
        </div>
      </div>
      <p id="heatmap-help" class="panel-sr">All sums observed commits, pushes, agents and subagents. Git total combines commits and pushes. Larger, brighter marks mean higher activity. Move by week with left and right, or by day with up and down. Home and End select the first and last day.</p>
    </div>
    <div class="heatmap-detail">
      <div class="day-header">
        <time id="day-date"></time>
        <div class="day-controls" role="group" aria-label="Inspect a heatmap date">
          <button type="button" id="day-previous" aria-label="Previous day">←</button>
          <button type="button" id="day-today">Today</button>
          <button type="button" id="day-next" aria-label="Next day">→</button>
        </div>
      </div>
      <div id="heatmap-detail" aria-live="polite" aria-atomic="true"></div>
      <div class="day-links">
        <button id="view-day" type="button">View <span>day in </span>history →</button>
        <details class="week-recap">
          <summary>Week of <span id="week-dates"></span></summary>
          <p id="week-tokens"></p><p id="week-coverage"></p>
        </details>
      </div>
    </div>`;

  const find = selector => root.querySelector(selector);
  const grid = find("#heatmap-grid"), scroll = find(".heatmap-scroll");
  const picker = find(".heatmap-picker select"), range = find(".heatmap-range select");
  const dateLabel = find("#day-date"), tip = find(".heatmap-tip");
  const phone = matchMedia("(max-width: 640px)");
  let source, days, buttons, selected, explicitRange = false;
  range.value = phone.matches ? "90" : "365";
  const tokenTitle = () => source.account ? "Account tokens" : "Local tokens";

  const controls = Object.entries(metrics).map(([key, name]) => {
    const control = element("button", name);
    control.type = "button";
    control.dataset.metric = control.dataset.series = key;
    if (key === "all") control.title = "Commits + pushes + agents + subagents";
    if (key === "both") control.title = "Commits + pushes";
    control.onclick = () => showMetric(key);
    picker.add(new Option(name, key));
    find(".heatmap-metrics").append(control);
    return control;
  });
  for (const value of [0, 5, 20, 45, 72, 100]) {
    const sample = element("i");
    mark(sample, value, 100);
    find(".heatmap-scale").append(sample);
  }

  function showMetric(key) {
    picker.value = key;
    find(".heatmap-body").dataset.series = key;
    controls.forEach(button => button.setAttribute("aria-pressed", String(button.dataset.metric === key)));
    const readings = days.map(day => heatmapReading(day, key));
    const max = Math.max(1, ...readings.map(r => r.value ?? 0));
    const name = key === "all" ? "All activity" : key === "tokens" ? tokenTitle() : metrics[key];
    buttons.forEach((button, index) => {
      const reading = readings[index];
      mark(button, reading.value, max);
      button.setAttribute("aria-label", date.format(utc(days[index].date)) + " · " + name + " " + describe(reading));
    });
  }

  function revealDay() {
    const button = buttons?.[selected];
    if (!button || scroll.scrollWidth <= scroll.clientWidth) return;
    const first = button.offsetLeft - grid.querySelector(".heatmap-weekday").offsetWidth;
    const last = button.offsetLeft + button.offsetWidth;
    if (first < scroll.scrollLeft) scroll.scrollLeft = first;
    else if (last > scroll.scrollLeft + scroll.clientWidth) scroll.scrollLeft = last - scroll.clientWidth;
  }

  function select(index) {
    if (!buttons[index]) return;
    if (buttons[selected]) {
      buttons[selected].setAttribute("aria-pressed", "false");
      buttons[selected].tabIndex = -1;
    }
    selected = index;
    buttons[index].setAttribute("aria-pressed", "true");
    buttons[index].tabIndex = 0;
    const day = days[index];
    dateLabel.textContent = date.format(utc(day.date));
    dateLabel.dateTime = day.date;
    const totals = element("dl");
    totals.setAttribute("aria-label", dateLabel.textContent);
    for (const key of details) {
      const reading = heatmapReading(day, key);
      const item = element("div");
      item.dataset.series = key;
      const label = element("dt", key === "tokens" ? tokenTitle() : metrics[key]);
      const amount = element("dd", reading.value === null ? "—" : full.format(reading.value));
      if (reading.value === null) amount.setAttribute("aria-label", "Unavailable");
      if (reading.partial) {
        const flag = element("sup", "*");
        flag.setAttribute("aria-label", "Partial");
        amount.append(flag);
      }
      if (reading.stale) amount.append(element("small", "Stale", "day-stale"));
      item.append(label, amount);
      totals.append(item);
    }
    find("#heatmap-detail").replaceChildren(totals);
    find(".heatmap-partial").hidden = !totals.querySelector("sup");
    find("#day-previous").disabled = index === 0;
    find("#day-next").disabled = index === days.length - 1;
    find("#view-day").disabled = day.date < source.earliest;
    const week = weekOf(day.date);
    const end = week.end < source.today ? week.end : source.today;
    const recap = tokenRecap(source.days, week.start, end);
    const stale = source.days.some(d => d.date >= week.start && d.date <= end && heatmapReading(d, "tokens").stale);
    find("#week-dates").textContent = shortDate.formatRange(utc(week.start), utc(end));
    find("#week-tokens").textContent = tokenTitle() + " · " + describe({
      value: recap.tokens, partial: recap.tokensKnowledge === "partial", stale,
    });
    find("#week-coverage").textContent = recap.measuredDays + " of " + recap.totalDays + " days measured · " + (source.account ? "Codex dates" : source.timeZone);
    revealDay();
  }

  function draw(focusDay) {
    tip.hidden = true;
    const calendar = heatmapCalendar(source.days, source.today, Number(range.value));
    const { offset, weeks } = calendar;
    days = calendar.days;
    grid.style.setProperty("--weeks", weeks);
    grid.dataset.range = range.value;
    find(".heatmap-dates").textContent = [
      "Independent range", rangeDate.formatRange(utc(days[0].date), utc(source.today)), source.filters,
    ].filter(Boolean).join(" · ");
    const labels = ["Mon", "", "Wed", "", "Fri", "", "Sun"].map((name, i) => {
      const label = element("span", name, "heatmap-weekday");
      label.style.gridRow = i + 2;
      label.setAttribute("aria-hidden", "true");
      return label;
    });
    // Give the first full month priority when the opening stub is too short for a label.
    const labelFirst = days[0].date.slice(0, 7) === days[13 - offset].date.slice(0, 7);
    buttons = days.map((day, i) => {
      const column = Math.floor((offset + i) / 7);
      const row = (offset + i) % 7;
      if ((i === 0 && labelFirst) || day.date.endsWith("-01")) {
        const label = element("span", month.format(utc(day.date)), "heatmap-month");
        label.style.gridColumn = column + 2;
        label.setAttribute("aria-hidden", "true");
        labels.push(label);
      }
      const button = element("button", undefined, "heatmap-day");
      button.dataset.heatmapDate = day.date;
      button.type = "button";
      button.style.gridColumn = column + 2;
      button.style.gridRow = row + 2;
      button.setAttribute("aria-pressed", "false");
      button.tabIndex = -1;
      button.onclick = () => select(i);
      button.onkeydown = event => {
        const target = { ArrowLeft: i - 7, ArrowRight: i + 7, ArrowUp: i - 1, ArrowDown: i + 1, Home: 0, End: days.length - 1 }[event.key];
        if (target === undefined) return;
        event.preventDefault();
        if (buttons[target]) {
          select(target);
          buttons[target].focus({ preventScroll: true });
        }
      };
      return button;
    });
    grid.replaceChildren(...labels, ...buttons);
    showMetric(picker.value);
    const index = days.findIndex(day => day.date === focusDay);
    select(index < 0 ? days.length - 1 : index);
  }

  grid.onpointerover = event => {
    const button = event.target.closest(".heatmap-day");
    if (!button || event.pointerType === "touch") return;
    tip.textContent = button.getAttribute("aria-label");
    tip.hidden = false;
    const x = button.offsetLeft - scroll.scrollLeft + button.offsetWidth / 2;
    tip.style.left = Math.max(0, Math.min(scroll.clientWidth - tip.offsetWidth, x - tip.offsetWidth / 2)) + "px";
    tip.style.top = button.offsetTop - tip.offsetHeight - 4 + "px";
  };
  grid.onpointerout = scroll.onscroll = () => { tip.hidden = true; };
  picker.onchange = () => showMetric(picker.value);
  range.onchange = () => { explicitRange = true; draw(dateLabel.dateTime); };
  phone.addEventListener("change", () => {
    if (explicitRange || !source) return;
    range.value = phone.matches ? "90" : "365";
    draw(dateLabel.dateTime);
  });
  find("#day-previous").onclick = () => select(selected - 1);
  find("#day-next").onclick = () => select(selected + 1);
  find("#day-today").onclick = () => select(days.length - 1);
  find("#view-day").onclick = () => onDay(days[selected].date);
  new ResizeObserver(revealDay).observe(scroll);
  return {
    refresh(data) {
      source = data;
      draw(data.focusDay === undefined ? dateLabel.dateTime : data.focusDay);
    },
  };
}
