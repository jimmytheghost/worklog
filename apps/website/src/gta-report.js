import { initializeStory, renderPlayRange } from "./gta-story.js?v=6";
import { selectRange } from "./date-ranges.js?v=4";

const start = "2026-09-19";
const launch = "2026-11-19";
const finish = "2026-12-13";
const dateFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const dateLabel = date => dateFormat.format(new Date(date + "T00:00:00Z"));
const number = new Intl.NumberFormat("en-US");
const average = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const percent = new Intl.NumberFormat("en-US", { style: "percent", signDisplay: "exceptZero" });

// Both periods use one zero-based scale. Tick labels and day details stay in original units.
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

function summarize(days, keys) {
  const readings = days.map(day => observation(day, keys));
  const known = readings.filter(day => day.count != null);
  const observed = known.length;
  const total = observed ? known.reduce((sum, day) => sum + day.count, 0) : null;
  const partial = observed < days.length || readings.some(day => day.partial);
  const stale = readings.some(day => day.stale);
  return { days, readings, observed, total, partial, stale, rate: observed ? total / observed : null };
}

function compare(before, after) {
  const partial = before.partial || after.partial;
  const stale = before.stale || after.stale;
  const change = !partial && !stale && before.rate > 0 && after.rate != null ? after.rate / before.rate - 1 : null;
  return { before, after, change, partial, stale };
}

function flags({ partial, stale }) {
  return (partial ? "*" : "") + (stale ? "†" : "");
}

function readingLabel({ count, partial, stale }) {
  return [count == null ? "Unavailable" : number.format(count), count != null && partial && "Partial", stale && "Stale"]
    .filter(Boolean).join(" · ");
}

function quality({ before, after, partial, stale }) {
  return [
    (!before.observed || !after.observed) ? "Data unavailable" : partial && "Partial data",
    stale && "Stale report",
  ].filter(Boolean).join(" · ");
}

export function vacationStats(days, latest) {
  if (latest < launch) return null;
  // Reuse the dashboard calendar so missing months stay gaps and measured zeros count.
  const baseline = selectRange([], days, { start, end: "2026-11-18" }, latest);
  const vacation = selectRange([], days, { start: launch, end: latest }, latest);
  return Object.fromEntries(Object.keys(baseline.totals).map(key => [
    key, compare(summarize(baseline.days, [key]), summarize(vacation.days, [key])),
  ]));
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

function periodLabel({ days }) {
  return dateLabel(days[0].date) + " – " + dateLabel(days.at(-1).date);
}

function rateLabel(rate) {
  if (rate == null) return "N/A";
  return rate > 0 && rate < .005 ? "<0.01" : average.format(rate);
}

const metricOrder = ["agents", "subagents", "commits", "pushes"];

// Use calendar slots, including gaps. The right edge belongs just after the finish day.
function playRange(days, split) {
  const last = days.findIndex(day => day.date === finish);
  const completed = last >= 0;
  return {
    start: split, end: completed ? last + 1 : days.length, completed,
    label: "Started GTA VI " + dateLabel(launch) + (completed ? " → Beat it " + dateLabel(finish) : ""),
  };
}

// Combine only dates with both observations. Git activity stays in its own comparisons.
export function storyData(stats, labels, scale = "sqrt") {
  const periods = [stats.agents.before, stats.agents.after].map(period =>
    summarize(period.days, ["agents", "subagents"]));
  const combined = compare(...periods);
  const peak = periods[0].readings.reduce((best, day) =>
    day.count != null && (!best || day.count > best.count) ? day : best, null);
  const days = periods.flatMap(period => period.readings);
  const split = periods[0].days.length;
  const { height, ticks } = chartScale(Math.max(1, ...days.map(day => day.count ?? 0)), scale);
  const metrics = metricOrder.map(key => {
    const metric = stats[key];
    const maximum = Math.max(metric.before.rate, metric.after.rate) || 1;
    return {
      label: labels[key], change: delta(metric.change),
      rates: [metric.before, metric.after].map(period => ({
        label: markedRate(period),
        width: 100 * (period.rate ?? 0) / maximum,
      })),
    };
  });
  const partial = combined.partial || metricOrder.some(key => stats[key].partial);
  const stale = combined.stale || metricOrder.some(key => stats[key].stale);
  const coverage = [
    partial && "* Partial data", stale && "† Stale report",
    days.some(day => day.count == null) && "Stripes mark gaps",
    !combined.partial && !combined.stale && combined.before.rate === 0 && "Zero baseline",
  ].filter(Boolean).join(" · ");
  return {
    periods: periods.map(periodLabel), split, playRange: playRange(days, split), scale,
    peak: peak && { ...peak, label: dateLabel(peak.date), flags: flags(peak) },
    change: delta(combined.change), quality: quality(combined),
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
  const { before, after, change, partial, stale } = stats.agents;
  return {
    change, partial, stale,
    days: [...before.readings, ...after.readings],
    split: before.days.length,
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
  const { change, days, split } = data;
  const plot = tile.querySelector(".gta-mini");
  const peak = Math.max(1, ...days.map(day => day.count ?? 0));
  const dates = [days.slice(0, split), days.slice(split)].map(period => {
    const first = period[0].date;
    const last = period.at(-1).date;
    const year = first.slice(0, 4) === last.slice(0, 4) ? "" : ", " + first.slice(0, 4);
    return (first === last ? "" : dateLabel(first) + year + " – ") + dateLabel(last) + ", " + last.slice(0, 4);
  });
  tile.querySelector(".gta-dates").replaceChildren(...dates.map(text => span(text)));
  const showRate = change == null && stats.agents.after.observed > 0;
  tile.querySelector(".gta-stat strong").textContent = showRate ? rateLabel(stats.agents.after.rate) : delta(change);
  tile.querySelector(".gta-stat span").textContent = showRate ? "Agents per day since launch" : "Agents per day";
  plot.setAttribute("aria-label", "Daily agents before and after launch, " + dates.join(" versus "));
  plot.replaceChildren(...days.map((day, i) => {
    const { date, count } = day;
    const bar = span("", i < split ? "before" : "after");
    bar.title = date + " · Agents · " + readingLabel(day);
    if (count == null) bar.classList.add("missing");
    else if (count === 0) bar.classList.add("zero");
    else bar.style.height = 100 * count / peak + "%";
    return bar;
  }));
  note.textContent = [
    quality(stats.agents),
    change == null && "Change unavailable",
  ].filter(Boolean).join(" · ");
  note.hidden = !note.textContent;
}

export function initializeGtaReport(days, latest, labels) {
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

  let stats = vacationStats(days, latest);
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

  function draw(key, { before, after, change }) {
    currentMetric = key;
    const label = labels[key].toLowerCase();
    const series = [...before.readings, ...after.readings];
    const maximum = Math.max(1, ...series.map(day => day.count ?? 0));
    if (change == null) {
      headline.textContent = "Daily " + label + " · " + (quality(stats[key]) || "Zero baseline");
    } else headline.replaceChildren(span(delta(change)), " " + label + " per day");
    const peak = before.readings.reduce((best, day) => (day.count ?? -1) > (best.count ?? -1) ? day : best);
    const launchCount = after.readings[0].count;
    const highlight = report.querySelector("#gta-peak");
    highlight.replaceChildren();
    if (peak.count > 0 && launchCount != null) {
      const prefix = before.partial || before.stale ? "Observed high on " : "Peak on ";
      highlight.append(span(prefix + dateLabel(peak.date) + " · " + number.format(peak.count) + flags(peak)),
        " → ", span("Launch day · " + number.format(launchCount) + flags(after.readings[0])));
    }
    renderPlayRange(report.querySelector("#gta-plot"), series.length, playRange(series, before.days.length));
    bars.replaceChildren(...series.map(day => {
      const bar = span("", day.date < launch ? "before" : "after");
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
      [before, after].some(p => p.observed < p.days.length) ? "Hatched days are unavailable." : "",
      metricOrder.some(metric => stats[metric].partial) && "* Partial data. Averages use observed days only.",
      metricOrder.some(metric => stats[metric].stale) && "† Stale report.",
      before.rate === 0 ? "Percentage unavailable for a zero baseline." : "",
    ].filter(Boolean).join(" ");
    status.hidden = !status.textContent;
  }

  function render() {
    renderGallery(stats);
    const { before, after } = stats[defaultMetric];
    const periods = [periodLabel(before), periodLabel(after)];
    report.querySelector("#gta-periods").replaceChildren(...periods.map(text => span(text)));
    report.querySelector("#gta-end").textContent = dateLabel(latest);
    controls.replaceChildren();
    for (const key of metricOrder) {
      const label = labels[key];
      const comparison = stats[key];
      const { before, after, change } = comparison;
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.gtaMetric = key;
      const maximum = Math.max(before.rate, after.rate) || 1;
      button.append(span(label), span(delta(change), "gta-delta"));
      for (const [index, period] of [before, after].entries()) {
        const { rate, observed, total } = period;
        const bar = span("", "gta-rate");
        bar.style.width = 100 * (rate ?? 0) / maximum + "%";
        const value = span(markedRate(period));
        const count = observed ? number.format(total) + " over " + observed + " days" : "Unavailable";
        value.title = [periods[index], count, observed && period.partial && "Partial data", period.stale && "Stale report"].filter(Boolean).join(" · ");
        value.setAttribute("aria-label", value.title + " · " + value.textContent + " per day");
        button.append(bar, value);
      }
      button.addEventListener("click", () => {
        for (const option of controls.children) option.setAttribute("aria-pressed", String(option === button));
        draw(key, comparison);
      });
      button.setAttribute("aria-pressed", String(key === currentMetric));
      controls.append(button);
      if (key === defaultMetric) {
        teaser.textContent = change == null ? "Daily agents · " + (quality(comparison) || "Zero baseline")
          : delta(change) + " " + label.toLowerCase() + " per day";
      }
    }
    draw(currentMetric, stats[currentMetric]);
  }
  render();
  return (nextDays, nextDate) => {
    const next = vacationStats(nextDays, nextDate);
    if (!next) return;
    const previous = slider.value;
    stats = next;
    latest = nextDate;
    render();
    slider.value = previous;
    slider.oninput();
    refreshStory?.();
  };
}
