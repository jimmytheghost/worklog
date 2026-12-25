import {
  initializeStory, periodClass, periodNames, renderChanges, renderDelta, renderPeriods, renderPlayRange,
} from "./gta-story.js?v=8";
import { selectRange } from "./date-ranges.js?v=4";

const start = "2026-09-19";
const launch = "2026-11-19";
const finish = "2026-12-13";
const dateFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const dateLabel = date => dateFormat.format(new Date(date + "T00:00:00Z"));
const number = new Intl.NumberFormat("en-US");
const average = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const percent = new Intl.NumberFormat("en-US", { style: "percent", signDisplay: "exceptZero" });

// All periods use one zero-based scale. Tick labels and day details stay in original units.
export function chartScale(maximum, mode) {
  const height = count => 100 * (mode === "sqrt" ? Math.sqrt(count / maximum) : count / maximum);
  const ticks = [0];
  for (const fraction of [.25, .5, .75]) {
    const value = maximum * (mode === "sqrt" ? fraction ** 2 : fraction);
    const step = 10 ** Math.max(0, Math.floor(Math.log10(mode === "sqrt" ? value : maximum / 4)));
    const tick = Math.round(value / step) * step;
    if (height(tick) - height(ticks.at(-1)) >= 15 && height(tick) <= 85) ticks.push(tick);
  }
  ticks.push(maximum);
  return { height, ticks };
}

// A subtotal can inform an average without supporting a percentage comparison.
// For the Story, pair the two session counts on the same reporting day.
function observation(day, keys) {
  const count = keys.every(key => day[key] != null) ? keys.reduce((sum, key) => sum + day[key], 0) : null;
  const partial = keys.some(key => day.partialMetrics?.includes(key));
  const stale = keys.some(key => day.staleMetrics?.includes(key));
  return { date: day.date, count, partial, stale };
}

function summarize(days, keys, through) {
  const readings = days.map(day => observation(day, keys));
  // Keep the open day on the timeline. Only GitHub rates end at yesterday.
  const key = keys[0];
  const git = key === "commits" || key === "pushes";
  const check = through?.[key];
  const sample = git && days.at(-1).date === through?.today ? days.slice(0, -1) : days;
  const included = sample === days ? readings : readings.slice(0, sample.length);
  const known = included.filter(day => day.count != null);
  const observed = known.length;
  const total = observed ? known.reduce((sum, day) => sum + day.count, 0) : null;
  const partial = observed < sample.length || included.some(day => day.partial)
    || Boolean(check && sample.at(-1)?.date >= check.through);
  const stale = readings.some(day => day.stale) || Boolean(check?.stale && days.at(-1).date >= check.through);
  // Push history remains a lower bound. Compare the observed series only
  // when every date was checked after it ended and every event had an ID.
  const observedPushes = key === "pushes" && observed > 0 && observed === sample.length
    && sample.every(day => day.pushesIdentified && day.date < check?.through);
  return { days, sample, readings, observed, total, partial, stale, observedPushes, rate: observed ? total / observed : null };
}

function incomplete(period) {
  return period.partial && !period.observedPushes;
}

// Check each pair independently, using the unrounded daily averages.
function rateChange(from, to) {
  if (!to) return { value: null, reason: "" };
  const reason = [
    (!from.observed || !to.observed) ? "Data unavailable"
      : (incomplete(from) || incomplete(to)) && "Partial data",
    (from.stale || to.stale) && "Stale report",
  ].filter(Boolean).join(" · ");
  if (reason || !from.rate) return { value: null, reason: reason || "Zero baseline" };
  return { value: to.rate / from.rate - 1, reason: "" };
}

function compare(groups, keys, through) {
  const periods = groups.map(days => summarize(days, keys, through));
  const [before, playing, after = null] = periods;
  const change = rateChange(before, playing);
  const rebound = rateChange(playing, after);
  return {
    periods, before, playing, after,
    change: change.value, quality: change.reason,
    rebound: rebound.value, reboundQuality: rebound.reason,
    partial: periods.some(period => period.partial), stale: periods.some(period => period.stale),
  };
}

function flags({ partial, stale }) {
  return (partial ? "*" : "") + (stale ? "†" : "");
}

function readingLabel({ count, partial, stale }) {
  return [count == null ? "Unavailable" : number.format(count), count != null && partial && "Partial", stale && "Stale"]
    .filter(Boolean).join(" · ");
}

export function vacationStats(days, latest, through) {
  if (latest < launch) return null;
  // Reuse the dashboard calendar so missing months stay gaps and measured zeros count.
  const calendar = selectRange([], days, { start, end: latest }, latest).days;
  const split = calendar.findIndex(day => day.date === launch);
  const end = calendar.findIndex(day => day.date > finish);
  const groups = [calendar.slice(0, split), calendar.slice(split, end < 0 ? calendar.length : end)];
  if (end >= 0) groups.push(calendar.slice(end));
  return Object.fromEntries(metricOrder.map(key => [key, compare(groups, [key], through)]));
}

function span(text, className) {
  const node = document.createElement("span");
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function delta(change) {
  if (change == null) return "—";
  if (change && Math.abs(change) < .005) return change > 0 ? "+<1%" : "−<1%";
  if (change > -1 && change < -.995) return "−99%+";
  return percent.format(change).replace("-", "−");
}

function formattedChanges({ change, quality, rebound, reboundQuality }) {
  return { change: delta(change), quality, rebound: delta(rebound), reboundQuality };
}

function periodLabel({ days }, includeYear = false) {
  const first = days[0].date;
  const last = days.at(-1).date;
  const crossYear = first.slice(0, 4) !== last.slice(0, 4);
  const from = dateLabel(first) + (includeYear && crossYear ? ", " + first.slice(0, 4) : "");
  const to = dateLabel(last) + (includeYear || crossYear ? ", " + last.slice(0, 4) : "");
  return first === last ? to : from + " – " + to;
}

function rateLabel(rate) {
  if (rate == null) return "N/A";
  return rate > 0 && rate < .005 ? "<0.01" : average.format(rate);
}

const metricOrder = ["agents", "subagents", "commits", "pushes"];

function gitNote(stats) {
  const { periods } = stats.commits;
  const last = periods.at(-1);
  if (last.sample.length === last.days.length) return "";
  const end = last.sample.at(-1) ?? periods.at(-2).sample.at(-1);
  return "GitHub averages through " + dateLabel(end.date);
}

// Use the same calendar slots for the averages and both edges of the play marker.
function playRange({ before, playing }) {
  const completed = playing.days.at(-1).date === finish;
  return {
    start: before.days.length, end: before.days.length + playing.days.length, completed,
    label: "Started GTA VI " + dateLabel(launch) + (completed ? " → Beat it " + dateLabel(finish) : ""),
  };
}

function rateBars({ periods }) {
  const maximum = Math.max(...periods.map(period => period.rate ?? 0)) || 1;
  return periods.map(period => ({
    label: markedRate(period), width: 100 * (period.rate ?? 0) / maximum,
  }));
}

// Combine only dates with both observations. Git activity stays in its own comparisons.
export function storyData(stats, labels, scale = "sqrt") {
  const combined = compare(stats.agents.periods.map(period => period.days), ["agents", "subagents"]);
  const { periods, before } = combined;
  const peak = before.readings.reduce((best, day) =>
    day.count != null && (!best || day.count > best.count) ? day : best, null);
  const days = periods.flatMap(period => period.readings);
  const { height, ticks } = chartScale(Math.max(1, ...days.map(day => day.count ?? 0)), scale);
  const metrics = metricOrder.map(key => ({
    label: labels[key], ...formattedChanges(stats[key]), rates: rateBars(stats[key]),
  }));
  const partial = combined.partial || metricOrder.some(key => stats[key].partial);
  const stale = combined.stale || metricOrder.some(key => stats[key].stale);
  const coverage = [
    gitNote(stats),
    stats.pushes.periods.some(period => period.observedPushes) && "* Observed pushes",
    (combined.partial || metricOrder.some(key => stats[key].periods.some(incomplete))) && "* Partial data",
    stale && "† Stale report",
    days.some(day => day.count == null) && "Stripes mark gaps",
    (before.rate === 0 || (combined.after && combined.playing.rate === 0)) && "Zero baseline",
  ].filter(Boolean).join(" · ");
  return {
    periods: periods.map(period => periodLabel(period)), split: before.days.length, playRange: playRange(combined), scale,
    peak: peak && { ...peak, label: dateLabel(peak.date), flags: flags(peak) },
    ...formattedChanges(combined),
    averages: periods.map(markedRate),
    days: days.map(day => ({ date: day.date, label: dateLabel(day.date), count: day.count,
      flags: flags(day), height: day.count == null ? null : height(day.count) })),
    ticks: ticks.map(value => ({ value, height: height(value) })),
    metrics, partial, stale, coverage,
  };
}

function markedRate(period) {
  return rateLabel(period.rate) + (period.observed ? flags(period) : "");
}

// The gallery uses the same unfiltered daily agent rates as the report's opening view.
export function galleryPreview(stats) {
  if (!stats) return null;
  const { periods, change, rebound, partial, stale } = stats.agents;
  const range = playRange(stats.agents);
  return {
    change, rebound, partial, stale,
    days: periods.flatMap(period => period.readings),
    split: range.start, playEnd: range.end,
  };
}

function renderGallery(stats) {
  const tile = document.querySelector("#gta-preview");
  if (!tile) return;
  const note = tile.querySelector(".gta-note");
  const sample = tile.querySelector(".gta-sample");
  const data = galleryPreview(stats);
  sample.hidden = !data;
  if (!data) {
    note.textContent = "Waiting for activity from Nov 19, 2026 onward.";
    note.hidden = false;
    return;
  }
  const { days, split, playEnd } = data;
  const plot = tile.querySelector(".gta-mini");
  const peak = Math.max(1, ...days.map(day => day.count ?? 0));
  const dates = stats.agents.periods.map(period => periodLabel(period, true));
  renderPeriods(tile.querySelector(".gta-dates"), dates);
  renderChanges(tile.querySelector(".gta-stat"), formattedChanges(stats.agents), dates.length);
  plot.setAttribute("aria-label", "Daily agents, " + dates.map((range, i) => periodNames[i] + " " + range).join(", "));
  plot.replaceChildren(...days.map((day, i) => {
    const { date, count } = day;
    const bar = span("", periodClass(i, split, playEnd));
    bar.title = date + " · Agents · " + readingLabel(day);
    if (count == null) bar.classList.add("missing");
    else if (count === 0) bar.classList.add("zero");
    else bar.style.height = 100 * count / peak + "%";
    return bar;
  }));
  note.textContent = [
    stats.agents.periods.some(period => !period.observed) ? "Data unavailable" : data.partial && "Partial data",
    data.stale && "Stale report",
  ].filter(Boolean).join(" · ");
  note.hidden = !note.textContent;
}

export function initializeGtaReport(days, through, labels) {
  const report = document.querySelector("#gta-report");
  const link = document.querySelector(".gta-link");
  if (!report || !link) return;
  const controls = report.querySelector("#gta-metrics");
  const status = report.querySelector("#gta-status");
  const slider = report.querySelector("#gta-day");
  const bars = report.querySelector("#gta-bars");
  const scale = report.querySelector("#gta-scale");
  const axis = report.querySelector("#gta-ticks");
  if (!scale || !axis) return; // The previous HTML may still be cached during deployment.
  const readout = report.querySelector("#gta-readout");
  const headline = report.querySelector("#gta-headline");
  const teaser = report.querySelector("#gta-teaser");
  const reveal = () => { if (location.hash === "#gta-report") report.open = true; };
  link.addEventListener("click", () => { report.open = true; });
  window.addEventListener("hashchange", reveal);
  reveal();
  report.addEventListener("toggle", () => {
    if (!report.open && location.hash === "#gta-report") {
      history.replaceState(null, "", location.pathname + location.search);
    }
  });

  let stats = vacationStats(days, through.today, through);
  if (!stats) {
    renderGallery(null);
    report.querySelector(".gta-body").hidden = true;
    status.hidden = false;
    status.textContent = "Waiting for reports from November 19, 2026 onward.";
    return;
  }

  const defaultMetric = metricOrder[0];
  let currentMetric = defaultMetric;
  const refreshStory = initializeStory(() => storyData(stats, labels, scale.value));

  function draw(key, comparison) {
    currentMetric = key;
    const { before, playing, periods } = comparison;
    const label = labels[key].toLowerCase();
    const series = periods.flatMap(period => period.readings);
    const range = playRange(comparison);
    const maximum = Math.max(1, ...series.map(day => day.count ?? 0));
    renderChanges(headline, formattedChanges(comparison), periods.length);
    const peak = before.readings.reduce((best, day) => (day.count ?? -1) > (best.count ?? -1) ? day : best);
    const launchCount = playing.readings[0].count;
    const highlight = report.querySelector("#gta-peak");
    highlight.replaceChildren(span((key === "pushes" ? "Observed pushes" : labels[key]) + " per day", "gta-measure"));
    if (peak.count > 0 && launchCount != null) {
      const prefix = before.partial || before.stale ? "Observed high on " : "Peak on ";
      highlight.append(span(prefix + dateLabel(peak.date) + " · " + number.format(peak.count) + flags(peak)),
        " → ", span("Launch day · " + number.format(launchCount) + flags(playing.readings[0])));
    }
    renderPlayRange(report.querySelector("#gta-plot"), series.length, range);
    bars.replaceChildren(...series.map((day, index) => {
      const bar = span("", periodClass(index, range.start, range.end));
      if (day.count == null) bar.classList.add("missing");
      return bar;
    }));
    function rescale() {
      const { height, ticks } = chartScale(maximum, scale.value);
      axis.replaceChildren(...ticks.map(value => {
        const tick = span(number.format(value));
        tick.style.bottom = height(value) + "%";
        return tick;
      }));
      series.forEach((day, index) => {
        if (day.count != null) bars.children[index].style.height = height(day.count) + "%";
      });
    }
    scale.onchange = rescale;
    rescale();
    slider.max = series.length - 1;
    let current;
    function inspect(index) {
      current?.classList.remove("selected");
      current = bars.children[index];
      current.classList.add("selected");
      const day = series[index];
      const count = day.count == null ? "Unavailable" : number.format(day.count);
      const text = dateLabel(day.date) + " · " + count + flags(day);
      readout.textContent = text;
      slider.setAttribute("aria-valuetext", dateLabel(day.date) + " · " + label + " · " + readingLabel(day));
    }
    slider.oninput = () => inspect(slider.valueAsNumber);
    slider.onpointermove = event => {
      if (event.pointerType !== "mouse") return;
      slider.value = Math.floor(event.offsetX / slider.clientWidth * series.length);
      inspect(slider.valueAsNumber);
    };
    slider.value = before.days.length;
    inspect(slider.valueAsNumber);
    status.textContent = [
      gitNote(stats) + ".",
      series.some(day => day.count == null) && "Hatched days are unavailable.",
      "* Push counts and changes use observed events only.",
      metricOrder.some(metric => stats[metric].periods.some(incomplete)) && "* Partial data. Averages use observed days only.",
      key === "commits" && series.at(-1).partial && "* Today’s commit count is still in progress.",
      metricOrder.some(metric => stats[metric].stale) && "† Stale report.",
      (before.rate === 0 || (comparison.after && playing.rate === 0)) && "Percentage unavailable for a zero baseline.",
    ].filter(Boolean).join(" ");
    status.hidden = !status.textContent;
  }

  function render() {
    renderGallery(stats);
    const periods = stats[defaultMetric].periods.map(period => periodLabel(period, true));
    renderPeriods(report.querySelector("#gta-periods"), periods);
    report.querySelector("#gta-end").textContent = dateLabel(through.today);
    controls.replaceChildren();
    for (const key of metricOrder) {
      const label = labels[key];
      const comparison = stats[key];
      const changes = formattedChanges(comparison);
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.gtaMetric = key;
      button.append(span(label));
      for (const [index, rate] of rateBars(comparison).entries()) {
        const period = comparison.periods[index];
        const { observed, total } = period;
        const bar = span("", "gta-rate " + periodNames[index].toLowerCase());
        bar.style.width = rate.width + "%";
        const value = span(rate.label);
        const count = observed ? number.format(total) + " over " + observed + (observed === 1 ? " day" : " days") : "Unavailable";
        const dates = period.sample.length ? periodLabel({ days: period.sample }, true) : "No completed days";
        const note = period.observedPushes ? "Observed pushes" : observed && period.partial && "Partial data";
        value.title = [periodNames[index], dates, count, note, period.stale && "Stale report"].filter(Boolean).join(" · ");
        value.setAttribute("aria-label", value.title + " · " + value.textContent + " per day");
        const name = span(periodNames[index], "gta-rate-name");
        name.setAttribute("aria-hidden", "true");
        button.append(name, bar, value, renderDelta(changes, index));
      }
      button.addEventListener("click", () => {
        for (const option of controls.children) option.setAttribute("aria-pressed", String(option === button));
        draw(key, comparison);
      });
      button.setAttribute("aria-pressed", String(key === currentMetric));
      controls.append(button);
      if (key === defaultMetric) {
        const summary = [comparison.change != null && changes.change + " playing",
          comparison.rebound != null && changes.rebound + " after"].filter(Boolean);
        teaser.replaceChildren(span("Agents per day"), " ", summary.join(" → ") || comparison.quality);
      }
    }
    draw(currentMetric, stats[currentMetric]);
  }
  render();
  return (nextDays, nextThrough) => {
    const next = vacationStats(nextDays, nextThrough.today, nextThrough);
    if (!next) return;
    const previous = slider.value;
    stats = next;
    through = nextThrough;
    render();
    slider.value = previous;
    slider.oninput();
    refreshStory?.();
  };
}
