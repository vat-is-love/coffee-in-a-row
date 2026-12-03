import { expect, test } from '@playwright/test';
import { beginStoryLevel, chooseCompetitive, openStoryMap } from './menu';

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
    await expect(result.locator('.story-star-mark').first()).toHaveText('T');
    const stars = (await result.locator('.story-attempt-stars').getAttribute('aria-label'))!.match(/Stars: (\d)/)![1];
    await result.getByRole('button', { name: 'Save replay' }).click();
    await expect(result.getByRole('status')).toHaveText('Replay saved.');
    await result.getByRole('button', { name: 'Share replay link' }).click();
    const shared = await page.locator('body').getAttribute('data-shared-replay');
    expect(shared).toContain('#replay=');

    const recipient = await browser.newContext({ reducedMotion: 'reduce' });
    try {
      const viewer = await recipient.newPage();
      await viewer.goto(shared!);
      await expect(viewer.locator('.menu-panel > [role="status"]')).toHaveText('Unlock this campaign in Settings to watch the replay.');
      await expect(viewer.getByRole('button', { name: /Received replay/ })).toHaveCount(1);
      await viewer.getByRole('button', { name: 'Settings', exact: true }).click();
      await viewer.getByLabel('Promo code').fill(code);
      await viewer.getByRole('button', { name: 'Redeem' }).click();
      await expect(viewer.locator('[data-promo-status]')).toHaveText('Campaign unlocked.');
      await viewer.getByRole('button', { name: 'Back', exact: true }).click();
      await viewer.getByRole('button', { name: 'Open replay link' }).click();
      const controls = viewer.getByRole('navigation', { name: 'Replay controls' });
      await expect(controls.locator('output')).toHaveText('Replay complete.');
      expect(await viewer.evaluate(`${scene}.statusText.text`)).toBe(`★ Stars: ${stars}`);
      await controls.getByRole('button', { name: 'Previous turn' }).click();
      await expect(controls.locator('output')).toHaveText('Turn 0 / 1');
      expect(await viewer.evaluate(`${scene}.toolCharges`)).toBe(1);
      expect(await viewer.evaluate(`${scene}.rule.progress`)).toBe(0);
      expect(await viewer.evaluate(`${scene}.statusText.text`)).not.toContain('Stars');
      await controls.getByRole('button', { name: 'Next turn' }).click();
      await expect(controls.locator('output')).toHaveText('Replay complete.');
      expect(await viewer.evaluate(() => JSON.parse(localStorage.getItem('coffee-preferences')!).restrictedStoryCheckpoint))
        .toBeUndefined();
      await controls.getByRole('button', { name: 'Close replay' }).click();
      await expect(viewer.getByRole('heading', { name: 'Replays' })).toBeVisible();
      await expect(viewer.getByRole('button', { name: /Level 5 T · Received replay/ })).toHaveCount(1);
      expect(new URL(viewer.url()).hash).toBe('');
      await viewer.reload();
      await viewer.getByRole('button', { name: 'Replays', exact: true }).click();
      await expect(viewer.getByRole('button', { name: /Level 5 T · Received replay/ })).toHaveCount(1);
    } finally {
      await recipient.close();
    }
  });

test('the story map marks the first speed of each star independently', { tag: '@story' }, async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem('coffee-preferences')) return;
    localStorage.setItem('coffee-preferences', JSON.stringify({
      language: 'en', vibration: false, largeStoryCheckpoint: 1,
      storyAwards: { 'story-large': { 0: { normal: 3, meditative: 7 } } }
    }));
  });
  await page.goto('/');
  await openStoryMap(page, /^Test campaign/);
  const stars = page.locator('.story-map button').filter({ hasText: /^Level 1 · Completed/ }).locator('.story-star');
  await expect(stars).toHaveText(['★', '★', '★M']);
  await page.evaluate(async () => {
    const preferences = '/src/ui/preferences.ts';
    const { saveStoryCheckpoint } = await import(preferences);
    saveStoryCheckpoint('story-large', 1, { speed: 'thoughtful', second: true, third: true, fourth: true });
    saveStoryCheckpoint('story-large', 1, { speed: 'normal', second: true, third: true, fourth: true });
  });
  await page.reload();
  await openStoryMap(page, /^Test campaign/);
  await expect(stars).toHaveText(['★', '★', '★M', '★T']);
  await expect(stars.nth(2).locator('.story-star-mark')).toHaveCSS('color', 'rgb(255, 255, 255)');
  await expect(stars.nth(3).locator('.story-star-mark')).toHaveCSS('-webkit-text-stroke-color', 'rgb(0, 0, 0)');
});

test.describe('competitive replays', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('coffee-preferences', JSON.stringify({ language: 'en', vibration: false }));
      const random = crypto.getRandomValues.bind(crypto);
      crypto.getRandomValues = array => {
        if (array instanceof Uint32Array && array.length === 1) {
          array[0] = 12345;
          return array;
        }
        return random(array);
      };
    });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
  });

  for (const [mode, title] of [['falling', 'Falling pieces'], ['zen', 'Zen Mode']]) {
    test(`records and replays a ${mode} defeat`, { tag: '@falling' }, async ({ page }) => {
      await chooseCompetitive(page, new RegExp(title));
      const scene = "window.__GAME__.scene.getScene('FallingScene')";
      await page.waitForFunction(`${scene}.board.length === 8`);
      await page.evaluate(`(async () => {
        const scene = ${scene};
        for (let n = 0; n < 40 && !scene.gameOver; n++) await scene.dropRow();
      })()`);
      const result = page.getByRole('dialog', { name: 'Game over · Top 10' });
      await result.getByRole('button', { name: 'Save replay' }).click();
      await expect(result.getByRole('status')).toHaveText('Replay saved.');
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem('coffee-story-replays')!)[0]))
        .toMatchObject({ campaign: mode, seed: 12345, outcome: 'lost' });
      await result.getByRole('button', { name: 'Close results' }).click();
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Main menu' }).click();
      await page.getByRole('button', { name: 'Replays', exact: true }).click();
      await page.getByRole('button', { name: title, exact: true }).click();
      const controls = page.getByRole('navigation', { name: 'Replay controls' });
      await controls.getByRole('combobox', { name: 'Playback speed' }).selectOption('4');
      await expect(controls.locator('output')).toHaveText('Replay complete.');
      await controls.getByRole('button', { name: 'Previous turn' }).click();
      await controls.getByRole('button', { name: 'Next turn' }).click();
      await expect(controls.locator('output')).toHaveText('Replay complete.');
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem('coffee-falling-records')!).length)).toBe(1);
    });
  }

  test('records, rewinds and replays a seeded Match-3 win', { tag: '@classic' }, async ({ page }) => {
    await chooseCompetitive(page, /Match three/);
    const expression = "window.__GAME__.scene.getScene('GameScene')";
    await page.waitForFunction(`${expression}.board.length === 8`);
    const initialGrid = await page.evaluate(`${expression}.state.grid`);
    // A complete route calculated with the engine for seed 12345. Cells are row-major.
    const route = [
      [11, 19], [43, 51], [43, 51], [25, 26], [36, 44], [61, 62], [34, 35], [45, 46], [27, 28],
      [32, 33], [38, 39], [53, 54], [43, 51], [3, 11], [62, 63], [13, 21], [21, 22], [35, 43],
      [25, 26], [2, 10], [33, 34], [26, 27], [50, 58], [25, 33], [2, 3], [27, 35], [39, 47], [39, 47],
      [2, 3], [0, 1], [2, 3], [6, 7], [22, 23]
    ];
    await page.evaluate(async route => {
      const scene = (window as any).__GAME__.scene.getScene('GameScene');
      scene.animate = async () => {};
      const tile = (cell: number) => scene.board[Math.floor(cell / 8)][cell % 8];
      for (const [a, b] of route) await scene.attemptSwap(tile(a), tile(b));
    }, route);
    const moves = route.length;
    const result = page.getByRole('dialog', { name: 'Board cleared · Top 10' });
    await result.getByRole('button', { name: 'Save replay' }).click();
    await expect(result.getByRole('status')).toHaveText('Replay saved.');
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('coffee-story-replays')!)[0]))
      .toMatchObject({ campaign: 'classic', seed: 12345, outcome: 'won' });
    await result.getByRole('button', { name: 'Close results' }).click();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Main menu' }).click();
    await page.getByRole('button', { name: 'Replays', exact: true }).click();
    await page.getByRole('button', { name: 'Match three', exact: true }).click();
    const controls = page.getByRole('navigation', { name: 'Replay controls' });
    await expect(controls).toBeVisible();
    await page.evaluate(`${expression}.animate = async () => {}`);
    await controls.getByRole('button', { name: 'Restart replay' }).click();
    await expect(controls.locator('output')).toHaveText(`Turn 0 / ${moves}`);
    expect(await page.evaluate(`${expression}.state.grid`)).toEqual(initialGrid);
    await controls.getByRole('button', { name: 'Next turn' }).click();
    await expect(controls.locator('output')).toHaveText(`Turn 1 / ${moves}`);
    await controls.getByRole('button', { name: 'Previous turn' }).click();
    expect(await page.evaluate(`${expression}.state.grid`)).toEqual(initialGrid);
    await controls.getByRole('combobox', { name: 'Playback speed' }).selectOption('4');
    await controls.getByRole('button', { name: 'Play replay' }).click();
    await expect(controls.locator('output')).toHaveText('Replay complete.');
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('coffee-classic-records')!).length)).toBe(1);
    await controls.getByRole('button', { name: 'Close replay' }).click();
    await expect(page.getByRole('heading', { name: 'Replays' })).toBeVisible();
  });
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
    const hashes = await page.evaluate<string[]>(`(async () => {
      const scene = ${scene};
      const hashes = [scene.replayResultHash()];
      for (let count = 0; count < 10 && !scene.gameOver; count++) {
        await scene.dropRow();
        hashes.push(scene.replayResultHash());
      }
      return hashes;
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
    expect(await page.evaluate(`${scene}.statusText.text`)).toBe('★ Stars: 0');
    const output = controls.locator('output');
    const previous = await controls.getByRole('button', { name: 'Previous turn' }).elementHandle();
    const count = hashes.length - 1;
    expect(count).toBeGreaterThan(2);
    for (const index of [count - 1, count - 2]) {
      const restored = await previous!.evaluate(button => {
        (button as HTMLButtonElement).click();
        const scene = (window as any).__GAME__.scene.getScene('FallingScene');
        return { connected: button.isConnected, hash: scene.replayResultHash() };
      });
      expect(restored).toEqual({ connected: true, hash: hashes[index] });
      await expect(output).toHaveText(`Turn ${index} / ${count}`);
    }
    for (let index = count - 1; index <= count; index++) {
      await controls.getByRole('button', { name: 'Next turn' }).click();
      await expect(output).toHaveText(index === count ? 'Replay complete.' : `Turn ${index} / ${count}`);
    }
    expect(await page.evaluate(`${scene}.replayResultHash()`)).toBe(hashes[count]);
  });
