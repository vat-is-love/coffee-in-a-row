import { expect, test } from '@playwright/test';
import { beginStoryLevel, openStoryMap } from './menu';

const scene = "window.__GAME__.scene.getScene('FallingScene')";

test('debug hint follows the planned groups and disables after a different clear', { tag: '@story' }, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    localStorage.setItem('coffee-preferences', JSON.stringify({ language: 'en', vibration: false }));
  });
  await page.goto('/?debug=1');
  await openStoryMap(page, /^Test campaign/);
  await page.getByRole('button', { name: 'Level 1', exact: true }).click();
  await beginStoryLevel(page, 1);
  await page.evaluate(`(async () => {
    const { stories } = await import('/src/game/levels/story.ts');
    const level = stories['story-large'].levels[0];
    Object.assign(level, {
      targetTiles: undefined,
      board: { rows: 4, cols: 4, filledBottomRows: 4 },
      tileTypes: 3,
      clearBoardGroups: 4,
      clearBoardSeeds: Array.from({ length: 4 }, (_, tier) => Array.from({ length: 20 }, (_, i) => i * 4 + tier))
    });
    ${scene}.scene.restart({ levelIndex: 0, skipBriefing: true, puzzleSeed: 52 });
  })()`);
  const hint = page.getByRole('button', { name: 'Show next move' });
  await expect(hint).toBeEnabled();
  await expect(hint).toHaveAttribute('aria-pressed', 'false');
  await hint.click();
  await expect(hint).toHaveAttribute('aria-pressed', 'true');
  const outline = () => page.evaluate(`${scene}.puzzleHint.outline.commandBuffer.length`);
  expect(await outline()).toBeGreaterThan(0);

  const clickGroup = async (planned: boolean) => {
    const { x, y } = await page.evaluate(`(async () => {
      const { findGroup } = await import('/src/game/logic/falling.ts');
      const scene = ${scene};
      const next = scene.puzzleHint.path[0];
      const group = findGroup(scene.state.grid, next);
      const { row, col } = ${planned}
        ? group.find(cell => cell.row !== next.row || cell.col !== next.col)
        : scene.board.flat().find(cell => cell && findGroup(scene.state.grid, cell).length >= 2 &&
          !group.some(({ row, col }) => cell.row === row && cell.col === col));
      const { x, y, scaleX } = scene.boardContainer;
      return { x: x + (col * 64 + 32) * scaleX, y: y + (row * 64 + 32) * scaleX };
    })()`);
    await page.mouse.click(x, y);
  };
  const pathLength = () => page.evaluate(`${scene}.puzzleHint.path.length`);
  const initial = await pathLength();
  await clickGroup(true);
  await expect.poll(pathLength).toBe(initial - 1);
  await expect.poll(outline).toBeGreaterThan(0);
  await clickGroup(false);
  await expect(hint).toBeDisabled();
  await expect(hint).toHaveAttribute('aria-pressed', 'false');
  expect(await outline()).toBe(0);
});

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

test('difficulty replaces the search and a delayed start shows a skeleton before using the matching reserve', { tag: '@story' },
  async ({ page }, testInfo) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.addInitScript(() => {
      localStorage.setItem('coffee-preferences', JSON.stringify({ language: 'en', vibration: false }));
      const jobs: { tier: number; previous?: number; stopped?: boolean; deliver?: (seed: number) => void }[] = [];
      Object.assign(window, { puzzleJobs: jobs });
      window.Worker = class {
        onmessage?: (event: { data: number }) => void;
        job?: typeof jobs[number];
        postMessage({ tier, previous }: { tier: number; previous?: number }) {
          const job = { tier, previous, deliver: (data: number) => this.onmessage?.({ data }) };
          this.job = job;
          jobs.push(job);
        }
        terminate() { if (this.job) this.job.stopped = true; }
      } as unknown as typeof Worker;
    });
    await page.goto('/');
    await page.evaluate(`(async () => {
      const { stories } = await import('/src/game/levels/story.ts');
      stories['story-large'].levels[0] = {
        ...stories['story-large'].levels[0],
        targetTiles: undefined,
        board: { rows: 4, cols: 4, filledBottomRows: 4 },
        tileTypes: 3,
        clearBoardGroups: 4,
        clearBoardSeeds: Array.from({ length: 4 }, (_, tier) => Array.from({ length: 20 }, (_, i) => i * 4 + tier))
      };
    })()`);
    await openStoryMap(page, /^Test campaign/);
    await page.getByRole('button', { name: 'Level 1', exact: true }).click();
    const difficulty = page.getByRole('combobox', { name: 'Difficulty' });
    await expect(difficulty).toHaveValue('1');
    await expect(difficulty.locator('option')).toHaveText(['Easy', 'Normal', 'Hard', 'Very hard']);
    await difficulty.selectOption('3');
    expect(await page.evaluate('window.puzzleJobs.map(job => [job.tier, !!job.stopped])')).toEqual([[1, true], [3, false]]);
    await page.evaluate('window.puzzleJobs[0].deliver(45)');

    const skeleton = page.getByRole('dialog', { name: 'Preparing the board…' });
    await page.getByRole('button', { name: 'Start level' }).click();
    await expect(skeleton).toBeVisible();
    await expect(skeleton.locator('.puzzle-loading-board span')).toHaveCount(16);
    await expect(skeleton.locator('.puzzle-loading-board')).toBeVisible();
    await expect(skeleton).toBeHidden();
    await expect.poll(() => page.evaluate(`${scene}.puzzleSeed`)).toBeGreaterThanOrEqual(0);
    const first = await page.evaluate(`${scene}.puzzleSeed`) as number;
    expect(first % 4).toBe(3);
    expect(first).toBeLessThan(80);
    expect(await page.evaluate('window.puzzleJobs[1].stopped')).toBe(true);

    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Restart level' }).click();
    await expect.poll(() => page.evaluate('window.puzzleJobs.at(-1).previous')).toBe(first);
    expect(await page.evaluate('window.puzzleJobs.at(-1).tier')).toBe(3);
    await expect.poll(() => page.evaluate(`${scene}.puzzleSeed`)).not.toBe(first);
    const replayed = await page.evaluate(`${scene}.puzzleSeed`) as number;
    expect(replayed % 4).toBe(3);
    expect(replayed).toBeLessThan(80);

    await page.keyboard.press('Escape');
    await page.getByRole('dialog', { name: 'Game menu' }).getByRole('button', { name: 'Choose level' }).click();
    await page.getByRole('button', { name: 'Level 1', exact: true }).click();
    await page.evaluate('window.puzzleJobs.at(-1).deliver(125)');
    await beginStoryLevel(page, 1);
    await expect(skeleton).toBeHidden();
    expect(await page.evaluate(`${scene}.puzzleSeed`)).toBe(125);
    await testInfo.attach('selected tiers and delivered seeds', {
      contentType: 'application/json',
      body: JSON.stringify({ fallback: first, retry: replayed, prepared: 125 })
    });
  });

test('reverse-built levels offer three difficulties and refresh the board on retry', { tag: '@story' }, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    localStorage.setItem('coffee-preferences', JSON.stringify({ language: 'en', vibration: false }));
  });
  await page.goto('/');
  await openStoryMap(page, /^Test campaign/);
  const layouts = [
    ['0000111122220000', '1111222200001111'],
    ['0011001122002200', '1122112200110011'],
    ['0120012001200120', '1201120112011201']
  ];
  await page.evaluate(`(async () => {
    const { stories } = await import('/src/game/levels/story.ts');
    Object.assign(stories['story-large'].levels[0], {
      targetTiles: undefined,
      board: { rows: 4, cols: 4, filledBottomRows: 4 },
      tileTypes: 3,
      clearBoardLayouts: ${JSON.stringify(layouts)},
      clearBoardPaths: [[[0], [0]], [[0], [0]], [[0], [0]]]
    });
  })()`);

  await page.getByRole('button', { name: 'Level 1', exact: true }).click();
  const difficulty = page.getByRole('combobox', { name: 'Difficulty' });
  await expect(difficulty.locator('option')).toHaveText(['Easy', 'Normal', 'Hard']);
  await difficulty.selectOption('2');
  await beginStoryLevel(page, 1);

  const grid = () => page.evaluate<string>(`${scene}.state.grid.flat().join('')`);
  const initial = await grid();
  expect(layouts[2]).toContain(initial);
  const hint = page.getByRole('button', { name: 'Show next move' });
  const undo = page.getByRole('button', { name: 'Undo move' });
  const shuffle = page.getByRole('button', { name: 'Shuffle tiles' });
  for (const control of [hint, undo, shuffle]) {
    await expect(control.locator('svg')).toBeVisible();
    await expect(control).toHaveText('');
  }
  await expect(hint).toBeEnabled();
  await hint.click();
  await expect(hint).toHaveAttribute('aria-pressed', 'true');
  await expect(hint).toHaveAttribute('aria-pressed', 'false');
  await expect(undo).toBeDisabled();
  await shuffle.click();
  const shuffled = await grid();
  expect([...shuffled].sort()).toEqual([...initial].sort());
  expect(shuffled).not.toBe(initial);
  await expect(hint).toBeEnabled();
  await undo.click();
  expect(await grid()).toBe(initial);
  await expect(hint).toBeEnabled();
  await page.evaluate(`${scene}.remove({ row: 0, col: 0 })`);
  await expect(hint).toBeDisabled();
  await undo.click();
  expect(await grid()).toBe(initial);
  await expect(hint).toBeEnabled();
  await page.evaluate(`${scene}.restartRound()`);
  await expect.poll(grid).toBe(layouts[2].find(layout => layout !== initial));
});
