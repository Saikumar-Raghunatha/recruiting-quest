// Local calendar-day date helpers. Dates always use the phone's LOCAL day, never UTC
// (AGENTS.md §7) — important near midnight, where converting through UTC can shift the day.
// Monday-of-week and "N days ago" helpers (Log/Stats) come later, once something needs them.

/** Formats a Date as the phone's local calendar day, "YYYY-MM-DD" (for Postgres `date` columns). */
export function toLocalDateString(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Parses a Postgres `date` string ("YYYY-MM-DD") as a local calendar day. Never use
 * `new Date("YYYY-MM-DD")` for this — that parses as UTC midnight, which can land on the
 * wrong local day depending on the phone's time zone (AGENTS.md §7).
 */
function parseLocalDateString(dateString: string): Date {
  const [year, month, day] = dateString.split('-').map(Number);
  return new Date(year, month - 1, day);
}

/**
 * Whole calendar days from today to `targetDate` ("YYYY-MM-DD"), e.g. for Me's "47 days to
 * target" (docs/03 #10) and `UserStats.daysToTarget` (docs/04 §3). Can be negative — a
 * target date in the past just counts down past zero, it isn't clamped.
 */
export function daysUntil(targetDate: string, today: Date = new Date()): number {
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const target = parseLocalDateString(targetDate);
  const msPerDay = 24 * 60 * 60 * 1000;
  return Math.round((target.getTime() - startOfToday.getTime()) / msPerDay);
}
