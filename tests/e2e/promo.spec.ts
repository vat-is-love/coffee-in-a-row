import { expect, test } from '@playwright/test';
import { beginStoryLevel, openStoryMap } from './menu';

test('a promo code unlocks a hidden story and survives a reload', { tag: ['@preferences', '@story'] }, async ({ page }) => {
  const downloads: string[] = [];
  page.on('request', request => {
    if (request.url().includes('/on-demand/')) downloads.push(new URL(request.url()).search);
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Story mode', exact: true }).click();
  const hiddenStory = /^Promo test campaign/;
  await expect(page.getByRole('button', { name: hiddenStory })).toHaveCount(0);
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const code = page.getByLabel('Promo code');
  const status = page.locator('[data-promo-status]');
  expect(downloads).toEqual([]);
  await code.fill('0'.repeat(32));
  await code.press('Enter');
  await expect(status).toHaveText('Invalid promo code.');
  expect(await page.evaluate(() =>
    JSON.parse(localStorage.getItem('coffee-preferences') ?? '{}').campaignPromoCode
  )).toBeUndefined();
  await code.fill('  B0783D914560EE2A1B64B1DAB15F375B  ');
  await page.getByRole('button', { name: 'Redeem' }).click();
  await expect(status).toHaveText('Campaign unlocked.');
  await expect(code).toBeEmpty();
  expect(downloads).toEqual(['', '']);

  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('coffee-preferences') ?? '{}');
    localStorage.setItem('coffee-preferences', JSON.stringify({ ...saved, bonusStoryCheckpoint: 1, bonusStoryThirdStars: [0] }));
  });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Coffee Match' })).toBeVisible();
  expect(downloads).toHaveLength(2);
  await openStoryMap(page, hiddenStory);
  const firstLevel = page.getByRole('button', { name: 'Level 1', exact: true });
  await expect(firstLevel).toHaveAttribute('aria-description', 'Stars 0/3');
  await firstLevel.click();
  await beginStoryLevel(page, 1);
  expect(await page.evaluate("window.__GAME__.registry.get('gameMode')")).toBe('bonus-story');
  expect(downloads).toEqual(['', '', '']);
});

test('resetting an unlocked campaign clears only its progress and stars', { tag: '@story' }, async ({ page }) => {
  const retained = { campaignPromoCode: 'b0783d914560ee2a1b64b1dab15f375b', largeStoryCheckpoint: 2, shadySoulsCheckpoint: 1 };
  await page.addInitScript(preferences => {
    if (localStorage.getItem('coffee-preferences') !== null) return;
    localStorage.setItem('coffee-preferences', JSON.stringify({
      ...preferences, language: 'en', restrictedStoryCheckpoint: 1,
      restrictedStoryThirdStars: [0], restrictedStoryBlueThirdStars: [0], restrictedStoryMissingSecondStars: [0]
    }));
  }, retained);
  await page.goto('/');
  const campaign = /^Promo test campaign/;
  await openStoryMap(page, campaign);
  const reset = page.getByRole('button', { name: 'Reset progress', exact: true });
  page.once('dialog', dialog => dialog.dismiss());
  await reset.click();
  await expect(page.getByRole('button', { name: 'Level 1 · Completed', exact: true })).toBeEnabled();

  page.once('dialog', dialog => dialog.accept());
  await reset.click();
  const firstLevel = page.getByRole('button', { name: 'Level 1', exact: true });
  await expect(firstLevel).toHaveAccessibleDescription('Stars 0/3');
  await expect(reset).toBeDisabled();

  await page.reload();
  await openStoryMap(page, campaign);
  await expect(firstLevel).toBeEnabled();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('coffee-preferences')!));
  expect(saved).toMatchObject(retained);
  expect(Object.keys(saved).filter(key => key.startsWith('restrictedStory'))).toEqual([]);
});
