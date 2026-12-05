import { expect, test } from '@playwright/test';
import { beginStoryLevel, openStoryMap } from './menu';

const scene = "window.__GAME__.scene.getScene('FallingScene')";

test('the header regenerates a clear-board level from a numeric group count', { tag: '@story' }, async ({ page, hasTouch }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    localStorage.setItem('coffee-preferences', JSON.stringify({ language: 'en', vibration: false }));
    let seed = 52;
    const original = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = <T extends ArrayBufferView | null>(view: T): T => {
      if (view instanceof Uint32Array && view.length === 1) {
        view[0] = seed++;
        return view;
      }
      return original(view);
    };
  });
  await page.goto('/?debug=1');
  await openStoryMap(page, /^No-lives test campaign/);
  await page.getByRole('button', { name: 'Level 2', exact: true }).click();
  await expect(page.getByText('Clear the entire board.', { exact: true })).toBeVisible();
  await beginStoryLevel(page, 2);

  const groups = page.getByRole('textbox', { name: 'Groups' });
  const regenerate = page.getByRole('button', { name: 'Regenerate' });
  await expect(groups).toHaveValue('4');
  await groups.fill('a9!');
  await expect(groups).toHaveValue('9');
  await regenerate.click();
  expect(await page.evaluate(`${scene}.level.clearBoardGroups`)).toBe(4);
  await groups.fill('a5!');
  await expect(groups).toHaveValue('5');
  await regenerate.click();
  await expect.poll(() => page.evaluate(`${scene}.level.clearBoardGroups`)).toBe(5);
  await expect(groups).toHaveValue('5');

  const positions = await page.evaluate(`(async () => {
    const { clearAt } = await import('/src/game/logic/falling.ts');
    const scene = ${scene};
    for (const mirror of [false, true]) {
      let state = scene.state;
      const positions = [];
      for (let i = 0; i < 5; i++) {
        const row = state.grid.findIndex(cells => cells.some(tile => tile >= 0));
        if (row < 0) break;
        const cells = state.grid[row];
        const fromLeft = Boolean((3 - row) % 2) !== mirror;
        const col = fromLeft ? cells.findIndex(tile => tile >= 0) : cells.findLastIndex(tile => tile >= 0);
        const result = clearAt(state, { row, col }, scene.level);
        if (!result.removed.length) break;
        state = result.state;
        positions.push({ row, col });
      }
      if (state.grid.flat().every(tile => tile < 0)) return positions.map(({row, col}) => {
        const {x, y, scaleX} = scene.boardContainer;
        return {x: x + (col * 64 + 32) * scaleX, y: y + (row * 64 + 32) * scaleX};
      });
    }
    throw Error('No solution');
  })()`) as { x: number; y: number }[];
  expect(positions).toHaveLength(5);
  for (const [index, { x, y }] of positions.entries()) {
    if (hasTouch) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
    await page.waitForFunction(`!${scene}.isProcessing && ${scene}.cleared > ${index * 2}`);
  }
  await expect(page.getByRole('dialog', { name: 'Story cleared' })).toBeVisible();
  expect(await page.evaluate(`[${scene}.state.rowsAdded, ${scene}.state.nextRow, ${scene}.scoreText.text]`))
    .toEqual([0, [], 'Tiles left: 0']);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('coffee-preferences')!).shadySoulsCheckpoint)).toBeUndefined();
});
