// Checks that screens display approved messages without exposing raw errors.

import { UserFacingError, userFacingMessage } from '@/utils/userFacingError';

test('preserves actionable errors supplied by the app', () => {
  expect(userFacingMessage(new UserFacingError('Code not found.'), 'Try again.')).toBe('Code not found.');
});

test('uses the screen fallback for unexpected failures', () => {
  expect(userFacingMessage(new Error('Internal database details'), 'Try again.')).toBe('Try again.');
});
