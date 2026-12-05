import { getThirdStarChallenge } from '@game/levels/story-challenges.mjs';
import story from '@game/levels/story.json';
import shadySouls from '@game/levels/shady-souls.json';
import { createFalling, fallingLevel, type FallingLevel } from '../logic/falling';
import { goalTarget, validStoryIcon, type StoryGoal, type StoryIcon, type StoryText } from './storyGoal';
import type { StoryRuleFactory } from './storyRule';

const messageKeys = ['title', 'levelComplete', 'victory'] as const;
export type StoryGrid = readonly (readonly number[])[];
type PowerUp = keyof typeof import('../logic/falling').BUFF_TILES;
export type StoryChallengeEvent = {
  type: 'board';
  grid: StoryGrid;
  afterRow?: true;
  deliveredItems?: number;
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
type StoryVictory = {
  prompt: StoryText;
  endings: { title: StoryText; choice?: StoryText }[];
  fourthStar: StoryText;
};
export type StoryConfig = {
  messages: Record<'en' | 'ru', StoryMessages>;
  thirdStar?: string;
  withoutLives?: boolean;
  rules?: Record<string, StoryRuleFactory>;
  challenges?: Record<string, StoryChallenge>;
  replayRevision?: string;
  levelReplayRevisions?: Record<number, string>;
  compatibleReplayRevision?: string;
  levels: {
    board: { rows: number; cols: number; filledBottomRows: number };
    tileTypes: number;
    rowIntervalMs: number;
    removalDurationMs: number;
    refillAfterRemoval?: boolean;
    clearBoardGroups?: number;
    targetTiles?: number;
    targetItems?: number;
    delivery?: FallingLevel['delivery'];
    buffs?: FallingLevel['buffs'];
    thirdStar?: string;
    fourthStar?: string;
    ruleFourthStar?: true;
    briefing?: StoryBriefing;
    goal?: StoryGoal;
    goalText?: StoryText;
    progressLabel?: StoryText;
    secondaryProgressLabel?: StoryText;
    noLivesGoalText?: StoryText;
    icons?: StoryIcon[];
    tileImages?: string[];
    deliveryIcon?: StoryIcon;
    rule?: string;
    extraIcons?: Record<number, StoryIcon>;
    tool?: { icon: StoryIcon; charges: number; label: StoryText; disabledWithoutLives?: boolean };
    footerIcon?: StoryIcon;
    ruleStar?: StoryText;
    ruleLives?: boolean;
    defeatText?: StoryText;
    singleStar?: true;
    secondStarText?: StoryText;
    opponentCue?: StoryIcon;
    opponentText?: StoryText;
    stalemateText?: StoryText;
    remainingProgress?: true;
    victory?: StoryVictory;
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

export function loadStory({ levels, messages, thirdStar, withoutLives = false, rules, challenges }: StoryConfig) {
  if (!Array.isArray(levels) || !levels.length) throw new RangeError('Story must contain at least one level');
  for (const language of ['en', 'ru'] as const) {
    if (messageKeys.some(key => {
      const message = messages?.[language]?.[key];
      return typeof message !== 'string' || !message.trim();
    })) throw new RangeError(`Missing Story text for ${language}`);
  }
  const stages = levels.map(({ board, tileTypes, targetTiles, targetItems, rowIntervalMs, removalDurationMs, refillAfterRemoval, clearBoardGroups,
    delivery, buffs, briefing, goal, goalText, progressLabel, icons, deliveryIcon, thirdStar: stageChallenge, fourthStar, ruleFourthStar,
    rule, extraIcons, tool, footerIcon, ruleStar, defeatText, ruleLives, secondaryProgressLabel, noLivesGoalText, tileImages,
    singleStar, secondStarText, opponentCue, opponentText, stalemateText, remainingProgress, victory }) => {
    const { rows, cols, filledBottomRows } = board;
    const clearBoard = clearBoardGroups !== undefined;
    const target = clearBoard ? rows * cols : goal ? goalTarget(goal, board, tileTypes) : targetItems ?? targetTiles;
    if (target === undefined || !Number.isSafeInteger(target) || target < 1 ||
        (clearBoard && (goal || rule || targetItems !== undefined || targetTiles !== undefined)) ||
        (goal && (delivery || buffs || targetItems !== undefined || targetTiles !== undefined)) ||
        (targetItems !== undefined && (targetTiles !== undefined || !delivery)) ||
        (targetItems === undefined && delivery !== undefined)) {
      throw new RangeError('Invalid Story level target');
    }
    if ((icons !== undefined && (!Array.isArray(icons) || icons.length !== tileTypes || !icons.every(validStoryIcon))) ||
        (deliveryIcon !== undefined && (!delivery || !validStoryIcon(deliveryIcon))) ||
        (tileImages !== undefined && (!Array.isArray(tileImages) || tileImages.length !== tileTypes ||
          !tileImages.every(image => typeof image === 'string' && /^data:image\/webp;base64,[a-z0-9+/]+=*$/i.test(image))))) {
      throw new RangeError('Invalid Story icons');
    }
    const createRule = rule && rules && Object.prototype.hasOwnProperty.call(rules, rule) ? rules[rule] : undefined;
    if ((rule !== undefined && (typeof createRule !== 'function' || goal || delivery || buffs)) ||
        (!createRule && (extraIcons || tool || footerIcon || ruleStar || ruleFourthStar || defeatText || ruleLives || secondaryProgressLabel || noLivesGoalText || victory)) ||
        (ruleLives !== undefined && typeof ruleLives !== 'boolean') ||
        (ruleStar && stageChallenge) ||
        (extraIcons && !Object.entries(extraIcons).every(([id, icon]) =>
          /^\d+$/.test(id) && Number(id) >= tileTypes && Number(id) <= 31 && validStoryIcon(icon))) ||
        (tool && (!validStoryIcon(tool.icon) || !Number.isSafeInteger(tool.charges) || tool.charges < 1 || !tool.label ||
          (tool.disabledWithoutLives !== undefined && typeof tool.disabledWithoutLives !== 'boolean'))) ||
        (footerIcon && !validStoryIcon(footerIcon)) || (opponentCue && (!createRule || !validStoryIcon(opponentCue)))) {
      throw new RangeError('Invalid Story rule configuration');
    }
    if (victory && (!victory.prompt || !victory.fourthStar || !Array.isArray(victory.endings) ||
        !victory.endings.length || victory.endings.some(ending => !ending?.title))) {
      throw new RangeError('Invalid Story victory configuration');
    }
    for (const text of [goalText, progressLabel, secondaryProgressLabel, noLivesGoalText, ruleStar, defeatText, secondStarText,
      tool?.label, opponentText, stalemateText, victory?.prompt, victory?.fourthStar,
      ...(victory?.endings.flatMap(({ title, choice }) => [title, choice]) ?? [])]) {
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
        kind: 'generated', tilesPerRow: cols, previewNextRow: !refillAfterRemoval && !clearBoard, allowEarlyDrop: !refillAfterRemoval && !clearBoard,
        initialIntervalMs: rowIntervalMs, minimumIntervalMs: rowIntervalMs, decreaseEveryRows: 1, decreaseByMs: 0,
        removalDurationFractionOfInterval: removalDurationMs / rowIntervalMs
      },
      refillAfterRemoval,
      clearBoardGroups,
      delivery,
      deliveryLimit: targetItems,
      recruitOnClear: goal?.kind === 'recruits',
      buffs
    };
    createFalling(0, level);
    const challengeById = (id?: string) => id && challenges && Object.prototype.hasOwnProperty.call(challenges, id)
      ? challenges[id] : getThirdStarChallenge(id);
    const challenge: StoryChallenge | undefined = ruleStar
      ? { hint: ruleStar, qualifies: (_grid, progress) => progress === 0 }
      : challengeById(stageChallenge ?? thirdStar);
    return { level, target, briefing, goal, goalText, progressLabel, secondaryProgressLabel, noLivesGoalText, icons, tileImages, deliveryIcon,
      createRule, extraIcons, tool, footerIcon, defeatText, ruleLives, thirdStar: challenge, fourthStar: challengeById(fourthStar), ruleFourthStar,
      singleStar, secondStarText, opponentCue, opponentText, stalemateText, remainingProgress, victory };
  });
  return { stages, messages, withoutLives };
}
