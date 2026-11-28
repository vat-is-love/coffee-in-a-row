import { expect, test } from '@playwright/test';
import { beginStoryLevel, openGameSettings, openStoryMap } from './menu';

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
  const style = page.getByRole('combobox', { name: 'Campaign tile style' });
  await expect(style).toHaveCount(0);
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
  await expect(style).toHaveValue('current');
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

test('campaign tile style switches during a level and persists after reload', { tag: ['@story', '@preferences'] }, async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('coffee-preferences', localStorage.getItem('coffee-preferences') ??
      JSON.stringify({ language: 'en', campaignPromoCode: 'b0783d914560ee2a1b64b1dab15f375b' }));
  });
  await page.goto('/');
  await openStoryMap(page, /^Promo test campaign/);
  await page.getByRole('button', { name: 'Level 1', exact: true }).click();
  await beginStoryLevel(page, 1);
  const iconPixel = (x: number, y: number) => page.evaluate(
    `Array.from(window.__GAME__.textures.get('stage-icon-0').context.getImageData(${x}, ${y}, 1, 1).data)`
  );
  expect(await iconPixel(32, 12)).toEqual([255, 255, 255, 255]);
  await openGameSettings(page);
  const style = page.getByRole('combobox', { name: 'Campaign tile style' });
  await expect(style).toHaveValue('current');
  await style.selectOption('round');
  expect(await iconPixel(32, 12)).toEqual([255, 255, 0, 255]);
  expect(await iconPixel(32, 5)).toEqual([0, 0, 0, 255]);
  expect(await iconPixel(32, 32)).toEqual([0, 0, 0, 255]);
  expect(await iconPixel(7, 7)).toEqual([0, 0, 0, 0]);
  await style.selectOption('current');
  expect(await iconPixel(32, 12)).toEqual([255, 255, 255, 255]);
  await style.selectOption('round');
  await page.reload();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(style).toHaveValue('round');
  await expect(page.getByRole('combobox', { name: 'Tile style', exact: true })).toHaveValue('beans');
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await openStoryMap(page, /^Promo test campaign/);
  await page.getByRole('button', { name: 'Level 1', exact: true }).click();
  await beginStoryLevel(page, 1);
  expect(await iconPixel(32, 12)).toEqual([255, 255, 0, 255]);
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

test('story stages mark critical targets, award stars, schedule items, and recruit from cleared groups', { tag: '@story' }, async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('coffee-preferences', JSON.stringify({
      language: 'en', campaignPromoCode: 'b0783d914560ee2a1b64b1dab15f375b', restrictedStoryCheckpoint: 1
    }));
  });
  await page.goto('/');
  await openStoryMap(page, /^Promo test campaign/);
  await page.getByRole('button', { name: 'Level 2', exact: true }).click();
  await beginStoryLevel(page, 2);

  const scene = "window.__GAME__.scene.getScene('FallingScene')";
  const full = `${scene}.state.grid.flat().every(tile => tile >= 0)`;
  expect(await page.evaluate(full)).toBe(true);
  expect(await page.evaluate(`[${scene}.preview.length, Boolean(${scene}.dropButton)]`)).toEqual([0, false]);
  await page.evaluate(`
    const stage = ${scene};
    const overlay = stage.goalOverlay;
    const lineStyle = overlay.lineStyle.bind(overlay);
    overlay.lineStyle = (width, color, alpha) => {
      stage.lastHealthStroke = [width, color];
      return lineStyle(width, color, alpha);
    };
    const strokeRoundedRect = overlay.strokeRoundedRect.bind(overlay);
    overlay.strokeRoundedRect = (x, y, width, height, radius) => {
      stage.lastHealthOutline = [x, y - stage.columnTargetY, width, height, radius];
      return strokeRoundedRect(x, y, width, height, radius);
    };
  `);
  const clearTargetGroup = async (bottom: number[][], col: number) => {
    await page.evaluate(`
      ${scene}.state.grid = [[0,1,2,0],[1,2,1,2],...${JSON.stringify(bottom)}];
      ${scene}.renderBoard();
      ${scene}.selected = { row: 3, col: ${col} };
    `);
    await page.keyboard.press('Enter');
  };
  const strikeFirst = [[0, 1, 2, 1], [0, 0, 1, 2]];
  await clearTargetGroup(strikeFirst, 1);
  await page.waitForFunction(`${scene}.goal.health.get(1) === 1 && !${scene}.isProcessing`);
  expect(await page.evaluate(`[${scene}.lastHealthStroke, ${scene}.lastHealthOutline]`))
    .toEqual([[2, 0xff525d], [74, 18, 44, 5, 2.5]]);
  await clearTargetGroup([[0, 1, 0, 1], [2, 1, 0, 2]], 2);
  await page.waitForFunction(`${scene}.goal.health.get(2) === 0 && !${scene}.isProcessing`);
  await clearTargetGroup(strikeFirst, 1);
  const result = page.getByRole('dialog', { name: 'Stage cleared' });
  await expect(result).toBeVisible();
  await expect(result.getByRole('img', { name: 'Stars: 3/3' })).toBeVisible();
  expect(await page.evaluate(full)).toBe(true);
  expect(await page.evaluate(`[${scene}.state.grid[3][1], ${scene}.state.grid[3][2]]`)).toEqual([1, 1]);
  await result.getByRole('button', { name: 'Next', exact: true }).click();
  await beginStoryLevel(page, 3);

  expect(await page.evaluate(full)).toBe(true);
  const tilePixel = (x: number, y: number) => page.evaluate(
    `Array.from(window.__GAME__.textures.get('stage-icon-6').context.getImageData(${x}, ${y}, 1, 1).data)`
  );
  expect(await tilePixel(11, 12)).toEqual([255, 255, 0, 255]);
  expect(await tilePixel(5, 5)).toEqual([0, 0, 0, 0]);
  await page.evaluate(`
    ${scene}.state.grid = [[0,1,2,0],[1,2,1,2],[0,2,0,1],[1,2,0,2]];
    ${scene}.renderBoard();
    ${scene}.selected = { row: 3, col: 1 };
  `);
  await page.keyboard.press('Enter');
  await page.waitForFunction(`${scene}.state.score > 0 && !${scene}.isProcessing`);
  expect(await page.evaluate(`${scene}.state.grid.flat().includes(6)`)).toBe(false);
  await page.evaluate(`
    ${scene}.state.grid = [[0,1,2,0],[1,2,1,2],[0,2,0,1],[1,2,0,2]];
    ${scene}.renderBoard();
    const stage = ${scene};
    const flip = stage.flipTile.bind(stage);
    stage.flipTile = (tile, color) => {
      stage.flipAt = [tile.row, tile.col, tile.sprite.y, tile.sprite.texture.key];
      return flip(tile, color);
    };
  `);
  await page.keyboard.press('Enter');
  await page.waitForFunction(`${scene}.state.grid[0].includes(6) && !${scene}.isProcessing`);
  const [row, col, y, oldTexture] = await page.evaluate(`${scene}.flipAt`);
  expect([row, y]).toEqual([0, 32]);
  expect(oldTexture).toMatch(/^tile-[0-2]$/);
  expect(await page.evaluate(`${scene}.board[0][${col}].sprite.texture.key`)).toBe('stage-icon-6');
  expect(await page.evaluate(full)).toBe(true);
  expect(await page.evaluate(`[${scene}.state.rowsAdded, ${scene}.timerText.text]`)).toEqual([0, '']);
  await page.evaluate(`
    ${scene}.state.grid = [[0,6,2,0],[1,2,1,2],[0,2,0,1],[1,2,0,2]];
    ${scene}.renderBoard();
  `);
  await page.keyboard.press('Enter');
  await expect(result).toBeVisible();
  expect(await page.evaluate(full)).toBe(true);
  expect(await page.evaluate(`${scene}.state.delivered`)).toBe(1);
  await result.getByRole('button', { name: 'Next', exact: true }).click();
  await beginStoryLevel(page, 4);

  const selectAndClear = async (row: number, col: number) => {
    await page.evaluate(`${scene}.selected = { row: ${row}, col: ${col} }`);
    await page.keyboard.press('Enter');
  };
  await page.evaluate(`
    ${scene}.state.grid = [[-1,-1,-1,-1],[-1,-1,-1,-1],[1,0,1,2],[2,0,1,0]];
    ${scene}.renderBoard();
    const stage = ${scene};
    const makeTile = stage.makeTile.bind(stage);
    stage.makeTile = (row, col, tile, y) => {
      if (tile === 10) stage.recruitOrigin = [row, col];
      return makeTile(row, col, tile, y);
    };
  `);
  await selectAndClear(2, 1);
  await page.waitForFunction(`${scene}.state.grid[3][1] === 10 && !${scene}.isProcessing`);
  expect(await page.evaluate(`[${scene}.recruitOrigin, ${scene}.storyProgress]`)).toEqual([[2, 1], 0]);
  await selectAndClear(3, 1);
  expect(await page.evaluate(`${scene}.storyProgress`)).toBe(0);
  await selectAndClear(3, 2);
  await page.waitForFunction(`${scene}.state.grid[3][2] === 10 && !${scene}.isProcessing`);
  await selectAndClear(3, 1);
  await expect(page.getByRole('dialog', { name: 'Story cleared' })).toBeVisible();
  expect(await page.evaluate(`[${scene}.storyProgress, ${scene}.state.grid.flat().includes(10)]`)).toEqual([2, false]);
});
