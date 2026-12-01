// Calculates reminder dates and formats the local time shown in the app.

export const FOLLOW_UP_TIMES = [
  { label: 'Morning', time: '09:00' },
  { label: 'Afternoon', time: '14:00' },
  { label: 'Evening', time: '18:00' },
] as const;

export const FOLLOW_UP_SHORTCUTS = [
  { label: 'Tomorrow morning', days: 1 },
  { label: 'In 3 days', days: 3 },
  { label: 'In 1 week', days: 7 },
  { label: 'In 2 weeks', days: 14 },
] as const;

export function followUpTime(value: string): string | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) return null;
  return `${match[1].padStart(2, '0')}:${match[2]}`;
}

export function localFollowUp(day: Date, time: string, days = 0): Date {
  const [hour, minute] = time.split(':').map(Number);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + days, hour, minute);
}

export function quickFollowUp(days: number, defaultTime: string, now = new Date()): Date {
  return localFollowUp(now, days === 1 ? '09:00' : defaultTime, days);
}

export function followUpTimeOf(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export function snoozeFollowUp(scheduled: Date, days: 1 | 3, now = new Date()): Date {
  return localFollowUp(scheduled > now ? scheduled : now, followUpTimeOf(scheduled), days);
}

export function followUpTimeLabel(time: string): string {
  return localFollowUp(new Date(), time).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

export function followUpLabel(at: string): string {
  const date = new Date(at);
  const day = date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return `${day}, ${date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
}

export function followUpPrompt(name: string, note: string | null): string {
  const detail = note?.trim() ? ` I kept thinking about this part of our conversation: “${note.trim()}”` : '';
  return `Hi ${name.trim().split(/\s+/)[0]}, thanks again for making time to chat.${detail} I’d love to stay in touch.`;
}

export function getJourneyFollowUps<T extends { at: string; nudgeDismissed?: boolean }>(
  reminders: readonly T[], enabled: boolean, now: number,
): { due: T[]; nextAt: number | null } {
  const due: T[] = [];
  let nextAt: number | null = null;
  if (!enabled) return { due, nextAt };

  for (const reminder of reminders) {
    if (reminder.nudgeDismissed) continue;
    const at = Date.parse(reminder.at);
    if (at <= now) due.push(reminder);
    else if (at > now && (nextAt === null || at < nextAt)) nextAt = at;
  }
  due.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return { due, nextAt };
}
