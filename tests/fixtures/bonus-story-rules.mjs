function marker(state, { groupTile }) {
  state.grid[1][1] = groupTile;
  let progress = 0;
  let imperfect = false;
  return {
    checkpoint() {
      const saved = [progress, imperfect];
      return () => { [progress, imperfect] = saved; };
    },
    get progress() { return progress; },
    get imperfect() { return imperfect; },
    canTarget: ({ grid }, { row, col }) => grid[row][col] === groupTile,
    afterClear(before, { removed }, charges) {
      progress += removed.filter(({ row, col }) => before.grid[row][col] === groupTile).length;
      imperfect = charges === 0;
    }
  };
}

export default { marker };
