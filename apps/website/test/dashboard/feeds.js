// Synthetic public data only. One session resumes across Denver midnight on
// Nov 16/17. The 150 tokens on the 16th include 30 unattributed tokens.
// The 25 on the 17th are the increase, not the session's cumulative count.
export function dashboardFeeds({ legacy = false, stale = false } = {}) {
  const timeZone = "America/Denver";
  const month = "2026-11";
  const date = "2026-11-16";
  const generatedAt = "2026-12-01T07:15:00.000Z";
  const syncedAt = stale ? "2026-11-18T09:00:00.000Z" : generatedAt;
  const agentsFrom = "2026-11-01";
  const name = "example/clock";
  const projects = [{
    name, key: "clock", commits: 3, pushes: 1,
    activity: [
      ...["a", "b", "c"].map((id, index) => ({
        date, occurredAt: date + "T18:0" + index + ":00.000Z", kind: "commit",
        subject: "Fix timer " + id, url: "https://github.com/" + name + "/commit/" + id.repeat(40),
      })),
      {date, occurredAt: date + "T19:00:00.000Z", kind: "push", subject: "Push observed", key: "push-one"},
    ],
  }];
  const tokens = (day, amount) => ({
    localDate: month + "-" + day, tokens: amount, tokensKnowledge: amount === null ? "unknown" : "complete",
  });
  const primary = {
    schemaVersion: 1, generatedAt, timeZone,
    coverage: {commitsAt: generatedAt, pushesAt: generatedAt, agentsAt: generatedAt, agentsFrom},
    months: [{
      month, projects, tokens: 185, tokensKnowledge: "partial",
      agentDays: [
        {localDate: date, agents: 1, subagents: 1},
        {localDate: "2026-11-17", agents: 1, subagents: 0},
        {localDate: "2026-11-19", agents: 1, subagents: 0},
        {localDate: "2026-11-24", agents: 1, subagents: 0},
      ],
      tokenDays: [tokens(16, 150), tokens(17, 25), tokens(18, 0), tokens(19, null), tokens(24, 10)],
    }],
  };
  const windows = {
    generatedAt: syncedAt, syncedAt, agentsFrom,
    git: {commitsAt: syncedAt, pushesAt: syncedAt, months: [{month, projects: structuredClone(projects)}]},
    months: [{
      month, tokens: 50, agentDays: [{localDate: date, agents: 1, subagents: 0}],
      ...(legacy ? {} : {tokenDays: [tokens(16, 50), tokens(17, 0), tokens(18, 0)]}),
    }],
  };
  return {primary, secondary: {schemaVersion: 1, timeZone, devices: {"windows-pc": windows}}};
}
