import { getThirdStarChallenge } from '@game/levels/story-challenges.mjs';
import story from '@game/levels/story.json';
import shadySouls from '@game/levels/shady-souls.json';
import { createFalling, fallingLevel, type FallingLevel } from '../logic/falling';
import { hardPuzzleTier, puzzleTier } from '../logic/puzzleGeneration';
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
export type StoryTileImage = string | { desktop: string; mobile: string };

function validTileImageSource(source: unknown): boolean {
  return typeof source === 'string' && /^data:image\/webp;base64,[a-z0-9+/]+=*$/i.test(source);
}

function validTileImage(image: StoryTileImage): boolean {
  return typeof image === 'string' ? validTileImageSource(image) :
    !!image && validTileImageSource(image.desktop) && validTileImageSource(image.mobile);
}

export type StoryBriefing = {
  en: string;
  ru: string;
  demo?: string;
};
export type StoryVictory = {
  prompt: StoryText;
  endings: { title: StoryText; choice?: StoryText }[];
  fourthStar: StoryText;
  blueFourthStarEnding?: number;
};

export function victoryEndingStars(victory: StoryVictory, endings: readonly number[]) {
  const upgrade = victory.blueFourthStarEnding;
  const fourth = victory.endings.every((_, index) => index === upgrade || endings.includes(index));
  return { fourth, blue: fourth && upgrade !== undefined && endings.includes(upgrade) };
}
export type StoryAchievement = {
  id: string;
  title: StoryText;
  description: StoryText;
} & ({ condition: 'allStars' } | { condition: 'noAbilities'; rule: string });

export type StoryConfig = {
  achievements?: StoryAchievement[];
  messages: Record<'en' | 'ru', StoryMessages>;
  backgroundColor?: string;
  thirdStar?: string;
  withoutLives?: boolean;
  levelIconImages?: Record<string, Record<number, StoryTileImage>>;
  boardBoundaries?: Record<string, [number[], number[]]>;
  rules?: Record<string, StoryRuleFactory>;
  challenges?: Record<string, StoryChallenge>;
  replayRevision?: string;
  levelReplayRevisions?: Record<number, string>;
  compatibleLevelReplayRevisions?: Record<number, string>;
  compatibleReplayRevision?: string;
  levels: {
    board: { rows: number; cols: number; filledBottomRows: number };
    tileTypes: number;
    numberLabel?: string;
    opensWith?: number;
    abilities?: { tile: number; label: StoryText }[];
    rowIntervalMs: number;
    removalDurationMs: number;
    refillAfterRemoval?: boolean;
    staticBoard?: true;
    clearBoardGroups?: number;
    clearBoardLayouts?: string[][];
    clearBoardPaths?: number[][][];
    clearBoardSeeds?: number[][];
    clearBoardLastGroup?: FallingLevel['clearBoardLastGroup'];
    targetTiles?: number;
    targetItems?: number;
    delivery?: FallingLevel['delivery'];
    buffs?: FallingLevel['buffs'];
    thirdStar?: string;
    fourthStar?: string;
    ruleFourthStar?: true;
    ruleFourthStarText?: StoryText;
    milestoneStar?: { mask: number; hint: StoryText; groupColors?: true };
    briefing?: StoryBriefing;
    goal?: StoryGoal;
    goalPopupSize?: number;
    goalPopupDurationMs?: number;
    goalText?: StoryText;
    progressLabel?: StoryText;
    secondaryProgressLabel?: StoryText;
    noLivesGoalText?: StoryText;
    icons?: StoryIcon[];
    tileImages?: StoryTileImage[];
    columnTargetImage?: StoryTileImage;
    deliveryIcon?: StoryIcon;
    rule?: string;
    extraIcons?: Record<number, StoryIcon>;
    tool?: { icon: StoryIcon; charges: number; label: StoryText; disabledWithoutLives?: boolean };
    footerIcon?: StoryIcon;
    ruleStar?: StoryText;
    ruleLives?: boolean;
    defeatText?: StoryText;
    singleStar?: true;
    firstStarText?: StoryText;
    secondStarText?: StoryText;
    blueStarText?: StoryText;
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

export function storyLevelNumber(level: { numberLabel?: string } | undefined, index: number): string {
  return level?.numberLabel ?? String(index + 1);
}

export function loadStory({ levels, messages, backgroundColor, thirdStar, withoutLives = false, rules, challenges, boardBoundaries, levelIconImages }: StoryConfig) {
  if (!Array.isArray(levels) || !levels.length) throw new RangeError('Story must contain at least one level');
  if (backgroundColor !== undefined && (typeof backgroundColor !== 'string' || !/^#[0-9a-f]{6}$/i.test(backgroundColor))) {
    throw new RangeError('Invalid Story background color');
  }
  for (const language of ['en', 'ru'] as const) {
    if (messageKeys.some(key => {
      const message = messages?.[language]?.[key];
      return typeof message !== 'string' || !message.trim();
    })) throw new RangeError(`Missing Story text for ${language}`);
  }
  const stages = levels.map(({ board, tileTypes, numberLabel, opensWith, abilities, targetTiles, targetItems, rowIntervalMs, removalDurationMs, refillAfterRemoval, staticBoard, clearBoardGroups, clearBoardLayouts, clearBoardPaths, clearBoardSeeds, clearBoardLastGroup,
    delivery, buffs, briefing, goal, goalPopupSize, goalPopupDurationMs, goalText, progressLabel, icons, deliveryIcon, thirdStar: stageChallenge, fourthStar, ruleFourthStar, ruleFourthStarText,
    rule, extraIcons, tool, footerIcon, ruleStar, defeatText, ruleLives, secondaryProgressLabel, noLivesGoalText, tileImages, columnTargetImage,
    singleStar, firstStarText, secondStarText, blueStarText, opponentCue, opponentText, stalemateText, remainingProgress, victory, milestoneStar }, index) => {
    if (numberLabel !== undefined && (typeof numberLabel !== 'string' || !/^\d+(?:\.\d+)?$/.test(numberLabel))) {
      throw new RangeError('Invalid Story level number');
    }
    if (opensWith !== undefined && (!Number.isInteger(opensWith) || opensWith < 0 || opensWith >= index ||
        levels[opensWith].opensWith !== undefined)) throw new RangeError('Invalid Story branch');
    if (abilities !== undefined && (!rule || !Array.isArray(abilities) || abilities.length < 1 || abilities.length > 4 ||
        !abilities.every(ability => ability && extraIcons?.[ability.tile] && ability.label?.en && ability.label?.ru))) {
      throw new RangeError('Invalid Story abilities');
    }
    const { rows, cols, filledBottomRows } = board;
    const clearBoard = clearBoardGroups !== undefined || clearBoardLayouts !== undefined;
    if (staticBoard !== undefined && (staticBoard !== true || clearBoard || refillAfterRemoval || delivery || buffs)) {
      throw new RangeError('Invalid Story static board');
    }
    const target = clearBoard ? rows * cols : goal ? goalTarget(goal, board, tileTypes) : targetItems ?? targetTiles;
    if (target === undefined || !Number.isSafeInteger(target) || target < 1 ||
        (clearBoard && (goal || targetItems !== undefined || targetTiles !== undefined)) ||
        (goal && (delivery || buffs || targetItems !== undefined || targetTiles !== undefined)) ||
        (targetItems !== undefined && (targetTiles !== undefined || !delivery)) ||
        (targetItems === undefined && delivery !== undefined)) {
      throw new RangeError('Invalid Story level target');
    }
    if ((icons !== undefined && (!Array.isArray(icons) || icons.length !== tileTypes || !icons.every(validStoryIcon))) ||
        (deliveryIcon !== undefined && (!delivery || !validStoryIcon(deliveryIcon))) ||
        (goalPopupDurationMs !== undefined && (!Number.isSafeInteger(goalPopupDurationMs) || goalPopupDurationMs < 1)) ||
        (goalPopupSize !== undefined && (!Number.isSafeInteger(goalPopupSize) || goalPopupSize < 1)) ||
        (columnTargetImage !== undefined && (goal?.kind !== 'columns' || !validTileImage(columnTargetImage))) ||
        (tileImages !== undefined && (!Array.isArray(tileImages) || tileImages.length !== tileTypes ||
          !tileImages.every(validTileImage)))) {
      throw new RangeError('Invalid Story icons');
    }
    if (clearBoardPaths && (!clearBoardLayouts || clearBoardPaths.length !== clearBoardLayouts.length ||
        !clearBoardPaths.every((tier, index) => tier.length === clearBoardLayouts[index].length &&
          tier.every(path => path.length && path.every(cell => Number.isInteger(cell) && cell >= 0 && cell < rows * cols))))) {
      throw new RangeError('Invalid Story puzzle paths');
    }
    if (clearBoardSeeds !== undefined && (clearBoardGroups === undefined || !Array.isArray(clearBoardSeeds) || clearBoardSeeds.length !== 4 ||
        !clearBoardSeeds.every((seeds, tier) => Array.isArray(seeds) && seeds.length === 20 && new Set(seeds).size === 20 &&
          seeds.every(seed => Number.isInteger(seed) && seed >= 0 && seed <= 0xffff_ffff && (seed & 3) === tier)))) {
      throw new RangeError('Invalid Story puzzle seeds');
    }
    if (clearBoardLastGroup !== undefined) {
      if (!clearBoardLastGroup) throw new RangeError('Invalid Story final group puzzle');
      const { color, count, spacing, seeds } = clearBoardLastGroup;
      if (clearBoardGroups === undefined || clearBoardSeeds !== undefined || tileTypes < 4 ||
          !Number.isInteger(color) || color < 0 || color >= tileTypes ||
          !Number.isInteger(count) || count < 2 || count >= rows * cols ||
          !Number.isInteger(spacing) || spacing < 2 || spacing > rows + cols - 2 ||
          !Array.isArray(seeds) || seeds.length < 2 || new Set(seeds).size !== seeds.length ||
          !seeds.every(seed => Number.isInteger(seed) && seed >= 0 && seed <= 0xffff_ffff && puzzleTier(seed) === hardPuzzleTier)) {
        throw new RangeError('Invalid Story final group puzzle');
      }
    }
    const createRule = rule && rules && Object.prototype.hasOwnProperty.call(rules, rule) ? rules[rule] : undefined;
    if ((rule !== undefined && (typeof createRule !== 'function' || goal || delivery || buffs)) ||
        (!createRule && (extraIcons || tool || footerIcon || ruleStar || ruleFourthStar || defeatText || ruleLives || secondaryProgressLabel || noLivesGoalText || victory || (milestoneStar && !milestoneStar.groupColors))) ||
        (ruleFourthStarText && !ruleFourthStar) ||
        (milestoneStar?.groupColors && goal?.kind !== 'groups') ||
        (milestoneStar && (!Number.isSafeInteger(milestoneStar.mask) || milestoneStar.mask < 1 || milestoneStar.mask > 0x7fff_ffff || !milestoneStar.hint)) ||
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
        !victory.endings.length || victory.endings.some(ending => !ending?.title) ||
        (victory.blueFourthStarEnding !== undefined && (!Number.isInteger(victory.blueFourthStarEnding) ||
          victory.blueFourthStarEnding < 0 || victory.blueFourthStarEnding >= victory.endings.length || victory.endings.length < 2)))) {
      throw new RangeError('Invalid Story victory configuration');
    }
    for (const text of [goalText, progressLabel, secondaryProgressLabel, noLivesGoalText, ruleStar, defeatText, firstStarText, secondStarText, blueStarText,
      ruleFourthStarText, tool?.label, opponentText, stalemateText, victory?.prompt, victory?.fourthStar, milestoneStar?.hint,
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
        kind: 'generated', tilesPerRow: cols, previewNextRow: !refillAfterRemoval && !clearBoard && !staticBoard, allowEarlyDrop: !refillAfterRemoval && !clearBoard && !staticBoard,
        initialIntervalMs: rowIntervalMs, minimumIntervalMs: rowIntervalMs, decreaseEveryRows: 1, decreaseByMs: 0,
        removalDurationFractionOfInterval: removalDurationMs / rowIntervalMs
      },
      refillAfterRemoval,
      staticBoard,
      clearBoardGroups,
      clearBoardLayouts,
      clearBoardLastGroup,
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
    const displayNumber = storyLevelNumber({ numberLabel }, index);
    const iconImages = levelIconImages?.[displayNumber];
    if (iconImages && Object.entries(iconImages).some(([tile, image]) =>
      !/^-?\d+$/.test(tile) || !Number.isSafeInteger(Number(tile)) || !validTileImage(image))) {
      throw new RangeError('Invalid Story icon image');
    }
    const puzzleSeeds = clearBoardLayouts?.map((layouts, tier) => layouts.map((_, index) => index * 4 + tier)) ?? clearBoardSeeds;
    return { level, opensWith, abilities, numberLabel: displayNumber, iconImages, clearBoardSeeds: puzzleSeeds, clearBoardPaths, target, briefing, goal, goalText, progressLabel, secondaryProgressLabel, noLivesGoalText, icons, tileImages, columnTargetImage, deliveryIcon,
      goalPopupSize, goalPopupDurationMs, createRule, boardBoundary: rule && boardBoundaries && Object.prototype.hasOwnProperty.call(boardBoundaries, rule) ? boardBoundaries[rule] : undefined,
      extraIcons, tool, footerIcon, defeatText, ruleLives, thirdStar: challenge, fourthStar: challengeById(fourthStar), ruleFourthStar, ruleFourthStarText,
      singleStar, firstStarText, secondStarText, blueStarText, opponentCue, opponentText, stalemateText, remainingProgress, victory, milestoneStar };
  });
  return { stages, messages, withoutLives };
}
