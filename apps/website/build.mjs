import { cp, mkdir } from "node:fs/promises";

const output = new URL("./dist/", import.meta.url);
await mkdir(output, { recursive: true });
for (const name of ["dashboard-panel.css", "projects.js", "projects.css", "project-names.js", "heatmap.js", "heatmap.css", "overview.js", "overview-series.js", "overview.css", "roboto-mono-latin.woff2", "roboto-mono-license.html", "feed-refresh.js", "account-tokens.js", "ai-view.js", "ai-view.css", "device-view.js", "device-view.css", "scope.js", "comparison.js", "work-history.js", "work-history.css", "gta-story.js", "gta-story.css", "gta-report.js", "gta-report.css", "sunset.svg", "usage-remaining.js", "index.html", "activity.js", "week-recap.js", "date-ranges.js", "today-range.js", "github-history.js", "heatmap-metrics.js", "metric-explorer.js", "metric-series.js", "metric-explorer.css", "styles.css", "jimmyweber-skull.svg", "preview.png"]) {
  await cp(new URL(`./src/${name}`, import.meta.url), new URL(name, output));
}
