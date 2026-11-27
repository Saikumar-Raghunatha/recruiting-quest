// Calculates whether the weekly application total reaches the squad's raid target.

export type RaidProgress = {
  current: number;
  target: number;
  reached: boolean;
};

export function raidProgress(current: number, target: number): RaidProgress {
  return { current, target, reached: target > 0 && current >= target };
}
