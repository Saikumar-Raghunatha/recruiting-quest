// Validates the entire provider reply before returning any mission copy (docs/04 §6.6).

import type { PersonalizeOutput } from './types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function parsePersonalizeOutput(text: string, missionIds: readonly string[]): PersonalizeOutput {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('AI response did not contain a JSON object.');

  const parsed: unknown = JSON.parse(text.slice(start, end + 1));
  if (!isRecord(parsed) || !Array.isArray(parsed.missions)) {
    throw new Error('AI response did not contain a missions array.');
  }

  const known = new Set(missionIds);
  const seen = new Set<string>();
  return {
    missions: parsed.missions.map((entry: unknown) => {
      if (
        !isRecord(entry)
        || typeof entry.id !== 'string' || !entry.id.trim()
        || typeof entry.title !== 'string' || !entry.title.trim()
        || typeof entry.tip !== 'string' || !entry.tip.trim()
      ) {
        throw new Error('AI response contained invalid mission copy.');
      }
      if (!known.has(entry.id)) throw new Error('AI response contained an unknown mission ID.');
      if (seen.has(entry.id)) throw new Error('AI response contained a duplicate mission ID.');
      seen.add(entry.id);
      return {
        id: entry.id,
        title: [...entry.title.trim()].slice(0, 60).join('').trimEnd(),
        tip: [...entry.tip.trim()].slice(0, 160).join('').trimEnd(),
      };
    }),
  };
}
