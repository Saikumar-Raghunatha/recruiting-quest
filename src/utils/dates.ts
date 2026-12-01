// Local calendar-day date helpers. Dates always use the phone's LOCAL day, never UTC
// (AGENTS.md §7) — important near midnight, where converting through UTC can shift the day.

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
export function parseLocalDateString(dateString: string): Date {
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

/** Strips the time-of-day, keeping only `date`'s local calendar day — for date-only math. */
export function localDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/**
 * The Monday that starts `date`'s week (docs/02 §5: "A week starts on Monday, using the
 * phone's local date"). A Sunday belongs to the week that started the Monday 6 days before
 * it, not the Monday 1 day after.
 */
export function mondayOf(date: Date): Date {
  const day = localDay(date);
  const offsetFromMonday = (day.getDay() + 6) % 7; // Mon=0, Tue=1, ..., Sun=6
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() - offsetFromMonday);
}

/**
 * True if `dateString` ("YYYY-MM-DD") falls in the Monday–Sunday week containing `today`
 * (docs/02 §5 "Applications this week", docs/04 §3 `applicationsThisWeek`).
 */
export function isThisWeek(dateString: string, today: Date = new Date()): boolean {
  const monday = mondayOf(today);
  const nextMonday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 7);
  const date = parseLocalDateString(dateString);
  return date >= monday && date < nextMonday;
}

/** Whole calendar days from `pastDate` ("YYYY-MM-DD") to today, e.g. for "3 days ago" labels. */
export function daysAgo(pastDate: string, today: Date = new Date()): number {
  return -daysUntil(pastDate, today);
}

/** A short relative-time label ("just now", "5m ago", "2h ago", "3d ago") for a timestamp. */
export function timeAgo(iso: string, now: Date = new Date()): string {
  const diffMs = now.getTime() - new Date(iso).getTime();
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}
