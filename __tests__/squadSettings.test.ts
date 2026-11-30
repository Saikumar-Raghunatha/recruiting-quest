// Covers the input rules shared by squad creation and editing.
import { parseSquadSettings } from '@/utils/squadSettings';

describe('squad settings', () => {
  it('accepts a goal with the size limit disabled', () => {
    expect(parseSquadSettings('12', null)).toEqual({ weeklyGoal: 12, maxSize: null });
    expect(() => parseSquadSettings('', null)).toThrow('Weekly goal');
  });

  it('accepts custom settings including the minimum size', () => {
    expect(parseSquadSettings(' 12 ', '7')).toEqual({ weeklyGoal: 12, maxSize: 7 });
    expect(parseSquadSettings('1', '2')).toEqual({ weeklyGoal: 1, maxSize: 2 });
  });

  it.each(['', '0', '-1', '1.5', '1e3', '2147483648'])('rejects invalid goal %j', (goal) => {
    expect(() => parseSquadSettings(goal, '5')).toThrow('Weekly goal');
  });

  it.each(['', '1', '2.5', '1e3', '2147483648'])('rejects invalid capacity %j', (size) => {
    expect(() => parseSquadSettings('10', size)).toThrow('Max squad size');
  });
});
