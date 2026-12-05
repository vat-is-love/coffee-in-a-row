import { SeededRNG } from './rng';

export function clearBoardGroupCount({ rows, cols, tileTypes }: { rows: number; cols: number; tileTypes: number }, count: number): boolean {
  return Number.isInteger(count) && count >= tileTypes && count <= Math.floor(rows * cols / 2);
}

function shuffle<T>(items: T[], random: SeededRNG): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = random.nextInt(i + 1);
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

function colorRegions(regions: number[][], count: number, palette: number[]): number[] | undefined {
  const neighbors = Array.from({ length: count }, () => new Set<number>());
  regions.forEach((cells, row) => cells.forEach((id, col) => {
    for (const other of [cells[col - 1], regions[row - 1]?.[col]]) {
      if (other === undefined || other === id) continue;
      neighbors[id].add(other);
      neighbors[other].add(id);
    }
  }));
  const colors = Array<number>(count).fill(-1);
  let attempts = 2500;
  function assign(remaining: number): boolean {
    if (!remaining) return true;
    if (--attempts < 0) return false;
    let next = -1;
    let blocked = new Set<number>();
    for (let id = 0; id < count; id++) {
      if (colors[id] >= 0) continue;
      const used = new Set([...neighbors[id]].map(other => colors[other]).filter(color => color >= 0));
      if (next < 0 || used.size > blocked.size ||
          (used.size === blocked.size && neighbors[id].size > neighbors[next].size)) {
        next = id;
        blocked = used;
      }
    }
    const used = new Set(colors);
    const unused = palette.find(color => !used.has(color));
    const offset = next % palette.length;
    const options = [...palette.slice(offset), ...palette.slice(0, offset)].filter(color => used.has(color));
    if (unused !== undefined) options.unshift(unused);
    for (const color of options) {
      if (blocked.has(color)) continue;
      colors[next] = color;
      if (assign(remaining - 1)) return true;
      colors[next] = -1;
    }
    return false;
  }
  if (!assign(count)) return;
  for (const color of palette) {
    if (colors.includes(color)) continue;
    const region = colors.findIndex((assigned, id) => colors.indexOf(assigned) !== id);
    colors[region] = color;
  }
  return colors;
}

export function generateClearBoard(
  board: { rows: number; cols: number; tileTypes: number }, count: number, random: SeededRNG
): number[][] {
  const { rows, cols, tileTypes } = board;
  if (tileTypes < 3 || !clearBoardGroupCount(board, count)) throw new RangeError('Invalid clear-board group count');
  const area = rows * cols;
  const size = Math.floor(area / count);
  const sizes = Array.from({ length: count }, (_, id) => size + Number(id < area % count));
  const palette = shuffle(Array.from({ length: tileTypes }, (_, id) => id), random);
  const mirror = random.nextInt(2);
  // The row snake fills from the bottom. Removing regions in reverse order leaves
  // their supports intact and the remaining columns contiguous, even after centering.
  function layout(order: number[]): number[][] | undefined {
    const regions = Array.from({ length: rows }, () => Array<number>(cols));
    let index = 0;
    order.forEach((length, id) => {
      for (let i = 0; i < length; i++, index++) {
        const row = Math.floor(index / cols);
        const col = index % cols;
        regions[rows - 1 - row][(row + mirror) % 2 ? cols - 1 - col : col] = id;
      }
    });
    const colors = colorRegions(regions, count, palette);
    return colors && regions.map(cells => cells.map(id => colors[id]));
  }

  for (let attempt = 0; attempt < 12; attempt++) {
    const grid = layout(shuffle([...sizes], random));
    if (grid) return grid;
  }
  const ordered = layout(sizes);
  if (ordered) return ordered;
  for (let phase = 0; phase < count; phase++) {
    const evenlySpaced = Array.from({ length: count }, (_, id) =>
      Math.floor(((id + 1) * area + phase) / count) - Math.floor((id * area + phase) / count));
    const grid = layout(evenlySpaced);
    if (grid) return grid;
  }
  // The fixed fallback searches the same balanced partitions for any input seed.
  const fallback = new SeededRNG(17);
  for (let attempt = 0; attempt < 128; attempt++) {
    const grid = layout(shuffle([...sizes], fallback));
    if (grid) return grid;
  }
  throw new RangeError('No balanced clear-board layout for this board');
}
