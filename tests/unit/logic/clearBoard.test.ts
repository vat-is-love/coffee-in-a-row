import { expect, test } from 'vitest';
import { reshufflePuzzle } from '../../../src/game/logic/puzzleGeneration';
import { addFallingRow, clearAt, createFalling, fallingLevel, findGroup, type FallingLevel, type FallingState } from '../../../src/game/logic/falling';

function puzzle(tileTypes: number, clearBoardGroups: number): FallingLevel {
  return {
    ...fallingLevel,
    board: { rows: 10, cols: 10, tileTypes, initial: { kind: 'generated', filledBottomRows: 10, emptyTopRows: 0 } },
    incomingRows: { ...fallingLevel.incomingRows, tilesPerRow: 10, previewNextRow: false, allowEarlyDrop: false },
    clearBoardGroups
  };
}

function groupSizes({ grid }: FallingState): number[] {
  const seen = grid.map(cells => cells.map(() => false));
  const sizes: number[] = [];
  grid.forEach((cells, row) => cells.forEach((tile, col) => {
    if (tile < 0 || seen[row][col]) return;
    const group = findGroup(grid, { row, col });
    sizes.push(group.length);
    for (const cell of group) seen[cell.row][cell.col] = true;
  }));
  return sizes;
}

function canClearFromSurface(initial: FallingState, level: FallingLevel, mirror: boolean): boolean {
  let state = initial;
  for (;;) {
    const row = state.grid.findIndex(cells => cells.some(tile => tile >= 0));
    if (row < 0) return true;
    const fromRight = Boolean((level.board.rows - 1 - row) % 2) !== mirror;
    const cells = state.grid[row];
    const col = fromRight ? cells.findIndex(tile => tile >= 0) : cells.findLastIndex(tile => tile >= 0);
    const result = clearAt(state, { row, col }, level);
    if (result.removed.length < 2 || result.refills.length || result.state.rowsAdded) return false;
    state = result.state;
  }
}

test('evenly sized groups at every supported count have a solution under normal gravity and centering', () => {
  for (const tileTypes of [3, 4, 5]) {
    for (let count = tileTypes; count <= 50; count++) {
      const level = puzzle(tileTypes, count);
      for (const seed of [0, 31, 2027]) {
        const state = createFalling(seed, level);
        const sizes = groupSizes(state);
        const context = `${tileTypes} colors, ${count} groups, seed ${seed}`;
        expect(new Set(state.grid.flat()).size, context).toBe(tileTypes);
        expect(sizes, context).toHaveLength(count);
        expect(Math.max(...sizes) - Math.min(...sizes), context).toBeLessThanOrEqual(1);
        expect(sizes.reduce((sum, size) => sum + size, 0), context).toBe(100);
        expect(canClearFromSurface(state, level, false) || canClearFromSurface(state, level, true), context).toBe(true);
      }
    }
  }
});

test('regeneration is deterministic by seed and the row engine cannot introduce new tiles', () => {
  const level = puzzle(3, 21);
  const state = createFalling(52, level);
  expect(createFalling(52, level)).toEqual(state);
  expect(createFalling(53, level).grid).not.toEqual(state.grid);
  expect(state.nextRow).toEqual([]);
  expect(addFallingRow(state, level)).toEqual({ state, added: [], overflow: false, motions: [], deliveries: [] });
  expect(() => createFalling(52, puzzle(3, 51))).toThrow(RangeError);
});

test('a certified shuffle preserves occupied cells and counts, including a camp with one leftover treasure', () => {
  const level = puzzle(4, 20);
  const base = createFalling(52, level);
  const grid = base.grid.map(row => row.map(() => -1));
  grid[7].splice(2, 5, 2, 3, 0, 0, 3);
  grid[8].splice(2, 5, 3, 1, 3, 0, 3);
  grid[9].splice(1, 7, 1, 0, 1, 0, 1, 0, 0);
  const state = { ...base, grid };
  const occupied = (field: number[][]) => field.map(row => row.map(tile => tile >= 0));
  const partial = reshufflePuzzle(state, level)!;
  expect(partial).toBeTruthy();
  const partialEnd = partial.path.reduce((field, move) => clearAt(field, move, level).state, partial.state);
  expect(partialEnd.grid.flat().filter(tile => tile >= 0)).toEqual([2]);
  const shuffled = reshufflePuzzle(state, level, 3)!;
  expect(shuffled).toBeTruthy();
  expect(reshufflePuzzle(state, level, 3)).toEqual(shuffled);
  expect(shuffled.state.grid).not.toEqual(grid);
  expect(occupied(shuffled.state.grid)).toEqual(occupied(grid));
  expect(shuffled.state.grid.flat().sort()).toEqual(grid.flat().sort());

  let playing = shuffled.state;
  for (const [index, move] of shuffled.path.entries()) {
    const result = clearAt(playing, move, level);
    expect(result.removed.length).toBeGreaterThanOrEqual(2);
    const tents = result.removed.filter(({ row, col }) => playing.grid[row][col] === 3);
    expect(tents).toHaveLength(index === shuffled.path.length - 1 ? 5 : 0);
    playing = result.state;
  }
  expect(playing.grid.flat().filter(tile => tile >= 0)).toEqual([2]);

  grid[7][2] = 0;
  const cleared = reshufflePuzzle(state, level)!;
  expect(cleared).toBeTruthy();
  const end = cleared.path.reduce((field, move) => clearAt(field, move, level).state, cleared.state);
  expect(end.grid.flat().every(tile => tile < 0)).toBe(true);
});
