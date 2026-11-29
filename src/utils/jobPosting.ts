// Reads the company and role advertised in a page's structured job data.

export type JobDetails = { company: string; role: string };

export function greenhouseJobEndpoint(url: URL): string | null {
  if (url.hostname !== 'job-boards.greenhouse.io' && url.hostname !== 'boards.greenhouse.io') return null;
  const job = /^\/([\w-]+)\/jobs\/(\d+(?:-\d+)?)\/?$/.exec(url.pathname);
  return job ? 'https://boards-api.greenhouse.io/v1/boards/' + job[1] + '/jobs/' + job[2] : null;
}

function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

export function parseJobPosting(html: string): JobDetails | null {
  const scripts = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
  const jsonLd = /\s+type\s*=\s*(?:"application\/ld\+json"|'application\/ld\+json'|application\/ld\+json(?=\s|$))/i;
  let details: JobDetails | null = null;

  for (const [, attributes, content] of html.matchAll(scripts)) {
    if (!jsonLd.test(attributes)) continue;
    let root: unknown;
    try {
      root = JSON.parse(content);
    } catch {
      continue;
    }

    const pending = [root];
    while (pending.length > 0) {
      const value = pending.pop();
      if (Array.isArray(value)) {
        for (const item of value) pending.push(item);
        continue;
      }
      const node = asObject(value);
      if (!node) continue;
      if (node['@graph']) pending.push(node['@graph']);
      const types = Array.isArray(node['@type']) ? node['@type'] : [node['@type']];
      if (!types.some((type) => type === 'JobPosting' || type === 'https://schema.org/JobPosting')) continue;

      const title = node.title;
      const employer = asObject(node.hiringOrganization)?.name;
      if (typeof title !== 'string' || typeof employer !== 'string') continue;
      const role = title.trim();
      const company = employer.trim();
      if (!role || !company) continue;
      if (details && (details.role !== role || details.company !== company)) return null;
      details = { role, company };
    }
  }

  return details;
}
