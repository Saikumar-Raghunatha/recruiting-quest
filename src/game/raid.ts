// Squad raid progress and the "already paid this week?" check (docs/05 §7). Pure logic
// only — no Supabase, no React (docs/07 §3). The repo layer supplies the squad-wide weekly
// application count and the user's own existing xp_events reasons.

import { mondayOf } from '@/utils/dates';

/** Paid once, to every member whose own phone next notices the raid completed. */
export const RAID_PAYOUT_XP = 100;

/**
 * The dedup key for this week's raid payout: `RAID_<year>-W<week>`. Not an ISO week number
 * (ISO's "week 1" rules are more than this needs) — just a stable, deterministic label tied
 * to our own Monday-start week (`mondayOf`), consistent for every day in the same week and
 * guaranteed to change exactly once a week.
 */
export function raidReason(today: Date = new Date()): string {
  const monday = mondayOf(today);
  const year = monday.getFullYear();
  const jan1 = new Date(year, 0, 1);
  const daysSinceJan1 = Math.round((monday.getTime() - jan1.getTime()) / (24 * 60 * 60 * 1000));
  const week = Math.floor(daysSinceJan1 / 7) + 1;
  return `RAID_${year}-W${String(week).padStart(2, '0')}`;
}

export type RaidProgress = {
  current: number;
  target: number;
  reached: boolean;
};

/** Squad raid progress (docs/05 §7): total applications logged this week vs. the target. */
export function raidProgress(current: number, target: number): RaidProgress {
  return { current, target, reached: current >= target };
}

/**
 * True if the user already has an xp_events row for this week's raid (docs/05 §7: "The app
 * checks whether an xp_events row with that reason already exists, so it's never paid
 * twice"). Each user's own reads only ever see their own `RAID_...` reasons (RLS), which is
 * exactly the scope this needs — see src/context/GameContext.tsx's processEvent for why a
 * per-user check is correct even though the raid itself is squad-wide.
 */
export function hasAlreadyPaidRaid(existingReasons: string[], today: Date = new Date()): boolean {
  return existingReasons.includes(raidReason(today));
}
