// Keeps unexpected errors out of the UI while preserving actionable app messages.

export class UserFacingError extends Error {}

export function userFacingMessage(error: unknown, fallback: string): string {
  return error instanceof UserFacingError ? error.message : fallback;
}
