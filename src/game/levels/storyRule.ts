import type { addFallingRow, clearAt, ensureGroup, FallingState, findRemoval, recoverOverflow, TileMotion } from '../logic/falling';
import type { SeededRNG } from '../logic/rng';
import type { Position } from '../logic/types';

type Clear = ReturnType<typeof clearAt>;
export type StoryClear = Clear & { shots?: TileMotion[]; arrows?: TileMotion[]; keepTurn?: true; setupOnly?: true };
export type RuleEffects = {
  damage?: number;
  redraw?: Position[];
  flips?: Position[];
  moves?: TileMotion[];
  exits?: Position[];
  escapes?: (Position & { replacement: number })[];
  reveal?: Position & { rows: number; splitOnReveal?: boolean; clearTiles?: readonly number[]; nextRowDelayMs?: number; pauseMs: number; travelMs: number; rainbow?: boolean };
};

export type HudMarkers = {
  count: number;
  tile?: number;
  symbol?: 'heart' | 'skull';
  columns?: number;
  right?: boolean;
  square?: boolean;
  shown?: number;
  done?: number;
  spent?: number;
  locked?: boolean;
  final?: boolean;
  states?: readonly ('done' | 'lost' | 'hidden' | 'shown')[];
};

export type StoryRule = {
  /** Capture mutable rule data so a replay can restore this turn. */
  checkpoint(): () => void;
  readonly progress: number;
  readonly hudMarkers?: readonly HudMarkers[];
  readonly abilityCharge?: number;
  readonly abilityCooldown?: number;
  readonly extraTaps?: number;
  useAbility?(state: FallingState, index: number): StoryClear | undefined;
  victory?(state: FallingState): {
    endings: [number] | [number, number];
    split?: { ending: number; positions: Position[]; y: number };
  };
  readonly secondaryProgress?: number;
  readonly complete?: boolean;
  readonly completeOnStalemate?: boolean;
  readonly failed?: boolean;
  readonly imperfect?: boolean;
  readonly secondStar?: boolean;
  readonly blueStar?: boolean;
  readonly fourthStar?: boolean;
  readonly milestones?: number;
  readonly failureReveals?: readonly (Position & { tile: number })[];
  readonly covered?: ReadonlySet<number>;
  readonly puzzlePath?: readonly number[];
  readonly puzzleFinalColor?: number;
  readonly rainbowMark?: boolean;
  readonly markedTiles?: readonly Position[];
  readonly lockedBoardRow?: number;
  revealTile?(state: FallingState, position: Position): number | undefined;
  canTarget?(state: FallingState, position: Position): boolean;
  tileHealth?(state: FallingState): (Position & { hp: number; maxHp: number })[];
  clear?(state: FallingState, position: Position, usingTool: boolean, opponent: boolean): StoryClear;
  select?(state: FallingState, position: Position): boolean;
  readonly selection?: Position;
  planClear?(state: FallingState, position: Position, preview?: boolean): {
    removed: Position[]; arrows?: TileMotion[]; held?: Position & { tile: number };
  };
  canPlay?(state: FallingState, toolCharges: number): boolean;
  beforeOpponentTurn?(state: FallingState): RuleEffects | void;
  opponentMove?(state: FallingState): Position | undefined;
  recolorTurn?(state: FallingState, opponent: boolean): Position[];
  afterClear?(before: FallingState, result: Clear, toolCharges: number): RuleEffects | void;
  afterRow?(state: FallingState, result: ReturnType<typeof addFallingRow>): RuleEffects | void;
  afterOverflow?(result: ReturnType<typeof recoverOverflow>): (RuleEffects & { held?: Position & { tile: number } }) | void;
  afterReveal?(state: FallingState): Position[];
};

export type StoryRuleFactory = (state: FallingState, helpers: {
  random: SeededRNG;
  tileTypes: number;
  findRemoval: typeof findRemoval;
  findGroup: typeof import('../logic/falling').findGroup;
  ensureGroup: typeof ensureGroup;
  itemTile: number;
  groupTile: number;
  withoutLives: boolean;
}) => StoryRule;
