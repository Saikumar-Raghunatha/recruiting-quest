// Fetches a public job posting without account cookies and reads its structured data.

import { fetch } from 'expo/fetch';

import { greenhouseJobEndpoint, parseJobPosting, type JobDetails } from './jobPosting';

const MAX_PAGE_BYTES = 2 * 1024 * 1024;

export function jobLinkUrl(input: string): URL | null {
  const trimmed = input.trim();
  if (!trimmed.startsWith('https://')) return null;
  try {
    const url = new URL(trimmed);
    return url.protocol === 'https:' && url.hostname && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

export async function fetchJobPosting(url: URL, signal: AbortSignal): Promise<JobDetails | null> {
  const greenhouseEndpoint = greenhouseJobEndpoint(url);
  const accept = greenhouseEndpoint ? 'application/json' : 'text/html, application/xhtml+xml';
  const contentType = greenhouseEndpoint ? /^application\/json\b/i : /^(?:text\/html|application\/xhtml\+xml)\b/i;
  const response = await fetch(greenhouseEndpoint ?? url.href, {
    credentials: 'omit',
    headers: { Accept: accept },
    signal,
  });

  const reader = response.body?.getReader();
  if (!reader) return null;
  try {
    if (!response.ok || !contentType.test(response.headers.get('content-type') ?? '')) return null;
    if (Number(response.headers.get('content-length')) > MAX_PAGE_BYTES) return null;

    const decoder = new TextDecoder();
    let bytes = 0;
    let text = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_PAGE_BYTES) return null;
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    if (!greenhouseEndpoint) return parseJobPosting(text);

    const job: { company_name?: unknown; title?: unknown } | null = JSON.parse(text);
    const company = typeof job?.company_name === 'string' ? job.company_name.trim() : '';
    const role = typeof job?.title === 'string' ? job.title.trim() : '';
    return company && role ? { company, role } : null;
  } finally {
    // Cancellation can reject when the request has already timed out.
    await reader.cancel().catch(() => {});
  }
}
