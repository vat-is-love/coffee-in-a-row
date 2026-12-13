import { SeededRNG } from './rng';
import { generateClearBoard } from './clearBoard';
import type { Position } from './types';
import level from '@game/levels/falling.json';
import { fixedTiles, levelSeed } from '../levels/initial';

type ItemSchedule = { firstRow: number; everyRows: number };
type ClearSchedule = { firstClear: number; everyClears: number };
type BuffType = keyof typeof BUFF_TILES;
type BuffSchedule = ItemSchedule & { minimumEveryRows?: number };

export type FallingLevel = {
  mode: string;
  board: {
    rows: number;
    cols: number;
    tileTypes: number;
    initial: { kind: string; filledBottomRows: number; emptyTopRows: number } |
      { kind: string; tiles: number[][] };
  };
  random: Parameters<typeof levelSeed>[0];
  rules: { minimumGroupSize: number; groupConnectivity: string; gravity: string; afterRemoval: string };
  incomingRows: {
    kind: string;
    tilesPerRow: number;
    previewNextRow: boolean;
    allowEarlyDrop: boolean;
    initialIntervalMs: number;
    minimumIntervalMs: number;
    decreaseEveryRows: number;
    decreaseByMs: number;
    removalDurationFractionOfInterval: number;
  };
  objective: { type: string; targetRows: number | null };
  lossCondition: { type: string };
  refillAfterRemoval?: boolean;
  staticBoard?: true;
  clearBoardGroups?: number;
  clearBoardLayouts?: string[][];
  clearBoardLastGroup?: { color: number; count: number; spacing: number; seeds: number[] };
  delivery?: ItemSchedule | ClearSchedule;
  deliveryLimit?: number;
  recruitOnClear?: boolean;
  buffs?: { types: BuffType[]; first?: BuffType; schedule: BuffSchedule };
};

export function isStaticBoard(level: FallingLevel): boolean {
  return level.staticBoard === true || level.clearBoardGroups !== undefined || level.clearBoardLayouts !== undefined;
}

export const fallingLevel: FallingLevel = level;
export const STORY_ITEM = 6;
export const ROW_CLEAR_ITEM = 7;
export const COLUMN_CLEAR_ITEM = 8;
export const BOMB_ITEM = 9;
export const RECRUIT_TILE = 10;
export const BUFF_TILES = { horizontal: ROW_CLEAR_ITEM, vertical: COLUMN_CLEAR_ITEM, bomb: BOMB_ITEM };
export type FallingGrid = number[][];
export interface FallingState {
  grid: FallingGrid;
  nextRow: number[];
  seed: number;
  score: number;
  rowsAdded: number;
  delivered: number;
  buffsSpawned: number;
  nextBuffRow?: number;
  refillItemsSpawned?: number;
  refillClears?: number;
}
export interface TileMotion { from: Position; to: Position }

export function rowInterval(rowsAdded: number, { incomingRows }: FallingLevel = fallingLevel): number {
  const { initialIntervalMs, minimumIntervalMs, decreaseEveryRows, decreaseByMs } = incomingRows;
  return Math.max(minimumIntervalMs, initialIntervalMs - Math.floor(rowsAdded / decreaseEveryRows) * decreaseByMs);
}

export function turnDuration(rowsAdded: number, description: FallingLevel = fallingLevel): number {
  return rowInterval(rowsAdded, description) * description.incomingRows.removalDurationFractionOfInterval;
}

function isScheduled(schedule: ItemSchedule | undefined, row: number): boolean {
  return !!schedule && row >= schedule.firstRow && (row - schedule.firstRow) % schedule.everyRows === 0;
}

function generateRow(rng: SeededRNG, { board, delivery }: FallingLevel, rowNumber: number): number[] {
  const row = Array.from({ length: board.cols }, () => rng.nextInt(board.tileTypes));
  if (delivery && 'firstRow' in delivery && isScheduled(delivery, rowNumber)) row[rng.nextInt(board.cols)] = STORY_ITEM;
  return row;
}

export function createFalling(seed?: number, description: FallingLevel = fallingLevel): FallingState {
  const { board, rules, incomingRows, objective, lossCondition, delivery, buffs, clearBoardGroups } = description;
  const { rows, cols, tileTypes, initial } = board;
  const { initialIntervalMs, minimumIntervalMs, decreaseEveryRows, decreaseByMs, removalDurationFractionOfInterval } = incomingRows;
  if (!Number.isInteger(rows) || rows < 2 || !Number.isInteger(cols) || cols < 1 ||
      !Number.isInteger(tileTypes) || tileTypes < 1 || tileTypes > 6 ||
      incomingRows.tilesPerRow !== cols ||
      ![initialIntervalMs, minimumIntervalMs, decreaseEveryRows, decreaseByMs].every(Number.isSafeInteger) ||
      minimumIntervalMs <= 0 || initialIntervalMs < minimumIntervalMs || decreaseEveryRows <= 0 ||
      decreaseByMs < 0 || !(removalDurationFractionOfInterval > 0 && removalDurationFractionOfInterval <= 1)) {
    throw new RangeError('Invalid Falling Rows board or timing');
  }
  if (description.mode !== 'falling' || rules.minimumGroupSize !== 2 ||
      rules.groupConnectivity !== 'orthogonal' || rules.gravity !== 'down' ||
      rules.afterRemoval !== 'center_nonempty_columns' || incomingRows.kind !== 'generated' ||
      objective.type !== 'survive_until_overflow' || objective.targetRows !== null ||
      lossCondition.type !== 'top_row_occupied_when_next_row_drops') {
    throw new RangeError('Unsupported Falling Rows level rules');
  }
  if (delivery !== undefined && (!delivery || typeof delivery !== 'object')) throw new RangeError('Invalid Story item schedule');
  const clearSchedule = delivery && 'firstClear' in delivery ? delivery : undefined;
  const rowSchedule = delivery && 'firstRow' in delivery ? delivery : undefined;
  const validSchedule = (...values: number[]) => values.every(n => Number.isSafeInteger(n) && n > 0);
  if ((delivery && !clearSchedule && !rowSchedule) ||
      (clearSchedule && rowSchedule) ||
      (rowSchedule && !validSchedule(rowSchedule.firstRow, rowSchedule.everyRows)) ||
      (clearSchedule && (!description.refillAfterRemoval || !validSchedule(clearSchedule.firstClear, clearSchedule.everyClears))) ||
      (buffs?.schedule && !validSchedule(buffs.schedule.firstRow, buffs.schedule.everyRows))) {
    throw new RangeError('Invalid Story item schedule');
  }
  if (buffs) {
    const { everyRows, minimumEveryRows = everyRows } = buffs.schedule;
    if (!Array.isArray(buffs.types) || !buffs.types.length ||
        buffs.types.some(type => !Object.prototype.hasOwnProperty.call(BUFF_TILES, type)) ||
        (buffs.first !== undefined && !buffs.types.includes(buffs.first)) ||
        !Number.isSafeInteger(minimumEveryRows) || minimumEveryRows < 1 || minimumEveryRows > everyRows) {
      throw new RangeError('Invalid Story buff configuration');
    }
  }
  if (description.refillAfterRemoval !== undefined &&
      (typeof description.refillAfterRemoval !== 'boolean' ||
        (description.refillAfterRemoval && (initial.kind !== 'generated' ||
          !('filledBottomRows' in initial) || initial.filledBottomRows !== rows || buffs)))) {
    throw new RangeError('Refill requires a full generated board without buffs');
  }
  const rng = new SeededRNG(seed ?? levelSeed(description.random));
  let grid: FallingGrid;
  if (clearBoardGroups !== undefined || description.clearBoardLayouts !== undefined) {
    if (description.refillAfterRemoval || delivery || buffs || description.recruitOnClear ||
        incomingRows.previewNextRow || incomingRows.allowEarlyDrop ||
        initial.kind !== 'generated' || !('filledBottomRows' in initial) || initial.filledBottomRows !== rows) {
      throw new RangeError('Clear-board levels require a full board without incoming tiles');
    }
    const layouts = description.clearBoardLayouts;
    if (layouts !== undefined) {
      if (clearBoardGroups !== undefined || !Array.isArray(layouts) || layouts.length !== 3 ||
          !layouts.every(tier => Array.isArray(tier) && tier.length >= 2 && new Set(tier).size === tier.length &&
            tier.every(layout => typeof layout === 'string' && layout.length === rows * cols &&
              [...layout].every(tile => tile >= '0' && tile < String(tileTypes))))) {
        throw new RangeError('Invalid clear-board layouts');
      }
      const puzzleSeed = rng.getSeed();
      const tier = layouts[puzzleSeed & 3] ?? layouts[1];
      const layout = tier[(puzzleSeed >>> 2) % tier.length];
      grid = Array.from({ length: rows }, (_, row) => [...layout.slice(row * cols, (row + 1) * cols)].map(Number));
    } else {
      grid = generateClearBoard(board, clearBoardGroups!, rng);
    }
  } else if (initial.kind === 'generated' && 'filledBottomRows' in initial &&
      Number.isInteger(initial.filledBottomRows) && initial.filledBottomRows >= 0 &&
      initial.emptyTopRows >= 0 && initial.filledBottomRows + initial.emptyTopRows === rows) {
    grid = Array.from({ length: rows }, (_, row) =>
      Array.from({ length: cols }, () => row < initial.emptyTopRows ? -1 : rng.nextInt(tileTypes)));
  } else if (initial.kind === 'fixed' && 'tiles' in initial) {
    grid = fixedTiles(board, initial.tiles, -1);
    if (grid.some((row, r) => r < rows - 1 && row.some((tile, c) => tile >= 0 && grid[r + 1][c] < 0))) {
      throw new RangeError('Falling Rows cannot start with empty cells below tiles');
    }
  } else {
    throw new RangeError('Invalid Falling Rows starting layout');
  }
  if (description.refillAfterRemoval) ensureGroup(grid);
  const nextRow = description.refillAfterRemoval || isStaticBoard(description) ? [] : generateRow(rng, description, 1);
  return {
    grid, nextRow, seed: rng.getSeed(), score: 0, rowsAdded: 0, delivered: 0,
    buffsSpawned: 0, nextBuffRow: buffs?.schedule.firstRow
  };
}

export function findGroup(grid: FallingGrid, start: Position): Position[] {
  const color = grid[start.row]?.[start.col];
  if (color === undefined || color < 0 || (color >= STORY_ITEM && color !== RECRUIT_TILE)) return [];
  const visited = new Set<string>();
  const group: Position[] = [];
  const queue = [start];
  while (queue.length) {
    const pos = queue.pop()!;
    const key = `${pos.row},${pos.col}`;
    if (visited.has(key) || grid[pos.row]?.[pos.col] !== color) continue;
    visited.add(key);
    group.push(pos);
    const { row, col } = pos;
    queue.push({ row: row + 1, col }, { row: row - 1, col }, { row, col: col + 1 }, { row, col: col - 1 });
  }
  return group;
}

export function findRemoval(grid: FallingGrid, start: Position): Position[] {
  const { row, col } = start;
  const tile = grid[row]?.[col];
  if (tile === ROW_CLEAR_ITEM || tile === COLUMN_CLEAR_ITEM || tile === BOMB_ITEM) {
    const occupied = grid.flatMap((cells, row) => cells.flatMap((value, col) =>
      value >= 0 ? [{ row, col }] : []
    ));
    const removed = new Set<Position>();
    const blasts = [{ center: start, tile, radius: 1 }];
    for (const { center, tile, radius } of blasts) {
      for (const pos of occupied) {
        const rowsAway = Math.abs(pos.row - center.row);
        const colsAway = Math.abs(pos.col - center.col);
        const inArea = tile === ROW_CLEAR_ITEM ? rowsAway === 0 : tile === COLUMN_CLEAR_ITEM ? colsAway === 0 :
          Math.max(rowsAway, colsAway) <= radius;
        if (!inArea || removed.has(pos)) continue;
        removed.add(pos);
        if (grid[pos.row][pos.col] === BOMB_ITEM && (pos.row !== row || pos.col !== col)) {
          blasts.push({ center: pos, tile: BOMB_ITEM, radius: 2 });
        }
      }
    }
    return occupied.filter(pos => removed.has(pos));
  }
  const group = findGroup(grid, start);
  return group.length >= 2 ? group : [];
}

function settle(grid: FallingGrid, removed: Position[] = [], center = true, held?: Position) {
  const keys = new Set(removed.map(p => `${p.row},${p.col}`));
  const rows = grid.length;
  const cols = grid[0].length;
  const columns: Position[][] = [];
  const deliveries: TileMotion[] = [];
  for (let col = 0; col < cols; col++) {
    const survivors: Position[] = [];
    for (let row = 0; row < rows; row++) {
      if (grid[row][col] >= 0 && !keys.has(`${row},${col}`)) survivors.push({ row, col });
    }
    // Reaching the bottom removes the item and can free another item above it.
    while (survivors.length && grid[survivors.at(-1)!.row][col] === STORY_ITEM) {
      deliveries.push({ from: survivors.pop()!, to: { row: rows - 1, col } });
    }
    if (!center || held || survivors.length) columns.push(survivors);
  }
  const settled = Array.from({ length: rows }, () => Array<number>(cols).fill(-1));
  const offset = Math.floor((cols - columns.length) / 2);
  const motions: TileMotion[] = [];
  columns.forEach((column, index) => {
    const heldIndex = held?.col === index ? column.findIndex(({ row }) => row === held.row) : -1;
    column.forEach((from, i) => {
      const row = held && heldIndex >= i ? held.row - heldIndex + i : rows - column.length + i;
      const to = { row, col: offset + index };
      settled[to.row][to.col] = grid[from.row][from.col];
      motions.push({ from, to });
    });
  });
  return { grid: settled, motions, deliveries };
}

export function releaseHeldTile(state: FallingState, position: Position, removed: Position[] = []) {
  const { grid, motions, deliveries } = settle(state.grid, [position, ...removed]);
  return { state: { ...state, grid, delivered: state.delivered + deliveries.length }, motions, deliveries };
}

export function ensureGroup(grid: FallingGrid, added: Position[] = []): void {
  if (grid.some((cells, row) => cells.some((tile, col) => tile < STORY_ITEM &&
      (tile === cells[col + 1] || tile === grid[row + 1]?.[col])))) return;
  // Keep the full board playable. Prefer adjusting a freshly generated tile.
  for (const { row, col } of [...added, ...grid.flatMap((cells, r) => cells.map((_, col) => ({ row: r, col })))]) {
    if (grid[row][col] >= STORY_ITEM) continue;
    const match = [grid[row + 1]?.[col], grid[row][col + 1], grid[row - 1]?.[col], grid[row][col - 1]]
      .find(tile => tile < STORY_ITEM);
    if (match !== undefined) {
      grid[row][col] = match;
      return;
    }
  }
}

/** Motion records preserve each surviving tile's identity through gravity and centering. */
export function clearAt(state: FallingState, start: Position, description: FallingLevel = fallingLevel,
  incomingItem = false, removed = findRemoval(state.grid, start),
  revealTile?: (position: Position) => number | undefined, held?: Position & { tile: number }): {
  state: FallingState; removed: Position[]; motions: TileMotion[]; deliveries: TileMotion[]; refills: TileMotion[];
  recruit?: TileMotion; replacement?: Position & { previous: number };
  reveals?: (TileMotion & { tile: number })[];
} {
  const refills: TileMotion[] = [];
  if (!removed.length) return { state, removed, motions: [], deliveries: [], refills };
  const { board, refillAfterRemoval, delivery } = description;
  const recruits = description.recruitOnClear && state.grid[start.row][start.col] < STORY_ITEM;
  const source = recruits || revealTile || held ? state.grid.map(row => [...row]) : state.grid;
  if (recruits) source[start.row][start.col] = RECRUIT_TILE;
  const isStart = ({ row, col }: Position) => row === start.row && col === start.col;
  const revealed = new Map<number, number>();
  const cleared = recruits || revealTile || held ? removed.filter(pos => {
    if (recruits && isStart(pos)) return false;
    const tile = held?.row === pos.row && held.col === pos.col ? held.tile : revealTile?.(pos);
    if (tile === undefined) return true;
    source[pos.row][pos.col] = tile;
    revealed.set(pos.row * board.cols + pos.col, tile);
    return false;
  }) : removed;
  const { grid, motions, deliveries } = settle(source, cleared, !refillAfterRemoval, held);
  const reveals = revealed.size ? motions.flatMap(motion => {
    const { row, col } = motion.from;
    const tile = revealed.get(row * board.cols + col);
    return tile === undefined ? [] : [{ ...motion, tile }];
  }) : undefined;
  const recruit = recruits ? motions.find(({ from }) => isStart(from)) : undefined;
  const next = { ...state, grid, score: state.score + removed.length * (removed.length - 1) * 50,
    delivered: state.delivered + deliveries.length };
  let replacement: (Position & { previous: number }) | undefined;
  if (refillAfterRemoval) {
    const rng = new SeededRNG(state.seed);
    const entries: Position[] = [];
    for (let col = 0; col < board.cols; col++) {
      let row = 0;
      while (row < board.rows && grid[row][col] < 0) row++;
      if (row > 0) entries.push({ row: 0, col });
      for (let to = 0; to < row; to++) {
        grid[to][col] = rng.nextInt(board.tileTypes);
        refills.push({ from: { row: to - row, col }, to: { row: to, col } });
      }
    }
    if (delivery && 'firstClear' in delivery) {
      next.refillClears = (state.refillClears ?? 0) + 1;
      const spawned = state.refillItemsSpawned ?? 0;
      if (spawned < (description.deliveryLimit ?? Infinity) &&
          next.refillClears >= delivery.firstClear + spawned * delivery.everyClears) {
        const slots = grid[0].flatMap((tile, col) => tile < STORY_ITEM ? [col] : []);
        if (slots.length) {
          const col = slots[rng.nextInt(slots.length)];
          replacement = { row: 0, col, previous: grid[0][col] };
          grid[0][col] = STORY_ITEM;
          next.refillItemsSpawned = spawned + 1;
        }
      }
    } else if (delivery && incomingItem && entries.length) {
      const { row, col } = entries[rng.nextInt(entries.length)];
      grid[row][col] = STORY_ITEM;
      next.refillItemsSpawned = (state.refillItemsSpawned ?? 0) + 1;
    }
    ensureGroup(grid, refills.map(({ to }) => to));
    next.seed = rng.getSeed();
  }
  return { state: next, removed, motions, deliveries, refills, recruit, replacement, reveals };
}

export function recoverOverflow(state: FallingState) {
  const grid = state.grid.map(row => [...row]);
  const motions: TileMotion[] = [];
  const removed: Position[] = [];
  const shift = 3;
  let delivered = state.delivered;
  for (let col = 0; col < grid[0].length; col++) {
    if (grid[0][col] < 0 && grid[1][col] < 0) continue;
    for (let row = grid.length - 1; row >= 0; row--) {
      const tile = state.grid[row][col];
      grid[row][col] = -1;
      if (tile < 0) continue;
      const from = { row, col };
      const to = { row: row + shift, col };
      if (to.row >= grid.length) {
        if (tile === STORY_ITEM) delivered++;
        removed.push(from);
      } else {
        grid[to.row][col] = tile;
        motions.push({ from, to });
      }
    }
  }
  return { state: { ...state, grid, delivered }, motions, removed };
}

/** Check overflow before mutating anything; the incoming row covers the full board width. */
export function addFallingRow(state: FallingState, description: FallingLevel = fallingLevel, partial = false, held?: Position): {
  state: FallingState; added: Position[]; overflow: boolean; motions: TileMotion[]; deliveries: TileMotion[];
  buff?: Position & { tile: number };
} {
  if (isStaticBoard(description)) return { state, added: [], overflow: false, motions: [], deliveries: [] };
  if (!partial && state.grid[0].some(color => color >= 0)) return { state, added: [], overflow: true, motions: [], deliveries: [] };
  const { board, buffs } = description;
  const grid = state.grid.map(row => [...row]);
  const added: Position[] = [];
  for (let col = 0; col < board.cols; col++) {
    let row = held?.col === col ? held.row - 1 : board.rows - 1;
    while (row >= 0 && grid[row][col] >= 0) row--;
    if (row < 0) continue;
    grid[row][col] = state.nextRow[col];
    added.push({ row, col });
  }
  if (!added.length) return { state, added, overflow: false, motions: [], deliveries: [] };
  const rng = new SeededRNG(state.seed);
  const rowsAdded = state.rowsAdded + 1;
  let buff: (Position & { tile: number }) | undefined;
  let { buffsSpawned, nextBuffRow } = state;
  if (buffs && rowsAdded === nextBuffRow) {
    // The buff replaces a settled normal tile, leaving the incoming preview intact.
    const slots = state.grid.flatMap((cells, row) =>
      cells.flatMap((tile, col) => tile >= 0 && tile < STORY_ITEM ? [{ row, col }] : []));
    if (slots.length) {
      const pos = slots[rng.nextInt(slots.length)];
      const type = buffsSpawned === 0 && buffs.first ? buffs.first : buffs.types[rng.nextInt(buffs.types.length)];
      const tile = BUFF_TILES[type];
      grid[pos.row][pos.col] = tile;
      buff = { ...pos, tile };
      buffsSpawned++;
    }
    const { everyRows, minimumEveryRows = everyRows } = buffs.schedule;
    nextBuffRow += Math.max(minimumEveryRows, everyRows - Math.max(0, buffsSpawned - 1));
  }
  const nextRow = generateRow(rng, description, rowsAdded + 1);
  const { grid: settled, motions, deliveries } = settle(grid, [], true, held);
  return {
    state: { ...state, grid: settled, nextRow, seed: rng.getSeed(), rowsAdded, delivered: state.delivered + deliveries.length, buffsSpawned, nextBuffRow },
    added, overflow: false, buff, motions, deliveries
  };
}
