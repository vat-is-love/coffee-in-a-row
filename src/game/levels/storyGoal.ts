import { SeededRNG } from '../logic/rng';
import type { Position } from '../logic/types';

export type StoryText = Record<'en' | 'ru', string>;
export type StoryIcon = ({ glyph: string } | { path: string }) & { color: string };

export type StoryGoal =
  | { kind: 'groups'; size: number; count: number }
  | { kind: 'columns'; columns: number[]; health: number; glyph: string }
  | { kind: 'uncover'; rows: number; hiddenRows?: number; count: number; glyph: string }
  | { kind: 'colors'; quotas: number[]; reward: StoryIcon };

export function goalTarget(goal: StoryGoal, { rows, cols }: { rows: number; cols: number }, tileTypes: number): number {
  const positive = (n: number) => Number.isSafeInteger(n) && n > 0;
  switch (goal.kind) {
    case 'groups':
      if (positive(goal.size) && positive(goal.count) && goal.size <= rows * cols) return goal.count;
      break;
    case 'columns':
      if (positive(goal.health) && Array.isArray(goal.columns) && goal.columns.length &&
          goal.columns.every(col => Number.isInteger(col) && col >= 0 && col < cols) &&
          new Set(goal.columns).size === goal.columns.length && validGlyph(goal.glyph)) return goal.columns.length;
      break;
    case 'uncover': {
      const hiddenRows = goal.hiddenRows ?? goal.rows;
      if (positive(goal.rows) && goal.rows <= rows && positive(hiddenRows) && hiddenRows <= goal.rows &&
          positive(goal.count) && goal.count <= hiddenRows * cols &&
          validGlyph(goal.glyph)) return goal.count;
      break;
    }
    case 'colors':
      if (Array.isArray(goal.quotas) && goal.quotas.length === tileTypes && goal.quotas.every(positive) &&
          validStoryIcon(goal.reward)) return goal.quotas.length;
  }
  throw new RangeError('Invalid Story goal');
}

export function validGlyph(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 16 && !!value.trim();
}

export function validStoryIcon(icon: StoryIcon): boolean {
  return !!icon && /^#[0-9a-f]{6}$/i.test(icon.color) && ('path' in icon
    ? typeof icon.path === 'string' && /^[MLQZ0-9. ,]+$/.test(icon.path) && icon.path.length <= 320
    : validGlyph(icon.glyph));
}

export function createStoryGoal(goal: StoryGoal, rows: number, cols: number, seed: number) {
  let progress = 0;
  const health = new Map(goal.kind === 'columns' ? goal.columns.map(col => [col, goal.health] as const) : []);
  const colors = goal.kind === 'colors' ? goal.quotas.map(() => 0) : [];
  const covered = new Map<number, boolean>();
  if (goal.kind === 'uncover') {
    const cells = Array.from({ length: goal.rows * cols }, (_, i) => (rows - goal.rows) * cols + i);
    const firstCandidate = (goal.rows - (goal.hiddenRows ?? goal.rows)) * cols;
    const endOfSelection = firstCandidate + goal.count;
    const random = new SeededRNG(seed);
    for (let i = firstCandidate; i < endOfSelection; i++) {
      const chosen = i + random.nextInt(cells.length - i);
      [cells[i], cells[chosen]] = [cells[chosen], cells[i]];
    }
    cells.forEach((cell, i) => covered.set(cell, i >= firstCandidate && i < endOfSelection));
  }
  return {
    get progress() { return progress; },
    health, covered, colors,
    clear(removed: (Position & { color: number })[]) {
      const hits = new Set<number>();
      const found: Position[] = [];
      switch (goal.kind) {
        case 'groups':
          progress += Math.floor(removed.length / goal.size);
          break;
        case 'columns':
          for (const { col } of removed) {
            const hp = health.get(col) ?? 0;
            if (hp <= 0) continue;
            hits.add(col);
            health.set(col, hp - 1);
            if (hp === 1) progress++;
          }
          break;
        case 'uncover':
          for (const cell of removed) {
            const key = cell.row * cols + cell.col;
            if (covered.get(key)) found.push(cell);
            covered.delete(key);
          }
          progress += found.length;
          break;
        case 'colors':
          for (const { color } of removed) {
            if (colors[color] >= goal.quotas[color]) continue;
            colors[color]++;
            if (colors[color] === goal.quotas[color]) progress++;
          }
          break;
      }
      return { hits, found };
    }
  };
}
