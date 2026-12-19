import { validDate } from "./date-ranges.js?v=4";

const number = new Intl.NumberFormat("en-US");
const instant = value => typeof value === "string" && /T\d\d:\d\d.*(Z|[+-]\d\d:\d\d)$/.test(value)
  ? Date.parse(value) : NaN;

// A total balance can include purchased or daily credits. Only a monthly
// reading can supply a denominator or be expired by a subscription reset.
export function sunoRemaining(report, now = Date.now()) {
  const { scope, remaining, allowance, observedAt, resetsAt, estimatedResetDate } = report ?? {};
  const monthly = scope === "monthly";
  const observed = instant(observedAt);
  if ((!monthly && scope !== "balance") || !Number.isSafeInteger(remaining) || remaining < 0
      || !Number.isFinite(observed) || observed > now) return null;

  const reset = monthly && resetsAt != null ? instant(resetsAt) : null;
  if (reset !== null && !(reset > observed)) return null;
  if (monthly && allowance != null && (!Number.isSafeInteger(allowance) || allowance <= 0 || remaining > allowance)) return null;
  return {
    monthly, remaining, observedAt,
    allowance: monthly ? allowance ?? null : null,
    resetsAt: monthly ? resetsAt ?? null : null,
    estimatedResetDate: monthly && reset === null && validDate(estimatedResetDate) ? estimatedResetDate : null,
    expired: reset !== null && reset <= now,
    stale: now - observed >= 35 * 60_000,
  };
}

function timestamp(date, timeZone) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone,
  }).format(new Date(date));
}

export function sunoResetLabel({ resetsAt, estimatedResetDate, expired }, timeZone, now = Date.now()) {
  if (!resetsAt && !estimatedResetDate) return null;
  if (expired) return "Reset " + timestamp(resetsAt, timeZone);

  // Compare calendar labels, so a short or long daylight-saving day counts once.
  // A date-only estimate has no hour and never expires the balance.
  const calendar = new Intl.DateTimeFormat("sv-SE", { timeZone });
  const date = resetsAt ? calendar.format(new Date(resetsAt)) : estimatedResetDate;
  const days = (Date.parse(date) - Date.parse(calendar.format(now))) / 86_400_000;
  const countdown = days < 0 ? "date passed, refresh needed" : days === 0 ? "today"
    : days === 1 ? "tomorrow" : "in " + days + " days";
  const label = resetsAt ? "Resets " + timestamp(resetsAt, timeZone)
    : "Est. reset " + new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(date));
  return label + " · " + countdown;
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

export function renderSunoRemaining(container, report, timeZone, now = Date.now()) {
  if (!container) return;
  container.replaceChildren();
  container.hidden = report == null;
  if (container.hidden) return;

  const reading = sunoRemaining(report, now);
  if (!reading) {
    container.append(element("span", "Suno song credits", "usage-label"), element("span", "Unavailable", "usage-unavailable"));
    return;
  }
  const { monthly, remaining, allowance, observedAt, resetsAt, estimatedResetDate, expired, stale } = reading;
  function time(label, date, className) {
    const node = element("time", label, className);
    node.dateTime = date;
    node.title = timeZone;
    return node;
  }

  const item = element("div", null, "usage-window");
  const count = number.format(remaining) + (allowance ? " of " + number.format(allowance) : "");
  const current = !stale && !expired;
  item.append(element("strong", count + (current ? " left" : " at last check")));
  if (current && allowance) {
    const meter = element("meter");
    meter.max = allowance;
    meter.value = remaining;
    meter.setAttribute("aria-label", "Suno monthly song credits remaining");
    item.append(meter);
  }
  const resetLabel = sunoResetLabel(reading, timeZone, now);
  if (resetLabel) item.append(time(resetLabel, resetsAt ?? estimatedResetDate));
  container.append(element("span", monthly ? "Suno monthly song credits" : "Suno song credits", "usage-label"), item);
  if (!monthly) container.append(element("span", "Monthly breakdown unavailable", "usage-unavailable"));
  else if (!resetLabel) container.append(element("span", "Reset time unavailable", "usage-unavailable"));
  container.append(time((stale ? "Stale · Checked " : "Checked ") + timestamp(observedAt, timeZone), observedAt, "usage-checked"));
}
