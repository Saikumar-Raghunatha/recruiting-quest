// Calculates whether the weekly application total reaches the squad's raid target.

export type RaidProgress = {
  current: number;
  target: number;
  reached: boolean;
};

export function raidProgress(current: number, target: number): RaidProgress {
  return { current, target, reached: target > 0 && current >= target };
}

const raidDateFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Chicago',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
});

/** Represents the shared Austin calendar day for use with the date-only helpers. */
export function raidCalendarDay(now = new Date()): Date {
  const parts = raidDateFormat.formatToParts(now);
  const year = Number(parts.find(({ type }) => type === 'year')?.value);
  const month = Number(parts.find(({ type }) => type === 'month')?.value);
  const day = Number(parts.find(({ type }) => type === 'day')?.value);
  return new Date(year, month - 1, day);
}
