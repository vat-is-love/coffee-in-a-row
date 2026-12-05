import { makePuzzleSeed, puzzleGridKey, puzzleSolution, puzzleState, type PuzzleRequest } from './puzzleGeneration';

const worker = self as unknown as {
  onmessage: ((event: MessageEvent<PuzzleRequest & { previous?: number }>) => void) | null;
  postMessage(seed: number): void;
};

worker.onmessage = ({ data: { level, tier, previous } }) => {
  const lastGrid = previous === undefined ? undefined : puzzleGridKey(puzzleState(level, previous).grid);
  for (;;) {
    const seed = makePuzzleSeed(tier);
    if (seed === previous) continue;
    const state = puzzleState(level, seed);
    if ((lastGrid === undefined || puzzleGridKey(state.grid) !== lastGrid) && puzzleSolution(state, level, tier)) {
      worker.postMessage(seed);
      return;
    }
  }
};
