import { certifyPuzzle, puzzleFromSeed } from '@game/levels/clear-board-puzzles.mjs';
import { clearAt, createFalling, findGroup, type FallingGrid, type FallingLevel, type FallingState } from './falling';
import { createRandomSeed, SeededRNG } from './rng';

export const puzzleTiers = [0, 1, 2, 3] as const;
export type PuzzleTier = typeof puzzleTiers[number];
export const normalPuzzleTier = 1;

export type PuzzleRequest = { level: FallingLevel; tier: PuzzleTier };

export function puzzleTier(seed: number): PuzzleTier {
  return puzzleTiers[seed & 3];
}

export function makePuzzleSeed(tier: PuzzleTier): number {
  return ((createRandomSeed() & ~3) | tier) >>> 0;
}

export function puzzleState(level: FallingLevel, seed: number) {
  return puzzleFromSeed(level, puzzleTier(seed), seed, { createFalling, SeededRNG });
}

export function puzzleSolution(state: FallingState, level: FallingLevel, tier: PuzzleTier) {
  return certifyPuzzle(state, level, tier, { clearAt, findGroup }, 700);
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
