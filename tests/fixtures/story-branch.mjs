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
  let opponentMoves = 0;
  return {
    checkpoint() {
      const saved = [remaining, progress, opponentMoves];
      return () => { [remaining, progress, opponentMoves] = saved; };
    },
    get progress() { return progress; },
    get abilityCooldown() { return remaining; },
    get abilityCharge() { return 1 - remaining / 4; },
    get opponentMoves() { return opponentMoves; },
    opponentMove() { opponentMoves++; },
    useAbility(state) {
      if (remaining) return;
      remaining = 4;
      const to = { row: 0, col: 0 };
      const motions = state.grid.flatMap((cells, row) => cells.flatMap((_, col) => {
        const cell = { row, col };
        return row || col ? [{ from: cell, to: cell }] : [];
      }));
      return {
        state, removed: [to], motions, refills: [{ from: { row: 4, col: 0 }, to }], deliveries: [], keepTurn: true,
      };
    },
    afterClear(_before, result) {
      if (result.keepTurn) return;
      if (remaining) remaining--;
      progress++;
    },
  };
}
