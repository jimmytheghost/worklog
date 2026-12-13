import { mergeGitHubHistory } from "./github-history.js?v=2";
import { mergeTokenDays, validDate } from "./date-ranges.js?v=4";

const amount = value => Number.isSafeInteger(value) && value >= 0;
const sum = values => values.some(amount) ? values.filter(amount).reduce((a,b) => a+b,0) : null;
export const unassigned = "Unattributed";
export const deviceName = id => ({primary:"MacBook Pro","windows-pc":"Windows PC","mac-mini":"Mac mini"})[id] || id.replaceAll("-", " ");

export function deviceSources(data, devices) {
  const sources = [{id:"primary", months:data.months, syncedAt:data.coverage.agentsAt, agentsFrom:data.coverage.agentsFrom},
    ...devices.map(([id,d]) => ({id, months:d.months, syncedAt:d.syncedAt, agentsFrom:d.agentsFrom}))];
  if (!devices.some(([id]) => id === "windows-pc")) sources.push({id:"windows-pc", months:[]});
  return sources;
}

export function projectRows(m) {
  return Array.isArray(m.projectDays) ? m.projectDays : [
      ...new Set([...(m.agentDays ?? []), ...(m.tokenDays ?? [])].map(row => row.localDate))
    ].map(localDate => ({ ...m.agentDays?.find(d => d.localDate === localDate),
      ...m.tokenDays?.find(d => d.localDate === localDate), localDate, name:null }));
}

// Projects belong to GitHub. Recording devices own only their local Codex observations.
export function dashboardScope(data, devices, device = "", project = "") {
  const git = mergeGitHubHistory([data.months, ...devices.flatMap(([, d]) => d.git ? [d.git.months] : [])]);
  const sources = deviceSources(data, devices).filter(source => !device || source.id === device);
  const months = new Map();
  const ensure = month => {
    if (!months.has(month)) months.set(month, {month, projects:new Map(), agents:new Map(), totals:[]});
    return months.get(month);
  };
  for (const {month} of data.months) ensure(month);
  for (const [month, projects] of git) {
    const target = ensure(month);
    for (const p of projects) if (!project || p.name === project) target.projects.set(p.name, p);
  }

  const inputs = sources.map(source => source.months.map(m => {
    const target = ensure(m.month);
    const rows = projectRows(m);
    const matched = [];
    for (const day of rows) {
      const name = day.name ?? unassigned;
      if (project && project !== name) continue;
      if (!validDate(day.localDate) || !day.localDate.startsWith(m.month + "-")) continue;
      const row = {...day, tokens: day.tokens ?? null, tokensKnowledge: day.tokensKnowledge ?? "unknown"};
      const entry = target.projects.get(name) ?? {name, activity:[], commits:0, pushes:0};
      (entry.aiDays ??= []).push(row);
      target.projects.set(name,entry);
      matched.push(row);
    }
    const agentDays = project ? matched : m.agentDays;
    for (const row of agentDays ?? []) {
      const list = target.agents.get(row.localDate) ?? [];
      list.push(row);
      target.agents.set(row.localDate,list);
    }
    if (!project) target.totals.push(m.tokens);
    return project ? {month:m.month, tokenDays:matched} : m;
  }));
  const tokenDays = mergeTokenDays(inputs);
  const grouped = [...months.values()].map(m => ({
    month:m.month, projects:[...m.projects.values()], tokens:sum(m.totals),
    agentDays:[...m.agents].map(([localDate,rows]) => ({localDate,
      agents:sum(rows.map(r => r.agents)), subagents:sum(rows.map(r => r.subagents))})),
  })).sort((a,b) => b.month.localeCompare(a.month));
  return {months:grouped, tokenDays, sources};
}
