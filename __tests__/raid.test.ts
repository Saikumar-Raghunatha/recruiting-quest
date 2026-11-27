// Unit tests for a squad’s weekly raid progress threshold.

import { raidProgress } from '@/game/raid';

describe('raidProgress', () => {
  it('reaching the target of 40 marks the raid reached', () => {
    expect(raidProgress(40, 40).reached).toBe(true);
  });

  it('below the target is not reached', () => {
    expect(raidProgress(39, 40).reached).toBe(false);
  });

  it('requires a positive target', () => {
    expect(raidProgress(0, 0).reached).toBe(false);
  });
});
