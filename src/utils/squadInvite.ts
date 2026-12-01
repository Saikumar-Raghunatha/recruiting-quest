// Builds a join link compatible with the running Expo app.
import { createURL, parse } from 'expo-linking';

export function squadInviteLink(code: string) {
  return createURL('join-squad', { queryParams: { code } });
}

export function squadInviteMessage(code: string) {
  return `Join my Recruiting Quest squad: ${squadInviteLink(code)}\nInvite code: ${code}`;
}

export function squadInviteCode(url: string | null) {
  if (!url) return null;
  const { path, hostname, queryParams } = parse(url);
  if (path?.replace(/^--\//, '') !== 'join-squad' && hostname !== 'join-squad') return null;
  const code = queryParams?.code;
  return typeof code === 'string' && /^[A-Z0-9]{6}$/i.test(code) ? code.toUpperCase() : null;
}
