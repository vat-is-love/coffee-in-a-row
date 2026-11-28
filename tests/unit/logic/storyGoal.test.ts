import { expect, it } from 'vitest';
import { createStoryGoal, goalTarget } from '../../../src/game/levels/storyGoal';

it('awards whole groups per move and clamps damage per column at zero', () => {
  const groups = createStoryGoal({ kind: 'groups', size: 3, count: 4 }, 5, 6, 9);
  const tiles = Array.from({ length: 8 }, (_, i) => ({ row: i % 4, col: Math.floor(i / 4), color: 1 }));
  groups.clear(tiles.slice(0, 2));
  groups.clear(tiles.slice(2, 4));
  expect(groups.progress).toBe(0);
  expect(groups.groupColors).toEqual([]);
  groups.clear(tiles);
  expect(groups.progress).toBe(2);
  expect(groups.groupColors).toEqual([1, 1]);
  groups.clear(tiles.slice(0, 3).map(tile => ({ ...tile, color: 0 })));
  groups.clear(tiles.map(tile => ({ ...tile, color: 2 })));
  expect(groups.progress).toBe(5);
  expect(groups.groupColors).toEqual([1, 1, 0, 2]);

  const columns = createStoryGoal({ kind: 'columns', columns: [0, 2], health: 2, glyph: '◆' }, 5, 6, 9);
  expect([...columns.clear(tiles).hits]).toEqual([0]);
  expect([...columns.health]).toEqual([[0, 0], [2, 2]]);
  columns.clear(tiles);
  expect(columns.progress).toBe(1);
});

it('only reveals each covered cell once, and awards each completed color once', () => {
  const uncover = createStoryGoal({ kind: 'uncover', rows: 2, count: 3, glyph: '◆' }, 5, 6, 9);
  expect(uncover.covered.size).toBe(12);
  const cells = Array.from({ length: 30 }, (_, i) => ({ row: Math.floor(i / 6), col: i % 6, color: 0 }));
  expect(uncover.clear(cells.slice(0, 18)).found).toEqual([]);
  expect(uncover.clear(cells.slice(18)).found).toHaveLength(3);
  expect(uncover.clear(cells).found).toEqual([]);
  expect(uncover.progress).toBe(3);

  const colors = createStoryGoal({ kind: 'colors', quotas: [2, 3], reward: { glyph: '◆', color: '#654321' } }, 5, 6, 9);
  colors.clear(cells.slice(0, 4));
  expect(colors.progress).toBe(1);
  expect(colors.colors).toEqual([2, 0]);
  colors.clear(cells.slice(0, 3).map(cell => ({ ...cell, color: 1 })));
  expect(colors.progress).toBe(2);
  expect(colors.colors).toEqual([2, 3]);
});

it('covers the full field while hiding finds only in the configured bottom rows', () => {
  const board = { rows: 5, cols: 6 };
  const goal = { kind: 'uncover', rows: 5, hiddenRows: 2, count: 4, glyph: '◆' } as const;
  expect(goalTarget(goal, board, 3)).toBe(4);
  expect(() => goalTarget({ ...goal, count: 13 }, board, 3)).toThrow(RangeError);
  expect(() => goalTarget({ ...goal, hiddenRows: 6 }, board, 3)).toThrow(RangeError);

  const uncover = createStoryGoal(goal, board.rows, board.cols, 9);
  const tiles = Array.from({ length: 30 }, (_, i) => ({ row: Math.floor(i / 6), col: i % 6, color: 0 }));
  expect(uncover.covered.size).toBe(30);
  expect(uncover.clear(tiles.slice(0, 18)).found).toEqual([]);
  expect(uncover.covered.size).toBe(12);
  expect(uncover.progress).toBe(0);
  expect(uncover.clear(tiles.slice(18)).found).toHaveLength(4);
  expect(uncover.progress).toBe(4);
});
