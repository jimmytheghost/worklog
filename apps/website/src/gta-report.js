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

function periodLabel(period) {
  const { days, observed, total } = period;
  const dates = dateLabel(days[0].date) + " – " + dateLabel(days.at(-1).date);
  const counts = observed ? number.format(total) + (observed < days.length ? " partial" : " total") : "Unavailable";
  const coverage = observed === days.length ? observed + (observed === 1 ? " day" : " days")
    : observed + "/" + days.length + " days observed";
  return span(dates + "  ·  " + counts + "  ·  " + coverage);
}

export function initializeGtaReport(days, latest, labels, health) {
  const report = document.querySelector("#gta-report");
  const link = document.querySelector(".gta-link");
  if (!report || !link) return;
  const controls = report.querySelector("#gta-metrics");
  const notes = report.querySelector("#gta-notes");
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

  const stats = vacationStats(days, latest);
  if (!stats) {
    report.querySelector(".gta-body").hidden = true;
    notes.textContent = "Waiting for reports from November 19, 2026 onward.";
    return;
  }

  function draw(key, { before, after, change }) {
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
    report.querySelector("#gta-periods").replaceChildren(periodLabel(before), periodLabel(after));
    report.querySelector("#gta-end").textContent = dateLabel(latest);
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
    const partial = [before, after].some(p => p.observed < p.days.length);
    notes.textContent = [
      "Sep 19, 2026 through " + dateLabel(latest) + ", " + latest.slice(0, 4) + ". Latest day may be partial.",
      partial ? "Hatched days are unavailable and excluded from averages." : "",
      before.rate === 0 ? "No percentage change from a zero baseline." : "",
      controls.querySelector(".gta-partial") ? "* Partial average." : "",
      "Push and Codex history may be incomplete.",
      health.stale ? "Some reports are stale." : "",
      health.unavailable || !health.deviceFeedAvailable ? "Some device reports are unavailable." : "",
    ].filter(Boolean).join(" ");
  }

  const metricOrder = ["agents", "subagents", "commits", "pushes"];
  const defaultMetric = metricOrder[0];
  for (const key of metricOrder) {
    const label = labels[key];
    const comparison = stats[key];
    const { before, after, change } = comparison;
    const button = document.createElement("button");
    button.type = "button";
    const maximum = Math.max(before.rate, after.rate) || 1;
    button.append(span(label), span(delta(change), "gta-delta"));
    for (const [index, { rate, observed, days }] of [before, after].entries()) {
      const bar = span("", "gta-rate");
      bar.style.width = 100 * (rate ?? 0) / maximum + "%";
      const value = span(rate == null ? "N/A" : (rate > 0 && rate < .005 ? "<0.01" : average.format(rate)));
      if (observed && observed < days.length) {
        value.className = "gta-partial";
        value.textContent += "*";
      }
      value.setAttribute("aria-label", (index ? "Since launch " : "Before launch ") + value.textContent);
      button.append(bar, value);
    }
    button.addEventListener("click", () => {
      for (const option of controls.children) option.setAttribute("aria-pressed", String(option === button));
      draw(key, comparison);
    });
    button.setAttribute("aria-pressed", String(key === defaultMetric));
    controls.append(button);
    if (key === defaultMetric) {
      teaser.textContent = change == null ? "Vacation mode" : delta(change) + " " + label.toLowerCase() + " per day";
    }
  }
  draw(defaultMetric, stats[defaultMetric]);
}
