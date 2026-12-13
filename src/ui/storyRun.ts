import type { StoryMode } from '../game/levels/story';

export type StoryRun = {
  level: number;
  lives: number;
  withoutLives: boolean;
  lifeLost: boolean;
  allThirdStars: boolean;
};

export type StoryRunProgress = { stars: number; run?: StoryRun };

export function validStoryRuns(value: unknown): value is Partial<Record<StoryMode, StoryRunProgress>> {
  const record = (v: unknown): v is Record<string, unknown> =>
    !!v && typeof v === 'object' && !Array.isArray(v);
  const count = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
  return record(value) && Object.entries(value).every(([mode, progress]) => {
    if (!['story-large', 'shady-souls', 'bonus-story'].includes(mode) || !record(progress) ||
        !count(progress.stars) || Number(progress.stars) > 7) return false;
    const run = progress.run;
    return run === undefined || (record(run) && count(run.level) && count(run.lives) &&
      Number(run.lives) <= Number(run.level) + 1 && typeof run.withoutLives === 'boolean' &&
      (!run.withoutLives || run.lives === 0) && typeof run.lifeLost === 'boolean' &&
      typeof run.allThirdStars === 'boolean');
  });
}
