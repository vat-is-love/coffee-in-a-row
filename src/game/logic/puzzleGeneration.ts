import { certifyPuzzle, puzzleFromSeed } from '@game/levels/clear-board-puzzles.mjs';
import { clearAt, createFalling, findGroup, type FallingGrid, type FallingLevel, type FallingState } from './falling';
import { createRandomSeed, SeededRNG } from './rng';

export const puzzleTiers = [0, 1, 2, 3] as const;
export type PuzzleTier = typeof puzzleTiers[number];
export const normalPuzzleTier = 1;
export const hardPuzzleTier = 2;

export type PuzzleRequest = { level: FallingLevel; tier: PuzzleTier };

export function puzzleTier(seed: number): PuzzleTier {
  return puzzleTiers[seed & 3];
}

export function makePuzzleSeed(tier: PuzzleTier): number {
  return ((createRandomSeed() & ~3) | tier) >>> 0;
}

export function puzzleState(level: FallingLevel, seed: number) {
  if (level.clearBoardLayouts) return createFalling(seed, level);
  const last = level.clearBoardLastGroup;
  const base = last ? { ...level, board: { ...level.board, tileTypes: level.board.tileTypes - 1 } } : level;
  const state = puzzleFromSeed(base, puzzleTier(seed), seed, { createFalling, SeededRNG });
  if (!last) return state;

  const random = new SeededRNG(seed ^ 0x85ebca6b);
  const { rows, cols } = level.board;
  const available = Array.from({ length: rows * cols }, (_, cell) => ({ row: Math.floor(cell / cols), col: cell % cols }));
  const positions: typeof available = [];
  while (positions.length < last.count && available.length) {
    const index = random.nextInt(available.length);
    const next = available[index];
    available[index] = available[available.length - 1];
    available.pop();
    if (positions.every(({ row, col }) => Math.abs(next.row - row) + Math.abs(next.col - col) >= last.spacing)) {
      positions.push(next);
    }
  }
  state.grid = state.grid.map(row => row.map(tile => tile < last.color ? tile : tile + 1));
  if (positions.length === last.count) {
    for (const { row, col } of positions) state.grid[row][col] = last.color;
  }
  return state;
}

export function puzzleSolution(state: FallingState, level: FallingLevel, tier: PuzzleTier) {
  const last = level.clearBoardLastGroup;
  if (last && state.grid.flat().filter(tile => tile === last.color).length !== last.count) return null;
  return certifyPuzzle(state, level, tier, { clearAt, findGroup }, last ? 1200 : 700, last?.color);
}

export function puzzleGridKey(grid: FallingGrid): string {
  return grid.map(row => row.join('')).join('');
}

export function sparePuzzleSeed(level: FallingLevel, seeds: readonly number[], previous?: number): number {
  const offset = new SeededRNG(createRandomSeed()).nextInt(seeds.length);
  if (previous === undefined) return seeds[offset];
  const lastGrid = puzzleGridKey(puzzleState(level, previous).grid);
  for (let index = 0; index < seeds.length; index++) {
    const seed = seeds[(offset + index) % seeds.length];
    if (seed !== previous && puzzleGridKey(puzzleState(level, seed).grid) !== lastGrid) return seed;
  }
  return seeds[offset];
}
