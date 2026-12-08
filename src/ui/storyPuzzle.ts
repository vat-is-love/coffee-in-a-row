import {
  normalPuzzleTier, puzzleTier, puzzleTiers, sparePuzzleSeed, type PuzzleTier
} from '../game/logic/puzzleGeneration';
import type { FallingLevel } from '../game/logic/falling';
import { getPreferences, t } from './preferences';

const puzzleDifficultyNames = ['Easy', 'Normal', 'Hard', 'Very hard'] as const;
const launchWaitMs = 250;
const lastPuzzleSeeds = new WeakMap<number[][] | number[] | string[][], Partial<Record<PuzzleTier, number>>>();

export function puzzleDifficultyName(tier: PuzzleTier): string {
  const name = puzzleDifficultyNames[tier];
  return tier === normalPuzzleTier && getPreferences().language === 'ru' ? t('Normal difficulty') : t(name);
}

export function puzzleAwardRules(tiers: number = puzzleTiers.length): HTMLElement {
  const list = document.createElement('dl');
  list.className = 'story-star-rules';
  const awards = ['First star', 'Second star', 'Third star', 'Blue third star'] as const;
  for (const tier of puzzleTiers.slice(0, tiers)) {
    const name = document.createElement('dt');
    name.textContent = puzzleDifficultyName(tier);
    const award = document.createElement('dd');
    award.textContent = t(awards[tier]);
    if (tier === 3) award.className = 'blue-third-star';
    list.append(name, award);
  }
  return list;
}

function loadingBoard({ rows, cols }: FallingLevel['board']): () => void {
  const dialog = document.createElement('dialog');
  dialog.className = 'puzzle-loading';
  const message = document.createElement('p');
  message.setAttribute('role', 'status');
  message.textContent = t('Preparing the board…');
  dialog.setAttribute('aria-label', message.textContent);
  const board = document.createElement('div');
  board.className = 'puzzle-loading-board';
  board.setAttribute('aria-hidden', 'true');
  board.style.setProperty('--puzzle-columns', String(cols));
  for (let index = 0; index < rows * cols; index++) board.append(document.createElement('span'));
  dialog.append(board, message);
  dialog.addEventListener('cancel', event => event.preventDefault());
  document.body.append(dialog);
  dialog.showModal();
  return () => dialog.remove();
}

export function prepareStoryPuzzle(level: FallingLevel, seeds?: number[][], previous?: number) {
  const fixedSeeds = level.clearBoardLastGroup?.seeds;
  const key = level.clearBoardLayouts ?? seeds ?? fixedSeeds;
  if (!key) return;
  let worker: Worker | undefined;
  let ready: number | undefined;
  let complete: ((seed: number) => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let closeLoading: (() => void) | undefined;
  let tier: PuzzleTier = normalPuzzleTier;
  const lastSeeds = lastPuzzleSeeds.get(key) ?? {};
  lastPuzzleSeeds.set(key, lastSeeds);
  const lastSeed = () => previous !== undefined && puzzleTier(previous) === tier ? previous : lastSeeds[tier];
  const backup = () => sparePuzzleSeed(level, seeds?.[tier] ?? fixedSeeds!, lastSeed());

  function cancel() {
    worker?.terminate();
    worker = undefined;
    clearTimeout(timer);
    closeLoading?.();
    closeLoading = complete = undefined;
    ready = undefined;
  }

  function select(next: PuzzleTier) {
    cancel();
    tier = next;
    if (level.clearBoardLayouts) return;
    try {
      const search = new Worker(new URL('../game/logic/puzzleSearch.worker.ts', import.meta.url), { type: 'module' });
      worker = search;
      search.onmessage = ({ data }: MessageEvent<number>) => {
        if (worker !== search || !Number.isInteger(data) || puzzleTier(data) !== tier) return;
        search.terminate();
        worker = undefined;
        ready = data;
        complete?.(data);
      };
      search.onerror = () => {
        if (worker !== search) return;
        search.terminate();
        worker = undefined;
        complete?.(backup());
      };
      search.postMessage({ level, tier, previous: lastSeed() });
    } catch {
      worker?.terminate();
      worker = undefined;
    }
  }

  function start(onReady: (seed: number) => void) {
    const launch = (seed: number) => {
      lastSeeds[tier] = seed;
      cancel();
      onReady(seed);
    };
    if (ready !== undefined || !worker) {
      launch(ready ?? backup());
      return;
    }
    const deadline = performance.now() + (fixedSeeds ? 3000 : launchWaitMs);
    closeLoading = loadingBoard(level.board);
    complete = seed => launch(performance.now() <= deadline ? seed : backup());
    timer = setTimeout(() => launch(backup()), Math.max(0, deadline - performance.now()));
  }
  return { select, start, cancel };
}
