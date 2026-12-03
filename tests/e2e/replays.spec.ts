import { expect, test } from '@playwright/test';
import { beginStoryLevel, openStoryMap } from './menu';

test('a saved thoughtful replay opens only for a player with campaign access', { tag: ['@story', '@preferences'] },
  async ({ page, browser }) => {
    const code = 'b0783d914560ee2a1b64b1dab15f375b';
    await page.addInitScript(({ code }) => {
      localStorage.setItem('coffee-preferences', JSON.stringify({
        language: 'en', vibration: false, campaignPromoCode: code, restrictedStoryCheckpoint: 4
      }));
      const originalRandom = crypto.getRandomValues.bind(crypto);
      Object.defineProperty(crypto, 'getRandomValues', {
        value: <T extends ArrayBufferView>(array: T) => {
          if (array instanceof Uint32Array && array.length === 1) {
            array[0] = 12345;
            return array;
          }
          return originalRandom(array);
        }
      });
      Object.defineProperty(navigator, 'share', {
        value: async ({ url }: { url: string }) => { document.body.dataset.sharedReplay = url; }
      });
    }, { code });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('combobox', { name: 'Game speed' }).selectOption('thoughtful');
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await openStoryMap(page, /^Promo test campaign/);
    await page.getByRole('button', { name: 'Level 5', exact: true }).click();
    await beginStoryLevel(page, 5);
    const scene = "window.__GAME__.scene.getScene('FallingScene')";
    await page.keyboard.press('KeyR');
    await page.evaluate(`${scene}.requestRemoval({ row: 1, col: 1 })`);
    const result = page.getByRole('dialog', { name: 'Story cleared' });
    await expect(result.locator('.story-attempt-stars')).toContainText('T');
    await result.getByRole('button', { name: 'Save replay' }).click();
    await expect(result.getByRole('status')).toHaveText('Replay saved.');
    await result.getByRole('button', { name: 'Share replay link' }).click();
    const shared = await page.locator('body').getAttribute('data-shared-replay');
    expect(shared).toContain('#replay=');

    const recipient = await browser.newContext({ reducedMotion: 'reduce' });
    try {
      const viewer = await recipient.newPage();
      await viewer.goto(shared!);
      await expect(viewer.getByRole('status')).toHaveText('Unlock this campaign in Settings to watch the replay.');
      await viewer.getByRole('button', { name: 'Settings', exact: true }).click();
      await viewer.getByLabel('Promo code').fill(code);
      await viewer.getByRole('button', { name: 'Redeem' }).click();
      await expect(viewer.locator('[data-promo-status]')).toHaveText('Campaign unlocked.');
      await viewer.getByRole('button', { name: 'Back', exact: true }).click();
      await viewer.getByRole('button', { name: 'Open replay link' }).click();
      const controls = viewer.getByRole('navigation', { name: 'Replay controls' });
      await expect(controls.locator('output')).toHaveText('Replay complete.');
      await controls.getByRole('button', { name: 'Previous turn' }).click();
      await expect(controls.locator('output')).toHaveText('Turn 0 / 1');
      await controls.getByRole('button', { name: 'Next turn' }).click();
      await expect(controls.locator('output')).toHaveText('Replay complete.');
      expect(await viewer.evaluate(() => JSON.parse(localStorage.getItem('coffee-preferences')!).restrictedStoryCheckpoint))
        .toBeUndefined();
      await controls.getByRole('button', { name: 'Close replay' }).click();
      await expect(viewer.getByRole('heading', { name: 'Replays' })).toBeVisible();
    } finally {
      await recipient.close();
    }
  });

test('a meditative defeat records every dropped row and can be viewed from saved replays',
  { tag: ['@story', '@preferences'] }, async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('coffee-preferences', JSON.stringify({ language: 'en', vibration: false, storyWithoutLives: true }));
      const originalRandom = crypto.getRandomValues.bind(crypto);
      Object.defineProperty(crypto, 'getRandomValues', {
        value: <T extends ArrayBufferView>(array: T) => {
          if (array instanceof Uint32Array && array.length === 1) {
            array[0] = 12345;
            return array;
          }
          return originalRandom(array);
        }
      });
    });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('combobox', { name: 'Game speed' }).selectOption('meditative');
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await openStoryMap(page, /^Test campaign/);
    await page.getByRole('button', { name: 'Level 1', exact: true }).click();
    await beginStoryLevel(page, 1);
    const scene = "window.__GAME__.scene.getScene('FallingScene')";
    expect(await page.evaluate(`(() => {
      const scene = ${scene};
      const before = scene.remaining;
      scene.update(0, 2500);
      return before - scene.remaining;
    })()`)).toBe(1000);
    await page.evaluate(`(async () => {
      const scene = ${scene};
      for (let count = 0; count < 10 && !scene.gameOver; count++) await scene.dropRow();
    })()`);
    const result = page.getByRole('dialog', { name: 'Board full' });
    await result.getByRole('button', { name: 'Save replay' }).click();
    await expect(result.getByRole('status')).toHaveText('Replay saved.');
    await result.getByRole('button', { name: 'View board' }).click();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Main menu' }).click();
    await page.getByRole('button', { name: 'Replays', exact: true }).click();
    await page.getByRole('button', { name: 'Test campaign · Level 1 M' }).click();
    const controls = page.getByRole('navigation', { name: 'Replay controls' });
    await controls.getByRole('combobox', { name: 'Playback speed' }).selectOption('4');
    await expect(controls.locator('output')).toHaveText('Replay complete.');
  });
