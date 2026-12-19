// Shared by the local collector and the static dashboard. Only compare actual
// monthly readings. An estimated date alone never confirms a refill.
export function isSunoRefill(prior, current, calendar) {
  if (!prior || prior.scope === "balance" || current.scope === "balance" || !prior.allowance ||
      prior.allowance !== current.allowance || current.remaining <= prior.remaining) return false;
  return prior.resetsAt ? Date.parse(current.observedAt) >= Date.parse(prior.resetsAt)
    : Boolean(prior.estimatedResetDate && calendar.format(Date.parse(current.observedAt)) >= prior.estimatedResetDate);
}

// Inputs are ordered, validated observations for one account. The last known
// usage can be short of the eventual cycle total. Do not sum periodic snapshots.
/** @param {Array<{scope?: string, observedAt: string, allowance?: number | undefined, remaining: number,
 *  monthlyUsed?: number | undefined, resetsAt?: string | undefined, estimatedResetDate?: string | undefined}>} readings
 *  @param {string} timeZone */
export function sunoCycles(readings, timeZone) {
  const calendar = new Intl.DateTimeFormat("sv-SE", { timeZone });
  const cycles = [];
  let prior, cycle;
  for (const reading of readings) {
    if (!reading.allowance || reading.scope === "balance") continue;
    const { observedAt, remaining, allowance, monthlyUsed } = reading;
    const refill = isSunoRefill(prior, reading, calendar);
    const crossed = prior?.resetsAt && Date.parse(observedAt) >= Date.parse(prior.resetsAt);
    // Keep the new cycle together after a refill on the estimated day, even
    // when tomorrow's estimate advances by one month.
    const estimateMoved = prior?.estimatedResetDate && reading.estimatedResetDate &&
      prior.estimatedResetDate !== reading.estimatedResetDate &&
      calendar.format(Date.parse(observedAt)) > prior.estimatedResetDate &&
      calendar.format(Date.parse(cycle.firstObservedAt)) < prior.estimatedResetDate;
    if (!cycle || refill || crossed || estimateMoved || allowance !== cycle.allowance) {
      cycle = { firstObservedAt: observedAt, lastObservedAt: observedAt, remaining, allowance,
        used: monthlyUsed, readings: 0, refill };
      cycles.push(cycle);
    }
    cycle.lastObservedAt = observedAt;
    cycle.remaining = remaining;
    cycle.used = monthlyUsed;
    cycle.readings++;
    prior = reading;
  }
  return cycles.reverse();
}
