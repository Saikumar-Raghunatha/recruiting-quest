// Validates squad settings before sending them to the database.
import { UserFacingError } from '@/utils/userFacingError';

function readWholeNumber(input: string): number {
  const value = input.trim();
  const number = Number(value);
  return /^\d+$/.test(value) && number <= 2_147_483_647 ? number : NaN;
}

export function parseSquadSettings(goalInput: string, sizeInput: string | null) {
  const weeklyGoal = readWholeNumber(goalInput);
  if (!(weeklyGoal >= 1)) {
    throw new UserFacingError('Weekly goal must be a positive whole number (up to 2,147,483,647).');
  }

  if (sizeInput === null) return { weeklyGoal, maxSize: null };

  const maxSize = readWholeNumber(sizeInput);
  if (!(maxSize >= 2)) {
    throw new UserFacingError('Max squad size must be a whole number from 2 to 2,147,483,647.');
  }
  return { weeklyGoal, maxSize };
}
