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
  await expect(style).toHaveCount(0);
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
  await expect(page.locator('.menu-screen')).toHaveCSS('background-color', 'rgb(208, 229, 250)');
  const firstLevel = page.getByRole('button', { name: 'Level 1', exact: true });
  await expect(firstLevel).toHaveAttribute('aria-description', 'Stars 0/3');
  await firstLevel.click();
  await beginStoryLevel(page, 1);
  expect(await page.evaluate("window.__GAME__.registry.get('gameMode')")).toBe('bonus-story');
  expect(await page.evaluate(`window.__GAME__.scene.getScene('FallingScene').cameras.main.backgroundColor.color`)).toBe(0xd0e5fa);
  expect(downloads).toEqual(['', '', '']);
});

test('the achievements menu shows locked trophies and keeps earned trophies after reload', { tag: '@story' }, async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem('coffee-preferences')) return;
    localStorage.setItem('coffee-preferences', JSON.stringify({
      language: 'en', campaignPromoCode: 'b0783d914560ee2a1b64b1dab15f375b',
      storyAchievements: { 'test-marker-no-abilities': true }
    }));
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Achievements · New', exact: true }).click();
  const earned = page.getByRole('article').filter({ hasText: 'Marker challenge' });
  const locked = page.getByRole('article').filter({ hasText: 'Every test star' });
  await expect(earned).toContainText('Unlocked achievement');
  await expect(locked).toContainText('Locked achievement');
  await page.reload();
  await page.getByRole('button', { name: 'Achievements', exact: true }).click();
  await expect(earned).toContainText('Unlocked achievement');
});

test('campaign silhouettes are fixed independently of the bean style', { tag: ['@story', '@preferences'] }, async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('coffee-preferences', localStorage.getItem('coffee-preferences') ??
      JSON.stringify({ language: 'en', campaignPromoCode: 'b0783d914560ee2a1b64b1dab15f375b', roundCampaignTiles: false }));
  });
  await page.goto('/');
  await openStoryMap(page, /^Promo test campaign/);
  await page.getByRole('button', { name: 'Level 1', exact: true }).click();
  await beginStoryLevel(page, 1);
  const iconPixel = (x: number, y: number, index = 0) => page.evaluate(
    `Array.from(window.__GAME__.textures.get('stage-icon-${index}').context.getImageData(${x}, ${y}, 1, 1).data)`
  );
  expect(await iconPixel(32, 12)).toEqual([255, 255, 0, 255]);
  expect(await iconPixel(32, 5)).toEqual([0, 0, 0, 255]);
  expect(await iconPixel(32, 32)).toEqual([0, 0, 0, 255]);
  expect(await iconPixel(7, 7)).toEqual([0, 0, 0, 0]);
  expect(await iconPixel(32, 12, 1)).toEqual([0, 255, 255, 255]);
  await openGameSettings(page);
  await expect(page.getByRole('combobox', { name: 'Campaign tile style' })).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Coffee bean style' }).selectOption('round-beans');
  expect(await iconPixel(32, 12)).toEqual([255, 255, 0, 255]);
});

test('packaged tile images use the small-screen variant and fall back to desktop art', { tag: '@story' }, async ({ page }, testInfo) => {
  const smallScreen = testInfo.project.use.isMobile;
  await page.addInitScript(() => {
    localStorage.setItem('coffee-preferences', JSON.stringify({
      campaignPromoCode: 'b0783d914560ee2a1b64b1dab15f375b', restrictedStoryCheckpoint: 1
    }));
  });
  await page.goto('/');
  await openStoryMap(page, /^Promo test campaign/);
  await page.getByRole('button', { name: 'Level 2', exact: true }).click();
  await beginStoryLevel(page, 2);
  const sprites = await page.evaluate(`['stage-icon-0', 'stage-icon-1'].map(key => {
    const { context, width } = window.__GAME__.textures.get(key);
    const point = width * 0.75;
    const pixels = [[point, point], [2, 2]].map(([x, y]) => Array.from(context.getImageData(x, y, 1, 1).data));
    return { width, pixels };
  })`);
  const desktop = { width: 160, pixels: [[255, 0, 255, 255], [0, 0, 0, 0]] };
  const mobile = { width: 64, pixels: [[0, 255, 128, 255], [0, 0, 0, 0]] };
  expect(sprites).toEqual([smallScreen ? mobile : desktop, desktop]);
  const tileSizes = await page.evaluate(`(async () => {
    const scene = window.__GAME__.scene.getScene('FallingScene');
    const sprite = scene.board[0][0].sprite;
    scene.setTileTexture(sprite, 0);
    const size = () => [sprite.width, sprite.height, sprite.displayWidth, sprite.displayHeight];
    const before = size();
    await scene.flipTile(scene.board[0][0], 3);
    return [before, size()];
  })()`);
  const sourceSize = smallScreen ? 64 : 160;
  expect(tileSizes).toEqual([[sourceSize, sourceSize, 64, 64], [sourceSize, sourceSize, 64, 64]]);
  const targets = await page.evaluate(`Array.from(window.__GAME__.scene.getScene('FallingScene').columnTargets.values(),
    target => [target.texture.key, target.width, target.displayWidth, target.visible])`);
  expect(targets).toEqual(Array(2).fill(['stage-column-target', sourceSize, 52, true]));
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

test('group goals show a reward above the clear and keep cleared tiles in the HUD', { tag: '@story' }, async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    localStorage.setItem('coffee-preferences', JSON.stringify({
      language: 'en', campaignPromoCode: 'b0783d914560ee2a1b64b1dab15f375b'
    }));
  });
  await page.goto('/');
  await openStoryMap(page, /^Promo test campaign/);
  await page.getByRole('button', { name: 'Level 1', exact: true }).click();
  await beginStoryLevel(page, 1);

  const scene = "window.__GAME__.scene.getScene('FallingScene')";
  await page.evaluate(`void (${scene}.storyStage.goalPopupDurationMs = 850)`);
  const markers = () => page.evaluate(`${scene}.groupMarkers.map(({ empty, tile }) =>
    empty.visible && !tile.visible ? 'empty' : !empty.visible && tile.visible ? tile.texture.key : 'invalid')`);
  const rewardPositions = () => page.evaluate(`${scene}.boardContainer.list
    .filter(sprite => sprite.texture?.key === 'stage-icon--5').map(sprite => [sprite.x, sprite.y])`);
  const clearGroup = async (size: number, color: number) => {
    await page.evaluate(`
      ${scene}.state.grid.forEach(row => row.fill(-1));
      ${scene}.state.grid.at(-1).fill(${color}, 0, ${size});
      ${scene}.renderBoard();
      ${scene}.selected = { row: ${scene}.level.board.rows - 1, col: 0 };
      ${scene}.remaining = 5000;
    `);
    const score = await page.evaluate(`${scene}.state.score`);
    await page.keyboard.press('Enter');
    await page.waitForFunction(`${scene}.state.score > ${score} && !${scene}.isProcessing`);
  };

  expect(await markers()).toEqual(Array(4).fill('empty'));
  expect(await page.evaluate(`${scene}.scoreText.text`)).toBe('');
  await clearGroup(2, 1);
  await clearGroup(2, 1);
  expect(await markers()).toEqual(Array(4).fill('empty'));
  expect(await rewardPositions()).toEqual([]);
  await clearGroup(6, 1);
  expect(await rewardPositions()).toEqual([[192, 352]]);
  expect(await markers()).toEqual(['stage-icon-1', 'stage-icon-1', 'empty', 'empty']);
  await page.setViewportSize({ width: 360, height: 640 });
  await page.waitForFunction(`${scene}.scale.displaySize.width === 360`);
  expect(await markers()).toEqual(['stage-icon-1', 'stage-icon-1', 'empty', 'empty']);
  await clearGroup(3, 0);
  expect(await markers()).toEqual(['stage-icon-1', 'stage-icon-1', 'stage-icon-0', 'empty']);
  await clearGroup(6, 2);
  const result = page.getByRole('dialog', { name: 'Stage cleared' });
  await expect(result).toBeVisible();
  expect(await markers()).toEqual(['stage-icon-1', 'stage-icon-1', 'stage-icon-0', 'stage-icon-2']);
  await result.getByRole('button', { name: 'Play again', exact: true }).click();
  await expect.poll(markers).toEqual(Array(4).fill('empty'));

  expect(await page.evaluate(`
    (() => {
      const stage = ${scene};
      stage.storyStage.goalPopupDurationMs = 850;
      stage.reducedMotion = false;
      stage.playGoalPopup({ row: 2, col: 2 });
      const popup = stage.boardContainer.list.at(-1);
      stage.testGoalPopup = popup;
      return stage.tweens.getTweensOf(popup)[0].data[0].duration;
    })()
  `)).toBe(850);
  await page.waitForFunction(`
    (() => {
      const popup = ${scene}.testGoalPopup;
      return popup.active && (popup.preFX?.list[0]?.x > 0 || popup.texture.context?.filter?.includes('blur('));
    })()
  `);
  await page.waitForFunction(`!${scene}.testGoalPopup.active`);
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
    stage.healthOutlines = new Map();
    const lineStyle = overlay.lineStyle.bind(overlay);
    overlay.lineStyle = (width, color, alpha) => {
      stage.lastHealthStroke = [width, color];
      return lineStyle(width, color, alpha);
    };
    const strokeRoundedRect = overlay.strokeRoundedRect.bind(overlay);
    overlay.strokeRoundedRect = (x, y, width, height, radius) => {
      stage.healthOutlines.set(x, [...stage.lastHealthStroke, y - stage.columnTargetY, width, height, radius]);
      return strokeRoundedRect(x, y, width, height, radius);
    };
    stage.drawGoalOverlay();
  `);
  expect(await page.evaluate(`${scene}.healthOutlines.get(74)`)).toEqual([2, 0x000000, 30, 44, 5, 2.5]);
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
  expect(await page.evaluate(`${scene}.healthOutlines.get(74)`)).toEqual([2, 0xff525d, 30, 44, 5, 2.5]);
  await clearTargetGroup([[0, 1, 0, 1], [2, 1, 0, 2]], 2);
  await page.waitForFunction(`${scene}.goal.health.get(2) === 0 && !${scene}.isProcessing`);
  expect(await page.evaluate(`${scene}.columnTargets.get(2).visible`)).toBe(false);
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
  expect(await page.evaluate(`[${scene}.state.rowsAdded, ${scene}.timerText.text]`)).toEqual([0, 'Player moves: 2']);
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
  await expect(result).toBeVisible();
  expect(await page.evaluate(`[${scene}.storyProgress, ${scene}.state.grid.flat().includes(10)]`)).toEqual([2, false]);
});

test('a packaged story rule can spend a tool charge on a single tile', { tag: '@story' }, async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    localStorage.setItem('coffee-preferences', JSON.stringify({
      language: 'en', campaignPromoCode: 'b0783d914560ee2a1b64b1dab15f375b', restrictedStoryCheckpoint: 4
    }));
  });
  await page.goto('/');
  await openStoryMap(page, /^Promo test campaign/);
  await page.getByRole('button', { name: 'Level 5', exact: true }).click();
  await beginStoryLevel(page, 5);
  const scene = "window.__GAME__.scene.getScene('FallingScene')";
  const canvas = page.locator('canvas');
  const location = async (x: number, y: number) => await page.evaluate(`(() => {
    const { x, y, scaleX } = ${scene}.boardContainer;
    return { x: x + ${x} * scaleX, y: y + ${y} * scaleX };
  })()`);
  const select = async (x: number, y: number) => {
    const position = await location(x, y);
    if (testInfo.project.use.hasTouch) await canvas.tap({ position });
    else await canvas.click({ position });
  };
  await select(128, 293);
  await expect.poll(() => page.evaluate(`${scene}.statusText.text`)).toBe('Select a marker');
  await select(32, 32);
  expect(await page.evaluate(`${scene}.toolCharges`)).toBe(1);
  await select(96, 96);
  const result = page.getByRole('dialog', { name: 'Story cleared' });
  await expect(result).toBeVisible();
  await expect(result.getByRole('img', { name: 'Stars: 2/3' })).toBeVisible();
  expect(await page.evaluate(`${scene}.toolCharges`)).toBe(0);
});

test('a packaged story tool can be disabled in the no-lives setting', { tag: '@story' }, async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('coffee-preferences', JSON.stringify({
      language: 'en', campaignPromoCode: 'b0783d914560ee2a1b64b1dab15f375b', restrictedStoryCheckpoint: 4,
      storyWithoutLives: true
    }));
  });
  await page.goto('/');
  await openStoryMap(page, /^Promo test campaign/);
  await page.getByRole('button', { name: 'Level 5', exact: true }).click();
  await beginStoryLevel(page, 5);
  await page.keyboard.press('r');
  const scene = "window.__GAME__.scene.getScene('FallingScene')";
  expect(await page.evaluate(`[${scene}.toolCharges, ${scene}.toolArmed, !!${scene}.toolIcon]`)).toEqual([0, false, false]);
});

async function startRevealTurn(page: import('@playwright/test').Page) {
  await page.addInitScript(() => {
    localStorage.setItem('coffee-preferences', JSON.stringify({
      language: 'en', campaignPromoCode: 'b0783d914560ee2a1b64b1dab15f375b', restrictedStoryCheckpoint: 4
    }));
  });
  await page.goto('/');
  await openStoryMap(page, /^Promo test campaign/);
  await page.getByRole('button', { name: 'Level 5', exact: true }).click();
  await beginStoryLevel(page, 5);
  const scene = "window.__GAME__.scene.getScene('FallingScene')";
  await page.evaluate(`
    const stage = ${scene};
    stage.level = { ...stage.level, refillAfterRemoval: false };
    stage.state.grid = [[-1,1,-1,11], [-1,0,-1,-1], [-1,0,-1,-1], [-1,-1,0,-1]];
    stage.state.nextRow = [2, 1, 0, 2];
    stage.state.seed = 846;
    stage.selected = { row: 1, col: 1 };
  `);
  return scene;
}

test('a final reveal splits both halves before victory', { tag: '@story' }, async ({ page }) => {
  const scene = await startRevealTurn(page);
  expect(await page.evaluate(`
    (async () => {
      const stage = ${scene};
      const events = [];
      stage.rule = {
        progress: 0,
        planClear: () => ({ removed: [{ row: 1, col: 1 }, { row: 2, col: 1 }], held: { row: 1, col: 1, tile: 10 } }),
        afterClear() {
          stage.rule.complete = true;
          return { reveal: { row: 1, col: 1, rows: 0, splitOnReveal: true, pauseMs: 1, travelMs: 0 } };
        }
      };
      stage.renderBoard();
      const animate = stage.animate.bind(stage);
      stage.animate = async (targets, values, duration) => {
        const cropped = targets[0]?.isCropped;
        await animate(targets, values, duration);
        if (cropped) events.push(values.angle);
      };
      stage.showStoryVictory = () => events.push('victory');
      await stage.clearTurn({ row: 1, col: 1 }, false);
      return events;
    })()
  `)).toEqual([-16, 16, 'victory']);
});

test('an escape lets players replace a queued move on the settled board', { tag: '@story' }, async ({ page, hasTouch }) => {
  const scene = await startRevealTurn(page);
  await page.evaluate(`
    const stage = ${scene};
    stage.rule = {
      progress: 0,
      planClear: () => ({ removed: [{ row: 1, col: 1 }, { row: 2, col: 1 }], held: { row: 1, col: 1, tile: 10 } }),
      afterClear: () => {
        delete stage.rule.planClear;
        delete stage.rule.afterClear;
        return { reveal: { row: 1, col: 1, rows: 3, clearTiles: [11], pauseMs: 200, travelMs: 250, nextRowDelayMs: 1000 } };
      },
      afterReveal: () => {
        stage.jumpGrid = JSON.stringify(stage.state.grid);
        return [{ row: 3, col: 2 }, { row: 0, col: 0 }, { row: 3, col: 1 }];
      },
    };
    stage.renderBoard();
    stage.layout();
  `);
  const tapTile = async (row: number, col: number) => {
    const { x, y } = await page.evaluate(`
      (() => {
        const stage = ${scene};
        const canvas = stage.game.canvas.getBoundingClientRect();
        return {
          x: canvas.left + stage.boardContainer.x + ${col * 64 + 32} * stage.boardContainer.scaleX,
          y: canvas.top + stage.boardContainer.y + ${row * 64 + 32} * stage.boardContainer.scaleY
        };
      })()
    `);
    if (hasTouch) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
  };
  await page.evaluate(`
    const stage = ${scene};
    stage.escapeBonus = stage.board[0][3];
    stage.escapeHalves = [];
    const animate = stage.animate.bind(stage);
    stage.animate = (targets, values, duration) => {
      for (const sprite of targets.filter(sprite => sprite.isCropped)) {
        const { x, width } = sprite._crop;
        stage.escapeHalves.push({ sprite, x: x / sprite.width, width: width / sprite.width, angle: values.angle });
      }
      return animate(targets, values, duration);
    };
  `);
  await tapTile(1, 1);
  await page.waitForFunction(`${scene}.settlingPreview?.grid[3][1] === 1 && ${scene}.state.rowsAdded === 0`);
  expect(await page.evaluate(`${scene}.escapeBonus.sprite.active`)).toBe(false);
  expect(await page.evaluate(`${scene}.escapeHalves.map(({ sprite, x, width, angle }) =>
    [sprite.active, x, width, Math.sign(angle)])`)).toEqual([
    [false, 0, 0.5, -1], [false, 0.5, 0.5, 1]
  ]);
  await tapTile(3, 2);
  expect(await page.evaluate(`${scene}.pendingTile?.col`)).toBe(2);

  await page.waitForFunction(`${scene}.jumpGrid && ${scene}.isProcessing`);
  expect(await page.evaluate(`[${scene}.state.rowsAdded, ${scene}.pendingTile?.col]`)).toEqual([3, 2]);
  await page.evaluate(`void (${scene}.firstQueuedTile = ${scene}.pendingTile)`);
  await tapTile(3, 1);
  expect(await page.evaluate(`${scene}.pendingTile?.col`)).toBe(1);
  await page.evaluate(`void (${scene}.replacementTile = ${scene}.pendingTile)`);
  await page.waitForFunction(`${scene}.boardContainer.list.filter(object => object.type === 'Arc').length >= 28`, undefined, { timeout: 3000 });
  expect(await page.evaluate(`JSON.stringify(${scene}.state.grid)`)).toBe(await page.evaluate(`${scene}.jumpGrid`));

  await page.waitForFunction(`!${scene}.isProcessing && !${scene}.replacementTile.sprite.active`);
  expect(await page.evaluate(`${scene}.firstQueuedTile.sprite.active`)).toBe(true);
});

test('a story branch shares its unlock and ability timer without advancing the main route', { tag: '@story' }, async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    if (localStorage.getItem('coffee-preferences')) return;
    localStorage.setItem('coffee-preferences', JSON.stringify({
      language: 'en', campaignPromoCode: 'b0783d914560ee2a1b64b1dab15f375b', restrictedStoryCheckpoint: 0
    }));
  });
  await page.goto('/');
  await openStoryMap(page, /^Promo test campaign/);
  await expect(page.getByRole('button', { name: /^Level 2 · Locked/ })).toBeDisabled();
  await expect(page.getByRole('button', { name: /^Level 2\.1 · Locked/ })).toBeDisabled();
  await page.evaluate(() => {
    const preferences = JSON.parse(localStorage.getItem('coffee-preferences')!);
    localStorage.setItem('coffee-preferences', JSON.stringify({ ...preferences, restrictedStoryCheckpoint: 1 }));
  });
  await page.reload();
  await openStoryMap(page, /^Promo test campaign/);
  await expect(page.getByRole('button', { name: 'Level 2', exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: /^Level 3 · Locked/ })).toBeDisabled();
  await page.getByRole('button', { name: 'Level 2.1', exact: true }).click();
  await page.getByRole('dialog', { name: 'Level 2.1', exact: true }).getByRole('button', { name: 'Start level' }).click();

  const scene = "window.__GAME__.scene.getScene('FallingScene')";
  await expect.poll(() => page.evaluate(`${scene}.abilityButtons?.length`)).toBe(2);
  const button = await page.evaluate(`(() => {
    const scene = ${scene};
    const icon = scene.abilityButtons[0].icon;
    const canvas = scene.game.canvas.getBoundingClientRect();
    return {
      x: canvas.left + (scene.boardContainer.x + icon.x * scene.boardContainer.scaleX),
      y: canvas.top + (scene.boardContainer.y + icon.y * scene.boardContainer.scaleY),
    };
  })()`);
  if (testInfo.project.use.hasTouch) await page.touchscreen.tap(button.x, button.y);
  else await page.mouse.click(button.x, button.y);
  await expect.poll(() => page.evaluate(`${scene}.abilityButtons.map(button => button.label.text)`)).toEqual(['4', '4']);
  await page.waitForFunction(`!${scene}.isProcessing`);
  expect(await page.evaluate(`${scene}.rule.opponentMoves`)).toBe(0);
  await page.keyboard.press('Digit2');
  expect(await page.evaluate(`${scene}.recording.turns.map(turn => turn.slice(1))`)).toEqual([[-3, 0, 0]]);

  await page.evaluate(`${scene}.selected = { row: 3, col: 0 }`);
  await page.keyboard.press('Enter');
  const result = page.getByRole('dialog', { name: 'Stage cleared' });
  await result.getByRole('button', { name: 'Save replay' }).click();
  await expect(result.getByRole('status')).toHaveText('Replay saved.');
  await result.getByRole('button', { name: 'Back to map' }).click();
  await expect(page.getByRole('button', { name: /^Level 2\.1 · Completed/ })).toBeEnabled();
  await expect(page.getByRole('button', { name: /^Level 3 · Locked/ })).toBeDisabled();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('coffee-preferences')!).restrictedStoryCheckpoint)).toBe(1);

  await page.reload();
  await openStoryMap(page, /^Promo test campaign/);
  await expect(page.getByRole('button', { name: /^Level 2\.1 · Completed/ })).toBeEnabled();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.getByRole('button', { name: 'Replays', exact: true }).click();
  await page.getByRole('button', { name: /Level 2\.1/ }).click();
  const controls = page.getByRole('navigation', { name: 'Replay controls' });
  await expect(controls.locator('output')).toHaveText('Replay complete.');
  await controls.getByRole('button', { name: 'Previous turn' }).click();
  await expect(controls.locator('output')).toHaveText('Turn 1 / 2');
  await expect.poll(() => page.evaluate(`${scene}.abilityButtons.map(button => button.label.text)`)).toEqual(['4', '4']);
});

test('whole Story spends a shared life on a life-linked tool', { tag: '@story' }, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => localStorage.setItem('coffee-preferences', JSON.stringify({
    language: 'en', vibration: false, campaignPromoCode: 'b0783d914560ee2a1b64b1dab15f375b',
    restrictedStoryCheckpoint: 5, storyAwards: { 'bonus-story': { 5: { normal: 1 } } },
    storyRuns: { 'bonus-story': { stars: 0, run: {
      level: 4, lives: 1, withoutLives: false, lifeLost: false, allThirdStars: true
    } } }
  })));
  await page.goto('/');
  await openStoryMap(page, /^Promo test campaign/);
  await page.getByRole('button', { name: 'Play the whole story' }).click();
  await page.getByRole('button', { name: 'Continue story' }).click();
  await beginStoryLevel(page, 5);
  const scene = "window.__GAME__.scene.getScene('FallingScene')";
  expect(await page.evaluate(`${scene}.lifeCounter.text`)).toBe('1');
  await page.keyboard.press('r');
  await page.evaluate(`${scene}.selected = { row: 1, col: 1 }`);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Stage cleared' })).toBeVisible();
  expect(await page.evaluate(`${scene}.lifeCounter.text`)).toBe('0');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('coffee-preferences')!).storyRuns['bonus-story'].run))
    .toMatchObject({ level: 5, lives: 1, lifeLost: true });
});
