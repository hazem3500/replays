import { expect, type Page, test } from '@playwright/test';

import { cloneBundle, openReplay, postBundle, serveApp, uniqueId } from './support.ts';

const server = serveApp();

const REQUESTS = [
  { id: 'current', method: 'GET', url: 'https://app.example.test/api/workspaces/12/current' },
  { id: 'sources', method: 'GET', url: 'https://app.example.test/api/workspaces/12/sources' },
  {
    id: 'search',
    method: 'GET',
    url: 'https://cdn.example.test/api/organizations/9/workspaces/12/projects/44/members/search',
  },
] as const;

const LONG = '/api/organizations/9/workspaces/12/projects/44/members/search';

async function seed(page: Page, id: string) {
  const bundle = await cloneBundle(page.request, server().origin, 'demo-shop', id, 'Network labels');
  const seedEntry = bundle.network?.[0] ?? {};
  bundle.network = REQUESTS.map((request, index) => ({
    ...seedEntry,
    ...request,
    at: index * 20,
    duration: 30,
    status: 200,
    statusText: 'OK',
  }));
  await postBundle(page.request, server().origin, bundle);
}

async function labels(page: Page) {
  return page.locator('[data-testid="request-label"]').evaluateAll((nodes) =>
    nodes.map((node) => ({
      text: node.textContent ?? '',
    })),
  );
}

test('a Network request label grows again after the column is narrowed and then widened', async ({ page }) => {
  const id = uniqueId('network-label');
  await seed(page, id);
  await page.setViewportSize({ width: 1280, height: 800 });
  await openReplay(page, `${server().origin}/r/${id}`);
  await page.getByTestId('network-tab').click();
  await expect(page.getByTestId('request-label').first()).toBeVisible();

  const wide = await labels(page);
  expect(wide.map((row) => row.text)).toEqual(['/api/workspaces/12/current', '/api/workspaces/12/sources', LONG]);

  await page.setViewportSize({ width: 420, height: 800 });
  await expect.poll(async () => (await labels(page))[2]?.text ?? '').toContain('…');
  const narrow = await labels(page);
  expect(narrow[2]?.text.endsWith('/members/search')).toBe(true);
  expect(narrow[0]?.text).toBe('/api/workspaces/12/current');

  await page.getByTestId('network-search-toggle').click();
  const search = page.getByRole('searchbox', { name: 'Search requests' });
  await search.fill('cdn');
  await expect(page.getByTestId('request-label')).toHaveCount(1);
  await expect(page.getByTestId('request-label')).toHaveText(narrow[2]?.text ?? '');
  await expect(page.locator('.np-host')).toHaveCount(0);
  await search.fill('');

  await page.setViewportSize({ width: 1280, height: 800 });
  await expect.poll(async () => (await labels(page)).map((row) => row.text)).toEqual(wide.map((row) => row.text));
  const gaps = await page
    .locator('.np-host')
    .evaluateAll((nodes) =>
      nodes.map((node) => node.getBoundingClientRect().left - (node.previousElementSibling?.getBoundingClientRect().right ?? 0)),
    );
  expect(gaps.every((gap) => gap < 24)).toBe(true);
});
