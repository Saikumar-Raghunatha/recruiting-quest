// Verifies that the job import reads one posting and skips ambiguous pages.

import { greenhouseJobEndpoint, parseJobPosting } from '@/utils/jobPosting';

const posting = {
  '@type': 'JobPosting',
  title: ' Product Analyst ',
  hiringOrganization: { name: 'Example & Co' },
};

function structuredData(value: unknown): string {
  return `<script type="application/ld+json">${JSON.stringify(value)}</script>`;
}

test('reads a job title and employer from a page with a JSON-LD graph', () => {
  const html = '<script type="application/ld+json">{bad JSON}</script>' +
    structuredData({ '@graph': [{ '@type': 'WebSite', name: 'Job Board' }, posting] });
  expect(parseJobPosting(html)).toEqual({ company: 'Example & Co', role: 'Product Analyst' });
});

test('avoids importing the wrong posting when a page lists different jobs', () => {
  expect(parseJobPosting(structuredData([posting, { ...posting, title: 'Designer' }]))).toBeNull();
});

test('leaves the form manual when the page contains no matching posting details', () => {
  expect(parseJobPosting(structuredData({ '@type': 'Organization', name: 'Example & Co' }))).toBeNull();
  expect(parseJobPosting(structuredData({ ...posting, title: ' ' }))).toBeNull();
});

test('resolves a direct Greenhouse job link to its public job endpoint without tracking parameters', () => {
  const url = new URL('https://job-boards.greenhouse.io/example/jobs/12345?gh_src=tracking');
  expect(greenhouseJobEndpoint(url)).toBe('https://boards-api.greenhouse.io/v1/boards/example/jobs/12345');
  expect(greenhouseJobEndpoint(new URL('https://example.com/example/jobs/12345'))).toBeNull();
});
