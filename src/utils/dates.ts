// Local calendar-day date helpers. Dates always use the phone's LOCAL day, never UTC
// (AGENTS.md §7) — important near midnight, where converting through UTC can shift the day.
// Only what Step 3 needs lives here; Monday-of-week and "N days ago" helpers (Log/Stats) come later.

/** Formats a Date as the phone's local calendar day, "YYYY-MM-DD" (for Postgres `date` columns). */
export function toLocalDateString(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
