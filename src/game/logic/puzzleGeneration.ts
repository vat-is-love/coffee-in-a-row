import { certifyPuzzle, puzzleFromSeed } from '@game/levels/clear-board-puzzles.mjs';
import { clearAt, createFalling, findGroup, type FallingGrid, type FallingLevel, type FallingState } from './falling';
import { createRandomSeed, SeededRNG } from './rng';
import { shuffleArray } from './reshuffle';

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

/** Decompose the occupied shape into groups using the same gravity as actual moves. */
export function reshufflePuzzle(state: FallingState, level: FallingLevel, finalColor?: number) {
  const counts = new Map<number, number>();
  for (const tile of state.grid.flat()) {
    if (tile >= 0) counts.set(tile, (counts.get(tile) ?? 0) + 1);
  }
  const singletons = [...counts].flatMap(([color, count]) => count === 1 ? [color] : []);
  if (counts.size < 2) return null;

  const random = new SeededRNG(state.seed);
  const original = puzzleGridKey(state.grid);
  const { cols } = level.board;
  const cell = ({ row, col }: { row: number; col: number }) => row * cols + col;
  const neighbors = ([row, col]: readonly [number, number]) =>
    [[row - 1, col], [row, col + 1], [row + 1, col], [row, col - 1]] as const;

  function build(splitGroups: boolean) {
    const colors = [...counts].filter(([color, count]) => color !== finalColor && count > 1);
    const batches: [number, number][] = [];
    for (const [color, count] of colors) {
      let left = count;
      while (splitGroups && left > 7) {
        const size = 2 + random.nextInt(5);
        batches.push([color, size]);
        left -= size;
      }
      batches.push([color, left]);
    }
    shuffleArray(batches, random);
    const finalCount = finalColor === undefined ? undefined : counts.get(finalColor);
    if (finalColor !== undefined && finalCount !== undefined && finalCount > 1) batches.push([finalColor, finalCount]);

    const grid = state.grid.map(row => [...row]);
    let shape = { ...state, grid: state.grid.map(row => row.map(tile => tile < 0 ? tile : 0)) };
    let origins = new Map(shape.grid.flatMap((row, y) => row.flatMap((tile, x) =>
      tile < 0 ? [] : [[y * cols + x, { row: y, col: x }] as const])));
    const path = [];
    for (const [color, size] of batches) {
      const starts = [...origins.keys()];
      shuffleArray(starts, random);
      const start = starts.map(index => ({ row: Math.floor(index / cols), col: index % cols }))
        .find(pos => findGroup(shape.grid, pos).length >= size);
      if (!start) return null;
      const group = [start];
      const seen = new Set([cell(start)]);
      for (let i = 0; group.length < size; i++) {
        const next = neighbors([group[i].row, group[i].col]).map(([row, col]) => ({ row, col }));
        shuffleArray(next, random);
        for (const pos of next) {
          if (shape.grid[pos.row]?.[pos.col] !== 0 || seen.has(cell(pos))) continue;
          seen.add(cell(pos));
          group.push(pos);
          if (group.length === size) break;
        }
      }
      for (const pos of group) {
        const origin = origins.get(cell(pos))!;
        grid[origin.row][origin.col] = color;
      }
      const result = clearAt(shape, start, level, false, group);
      origins = new Map(result.motions.map(({ from, to }) => [cell(to), origins.get(cell(from))!]));
      shape = result.state;
      path.push(start);
    }
    const leftovers = [...singletons];
    shuffleArray(leftovers, random);
    for (const [index, pos] of [...origins.values()].entries()) grid[pos.row][pos.col] = leftovers[index];
    if (puzzleGridKey(grid) === original) return null;
    const next = { ...state, grid, seed: random.getSeed() };
    let playing = next;
    for (const [index, move] of path.entries()) {
      const result = clearAt(playing, move, level);
      if (result.removed.length !== batches[index][1]) return null;
      playing = result.state;
    }
    const remaining = playing.grid.flat().filter(tile => tile >= 0);
    return remaining.length === singletons.length && remaining.every(tile => singletons.includes(tile))
      ? { state: next, path } : null;
  }

  // Try smaller groups first. Using each colour once also solves very narrow fields.
  for (let attempt = 0; attempt < 16; attempt++) {
    const result = build(attempt < 12);
    if (result) return result;
  }
  return null;
}
