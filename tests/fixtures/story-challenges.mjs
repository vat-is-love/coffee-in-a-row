const challenges = {
  emptyCorner: {
    hint: { en: 'Finish with an empty top-left corner.', ru: 'Оставьте верхнюю левую клетку пустой.' },
    qualifies: grid => grid[0][0] < 0
  },
  trackSecondRow: {
    hint: { en: 'Keep the left cell of the second row empty.', ru: 'Оставляйте левую клетку второго ряда пустой.' },
    advance: (failed, event) => failed || Number(event.grid[1][0] >= 0),
    qualifies: (_grid, failed) => failed === 0
  },
  loneTarget: {
    hint: { en: 'Leave the first target alone with one health.', ru: 'Оставьте первую цель с одним очком здоровья.' },
    advance: (progress, event) => progress || Number(event.type === 'clear' &&
      event.columnHealth?.get(1) === 1 && event.columnHealth.get(2) === 0),
    qualifies: (_grid, progress) => progress === 1
  }
};

export function getThirdStarChallenge(id) {
  return challenges[id];
}
