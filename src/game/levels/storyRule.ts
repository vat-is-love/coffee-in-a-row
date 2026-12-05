import type { clearAt, ensureGroup, FallingState, findRemoval, TileMotion } from '../logic/falling';
import type { SeededRNG } from '../logic/rng';
import type { Position } from '../logic/types';

type Clear = ReturnType<typeof clearAt>;
export type StoryClear = Clear & { shots?: TileMotion[] };
export type RuleEffects = {
  redraw?: Position[];
  moves?: TileMotion[];
  exits?: Position[];
  escapes?: (Position & { replacement: number })[];
};

export type StoryRule = {
  /** Capture mutable rule data so a replay can restore this turn. */
  checkpoint(): () => void;
  readonly progress: number;
  readonly turns?: number;
  victory?(state: FallingState): {
    endings: [number] | [number, number];
    split?: { ending: number; positions: Position[]; y: number };
  };
  readonly secondaryProgress?: number;
  readonly complete?: boolean;
  readonly failed?: boolean;
  readonly imperfect?: boolean;
  readonly secondStar?: boolean;
  readonly fourthStar?: boolean;
  readonly failureReveals?: readonly (Position & { tile: number })[];
  readonly covered?: ReadonlySet<number>;
  revealTile?(state: FallingState, position: Position): number | undefined;
  canTarget?(state: FallingState, position: Position): boolean;
  tileHealth?(state: FallingState): (Position & { hp: number; maxHp: number })[];
  clear?(state: FallingState, position: Position, usingTool: boolean, opponent: boolean): StoryClear;
  canPlay?(state: FallingState, toolCharges: number): boolean;
  beforeOpponentTurn?(state: FallingState): RuleEffects | void;
  opponentMove?(state: FallingState): Position | undefined;
  recolorTurn?(state: FallingState, opponent: boolean): Position[];
  afterClear?(before: FallingState, result: Clear, toolCharges: number): RuleEffects | void;
  afterRow?(state: FallingState): RuleEffects | void;
};

export type StoryRuleFactory = (state: FallingState, helpers: {
  random: SeededRNG;
  findRemoval: typeof findRemoval;
  findGroup: typeof import('../logic/falling').findGroup;
  ensureGroup: typeof ensureGroup;
  itemTile: number;
  groupTile: number;
  withoutLives: boolean;
}) => StoryRule;
