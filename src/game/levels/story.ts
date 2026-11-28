import { getThirdStarChallenge } from '@game/levels/story-challenges.mjs';
import story from '@game/levels/story.json';
import shadySouls from '@game/levels/shady-souls.json';
import { createFalling, fallingLevel, type FallingLevel } from '../logic/falling';
import { goalTarget, validStoryIcon, type StoryGoal, type StoryIcon, type StoryText } from './storyGoal';

const messageKeys = ['title', 'levelComplete', 'victory'] as const;
export type StoryGrid = readonly (readonly number[])[];
type PowerUp = keyof typeof import('../logic/falling').BUFF_TILES;
export type StoryChallengeEvent = {
  type: 'board';
  grid: StoryGrid;
} | {
  type: 'clear';
  grid: StoryGrid;
  count: number;
  clearedTiles: number;
  color?: number;
  powerUp?: PowerUp;
  removedPowerUps: readonly PowerUp[];
  destroyedItems: number;
  deliveredItems: number;
  itemsOnBoard: number;
  removedRecruits: number;
  goalGained: number;
  columnHealth?: ReadonlyMap<number, number>;
  coveredCells?: ReadonlyMap<number, boolean>;
};
export type StoryChallenge = {
  hint: Record<'en' | 'ru', string>;
  advance?(progress: number, event: StoryChallengeEvent): number;
  qualifies(grid: StoryGrid, progress: number): boolean;
};
export type StoryMessages = Record<typeof messageKeys[number], string> & { description?: string };
export type StoryBriefing = {
  en: string;
  ru: string;
  demo?: string;
};
export type StoryConfig = {
  messages: Record<'en' | 'ru', StoryMessages>;
  thirdStar?: string;
  withoutLives?: boolean;
  levels: {
    board: { rows: number; cols: number; filledBottomRows: number };
    tileTypes: number;
    rowIntervalMs: number;
    removalDurationMs: number;
    refillAfterRemoval?: boolean;
    targetTiles?: number;
    targetItems?: number;
    delivery?: FallingLevel['delivery'];
    buffs?: FallingLevel['buffs'];
    thirdStar?: string;
    briefing?: StoryBriefing;
    goal?: StoryGoal;
    goalText?: StoryText;
    progressLabel?: StoryText;
    icons?: StoryIcon[];
    deliveryIcon?: StoryIcon;
  }[];
};

export const stories = { 'story-large': story, 'shady-souls': shadySouls };
export type StoryMode = keyof typeof stories | 'bonus-story';
let bonusStory: StoryConfig | undefined;

export function getStoryConfig(mode: StoryMode): StoryConfig | undefined {
  return mode === 'bonus-story' ? bonusStory : stories[mode];
}

export function registerBonusStory(config: StoryConfig): void {
  bonusStory = config;
}

export function storyTitle(mode: StoryMode, language: 'en' | 'ru'): string {
  return getStoryConfig(mode)?.messages[language].title ?? '';
}

export function isStoryMode(mode: unknown): mode is StoryMode {
  return mode === 'bonus-story' ? bonusStory !== undefined :
    typeof mode === 'string' && Object.prototype.hasOwnProperty.call(stories, mode);
}

export function loadStory({ levels, messages, thirdStar, withoutLives = false }: StoryConfig) {
  if (!Array.isArray(levels) || !levels.length) throw new RangeError('Story must contain at least one level');
  for (const language of ['en', 'ru'] as const) {
    if (messageKeys.some(key => {
      const message = messages?.[language]?.[key];
      return typeof message !== 'string' || !message.trim();
    })) throw new RangeError(`Missing Story text for ${language}`);
  }
  const stages = levels.map(({ board, tileTypes, targetTiles, targetItems, rowIntervalMs, removalDurationMs, refillAfterRemoval, delivery, buffs, briefing, goal, goalText, progressLabel, icons, deliveryIcon, thirdStar: stageChallenge }) => {
    const { rows, cols, filledBottomRows } = board;
    const target = goal ? goalTarget(goal, board, tileTypes) : targetItems ?? targetTiles;
    if (target === undefined || !Number.isSafeInteger(target) || target < 1 ||
        (goal && (delivery || buffs || targetItems !== undefined || targetTiles !== undefined)) ||
        (targetItems !== undefined && (targetTiles !== undefined || !delivery)) ||
        (targetItems === undefined && delivery !== undefined)) {
      throw new RangeError('Invalid Story level target');
    }
    if ((icons !== undefined && (!Array.isArray(icons) || icons.length !== tileTypes || !icons.every(validStoryIcon))) ||
        (deliveryIcon !== undefined && (!delivery || !validStoryIcon(deliveryIcon)))) {
      throw new RangeError('Invalid Story icons');
    }
    for (const text of [goalText, progressLabel]) {
      if (text !== undefined && (!(typeof text?.en === 'string' && text.en.trim()) ||
          !(typeof text?.ru === 'string' && text.ru.trim()))) throw new RangeError('Invalid Story goal text');
    }
    if (buffs && !buffs.schedule) throw new RangeError('Missing Story buff schedule');
    const level: FallingLevel = {
      ...fallingLevel,
      board: {
        rows, cols, tileTypes,
        initial: { kind: 'generated', filledBottomRows, emptyTopRows: rows - filledBottomRows }
      },
      random: { seedPolicy: 'fresh_per_game' },
      incomingRows: {
        kind: 'generated', tilesPerRow: cols, previewNextRow: !refillAfterRemoval, allowEarlyDrop: !refillAfterRemoval,
        initialIntervalMs: rowIntervalMs, minimumIntervalMs: rowIntervalMs, decreaseEveryRows: 1, decreaseByMs: 0,
        removalDurationFractionOfInterval: removalDurationMs / rowIntervalMs
      },
      refillAfterRemoval,
      delivery,
      deliveryLimit: targetItems,
      recruitOnClear: goal?.kind === 'recruits',
      buffs
    };
    createFalling(0, level);
    return { level, target, briefing, goal, goalText, progressLabel, icons, deliveryIcon,
      thirdStar: getThirdStarChallenge(stageChallenge ?? thirdStar) };
  });
  return { stages, messages, withoutLives };
}
