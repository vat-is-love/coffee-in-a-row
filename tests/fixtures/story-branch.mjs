export const level = {
  board: { rows: 4, cols: 4, filledBottomRows: 4 },
  tileTypes: 3,
  rowIntervalMs: 5000,
  removalDurationMs: 150,
  refillAfterRemoval: true,
  targetTiles: 1,
  rule: 'branch',
  opensWith: 1,
  numberLabel: '2.1',
  extraIcons: { 10: { glyph: 'A', color: '#FFD777' }, 11: { glyph: 'B', color: '#77DDFF' } },
  abilities: [
    { tile: 10, label: { en: 'Charge A', ru: 'Заряд А' } },
    { tile: 11, label: { en: 'Charge B', ru: 'Заряд Б' } },
  ],
};

export default function branch({ grid }) {
  grid[3].fill(0, 0, 2);
  let remaining = 0;
  let progress = 0;
  return {
    checkpoint() {
      const saved = [remaining, progress];
      return () => { [remaining, progress] = saved; };
    },
    get progress() { return progress; },
    get abilityCooldown() { return remaining; },
    get abilityCharge() { return 1 - remaining / 4; },
    useAbility(state) {
      if (remaining) return;
      remaining = 4;
      return { state, removed: [], motions: [], refills: [], deliveries: [] };
    },
    afterClear() {
      if (remaining) remaining--;
      progress++;
    },
  };
}
