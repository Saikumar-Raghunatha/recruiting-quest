// Formats the sender’s nudge cooldown and total limit for a pending request.

export type RequestNudgeState = { count: number; lastAt: string };

const minuteMs = 60_000;
const hourMs = 60 * minuteMs;
const dayMs = 24 * hourMs;

export function requestNudgeButton(state: RequestNudgeState | undefined, now: number) {
  if (!state) return { label: 'Nudge', disabled: false, detail: null };

  const elapsed = Math.max(0, now - Date.parse(state.lastAt));
  const age = elapsed < minuteMs ? 'just now' : elapsed < hourMs ? `${Math.floor(elapsed / minuteMs)}m ago`
    : elapsed < dayMs ? `${Math.floor(elapsed / hourMs)}h ago` : `${Math.floor(elapsed / dayMs)}d ago`;
  const recent = `Nudged ${age}`;
  if (state.count >= 3) return { label: 'Nudge limit reached', disabled: true, detail: recent };
  const timeLeft = dayMs - elapsed;
  if (timeLeft <= 0) return { label: 'Nudge', disabled: false, detail: recent };
  const left = timeLeft < hourMs ? `${Math.ceil(timeLeft / minuteMs)}m` : `${Math.ceil(timeLeft / hourMs)}h`;
  return { label: 'Nudged, try again tomorrow', disabled: true, detail: `${recent} · ${left} left` };
}
