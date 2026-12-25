function span(text, className) {
  const node = document.createElement("span");
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

export const periodNames = ["Before", "Playing", "After"];
const comparisons = ["Playing vs. before", "After vs. playing"];

// The report, gallery and standalone Story label both changes in chronological order.
export function renderChanges(container, data, count) {
  const results = [data.quality || data.change, data.reboundQuality || data.rebound];
  container.replaceChildren(...results.slice(0, count - 1).map((text, index) => {
    const group = span("", "gta-change " + periodNames[index + 1].toLowerCase());
    const result = document.createElement("strong");
    result.textContent = text;
    if (index ? data.reboundQuality : data.quality) result.className = "gta-reason";
    group.append(result, span(comparisons[index]));
    return group;
  }));
}

// The first row is the baseline. Each later row compares with the one directly above it.
export function renderDelta(data, index) {
  if (!index) return span("");
  const text = index === 1 ? data.change : data.rebound;
  const reason = index === 1 ? data.quality : data.reboundQuality;
  const value = span(text, "gta-delta " + periodNames[index].toLowerCase());
  value.title = comparisons[index - 1] + " · " + (reason || text);
  value.setAttribute("aria-label", value.title);
  return value;
}

export function periodClass(index, start, end) {
  return index < start ? "before" : index < end ? "playing" : "after";
}

export function renderPeriods(container, dates) {
  container.replaceChildren(...dates.map((range, index) => {
    const name = periodNames[index];
    const row = span("", name.toLowerCase());
    row.append(span(name), span(range));
    return row;
  }));
}

// Both daily charts use the same marker, including the self-contained Story.
export function renderPlayRange(plot, length, { start, end, completed, label }) {
  plot.style.setProperty("--launch", 100 * start / length + "%");
  plot.style.setProperty("--finish", 100 * end / length + "%");
  const marker = plot.querySelector(".gta-play");
  if (!marker) return; // A cached page may still have only the launch label.
  marker.classList.toggle("completed", completed);
  marker.replaceChildren(span(label));
}

function renderStory(dialog, data) {
  const find = selector => dialog.querySelector(selector);
  const { days, split, peak, averages, scale, ticks, metrics, periods } = data;
  const latest = days.at(-1).date;
  const launch = days[split];
  renderChanges(find(".story-delta"), data, periods.length);
  find("#story-measure").textContent = "Agents + subagents per day";
  find("#story-peak").textContent = peak ? (data.quality ? "High on " : "Peak on ") + peak.label + " · " + peak.count + peak.flags : "Peak unavailable";
  find("#story-launch-count").textContent = "Launch day · " + (launch.count ?? "N/A") + launch.flags;
  find("#story-end").textContent = days.at(-1).label;
  find("#story-year").textContent = latest.slice(0, 4) === "2026" ? "2026" : "2026 – " + latest.slice(0, 4);
  find("#story-scale").textContent = scale === "sqrt" ? "Square-root scale" : "Linear scale";
  renderPlayRange(find(".story-plot"), days.length, data.playRange);
  find("#story-ticks").replaceChildren(...ticks.map(({ value, height }) => {
    const tick = span(value);
    tick.style.bottom = height + "%";
    return tick;
  }));
  find("#story-bars").replaceChildren(...days.map(({ date, label, count, height, flags }, index) => {
    const day = span("", periodClass(index, split, data.playRange.end));
    day.dataset.readout = label + " · " + (count ?? "N/A") + flags;
    day.setAttribute("role", "img");
    day.setAttribute("aria-label", date + " · " + (count ?? "Unavailable") + flags);
    if (count == null) day.classList.add("missing");
    else {
      const bar = document.createElement("i");
      bar.style.height = height + "%";
      day.append(bar);
    }
    return day;
  }));
  renderPeriods(find("#story-periods"), periods);
  find("#story-averages").replaceChildren(...averages.map((rate, index) => {
    const value = span(rate, periodNames[index].toLowerCase());
    value.setAttribute("aria-label", periodNames[index] + " · " + rate);
    return value;
  }));
  find("#story-metrics").replaceChildren(...metrics.map(metric => {
    const card = document.createElement("div");
    card.className = "story-metric";
    const name = document.createElement("b");
    name.textContent = metric.label;
    card.append(name);
    for (const [index, { label, width }] of metric.rates.entries()) {
      const bar = document.createElement("i");
      bar.className = periodNames[index].toLowerCase();
      bar.style.width = width + "%";
      const value = span(label);
      value.setAttribute("aria-label", periodNames[index] + " · " + label + " per day");
      card.append(bar, value, renderDelta(metric, index));
    }
    return card;
  }));
  find("#story-coverage").textContent = data.coverage;
  find("#story-coverage").hidden = !data.coverage;
}

// Embed the scoped stylesheet and existing landscape so the saved document works offline.
// Only the Story markup is exported, with no scripts, feed URLs or project history.
async function saveHTML(dialog, latest) {
  const styles = document.querySelector("#story-styles").href;
  const [css, scene] = await Promise.all([styles, new URL("./sunset.svg?v=1", import.meta.url)].map(async url => {
    const response = await fetch(url);
    if (!response.ok) throw new Error("Story asset unavailable");
    return response.text();
  }));
  const standalone = css.replace("./sunset.svg?v=1", "data:image/svg+xml," + encodeURIComponent(scene));
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>GTA REPORT · Worklog · ${latest}</title>
<style>
body { margin: 0; background: #090816; display: grid; min-height: 100vh; min-height: 100dvh; place-items: center; }
.story-frame { max-width: 56.25vh; max-width: 56.25dvh; }
${standalone}
</style>
</head>
<body>
${dialog.querySelector(".story-frame").outerHTML}
</body>
</html>`;
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
  link.download = "gta-report-" + latest + ".html";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

export function initializeStory(buildData) {
  const dialog = document.querySelector("#gta-story");
  const open = document.querySelector("#gta-story-open");
  if (!dialog || !open) return;
  const save = dialog.querySelector("#story-save");
  const error = dialog.querySelector("#story-error");
  function sync() {
    if (location.hash !== "#gta-story") {
      dialog.close();
      return;
    }
    const data = buildData();
    renderStory(dialog, data);
    error.hidden = true;
    if (!dialog.open) dialog.showModal();
    save.onclick = async () => {
      save.disabled = true;
      error.hidden = true;
      try {
        await saveHTML(dialog, data.days.at(-1).date);
      } catch {
        error.textContent = "Couldn’t save the HTML. Try again.";
        error.hidden = false;
      } finally {
        save.disabled = false;
      }
    };
  }
  const gallery = document.querySelector("#gallery-story");
  let fromGallery = false;
  if (gallery) {
    gallery.hidden = false;
    gallery.onclick = () => {
      fromGallery = true;
      location.hash = "gta-story";
    };
  }
  open.onclick = () => { fromGallery = false; location.hash = "gta-story"; };
  dialog.querySelector("#story-close").onclick = () => dialog.close();
  dialog.addEventListener("close", () => {
    const returnToGallery = fromGallery;
    fromGallery = false;
    if (location.hash !== "#gta-story") return;
    if (returnToGallery) {
      history.replaceState(null, "", "#reports");
      gallery.focus();
      return;
    }
    history.replaceState(null, "", "#gta-report");
    document.querySelector("#gta-report").open = true;
    open.focus();
  });
  window.addEventListener("hashchange", sync);
  sync();
  return sync;
}
