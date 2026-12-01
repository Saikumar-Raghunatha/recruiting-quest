// Matches duplicate log pairs and preserves the details needed for a manual merge.
export function logDuplicateKey(entry: { personName: string; company: string } | { company: string; role: string }): string {
  const pair = 'personName' in entry ? [entry.personName, entry.company] : [entry.company, entry.role];
  return JSON.stringify(pair.map((value) => value.trim().toLowerCase()));
}

export function duplicateGroups<T>(entries: readonly T[], key: (entry: T) => string): T[][] {
  const groups = new Map<string, T[]>();
  for (const entry of entries) {
    const identity = key(entry);
    const existing = groups.get(identity);
    if (existing) existing.push(entry);
    else groups.set(identity, [entry]);
  }
  return [...groups.values()].filter((group) => group.length > 1);
}

export function keepMostComplete<T extends { fields: readonly unknown[] }>(entries: [T, ...T[]]): T {
  const score = (entry: T) => entry.fields.filter((value) => typeof value === 'string' ? value.trim() : value).length;
  return entries.reduce((best, entry) => score(entry) > score(best) ? entry : best);
}

export function mergeChatReminders<T extends { chatId: string; at: string }>(
  reminders: readonly T[], keeper: string, removed: readonly string[],
): T[] {
  const ids = new Set([keeper, ...removed]);
  const next = reminders.filter((row) => !ids.has(row.chatId));
  const earliest = reminders.filter((row) => ids.has(row.chatId))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0];
  if (earliest) next.push({ ...earliest, chatId: keeper });
  return next;
}

export async function runWithSaveLock(lock: { current: boolean }, save: () => Promise<void>): Promise<void> {
  if (lock.current) return;
  lock.current = true;
  try {
    await save();
  } finally {
    lock.current = false;
  }
}
