const commitSha = /\/commit\/([0-9a-f]{40,64})$/i;

const hasInstant = (row) => typeof row?.occurredAt === "string"
  && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(row.occurredAt)
  && Number.isFinite(Date.parse(row.occurredAt))
  && new Date(row.occurredAt).toISOString().slice(0, 19) === row.occurredAt.slice(0, 19);
const preferTimestamp = (previous, row) => previous && (hasInstant(previous) || !hasInstant(row)) ? previous : row;

export function mergeGitHubHistory(sources) {
  const names = new Map();
  const keysByName = new Map();
  for (const months of sources) {
    for (const { projects } of months) {
      for (const { key, name } of projects) {
        if (key && (!names.has(key) || name.startsWith("Private project "))) names.set(key, name);
        if (key && !keysByName.has(name.toLowerCase())) keysByName.set(name.toLowerCase(), key);
      }
    }
  }

  const repositories = new Map();
  for (const months of sources) {
    for (const { projects } of months) {
      for (const project of projects) {
        const slug = project.name.toLowerCase();
        const key = project.key ?? keysByName.get(slug) ?? slug;
        const name = names.get(key) ?? project.name;
        const repo = repositories.get(key) ?? { name, commits: new Map(), days: new Map(), eventDates: new Map() };
        repositories.set(key, repo);
        const counts = new Map();
        for (const event of project.activity) {
          // The anonymized projection wins if an older companion still names this repository.
          const row = name.startsWith("Private project ")
            ? { kind: event.kind, key: event.key, date: event.date, occurredAt: event.occurredAt, gitKind: event.gitKind }
            : event;
          const sha = row.kind === "commit" && commitSha.exec(row.url ?? "")?.[1].toLowerCase();
          if (sha) {
            repo.commits.set(sha, preferTimestamp(repo.commits.get(sha), row));
            continue;
          }
          const bucket = `${row.date}:${row.kind}`;
          if (row.key) {
            const previous = repo.eventDates.get(row.key);
            if (previous && previous !== bucket) continue;
            repo.eventDates.set(row.key, bucket);
          }
          const day = repo.days.get(bucket) ?? { identified: new Map(), largest: [] };
          repo.days.set(bucket, day);
          if (row.key) day.identified.set(row.key, preferTimestamp(day.identified.get(row.key), row));
          const rows = counts.get(bucket) ?? [];
          rows.push(row);
          counts.set(bucket, rows);
        }
        for (const [bucket, rows] of counts) {
          const day = repo.days.get(bucket);
          if (rows.length > day.largest.length || rows.length === day.largest.length
            && rows.filter(hasInstant).length > day.largest.filter(hasInstant).length) day.largest = rows;
        }
      }
    }
  }

  const byMonth = new Map();
  for (const { name, commits, days } of repositories.values()) {
    const activity = [...commits.values()];
    for (const { identified, largest } of days.values()) {
      activity.push(...identified.values());
      // Older exports may only provide daily multiplicity. Preserve that lower
      // bound without assuming that unidentified rows represent extra pushes.
      const missing = Math.max(0, largest.length - identified.size);
      activity.push(...largest.filter((row) => !row.key).slice(0, missing));
    }
    const projectMonths = new Map();
    for (const row of activity.sort((a, b) => b.date.localeCompare(a.date))) {
      const month = row.date.slice(0, 7);
      const project = projectMonths.get(month) ?? { name, commits: 0, pushes: 0, activity: [] };
      if (row.kind === "commit") project.commits++;
      else project.pushes++;
      project.activity.push(row);
      projectMonths.set(month, project);
    }
    for (const [month, project] of projectMonths) {
      const projects = byMonth.get(month) ?? [];
      projects.push(project);
      byMonth.set(month, projects);
    }
  }
  return byMonth;
}

// GitHub observations are shared. Use the last successful check across devices
// for each metric. A check early on a date cannot close that reporting day.
export function gitCoverage(reports, timeZone, now, staleMinutes) {
  const date = new Intl.DateTimeFormat("sv-SE", { timeZone });
  return Object.fromEntries(["commits", "pushes"].map(key => {
    const instants = reports.map(report => Date.parse(report?.[key + "At"]))
      .filter(at => Number.isFinite(at) && at <= now);
    if (!instants.length) return [key, null];
    const at = Math.max(...instants);
    return [key, { through: date.format(at), stale: now - at >= staleMinutes * 60_000 }];
  }));
}

export function gitDayQuality(day, coverage) {
  const partial = new Set(), stale = new Set();
  for (const key of ["commits", "pushes"]) {
    const check = coverage[key];
    if (check?.stale && day.date >= check.through) {
      stale.add(key);
      stale.add("projects");
    }
    // Push history is a lower bound. Preserve observed events even when
    // coverage is absent, stale or stops before the end of a closed day.
    if (day[key] != null && (key === "pushes" || !check || day.date >= check.through)) {
      partial.add(key);
      partial.add("projects");
    }
  }
  return { partial, stale };
}
