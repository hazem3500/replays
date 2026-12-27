import type { Page } from 'playwright-core';

import { assertCaptureUrl } from '../capture-steps.ts';

/**
 * Small Toggl Focus navigation helpers kept in their own module so the recording script core stays app-neutral.
 * All waits are condition-based (navigation and visible landmarks), with no fixed sleeps.
 */
export interface FocusHelpers {
  openCalendar(): Promise<void>;
  openReports(): Promise<void>;
  openGoals(): Promise<void>;
}

async function openSection(page: Page, origin: string, path: string, navNames: readonly RegExp[]): Promise<void> {
  const target = new URL(path, origin).href;
  assertCaptureUrl(target, 'focus helper target');
  const current = page.url();
  if (current.startsWith(origin)) {
    for (const pattern of navNames) {
      const link = page.getByRole('link', { name: pattern }).first();
      if (await link.isVisible().catch(() => false)) {
        await link.click();
        await page.waitForURL((url) => url.pathname.startsWith(path), { timeout: 15_000 });
        await page
          .locator('main, [role="main"]')
          .first()
          .waitFor({ state: 'visible', timeout: 15_000 })
          .catch(() => undefined);
        return;
      }
    }
  }
  await page.goto(target, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  await page
    .locator('main, [role="main"]')
    .first()
    .waitFor({ state: 'visible', timeout: 15_000 })
    .catch(() => undefined);
}

/** Opens the Focus Calendar view on `origin` and waits for the main landmark to become visible. */
export function openCalendar(page: Page, origin: string): Promise<void> {
  return openSection(page, origin, '/calendar', [/^calendar$/i]);
}

/** Opens the Focus Reports view on `origin` and waits for the main landmark to become visible. */
export function openReports(page: Page, origin: string): Promise<void> {
  return openSection(page, origin, '/reports', [/^reports$/i]);
}

/** Opens the Focus Goals view on `origin` and waits for the main landmark to become visible. */
export function openGoals(page: Page, origin: string): Promise<void> {
  return openSection(page, origin, '/goals', [/^goals$/i]);
}

/** Binds the Focus navigation helpers to a side's page and origin. */
export function createFocusHelpers(page: Page, origin: string): FocusHelpers {
  return {
    openCalendar: () => openCalendar(page, origin),
    openReports: () => openReports(page, origin),
    openGoals: () => openGoals(page, origin),
  };
}
