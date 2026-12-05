import { expect, test } from 'vitest';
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
