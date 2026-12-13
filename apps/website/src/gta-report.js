import { initializeStory } from "./gta-story.js?v=4";
import { selectRange } from "./date-ranges.js?v=2";

const start = "2026-09-19";
const launch = "2026-11-19";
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

export function vacationStats(days, latest) {
  if (latest < launch) return null;
  // Reuse the dashboard calendar so missing months stay gaps and measured zeros count.
  const baseline = selectRange([], days, { start, end: "2026-11-18" }, latest);
  const vacation = selectRange([], days, { start: launch, end: latest }, latest);
  function period({ days, totals }, key) {
    const observed = days.filter(day => day[key] != null).length;
    const total = totals[key];
    return { days, observed, total, rate: observed ? total / observed : null };
  }
  return Object.fromEntries(Object.keys(baseline.totals).map(key => {
    const before = period(baseline, key);
    const after = period(vacation, key);
    const change = before.rate > 0 && after.rate != null ? after.rate / before.rate - 1 : null;
    return [key, { before, after, change }];
  }));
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

// Combine only dates with both observations. Git activity stays in its own comparisons.
export function storyData(stats, labels, scale = "sqrt") {
  const periods = [stats.agents.before, stats.agents.after];
  const counts = periods.map(period => period.days.map(({ date, agents, subagents }) => ({
    date, label: dateLabel(date),
    count: agents == null || subagents == null ? null : agents + subagents,
  })));
  const rates = counts.map(days => {
    const known = days.filter(day => day.count != null);
    return known.length ? known.reduce((total, day) => total + day.count, 0) / known.length : null;
  });
  const [before, after] = rates;
  const change = before > 0 && after != null ? after / before - 1 : null;
  const peak = counts[0].reduce((best, day) =>
    day.count != null && (!best || day.count > best.count) ? day : best, null);
  const days = counts.flat();
  const { height, ticks } = chartScale(Math.max(1, ...days.map(day => day.count ?? 0)), scale);
  const partial = days.some(day => day.count == null);
  let partialRates = false;
  const metrics = metricOrder.map(key => {
    const metric = stats[key];
    const maximum = Math.max(metric.before.rate, metric.after.rate) || 1;
    if ([metric.before, metric.after].some(p => p.observed && p.observed < p.days.length)) partialRates = true;
    return {
      label: labels[key], change: delta(metric.change),
      rates: [metric.before, metric.after].map(({ rate, observed, days }) => ({
        label: rateLabel(rate) + (observed && observed < days.length ? "*" : ""),
        width: 100 * (rate ?? 0) / maximum,
      })),
    };
  });
  return {
    periods: periods.map(periodLabel), split: counts[0].length, peak, scale,
    change: delta(change) + (partial && change != null ? "*" : ""),
    averages: rates.map(rateLabel),
    days: days.map(day => ({ ...day, height: day.count == null ? null : height(day.count) })),
    ticks: ticks.map(value => ({ value, height: height(value) })),
    metrics, partial: partial || partialRates,
  };
}

// The gallery uses the same unfiltered daily agent rates as the report's opening view.
export function galleryPreview(stats) {
  if (!stats) return null;
  const { before, after, change } = stats.agents;
  const days = [...before.days, ...after.days];
  return {
    change,
    partial: days.some(day => day.agents == null || day.partialMetrics?.includes("agents")),
    stale: days.some(day => day.staleMetrics?.includes("agents")),
    days: days.map(day => ({ date: day.date, count: day.agents ?? null })),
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
  const { change, days, split, partial, stale } = data;
  const plot = tile.querySelector(".gta-mini");
  const peak = Math.max(1, ...days.map(day => day.count ?? 0));
  const dates = [days.slice(0, split), days.slice(split)].map(period => {
    const first = period[0].date;
    const last = period.at(-1).date;
    const year = first.slice(0, 4) === last.slice(0, 4) ? "" : ", " + first.slice(0, 4);
    return (first === last ? "" : dateLabel(first) + year + " – ") + dateLabel(last) + ", " + last.slice(0, 4);
  });
  tile.querySelector(".gta-dates").replaceChildren(...dates.map(text => span(text)));
  tile.querySelector(".gta-stat strong").textContent = change == null ? "N/A" : delta(change);
  plot.setAttribute("aria-label", "Daily agents before and after launch, " + dates.join(" versus "));
  plot.replaceChildren(...days.map(({ date, count }, i) => {
    const bar = span("", i < split ? "before" : "after");
    bar.title = date + " · " + (count == null ? "Unavailable" : number.format(count) + (count === 1 ? " agent" : " agents"));
    if (count == null) bar.classList.add("missing");
    else if (count === 0) bar.classList.add("zero");
    else bar.style.height = 100 * count / peak + "%";
    return bar;
  }));
  note.textContent = [
    change == null && "Daily change unavailable",
    partial && "Partial data",
    stale && "Stale report",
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
    const series = [...before.days, ...after.days];
    const maximum = Math.max(1, ...series.map(day => day[key] ?? 0));
    const rate = change == null ? "Daily " + label : label + " per day";
    headline.replaceChildren(span(delta(change)), " " + rate);
    const peak = before.days.reduce((best, day) => (day[key] ?? -1) > (best[key] ?? -1) ? day : best);
    const launchCount = after.days[0][key];
    const highlight = report.querySelector("#gta-peak");
    highlight.replaceChildren();
    if (peak[key] > 0 && launchCount != null) {
      highlight.append(span("Peak on " + dateLabel(peak.date) + " · " + number.format(peak[key])),
        " → ", span("Launch day · " + number.format(launchCount)));
    }
    const plot = report.querySelector("#gta-plot");
    plot.style.setProperty("--launch", 100 * before.days.length / series.length + "%");
    bars.replaceChildren(...series.map(day => {
      const bar = span("", day.date < launch ? "before" : "after");
      if (day[key] == null) bar.classList.add("missing");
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
        if (day[key] != null) bars.children[index].style.height = height(day[key]) + "%";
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
      const count = day[key] == null ? "Unavailable" : number.format(day[key]);
      const text = dateLabel(day.date) + " · " + count;
      readout.textContent = text;
      slider.setAttribute("aria-valuetext", text + " " + label);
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
      controls.querySelector(".gta-partial") ? "* Average over observed days." : "",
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
      for (const [index, { rate, observed, days, total }] of [before, after].entries()) {
        const bar = span("", "gta-rate");
        bar.style.width = 100 * (rate ?? 0) / maximum + "%";
        const value = span(rateLabel(rate));
        if (observed && observed < days.length) {
          value.className = "gta-partial";
          value.textContent += "*";
        }
        const count = observed ? number.format(total) + " over " + observed + " days" : "Unavailable";
        value.title = periods[index] + " · " + count;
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
        teaser.textContent = change == null ? "Vacation mode" : delta(change) + " " + label.toLowerCase() + " per day";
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
