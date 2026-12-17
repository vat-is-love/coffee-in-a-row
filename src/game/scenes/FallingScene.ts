import { unlockEligibleStoryAchievements } from '../../ui/achievements';
import type { StoryRun } from '../../ui/storyRun';
import { keyActivates, keyDirection, moveBoardCursor } from '../../ui/keyboard';
import { installPauseMask } from '../render/pauseMask';
import { createBoardCursor, createBoardSurface, showBoardCursor } from '../render/boardSurface';
import { drawHudLock, drawHudMarkers } from '../render/hudMarkers';
import { createHud, openGameMenu } from '../render/hud';
import { configureDisplayCamera } from '../render/display';
import { createStoryLives, heartTexture, renderStoryLives, rowsPerLife, storyLives } from '../render/storyLives';
import { awardSpeed, gameSpeeds, getPreferences, getStoryAwards, saveStoryCheckpoint, saveStoryMilestones, saveStoryRun, startStoryRun, getStoryRunProgress, t, vibrate } from '../../ui/preferences';
import { Scene, GameObjects, Input, Display, Utils, type Textures } from 'phaser';
import { fallingLevel, isStaticBoard, createFalling, clearAt, ensureGroup, findGroup, findRemoval, addFallingRow, recoverOverflow, releaseHeldTile, rowInterval, ROW_CLEAR_ITEM, COLUMN_CLEAR_ITEM, BOMB_ITEM, STORY_ITEM, RECRUIT_TILE, BUFF_TILES, turnDuration, type FallingLevel, type FallingState } from '../logic/falling';
import { getStoryConfig, isStoryMode, loadStory, storyTitle, victoryEndingStars, type StoryChallenge, type StoryChallengeEvent, type StoryMode, type StoryTileImage } from '../levels/story';
import type { Position } from '../logic/types';
import { showFallingLeaderboard } from '../../ui/fallingLeaderboard';
import { showStoryIntro } from '../../ui/storyIntro';
import { showStoryResult } from '../../ui/storyResult';
import { revealedFourthStar, storyStarHelpButton } from '../../ui/storyStarHelp';
import { createStoryGoal, type StoryIcon } from '../levels/storyGoal';
import { createStoryTileTexture, drawStoryIcon } from '../render/storyIcons';
import type { HudMarkers, RuleEffects, StoryClear, StoryRule } from '../levels/storyRule';
import { SeededRNG } from '../logic/rng';
import { levelSeed } from '../levels/initial';
import { competitiveReplayRevision, replayActions, replayControls, replayFingerprint, replayRevision, startReplay,
  type GameReplay, type ReplayOptions } from '../../ui/replays';
import { storyStars } from '../../ui/storyStars';
import { clearBoardDebugForm, puzzleHintButton, storyDebugEnabled } from '../../ui/storyDebug';
import { clearBoardGroupCount } from '../logic/clearBoard';
import { shuffleArray } from '../logic/reshuffle';
import { normalPuzzleTier, puzzleSolution, puzzleState, puzzleTier, reshufflePuzzle, sparePuzzleSeed } from '../logic/puzzleGeneration';
import { prepareStoryPuzzle, puzzleAwardRules } from '../../ui/storyPuzzle';

type TileView = Position & { sprite: GameObjects.Image };
const previewHoldMs = 150;
const columnTargetImageSize = 52;
const maxLifeCharge = storyLives * rowsPerLife;
const goalPopupTile = -5;
const opponentCueTile = -4;
const powerUps = new Map((Object.keys(BUFF_TILES) as (keyof typeof BUFF_TILES)[])
  .map(name => [BUFF_TILES[name], name] as const));

function strokeHealthBar(graphics: GameObjects.Graphics, x: number, y: number, hp: number): void {
  graphics.lineStyle(2, hp === 1 ? 0xff525d : 0x000000).strokeRoundedRect(x, y, 44, 5, 2.5);
}

export class FallingScene extends Scene {
  private state!: FallingState;
  private board: (TileView | null)[][] = [];
  private boardContainer!: GameObjects.Container;
  private hudContainer!: GameObjects.Container;
  private timerText!: GameObjects.Text;
  private statusText!: GameObjects.Text;
  private scoreText!: GameObjects.Text;
  private danger!: GameObjects.Graphics;
  private highlights: GameObjects.Image[] = [];
  private remaining = 0;
  private debugClearBoard = false;
  private abilityButtons: { icon: GameObjects.Image; dial: GameObjects.Graphics; label: GameObjects.Text }[] = [];
  private puzzleSeed?: number;
  private nextFixedPuzzle?: NonNullable<ReturnType<typeof prepareStoryPuzzle>>;
  private puzzleHint?: {
    button: HTMLButtonElement; outline: GameObjects.Graphics; path: Position[]; pressed: boolean;
  };
  private puzzleUndo: (() => void)[] = [];
  private puzzleButtons?: { undo: HTMLButtonElement; shuffle: HTMLButtonElement };
  private puzzleLost = false;
  private shuffleNoticeUntil = 0;
  private preview: GameObjects.Image[] = [];
  private previewContainer!: GameObjects.Container;
  private previewRow: number[] = [];
  private droppingRow = false;
  private dropButton?: GameObjects.Text;
  private isProcessing = false;
  private pendingOutline!: GameObjects.Graphics;
  private settlingPreview: { grid: number[][]; board: (TileView | null)[][] } | null = null;
  private pendingTile: TileView | null = null;
  private removingTiles = new Set<TileView>();
  private readonly handledKeyboardEvents = new WeakSet<KeyboardEvent>();
  private briefingOpen = false;
  private syncPauseMask?: () => void;
  private gameOver = false;
  private reducedMotion = false;
  private elapsed = 0;
  private selected!: Position;
  private cursor!: GameObjects.Graphics;
  private failed = false;
  private level!: FallingLevel;
  private story?: ReturnType<typeof loadStory>;
  private levelIndex = 0;
  private cleared = 0;
  private buffUsed = false;
  private abilityUsed = false;
  private challengeProgress = 0;
  private secretProgress = 0;
  private speed = getPreferences().gameSpeed;
  private recording?: GameReplay;
  private playback?: ReplayOptions;
  private replayControl?: ReturnType<typeof replayControls>;
  private playbackIndex = 0;
  private playbackDrop = -1;
  private playbackTime = 0;
  private playbackRate = 1;
  private playbackPaused = false;
  private playbackMessage = '';
  private playbackStars?: number;
  private replayFrames: (() => void)[] = [];
  get watchingReplay() { return !!this.playback; }
  private get timeScale() { return gameSpeeds[this.speed]; }
  private get animationScale() { return this.timeScale / this.playbackRate; }
  private activeChallenge?: StoryChallenge;
  private storyRun?: StoryRun;
  private runLives?: number;
  private runLifeDisplay?: GameObjects.Container;
  private lifeCounter?: GameObjects.Text;
  get playingWholeStory(): boolean { return this.storyRun !== undefined; }

  private hearts: GameObjects.Image[] = [];
  private lifeCharge = 0;
  private hasLives = false;
  private withoutLives = false;
  private supportsLives = false;
  private playerMoves = 0;
  private extraRowDelay = 0;
  private markerStrip?: GameObjects.Container;
  private markerSignature = '';
  private deliverySlots: (Position | 'done')[] = [];
  private lifeLost = false;
  private displayedLifeCharge = 0;
  private goal?: ReturnType<typeof createStoryGoal>;
  private rule?: StoryRule;
  private opponentPlaying = false;
  private toolCharges = 0;
  private toolArmed = false;
  private toolIcon?: GameObjects.Image;
  private toolCounter?: GameObjects.Text;
  private goalOverlay?: GameObjects.Graphics;
  private columnTargets = new Map<number, GameObjects.Text | GameObjects.Image>();
  private columnTargetTexture?: Textures.CanvasTexture;
  private tileHealthOverlay?: GameObjects.Graphics;
  private tileMarkerOverlay?: GameObjects.Graphics;
  private boardBoundary?: GameObjects.Graphics;
  private markedTiles: TileView[] = [];
  private opponentCuePosition?: Position;
  private opponentCueSprites: GameObjects.Image[] = [];
  private storyIcons = new Map<number, Textures.CanvasTexture>();
  private colorCounters: { text: GameObjects.Text; reward: GameObjects.Image }[] = [];
  private groupMarkers: { empty: GameObjects.Arc; tile: GameObjects.Image }[] = [];

  get roundRules() {
    return { stage: this.storyStage, levelIndex: this.levelIndex, hasLives: this.hasLives, wholeStory: this.playingWholeStory, withoutLives: this.withoutLives, level: this.level };
  }

  private get storyStage() { return this.story?.stages[this.levelIndex]; }
  private get requiresBuff() { return !!this.level.buffs && !this.level.delivery; }
  private get storyProgress() { return this.rule?.progress ?? this.goal?.progress ?? (this.level.delivery ? this.state.delivered : this.cleared); }
  private get storyGoalReached() {
    const stage = this.storyStage;
    return !!stage && (this.rule?.complete ?? (this.storyProgress >= stage.target)) && (!this.requiresBuff || this.buffUsed);
  }
  private get stageTool() {
    const tool = this.storyStage?.tool;
    return this.withoutLives && tool?.disabledWithoutLives ? undefined : tool;
  }
  private get availableToolCharges() {
    return this.runLives !== undefined && this.stageTool?.disabledWithoutLives
      ? Math.min(this.toolCharges, this.lifeCharge / rowsPerLife) : this.toolCharges;
  }
  private get previewHold() { return this.level.incomingRows.previewNextRow ? previewHoldMs : 0; }
  private get refillItemRemaining() {
    const { refillAfterRemoval, delivery } = this.level;
    const spawned = this.state.refillItemsSpawned ?? 0;
    if (!refillAfterRemoval || !delivery || !('firstRow' in delivery) || spawned >= (this.storyStage?.target ?? 0)) return Infinity;
    const interval = rowInterval(0, this.level) + previewHoldMs;
    return (delivery.firstRow + spawned * delivery.everyRows) * interval - this.elapsed;
  }
  private get boardWidth() { return this.level.board.cols * 64; }
  private get boardHeight() { return this.level.board.rows * 64; }
  private get columnTargetHealthY() { return this.level.incomingRows.previewNextRow ? -98 : -24; }
  private get columnTargetY() {
    return this.columnTargetHealthY - (this.columnTargetTexture ? columnTargetImageSize / 2 + 4 : 18);
  }

  constructor() { super({ key: 'FallingScene' }); }

  create({ levelIndex = 0, skipBriefing = false, playback, groupCount, puzzleSeed, storyRun }: {
    levelIndex?: number; skipBriefing?: boolean; playback?: ReplayOptions; groupCount?: number; puzzleSeed?: number; storyRun?: StoryRun;
  } = {}): void {
    configureDisplayCamera(this);
    const mode: unknown = this.registry.get('gameMode');
    this.playback = playback;
    this.storyRun = storyRun;
    this.runLives = storyRun?.lives ?? playback?.replay.runLives;
    this.playbackIndex = this.playbackTime = 0;
    this.playbackDrop = playback?.replay.turns.findIndex(turn => turn[1] === -1) ?? -1;
    this.playbackPaused = false;
    this.playbackMessage = '';
    this.playbackStars = undefined;
    this.replayFrames = [];
    this.playbackRate = 1;
    this.speed = playback?.replay.speed ?? getPreferences().gameSpeed;
    this.recording = undefined;
    this.puzzleUndo = [];
    this.puzzleLost = false;
    this.shuffleNoticeUntil = 0;
    try {
      const config = isStoryMode(mode) ? getStoryConfig(mode) : undefined;
      this.story = config ? loadStory(config) : undefined;
      if (config?.backgroundColor) this.cameras.main.setBackgroundColor(config.backgroundColor);
      this.levelIndex = levelIndex;
      this.level = this.storyStage?.level ?? fallingLevel;
      const puzzleSeeds = this.storyStage?.clearBoardSeeds;
      const reserve = puzzleSeeds?.[normalPuzzleTier] ?? this.level.clearBoardLastGroup?.seeds;
      this.puzzleSeed = reserve ? playback?.replay.seed ?? puzzleSeed ??
        (skipBriefing ? sparePuzzleSeed(this.level, reserve) : undefined) : undefined;
      this.debugClearBoard = !storyRun && !playback && !reserve && !this.storyStage?.createRule &&
        this.level.clearBoardGroups !== undefined && storyDebugEnabled();
      if (this.debugClearBoard && groupCount !== undefined && clearBoardGroupCount(this.level.board, groupCount)) {
        this.level = { ...this.level, clearBoardGroups: groupCount };
      }
      this.withoutLives = playback?.replay.withoutLives ?? storyRun?.withoutLives ??
        (!!this.storyStage && (this.story?.withoutLives === true || getPreferences().storyWithoutLives));
      const seed = this.puzzleSeed ?? playback?.replay.seed ?? levelSeed(this.level.random);
      this.state = this.puzzleSeed !== undefined ? puzzleState(this.level, seed) : createFalling(seed, this.level);
      if (!playback && !this.debugClearBoard && config && this.storyStage && isStoryMode(mode)) {
        this.recording = startReplay(mode, levelIndex, replayRevision(config, levelIndex), seed, this.speed, this.withoutLives);
        this.recording.runLives = this.runLives;
      } else if (!playback && (mode === 'falling' || mode === 'zen')) {
        this.recording = startReplay(mode, 0, competitiveReplayRevision(mode)!, seed, this.speed);
      }
      const random = new SeededRNG(this.state.seed);
      this.rule = this.storyStage?.createRule?.(this.state, {
        random, tileTypes: this.level.board.tileTypes, findGroup, findRemoval, ensureGroup,
        itemTile: STORY_ITEM, groupTile: RECRUIT_TILE, withoutLives: this.withoutLives
      });
      this.state.seed = random.getSeed();
      const goal = this.storyStage?.goal;
      this.goal = goal && createStoryGoal(goal, this.level.board.rows, this.level.board.cols, this.state.seed);
      this.failed = false;
    } catch (error) {
      console.error('Unable to load Falling Rows level', error);
      this.failed = true;
      window.CoffeeRecovery?.fail('invalid-falling-level');
      return;
    }
    this.remaining = this.level.refillAfterRemoval || isStaticBoard(this.level)
      ? Infinity : rowInterval(0, this.level) + this.previewHold;
    this.previewRow = [...this.state.nextRow];
    this.preview = [];
    this.previewContainer?.destroy();
    this.droppingRow = false;
    this.isProcessing = this.briefingOpen = this.gameOver = false;
    this.opponentPlaying = false;
    this.opponentCuePosition = undefined;
    this.cleared = 0;
    this.buffUsed = this.abilityUsed = false;
    this.challengeProgress = this.secretProgress = 0;
    this.supportsLives = this.rule ? !!this.storyStage?.ruleLives :
      !this.level.refillAfterRemoval && !isStaticBoard(this.level) && (mode === 'zen' || !!this.storyStage);
    this.supportsLives ||= this.runLives !== undefined;
    this.hasLives = this.supportsLives && !this.withoutLives;
    this.playerMoves = this.extraRowDelay = 0;
    this.deliverySlots = [];
    this.lifeCharge = this.displayedLifeCharge = this.hasLives ? (this.runLives === undefined ? maxLifeCharge : this.runLives * rowsPerLife) : 0;
    this.lifeLost = false;
    this.activeChallenge = isStoryMode(mode)
      ? this.storyStage?.thirdStar : undefined;
    this.advanceChallenge({ type: 'board', grid: this.state.grid });
    this.elapsed = 0;
    this.pendingTile = null;
    this.settlingPreview = null;
    this.removingTiles.clear();
    this.toolArmed = false;
    this.toolCharges = this.stageTool?.charges ?? 0;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.createStoryIcons();
    this.createBoardView();
    this.syncPauseMask = installPauseMask(this, () => [this.boardContainer, this.previewContainer],
      () => !this.briefingOpen && this.sys.isPaused(),
      () => this.gameOver || this.failed, this.reducedMotion);
    this.layout();
    const paths = this.storyStage?.clearBoardPaths;
    const seedForPath = this.puzzleSeed;
    const tierPaths = paths && seedForPath !== undefined ? paths[puzzleTier(seedForPath)] : undefined;
    const reversePath = tierPaths?.[(seedForPath! >>> 2) % tierPaths.length] ?? this.rule?.puzzlePath;
    if (!playback && reversePath) {
      this.installPuzzleHint(reversePath.map(cell => ({
        row: Math.floor(cell / this.level.board.cols), col: cell % this.level.board.cols
      })));
    }
    if (!playback && this.puzzleSeed !== undefined && storyDebugEnabled() && !this.level.clearBoardLayouts) this.installPuzzleHint();
    if (this.debugClearBoard) {
      const { form, refresh } = clearBoardDebugForm(this.level.board, this.level.clearBoardGroups!, groupCount => {
        if (!this.sys.isActive() || this.isProcessing) return;
        this.scene.restart({ levelIndex: this.levelIndex, skipBriefing: true, groupCount });
      });
      this.game.events.on('language-changed', refresh);
      this.events.once('shutdown', () => {
        form.remove();
        this.game.events.off('language-changed', refresh);
      });
    }
    if (playback) this.installReplayControls();
    this.input.on('pointerup', this.click, this);
    this.input.on('pointermove', this.hover, this);
    this.input.keyboard?.on('keydown', this.keyDown, this);
    this.scale.on('resize', this.layout, this);
    this.game.events.on('language-changed', this.layout, this);
    const hideGroups = () => {
      this.showGroup(null);
      showBoardCursor(this.boardContainer, this.cursor, null);
      this.pendingOutline.clear();
      this.puzzleHint?.outline.clear();
    };
    this.events.on('pause', hideGroups);
    this.events.on('resume', this.refreshCursor, this);
    this.events.once('shutdown', () => {
      this.events.off('pause', hideGroups);
      this.events.off('resume', this.refreshCursor, this);
      this.settlingPreview = null;
      this.pendingTile = null;
      this.removingTiles.clear();
      this.nextFixedPuzzle?.cancel();
      this.nextFixedPuzzle = undefined;
      for (const texture of this.storyIcons.values()) this.textures.remove(texture);
      this.storyIcons.clear();
      if (this.columnTargetTexture) this.textures.remove(this.columnTargetTexture);
      this.columnTargetTexture = undefined;
      this.input.off('pointerup', this.click, this);
      this.input.off('pointermove', this.hover, this);
      this.input.keyboard?.off('keydown', this.keyDown, this);
      this.scale.off('resize', this.layout, this);
      this.game.events.off('language-changed', this.layout, this);
    });
    const stage = this.storyStage;
    if (stage && isStoryMode(mode) && !skipBriefing) {
      this.briefingOpen = true;
      this.scene.pause();
      const cleanup = showStoryIntro(
        mode, levelIndex, stage, this.textures,
        puzzleSeed => {
          if (puzzleSeed !== undefined) {
            this.scene.restart({ levelIndex, skipBriefing: true, puzzleSeed, storyRun });
            return;
          }
          this.events.off('shutdown', cleanup);
          this.briefingOpen = false;
          this.scene.resume();
        },
        { withoutLives: this.withoutLives, returnToMap: () => this.game.events.emit('return-to-story-map', mode) }
      );
      this.events.once('shutdown', cleanup);
    }
  }

  update(_time: number, delta: number): void {
    if (this.failed) return;
    this.drawPendingOutline();
    this.drawTileMarkers();
    if (this.gameOver || document.hidden) return;
    if (this.playback) {
      this.updateReplay(delta);
      return;
    }
    delta /= this.timeScale;
    this.elapsed += delta;
    // Start the hold on the frame that first shows the complete preview.
    const floor = this.remaining > this.previewHold ? this.previewHold : 0;
    this.remaining = Math.max(floor, this.remaining - delta);
    if (this.displayedLifeCharge < this.lifeCharge) {
      this.displayedLifeCharge = this.reducedMotion
        ? this.lifeCharge : Math.min(this.lifeCharge, this.displayedLifeCharge + delta / 180);
      renderStoryLives(this.hearts, this.displayedLifeCharge);
    }
    this.updateHUD();
    if (this.remaining === 0 && !this.isProcessing) void this.dropRow();
  }

  private installReplayControls(): void {
    this.saveReplayFrame();
    this.replayControl = replayControls({
      toggle: () => { this.playbackPaused = !this.playbackPaused; this.refreshReplayControls(); },
      first: () => this.restoreReplayFrame(0),
      previous: () => this.restoreReplayFrame(this.playbackIndex - 1),
      next: () => { this.playbackPaused = true; void this.playReplayTurn(); },
      speed: rate => { this.playbackRate = rate; },
      close: () => this.game.events.emit('close-replay')
    });
    this.events.once('shutdown', () => {
      this.replayControl?.remove();
      this.replayControl = undefined;
      this.replayFrames = [];
    });
    this.refreshReplayControls();
  }

  private refreshReplayControls(): void {
    if (this.playback) this.replayControl?.update(this.playbackIndex, this.playback.replay.turns.length,
      this.playbackPaused, this.playbackRate, this.isProcessing, this.playbackMessage);
  }

  private saveReplayFrame(): void {
    const state = structuredClone(this.state);
    const frame = {
      elapsed: this.elapsed, remaining: this.remaining, playbackDrop: this.playbackDrop,
      playerMoves: this.playerMoves, extraRowDelay: this.extraRowDelay, deliverySlots: this.deliverySlots,
      previewRow: [...this.previewRow], cleared: this.cleared, buffUsed: this.buffUsed,
      challengeProgress: this.challengeProgress, secretProgress: this.secretProgress,
      lifeCharge: this.lifeCharge, displayedLifeCharge: this.displayedLifeCharge, lifeLost: this.lifeLost,
      toolCharges: this.toolCharges, toolArmed: this.toolArmed, opponentCuePosition: this.opponentCuePosition
    };
    const restoreGoal = this.goal?.checkpoint();
    const restoreRule = this.rule?.checkpoint();
    this.replayFrames[this.playbackIndex] = () => {
      Object.assign(this, frame);
      this.state = structuredClone(state);
      restoreGoal?.();
      restoreRule?.();
    };
  }

  private restoreReplayFrame(index: number): void {
    if (this.isProcessing || !this.replayFrames[index]) return;
    this.replayFrames[index]();
    this.replayFrames.length = index + 1;
    this.playbackIndex = index;
    this.playbackTime = this.elapsed;
    this.playbackPaused = true;
    this.playbackMessage = '';
    this.playbackStars = undefined;
    this.gameOver = false;
    this.tweens.killTweensOf(this.boardContainer.list);
    this.boardContainer.destroy();
    this.createBoardView();
    this.layout();
    this.refreshReplayControls();
  }

  private updateReplay(delta: number): void {
    const playback = this.playback!;
    if (this.playbackMessage) return;
    if (this.playbackPaused) return;
    this.playbackTime += delta * this.playbackRate / this.timeScale;
    if (this.isProcessing) return;
    const next = playback.replay.turns[this.playbackIndex];
    if (!next || this.playbackTime >= next[0]) void this.playReplayTurn();
    else {
      const nextDrop = playback.replay.turns[this.playbackDrop];
      this.remaining = nextDrop ? Math.max(0, nextDrop[0] - this.playbackTime) : Infinity;
      this.elapsed = this.playbackTime;
      this.updateHUD();
    }
  }

  private async playReplayTurn(): Promise<void> {
    if (this.isProcessing || this.gameOver || !this.playback || this.playbackMessage) return;
    const turn = this.playback.replay.turns[this.playbackIndex];
    if (!turn) {
      this.endReplayPlayback();
      return;
    }
    const [time, row, col, flags] = turn;
    this.elapsed = time;
    if (this.playbackPaused) this.playbackTime = time;
    this.playbackIndex++;
    let action: Promise<void | boolean>;
    let selected = false;
    if (row === -2 && isStaticBoard(this.level) && (this.storyStage?.clearBoardPaths || this.rule?.puzzlePath)) {
      selected = this.shufflePuzzle(col === 0);
      action = Promise.resolve();
    } else if (row === -3 && this.storyStage?.abilities?.[col]) {
      selected = await this.remove({ row: 0, col: 0 }, false, col);
      action = Promise.resolve();
    } else if (row < 0) {
      const turns = this.playback.replay.turns;
      this.playbackDrop = this.playbackIndex;
      while (this.playbackDrop < turns.length && turns[this.playbackDrop][1] !== -1) this.playbackDrop++;
      if (this.level.refillAfterRemoval || isStaticBoard(this.level)) {
        this.endReplayPlayback();
        return;
      }
      action = this.dropRow();
    } else {
      this.remaining = Infinity;
      this.toolArmed = !!(flags & 1);
      selected = this.selectRuleTile({ row, col });
      action = selected ? Promise.resolve() : this.remove({ row, col }, !!(flags & 2));
    }
    if (!selected && !this.isProcessing && !this.gameOver) this.endReplayPlayback();
    this.refreshReplayControls();
    await action;
    if (!this.gameOver) {
      if (this.playbackIndex === this.playback.replay.turns.length) this.endReplayPlayback();
      else this.saveReplayFrame();
    }
    this.refreshReplayControls();
  }

  private replayResultHash() {
    const replay = this.playback?.replay ?? this.recording;
    const ending = replay?.ending === undefined ? [] : [replay.ending, replay.endingStar === true];
    const milestones = this.storyStage?.milestoneStar ? [this.rule?.milestones, replay?.milestoneStar === true] : [];
    return replayFingerprint([this.state, this.storyProgress, this.lifeCharge, this.lifeLost, this.challengeProgress, this.secretProgress, ...ending, ...milestones]);
  }

  private finishRecording(outcome: GameReplay['outcome']) {
    if (!this.recording) return;
    this.recording.outcome = outcome;
    this.recording.end = this.replayResultHash();
    return replayActions(this.recording);
  }

  private endReplayPlayback(outcome?: GameReplay['outcome'], stars = 0): void {
    const replay = this.playback!.replay;
    const valid = outcome === replay.outcome && this.playbackIndex === replay.turns.length && this.replayResultHash() === replay.end;
    this.gameOver = true;
    this.playbackPaused = true;
    this.playbackMessage = t(valid ? 'Replay complete.' : 'Invalid or incompatible replay.');
    this.playbackStars = valid && this.storyStage ? stars : undefined;
    this.updateHUD();
    this.refreshReplayControls();
  }

  private createBoardView(): void {
    this.board = [];
    this.highlights = [];
    this.boardContainer = this.add.container(0, 0);
    const surface = createBoardSurface(this, this.level.board);
    this.danger = this.add.graphics();
    this.boardContainer.add([surface, this.danger]);
    this.createGoalOverlay();
    this.renderBoard();
    this.boardBoundary = this.storyStage?.boardBoundary ? this.add.graphics().setAlpha(0.48) : undefined;
    if (this.boardBoundary) this.boardContainer.add(this.boardBoundary);
    this.drawBoardBoundary();
    this.tileHealthOverlay = this.rule?.tileHealth ? this.add.graphics() : undefined;
    if (this.tileHealthOverlay) this.boardContainer.add(this.tileHealthOverlay);
    this.drawTileHealth();
    this.tileMarkerOverlay = this.rule?.markedTiles ? this.add.graphics() : undefined;
    if (this.tileMarkerOverlay) this.boardContainer.add(this.tileMarkerOverlay);
    this.syncTileMarkers();
    const lockedRow = this.rule?.lockedBoardRow;
    if (this.withoutLives && lockedRow !== undefined) {
      for (let col = 0; col < this.level.board.cols; col++) {
        drawHudLock(this, this.boardContainer, col * 64 + 32, lockedRow * 64 + 32, 1.4);
      }
    }
    this.opponentCueSprites = this.opponentCuePosition ? this.makeOpponentCue(this.opponentCuePosition, 0) : [];
    if (!this.storyStage?.iconImages?.[opponentCueTile]) {
      this.opponentCueSprites.forEach(sprite => sprite.setAlpha(0.7));
    }
    this.createBoardFooter();
    const firstRow = this.rule?.opponentMove
      ? this.state.grid.findIndex((cells, row) => cells.some((_, col) => findRemoval(this.state.grid, { row, col }).length))
      : this.board.findIndex(row => row.some(Boolean));
    const center = (this.level.board.cols - 1) / 2;
    const top = this.board[firstRow]?.filter(tile => tile !== null) ?? [];
    const initial = top.reduce<TileView | null>((best, tile) =>
      !best || Math.abs(tile.col - center) <= Math.abs(best.col - center) ? tile : best, null);
    this.selected = { row: initial?.row ?? 0, col: initial?.col ?? Math.ceil(center) };
    this.cursor = createBoardCursor(this, this.boardContainer);
    this.refreshCursor();
    this.pendingOutline = this.add.graphics();
    this.boardContainer.add(this.pendingOutline);
  }

  private renderBoard(): void {
    this.board.flat().forEach(tile => tile?.sprite.destroy());
    this.board = this.state.grid.map((row, r) => row.map((color, c) => color < 0 ? null : this.makeTile(r, c, color)));
  }

  private drawBoardBoundary(): void {
    const boundary = this.boardBoundary;
    const sides = this.storyStage?.boardBoundary;
    if (!boundary || !sides) return;
    const [allies, enemies] = sides;
    const sideOf = (tile: number | undefined) => tile === undefined ? 0 :
      allies.includes(tile) ? 1 : enemies.includes(tile) ? -1 : 0;
    const { grid } = this.state;
    const sideAt = (row: number, col: number) => sideOf(grid[row]?.[col]);
    const separates = (a: number, b: number) => a * b === -1;
    const { rows, cols } = this.level.board;
    const radius = 8;
    const thickness = 4.5;
    boundary.clear().fillStyle(0xffeac4).lineStyle(thickness, 0xffeac4);
    for (let row = 0; row <= rows; row++) {
      for (let col = 0; col <= cols; col++) {
        const nw = sideAt(row - 1, col - 1);
        const ne = sideAt(row - 1, col);
        const sw = sideAt(row, col - 1);
        const se = sideAt(row, col);
        const left = separates(nw, sw);
        const right = separates(ne, se);
        const up = separates(nw, ne);
        const down = separates(sw, se);
        const x = col * 64;
        const y = row * 64;
        if (right) boundary.lineBetween(x + radius, y, x + 64 - radius, y);
        if (down) boundary.lineBetween(x, y + radius, x, y + 64 - radius);
        if (left !== right && up !== down) {
          const dx = right ? 1 : -1;
          const dy = down ? 1 : -1;
          boundary.beginPath().arc(x + dx * radius, y + dy * radius, radius,
            -dy * Math.PI / 2, dx === 1 ? Math.PI : 0, dx === dy).strokePath();
        } else {
          if (left && right) boundary.lineBetween(x - radius, y, x + radius, y);
          else if (left || right) boundary.fillCircle(x + (right ? radius : -radius), y, thickness / 2);
          if (up && down) boundary.lineBetween(x, y - radius, x, y + radius);
          else if (up || down) boundary.fillCircle(x, y + (down ? radius : -radius), thickness / 2);
        }
      }
    }
  }

  private syncTileMarkers(): void {
    this.markedTiles = (this.rule?.markedTiles ?? []).flatMap(({ row, col }) => {
      const tile = this.board[row][col];
      return tile ? [tile] : [];
    });
  }

  private drawTileMarkers(): void {
    const overlay = this.tileMarkerOverlay;
    if (!overlay) return;
    overlay.clear();
    if (!this.markedTiles.length) return;
    this.boardContainer.bringToTop(overlay);
    const lastMark = this.rule?.markedTiles?.length === 1;
    const markColor = lastMark && this.rule?.rainbowMark
      ? Display.Color.HSVToRGB((this.time.now % 700) / 700, 0.78, 1).color
      : lastMark ? 0xff5454 : 0xffe267;
    overlay.fillStyle(markColor).lineStyle(2, 0x32253a);
    for (const tile of this.markedTiles) {
      if (this.removingTiles.has(tile)) continue;
      const x = tile.sprite.x + 21;
      const y = tile.sprite.y - 21;
      overlay.beginPath();
      overlay.moveTo(x, y - 9);
      overlay.lineTo(x + 3, y - 3);
      overlay.lineTo(x + 9, y);
      overlay.lineTo(x + 3, y + 3);
      overlay.lineTo(x, y + 9);
      overlay.lineTo(x - 3, y + 3);
      overlay.lineTo(x - 9, y);
      overlay.lineTo(x - 3, y - 3);
      overlay.closePath().fillPath().strokePath();
    }
  }

  private makeTile(row: number, col: number, color: number, y = row * 64 + 32): TileView {
    const sprite = this.add.image(col * 64 + 32, y, this.tileTexture(color)).setDisplaySize(64, 64);
    this.boardContainer.add(sprite);
    return { row, col, sprite };
  }

  private tileTexture(color: number): string {
    return this.storyIcons.get(color)?.key ?? `tile-${color}`;
  }

  private setTileTexture(sprite: GameObjects.Image, color: number): void {
    const { displayWidth, displayHeight } = sprite;
    sprite.setTexture(this.tileTexture(color)).setDisplaySize(displayWidth, displayHeight);
  }

  private createStoryIcons(): void {
    const stage = this.storyStage;
    const { width, height } = this.scale.displaySize;
    const smallScreen = Math.min(width, height) <= 600;
    const createImage = (key: string, image: StoryTileImage) => {
      const source = typeof image === 'string' ? image : smallScreen ? image.mobile : image.desktop;
      return createStoryTileTexture(this.textures, key, source);
    };
    for (const [tile, image] of Object.entries(stage?.iconImages ?? {})) {
      this.storyIcons.set(Number(tile), createImage(`stage-icon-${tile}`, image));
    }
    const add = (icon: StoryIcon | undefined, index: number) => {
      if (!icon || this.storyIcons.has(index)) return;
      const texture = this.textures.createCanvas(`stage-icon-${index}`, 64, 64)!;
      drawStoryIcon(texture, icon);
      this.storyIcons.set(index, texture);
    };
    if (stage?.tileImages) {
      stage.tileImages.forEach((image, index) => {
        if (!this.storyIcons.has(index)) this.storyIcons.set(index, createImage(`stage-icon-${index}`, image));
      });
    } else stage?.icons?.forEach(add);
    if (stage?.columnTargetImage) this.columnTargetTexture = createImage('stage-column-target', stage.columnTargetImage);
    for (const [index, icon] of Object.entries(stage?.extraIcons ?? {})) add(icon, Number(index));
    add(stage?.footerIcon, -2);
    add(stage?.tool?.icon, -3);
    if (stage?.goal?.kind === 'uncover') add(stage.goal.icon ?? { color: '#e4cfad', glyph: stage.goal.glyph }, goalPopupTile);
    add(stage?.opponentCue, opponentCueTile);
    add(stage?.deliveryIcon, STORY_ITEM);
    if (stage?.goal?.kind === 'colors') add(stage.goal.reward, -1);
    if (stage?.goal?.kind === 'recruits') add(stage.goal.icon, RECRUIT_TILE);
  }

  private createGoalOverlay(): void {
    const config = this.storyStage?.goal;
    this.goalOverlay = undefined;
    this.columnTargets.clear();
    if (config?.kind !== 'columns' && config?.kind !== 'uncover' && !this.rule?.covered) return;
    this.goalOverlay = this.add.graphics();
    this.boardContainer.add(this.goalOverlay);
    if (config?.kind === 'columns') {
      const texture = this.columnTargetTexture;
      for (const col of config.columns) {
        const x = col * 64 + 32;
        const y = this.columnTargetY;
        const target = texture
          ? this.add.image(x, y, texture.key).setScale(columnTargetImageSize / Math.max(texture.width, texture.height))
          : this.add.text(x, y, config.glyph, { fontSize: '30px' }).setOrigin(0.5);
        this.columnTargets.set(col, target);
        this.boardContainer.add(target);
      }
    }
    this.drawGoalOverlay();
  }

  private drawGoalOverlay(): void {
    const overlay = this.goalOverlay;
    const config = this.storyStage?.goal;
    const goal = this.goal;
    if (!overlay) return;
    overlay.clear();
    if (this.rule?.covered) {
      const { cols } = this.level.board;
      overlay.fillStyle(0xfff6da, 0.30);
      for (const index of this.rule.covered) {
        const row = Math.floor(index / cols);
        const col = index % cols;
        overlay.fillRoundedRect(col * 64 + 2, row * 64 + 2, 60, 60, 10);
      }
    }
    if (!goal) return;
    if (config?.kind === 'columns') {
      for (const [col, hp] of goal.health) {
        this.columnTargets.get(col)?.setVisible(hp > 0);
        if (!hp) continue;
        const x = col * 64 + 10;
        const y = this.columnTargetHealthY;
        if (hp > 1) {
          overlay.fillStyle(0x4b2835).fillRoundedRect(x, y, 44, 5, 2);
          overlay.fillStyle(0x9cdf78).fillRoundedRect(x, y, 44 * hp / config.health, 5, 2);
        }
        strokeHealthBar(overlay, x, y, hp);
      }
    } else if (config?.kind === 'uncover') {
      const { cols } = this.level.board;
      for (const index of goal.covered.keys()) {
        const x = index % cols * 64;
        const y = Math.floor(index / cols) * 64;
        overlay.fillStyle(0xfff6da, 0.66).fillRoundedRect(x + 2, y + 2, 60, 60, 10);
      }
    }
  }

  private drawTileHealth(): void {
    const overlay = this.tileHealthOverlay;
    if (!overlay) return;
    overlay.clear();
    this.boardContainer.bringToTop(overlay);
    for (const { row, col, hp, maxHp } of this.rule?.tileHealth?.(this.state) ?? []) {
      const x = col * 64 + 10;
      const y = row * 64 + 53;
      overlay.fillStyle(0x4b2835).fillRoundedRect(x, y, 44, 5, 2);
      if (hp > 0) overlay.fillStyle(hp === 1 ? 0xff525d : 0x9cdf78).fillRoundedRect(x, y, 44 * hp / maxHp, 5, 2);
      strokeHealthBar(overlay, x, y, hp);
    }
  }

  private createBoardFooter(): void {
    const stage = this.storyStage;
    const y = this.boardHeight + 37;
    this.toolIcon = undefined;
    this.toolCounter = undefined;
    this.abilityButtons = (stage?.abilities ?? []).map(({ tile }, index, abilities) => {
      const x = this.boardWidth / 2 + (index - (abilities.length - 1) / 2) * 72;
      const icon = this.add.image(x, y, this.tileTexture(tile)).setDisplaySize(58, 58);
      const dial = this.add.graphics();
      const label = this.add.text(x, y, '', { fontSize: '22px', color: '#fff', stroke: '#231a1a', strokeThickness: 4 }).setOrigin(0.5);
      if (!this.playback) {
        icon.setInteractive({ useHandCursor: true })
          .on('pointerup', () => { void this.useAbility(index); })
          .on('pointerover', () => {
            const name = abilities[index].label[getPreferences().language];
            this.game.canvas.title = `${name} (${index + 1})`;
          })
          .on('pointerout', () => { this.game.canvas.title = ''; });
        this.events.once('shutdown', () => { this.game.canvas.title = ''; });
      }
      this.boardContainer.add([icon, dial, label]);
      return { icon, dial, label };
    });
    if (stage?.footerIcon) {
      for (let col = 0; col < this.level.board.cols; col++) {
        const icon = this.add.image(col * 64 + 32, y, this.tileTexture(-2)).setDisplaySize(51, 51);
        this.boardContainer.add(icon);
        if (!this.reducedMotion) {
          this.tweens.add({ targets: icon, alpha: 0.76, duration: 460, delay: col * 80, yoyo: true, repeat: -1 });
        }
      }
    }
    if (this.stageTool) {
      const x = this.boardWidth / 2;
      this.toolIcon = this.add.image(x - 26, y, this.tileTexture(-3)).setDisplaySize(64, 64);
      this.toolCounter = this.add.text(x + 13, y, '', {
        fontSize: '25px', color: this.cameras.main.transparent ? '#f5f0e8' : '#16213e'
      }).setOrigin(0, 0.5);
      const button = this.add.zone(x, y, 136, 64).setInteractive({ useHandCursor: true });
      button.on('pointerup', () => this.toggleTool());
      this.boardContainer.add([this.toolIcon, this.toolCounter, button]);
    }
  }

  private useAbility(index: number): Promise<boolean> {
    return this.sys.isActive() && !this.playback
      ? this.remove({ row: 0, col: 0 }, false, index) : Promise.resolve(false);
  }

  private toggleTool(): void {
    if (this.playback || !this.availableToolCharges || this.gameOver || this.isProcessing) return;
    this.toolArmed = !this.toolArmed;
    this.showGroup(null);
    this.updateHUD();
  }

  private get extraHudHeight(): number {
    return this.rule?.hudMarkers?.some(strip => strip.columns !== undefined && strip.columns < strip.count) ? 24 : 0;
  }

  private layout(): void {
    const { width, height } = this.scale.displaySize;
    const { boardWidth, boardHeight } = this;
    const { previewNextRow, allowEarlyDrop } = this.level.incomingRows;
    const available = Math.max(1, height - (this.playback ? 287 : 196) - this.extraHudHeight);
    const columnTargetSpace = this.columnTargets.size ? (this.columnTargetTexture ? 80 : 60) : 0;
    const revealSpace = previewNextRow && this.rule?.afterReveal ? 48 : 0;
    const previewSpace = (previewNextRow ? 84 : 0) + columnTargetSpace + revealSpace;
    const footerSpace = this.stageTool || this.storyStage?.footerIcon || this.storyStage?.abilities ? 72 : 0;
    const contentHeight = boardHeight + 12 + previewSpace + footerSpace;
    const scale = Math.min(1.15, (width - 24) / (boardWidth + 24), available / contentHeight);
    this.boardContainer.setScale(scale).setPosition(
      (width - boardWidth * scale) / 2, 126 + this.extraHudHeight + previewSpace * scale + (available - contentHeight * scale) / 2
    );
    this.dropButton?.destroy();
    this.dropButton = undefined;
    if (allowEarlyDrop && !this.playback) {
      this.dropButton = this.add.text(width / 2, this.boardContainer.y + (boardHeight + 12) * scale + 12,
        t('Drop next row ↓'), {
          fontFamily: 'Nunito, sans-serif', fontSize: '15px', color: '#1a1a2e', backgroundColor: '#e8a87c'
        }).setOrigin(0.5, 0).setPadding(18, 10).setDepth(20).setInteractive({ useHandCursor: true });
      this.dropButton.on('pointerup', () => this.requestDrop());
    }
    this.createHUD();
  }

  private requestDrop(): void {
    if (this.playback || this.gameOver || this.droppingRow || this.remaining <= 0 || isStaticBoard(this.level)) return;
    this.remaining = 0;
    this.updateHUD();
    // A request during removal is fulfilled once the board has settled.
    if (!this.isProcessing) void this.dropRow();
  }

  private createHUD(): void {
    this.hudContainer?.destroy();
    const mode: unknown = this.registry.get('gameMode');
    const title = this.storyStage && this.story && isStoryMode(mode)
      ? `${storyTitle(mode, getPreferences().language)} · ${t('Level')} ${this.storyStage.numberLabel}/${[...this.story.stages].reverse().find(stage => stage.opensWith === undefined)?.numberLabel}`
      : t(mode === 'zen' ? 'Zen Mode' : 'FALLING ROWS');
    const hud = createHud(this, title, this.gameOver && !this.playback ? () => this.restartRound() : undefined, !this.playback, this.extraHudHeight);
    this.hudContainer = hud.container;
    this.scoreText = hud.score;
    this.timerText = hud.progress;
    this.statusText = hud.status;
    this.colorCounters = [];
    this.groupMarkers = [];
    const config = this.storyStage?.goal;
    if (config?.kind === 'colors') {
      const spacing = 70;
      const strip = this.add.container(12, 45);
      strip.setScale(Math.min(1, (hud.width - (this.gameOver ? 124 : 74)) / (spacing * config.quotas.length)));
      hud.container.add(strip);
      this.colorCounters = config.quotas.map((_, i) => {
        const x = i * spacing;
        const tile = this.add.image(x + 12, 0, this.tileTexture(i)).setDisplaySize(25, 25);
        const reward = this.add.image(x + 38, 0, this.tileTexture(-1)).setDisplaySize(25, 25);
        const text = this.add.text(x + 25, -7, '', { fontSize: '12px', color: '#f5f0e8' });
        strip.add([tile, reward, text]);
        return { text, reward };
      });
    }
    if (config?.kind === 'groups') {
      const spacing = Math.min(24, (hud.width - (this.gameOver ? 124 : 74)) / config.count);
      const size = spacing * 0.875;
      this.groupMarkers = Array.from({ length: config.count }, (_, index) => {
        const x = 12 + (index + 0.5) * spacing;
        const empty = this.add.circle(x, 45, size * 0.42).setStrokeStyle(1.5, 0xe4cfad, 0.8);
        const tile = this.add.image(x, 45, this.tileTexture(0)).setDisplaySize(size, size);
        hud.container.add([empty, tile]);
        return { empty, tile };
      });
      this.updateGroupMarkers();
    }
    this.runLifeDisplay = undefined;
    this.lifeCounter = undefined;
    this.hearts = this.runLives === undefined && this.supportsLives
      ? createStoryLives(this, hud.container, hud.width) : [];
    if (this.runLives !== undefined && this.hasLives) {
      const heart = this.add.image(0, 0, heartTexture(this, true)).setDisplaySize(22, 22);
      this.lifeCounter = this.add.text(14, 0, '', {
        fontSize: '20px', fontStyle: 'bold', color: '#ff646f', stroke: '#472232', strokeThickness: 3
      }).setOrigin(0, 0.5);
      this.runLifeDisplay = this.add.container(hud.width - 65, 67, [heart, this.lifeCounter]);
      hud.container.add(this.runLifeDisplay);
    }
    renderStoryLives(this.hearts, this.hasLives ? this.displayedLifeCharge : maxLifeCharge);
    if (this.withoutLives) {
      for (const heart of this.hearts) drawHudLock(this, hud.container, heart.x + heart.displayWidth / 2, heart.y + heart.displayHeight / 2);
    }
    this.markerStrip = this.add.container(12, 60);
    this.markerSignature = '';
    hud.container.add(this.markerStrip);
    if (this.level.incomingRows.previewNextRow) this.createPreview();
    this.updateHUD();
  }

  private createPreview(): void {
    const { cols } = this.level.board;
    this.previewContainer?.destroy();
    const board = this.boardContainer;
    this.previewContainer = this.add.container(board.x, board.y - 84 * board.scaleY)
      .setScale(board.scaleX).setDepth(10);
    const slots = this.add.graphics();
    slots.fillStyle(0x16213e, 0.9).fillRoundedRect(0, 0, this.boardWidth, 64, 8);
    slots.lineStyle(1, 0xe4cfad, 0.35).strokeRoundedRect(0, 0, this.boardWidth, 64, 8);
    for (let col = 1; col < cols; col++) slots.lineBetween(col * 64, 0, col * 64, 64);
    this.previewContainer.add(slots);
    this.preview = this.previewRow.map((color, col) => {
      const sprite = this.add.image(col * 64 + 32, 32, this.tileTexture(color)).setDisplaySize(64, 64);
      this.previewContainer.add(sprite);
      return sprite;
    });
    this.syncPauseMask?.();
  }

  private updateHudMarkers(): boolean {
    const stage = this.storyStage;
    const strips: HudMarkers[] = [...(this.rule?.hudMarkers ?? [])];
    if (stage?.goal?.kind === 'uncover' && this.goal) {
      strips.push({ count: stage.target, tile: goalPopupTile, states: this.goal.foundTargets.map(found => found ? 'done' : 'shown') });
    }
    if (this.level.delivery && 'firstClear' in this.level.delivery && stage) {
      strips.push({ count: stage.target, tile: STORY_ITEM, square: true,
        states: Array.from({ length: stage.target }, (_, index) => this.deliverySlots[index] === 'done' ? 'done' :
          this.deliverySlots[index] ? 'shown' : 'hidden') });
    }
    if (stage?.tool?.disabledWithoutLives) {
      strips.push({ count: stage.tool.charges, tile: -3, right: true, locked: this.withoutLives,
        spent: this.withoutLives ? 0 : stage.tool.charges - this.toolCharges });
    }
    const signature = JSON.stringify(strips);
    if (this.markerStrip && signature !== this.markerSignature) {
      this.markerSignature = signature;
      this.markerStrip.removeAll(true);
      const width = Math.min(this.scale.displaySize.width - 24, 620);
      drawHudMarkers(this, this.markerStrip, strips, width - 24, tile => this.tileTexture(tile), this.reducedMotion);
    }
    return strips.length > 0;
  }

  private updateHUD(): void {
    const { cols } = this.level.board;
    const interval = rowInterval(this.state.rowsAdded, this.level) + this.extraRowDelay;
    const progress = this.remaining === Infinity ? 0 : this.droppingRow ? 1 :
      Math.max(0, Math.min(1, 1 - (this.remaining - this.previewHold) / interval));
    // Each tile materializes during its own slice of the countdown, left to right.
    this.preview.forEach((sprite, col) => sprite.setAlpha(Math.max(0, Math.min(1, progress * cols - col))));
    this.dropButton?.setAlpha(this.gameOver || this.droppingRow || this.remaining <= 0 ? 0.45 : 1);
    const stage = this.storyStage;
    const language = getPreferences().language;
    if (stage?.tool) {
      this.toolIcon?.setAlpha(this.availableToolCharges ? 1 : 0.35);
      if (this.toolArmed) this.toolIcon?.setTint(0xffd676);
      else this.toolIcon?.clearTint();
      this.toolCounter?.setText(`×${this.availableToolCharges}`);
    }
    this.lifeCounter?.setText(String(this.lifeCharge / rowsPerLife));
    const charge = this.rule?.abilityCharge ?? 1;
    for (const { icon, dial, label } of this.abilityButtons) {
      icon.setAlpha(charge === 1 && !this.gameOver ? 1 : 0.62);
      const count = charge === 1 ? '' : String(this.rule?.abilityCooldown ?? '');
      if (label.text === count) continue;
      label.setText(count);
      dial.clear();
      if (charge < 1) {
        dial.fillStyle(0x201b26, 0.45).fillCircle(icon.x, icon.y, 23);
        dial.lineStyle(4, 0xc5a978, 0.5).strokeCircle(icon.x, icon.y, 22);
        dial.lineStyle(4, 0xffdc82).beginPath();
        dial.arc(icon.x, icon.y, 22, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * charge);
        dial.strokePath();
      }
    }
    const buffProgress = this.requiresBuff ? ` · ${t('Buffs used')}: ${Number(this.buffUsed)} / 1` : '';
    const displayedProgress = stage && (!this.requiresBuff || this.buffUsed)
      ? Math.min(this.storyProgress, stage.target) : this.storyProgress;
    const label = stage?.progressLabel?.[getPreferences().language] ?? t(this.level.delivery ? 'Items delivered' : 'Tiles cleared');
    const config = stage?.goal;
    if (config?.kind === 'colors' && this.goal) {
      const { colors } = this.goal;
      this.colorCounters.forEach(({ text, reward }, index) => {
        const quota = config.quotas[index];
        text.setText(colors[index] === quota ? '' : `${colors[index]}/${quota}`);
        reward.setVisible(colors[index] === quota);
      });
    }
    const clearBoard = isStaticBoard(this.level);
    const score = stage && clearBoard && !stage.progressLabel ? `${t('Tiles left')}: ${stage.target - this.cleared}` : stage
      ? stage.remainingProgress ? `${label}: ${this.storyProgress}` : `${label}: ${displayedProgress} / ${stage.target}${buffProgress}`
      : `${t('Score')}: ${this.state.score} · ${t('Rows')}: ${this.state.rowsAdded}`;
    this.scoreText.setText(this.colorCounters.length || this.groupMarkers.length ? '' : score);
    const refill = this.level.refillAfterRemoval;
    const itemRemaining = this.refillItemRemaining;
    const timer = refill
      ? itemRemaining === Infinity ? '' : itemRemaining <= 0 ? t('Item ready for the next refill') :
        `${t('Next item')}: ${(itemRemaining * this.timeScale / 1000).toFixed(1)}s`
      : this.remaining === Infinity ? '' : `${t('Next row')}: ${(this.remaining * this.timeScale / 1000).toFixed(1)}s`;
    const secondary = stage?.secondaryProgressLabel;
    const hasMarkers = this.updateHudMarkers();
    this.runLifeDisplay?.setY(hasMarkers ? 88 + this.extraHudHeight : 67);
    const progressText = secondary ? `${secondary[language]}: ${this.rule?.secondaryProgress ?? 0}` :
      stage && this.gameOver ? '' : timer;
    if (hasMarkers) {
      this.scoreText.setText(stage?.remainingProgress ? [score, progressText].filter(Boolean).join(' · ') : '');
    }
    const tracksRows = this.level.incomingRows.previewNextRow;
    const counters = [`${t('Player moves')}: ${this.playerMoves}`];
    if (stage && tracksRows) counters.unshift(`${t('Rows fallen')}: ${this.state.rowsAdded}`);
    if ((!hasMarkers || !secondary) && progressText) counters.push(progressText);
    this.timerText.setY(hasMarkers ? 73 + this.extraHudHeight : 62).setText(counters.join(' · '));
    this.statusText.setY(hasMarkers ? 90 + this.extraHudHeight : 84);
    const available = Math.min(this.scale.displaySize.width - 24, 620) - (this.supportsLives ? 106 : 24);
    this.timerText.setScale(Math.min(1, available / Math.max(1, this.timerText.width)));
    const [top, second] = this.state.grid;
    const topOccupied = !refill && !clearBoard && top.some(color => color >= 0);
    const secondOccupied = !refill && !clearBoard && second.some(color => color >= 0);
    const danger = topOccupied || secondOccupied;
    this.danger.clear();
    if (danger) {
      this.danger.fillStyle(0xe74c3c, 0.12 + Math.sin(this.elapsed / 300) * 0.04).fillRect(0, 0, this.boardWidth, 128);
      this.danger.fillStyle(0xff826e);
      if (topOccupied) this.drawDangerArrows(32);
      if (secondOccupied) this.drawDangerArrows(96);
    }
    this.timerText.setColor(danger || this.remaining < 2000 ? '#ffb49f' : '#f5f0e8');
    const buffs = this.level.buffs?.types;
    const hint = this.level.delivery ? 'Clear tiles beneath items to deliver them' :
      buffs?.includes('bomb') ? 'Lightning clears lines · Bombs clear nearby tiles' :
      buffs?.includes('vertical') ? 'Tap lightning to clear its row or column' :
      buffs ? 'Tap the lightning tile to clear its row' : refill ? 'Tap groups of 2+' : 'Tap groups of 2+ · Empty columns move to center';
    if (this.playbackStars !== undefined) this.statusText.setFontSize(15).setColor('#ffc766').setY(hasMarkers ? 88 + this.extraHudHeight : 81);
    this.statusText.setText(this.playbackStars !== undefined ? `★ ${t('Stars')}: ${this.playbackStars}` : this.storyGoalReached ? '' :
      this.time.now < this.shuffleNoticeUntil ? t('No solvable shuffle found') :
      this.gameOver ? stage?.defeatText?.[language] ?? t(clearBoard ? 'No groups left' : 'Board full · Restart to try again') :
      this.opponentPlaying && stage?.opponentText ? stage.opponentText[language] :
      this.isProcessing ? t('Settling…') :
      stage?.tool && this.toolArmed ? stage.tool.label[language] :
      this.rule?.extraTaps ? `${t('Taps left')}: ${this.rule.extraTaps}` :
      this.rule?.selection ? t('Choose which way to send the rider') :
      danger ? t('Nearly full! Clear space for the next row') : t(this.rule ? 'Tap groups of 2+' : hint));
  }

  private drawDangerArrows(y: number): void {
    const width = this.boardWidth;
    this.danger.fillTriangle(-18, y - 7, -18, y + 7, -5, y);
    this.danger.fillTriangle(width + 18, y - 7, width + 18, y + 7, width + 5, y);
  }

  private position(x: number, y: number): Position | null {
    const { rows, cols } = this.level.board;
    const col = Math.floor((x - this.boardContainer.x) / this.boardContainer.scaleX / 64);
    const row = Math.floor((y - this.boardContainer.y) / this.boardContainer.scaleY / 64);
    return row >= 0 && row < rows && col >= 0 && col < cols ? { row, col } : null;
  }

  private click(pointer: Input.Pointer): void {
    if (this.playback) return;
    const x = pointer.x * this.scale.zoom;
    const y = pointer.y * this.scale.zoom;
    const pos = this.position(x, y);
    showBoardCursor(this.boardContainer, this.cursor, null);
    if (!pos) return;
    this.requestRemoval(pos,
      (x - this.boardContainer.x) / this.boardContainer.scaleX,
      (y - this.boardContainer.y) / this.boardContainer.scaleY
    );
  }

  private requestRemoval(pos: Position, x = pos.col * 64 + 32, y = pos.row * 64 + 32): void {
    if (this.gameOver) return;
    if (this.isProcessing) {
      if (this.rule?.opponentMove) return;
      // Follow the visible tile through gravity and column centering, not its old cell.
      const board = this.level.refillAfterRemoval || this.level.recruitOnClear
        ? this.settlingPreview?.board ?? this.board : this.board;
      this.pendingTile = board.flat().find(tile => tile && tile.sprite.active
        && !this.removingTiles.has(tile)
        && Math.abs(tile.sprite.x - x) <= 32 && Math.abs(tile.sprite.y - y) <= 32) ?? null;
      this.drawPendingOutline();
      return;
    }
    void this.remove(pos);
  }

  private drawPendingOutline(): void {
    this.pendingOutline.clear();
    if (!this.pendingTile || this.gameOver) return;
    const board = this.settlingPreview?.board ?? this.board;
    const grid = this.settlingPreview?.grid ?? this.state.grid;
    let position: Position | null = null;
    board.forEach((row, r) => row.forEach((tile, col) => {
      if (tile === this.pendingTile) position = { row: r, col };
    }));
    if (!position) return;
    const removal = this.rule?.planClear?.({ ...this.state, grid }, position, true).removed ?? findRemoval(grid, position);
    if (!removal.length) return;
    this.pendingOutline.lineStyle(2, 0xe4cfad, 0.55);
    removal.forEach(({ row, col }) => {
      const sprite = board[row][col]?.sprite;
      if (sprite?.active) this.pendingOutline.strokeRoundedRect(sprite.x - 27, sprite.y - 27, 54, 54, 9);
    });
    // Newly dropped tiles may have been added above this overlay.
    this.boardContainer.bringToTop(this.pendingOutline);
    if (this.cursor.visible) this.boardContainer.bringToTop(this.cursor);
  }

  private processPending(): void {
    if (this.playback || this.isProcessing || this.gameOver) return;
    // An expired timer always releases its row before another removal.
    if (this.remaining <= 0) {
      void this.dropRow();
      return;
    }
    this.refreshCursor();
    const tile = this.pendingTile;
    this.pendingTile = null;
    this.drawPendingOutline();
    if (tile && this.board[tile.row]?.[tile.col] === tile && tile.sprite.active) {
      void this.remove({ row: tile.row, col: tile.col });
    }
  }

  private hover(pointer: Input.Pointer): void {
    if (this.playback) return;
    const pos = this.position(pointer.x * this.scale.zoom, pointer.y * this.scale.zoom);
    if (!pos && this.cursor.visible) return;
    if (pos) this.registry.set('keyboardInput', false);
    showBoardCursor(this.boardContainer, this.cursor, null);
    this.showGroup(pos);
  }

  private showGroup(pos: Position | null): void {
    this.highlights.forEach(sprite => sprite.destroy());
    this.highlights = [];
    if (this.isProcessing || this.gameOver) return;
    const selected = this.rule?.selection;
    const removal = !pos ? (selected ? [selected] : []) :
      this.toolArmed ? this.rule?.canTarget?.(this.state, pos) ? [pos] : [] :
      this.rule?.planClear?.(this.state, pos, true).removed ?? findRemoval(this.state.grid, pos);
    this.highlights = removal.map(p => {
      const sprite = this.add.image(p.col * 64 + 32, p.row * 64 + 32, 'selection-highlight').setAlpha(0.75);
      this.boardContainer.add(sprite);
      return sprite;
    });
  }

  private installPuzzleHint(reversePath?: Position[]): void {
    const button = puzzleHintButton();
    const outline = this.add.graphics();
    this.boardContainer.add(outline);
    const path = reversePath ?? puzzleSolution(this.state, this.level, puzzleTier(this.puzzleSeed!)) ?? [];
    this.puzzleHint = { button, outline, path, pressed: false };
    if (reversePath) {
      const controls = button.parentElement!;
      controls.classList.replace('story-debug-hint', 'story-puzzle-controls');
      const setIcon = (control: HTMLButtonElement, path: string) => {
        control.innerHTML = `<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20"
          fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"
          stroke-linejoin="round"><path d="${path}"/></svg>`;
      };
      const addButton = (path: string, action: () => void) => {
        const control = document.createElement('button');
        control.type = 'button';
        setIcon(control, path);
        control.addEventListener('click', action);
        control.addEventListener('keydown', event => { if (keyActivates(event)) event.stopPropagation(); });
        controls.insertBefore(control, button);
        return control;
      };
      setIcon(button, 'M9 18h6m-5 4h4m-5-7c0-1-3-2.5-3-6a6 6 0 0 1 12 0c0 3.5-3 5-3 6');
      this.puzzleButtons = {
        undo: addButton('M10 7 5 12l5 5m-5-5h10a4 4 0 0 1 4 4v2', () => {
          if (!this.sys.isActive() || this.isProcessing || (this.gameOver && !this.puzzleLost)) return;
          this.puzzleUndo.pop()?.();
        }),
        shuffle: addButton('M3 6h2c5 0 7 12 12 12h4m-3-3 3 3-3 3M3 18h2c1.5 0 3-1.5 4-3m4-6c1-1.5 2.5-3 4-3h4m-3-3 3 3-3 3', () => {
          if (!this.sys.isActive() || this.isProcessing || (this.gameOver && !this.puzzleLost)) return;
          this.shufflePuzzle(false);
        })
      };
    }
    const refreshLabel = () => {
      button.setAttribute('aria-label', t('Show next move'));
      button.title = t('Show next move');
      if (this.puzzleButtons) {
        const { undo, shuffle } = this.puzzleButtons;
        undo.setAttribute('aria-label', undo.title = t('Undo move'));
        shuffle.setAttribute('aria-label', shuffle.title = t('Shuffle tiles'));
      }
    };
    refreshLabel();
    button.addEventListener('click', () => {
      const hint = this.puzzleHint;
      if (!this.sys.isActive() || !hint || this.isProcessing) return;
      hint.pressed = reversePath ? true : !hint.pressed;
      if (reversePath) {
        this.tweens.killTweensOf(outline);
        outline.alpha = 0;
        this.tweens.add({ targets: outline, alpha: 1, yoyo: true, duration: 320, ease: 'Sine.easeInOut',
          onComplete: () => { hint.pressed = false; outline.alpha = 1; this.refreshPuzzleHint(); } });
      }
      this.refreshPuzzleHint();
    });
    this.refreshPuzzleHint();
    this.game.events.on('language-changed', refreshLabel);
    this.events.once('shutdown', () => {
      button.parentElement?.remove();
      this.game.events.off('language-changed', refreshLabel);
      this.puzzleHint = undefined;
      this.puzzleButtons = undefined;
    });
  }

  private savePuzzleUndo(): void {
    const hint = this.puzzleHint;
    if (!this.puzzleButtons || !hint) return;
    const state = this.state;
    const path = [...hint.path];
    const { cleared, challengeProgress, secretProgress, playerMoves } = this;
    const turnCount = this.recording?.turns.length ?? 0;
    const restoreRule = this.rule?.checkpoint();
    this.puzzleUndo.push(() => {
      Object.assign(this, { state, cleared, challengeProgress, secretProgress, playerMoves });
      if (this.recording) this.recording.turns.length = turnCount;
      restoreRule?.();
      hint.path = [...path];
      this.rebuildPuzzleBoard();
    });
  }

  private rebuildPuzzleBoard(): void {
    this.puzzleLost = this.gameOver = false;
    this.shuffleNoticeUntil = 0;
    if (this.puzzleHint) {
      const { outline } = this.puzzleHint;
      this.tweens.killTweensOf(outline);
      this.boardContainer.remove(outline);
      outline.setAlpha(1).clear();
      this.puzzleHint.pressed = false;
    }
    this.boardContainer.destroy();
    this.createBoardView();
    if (this.puzzleHint) this.boardContainer.add(this.puzzleHint.outline);
    this.layout();
    this.refreshCursor();
  }

  private shufflePuzzle(legacy: boolean): boolean {
    if (legacy) {
      const random = new SeededRNG(this.state.seed);
      const tiles = this.state.grid.flat().filter(tile => tile >= 0);
      shuffleArray(tiles, random);
      let index = 0;
      const grid = this.state.grid.map(row => row.map(tile => tile < 0 ? tile : tiles[index++]));
      this.state = { ...this.state, grid, seed: random.getSeed() };
    } else {
      const result = reshufflePuzzle(this.state, this.level, this.rule?.puzzleFinalColor);
      if (!result) {
        this.shuffleNoticeUntil = this.time.now + 2500;
        this.updateHUD();
        return false;
      }
      this.savePuzzleUndo();
      this.recording?.turns.push([Math.round(this.elapsed), -2, 1, 0]);
      this.state = result.state;
      if (this.puzzleHint) this.puzzleHint.path = result.path;
    }
    this.rebuildPuzzleBoard();
    if (!this.finishRuleTurn()) this.updateHUD();
    return true;
  }

  private refreshPuzzleHint(): void {
    const hint = this.puzzleHint;
    if (!hint) return;
    const next = hint.path[0];
    hint.button.disabled = !next || this.gameOver || this.isProcessing;
    if (this.puzzleButtons) {
      const locked = this.isProcessing || (this.gameOver && !this.puzzleLost);
      this.puzzleButtons.undo.disabled = locked || !this.puzzleUndo.length;
      this.puzzleButtons.shuffle.disabled = locked || this.state.grid.flat().filter(tile => tile >= 0).length < 2;
    }
    hint.button.setAttribute('aria-pressed', String(hint.pressed));
    hint.outline.clear();
    if (!next || !hint.pressed || this.isProcessing || this.gameOver) return;
    hint.outline.lineStyle(3, 0x73caff).fillStyle(0x73caff, 0.24);
    for (const { row, col } of findGroup(this.state.grid, next)) {
      if (this.puzzleButtons) hint.outline.fillRoundedRect(col * 64 + 4, row * 64 + 4, 56, 56, 8);
      hint.outline.strokeRoundedRect(col * 64 + 4, row * 64 + 4, 56, 56, 8);
    }
    this.boardContainer.bringToTop(hint.outline);
  }

  private refreshCursor(): void {
    const visible = this.registry.get('keyboardInput') && !this.gameOver;
    if (visible) this.showGroup(this.selected);
    showBoardCursor(this.boardContainer, this.cursor, visible ? this.selected : null);
    this.refreshPuzzleHint();
  }

  private keyDown(event: KeyboardEvent): void {
    if (this.playback) return;
    // Phaser can replay a queued DOM event before the next frame.
    if (this.handledKeyboardEvents.has(event)) return;
    this.handledKeyboardEvents.add(event);
    if (event.key === 'Escape') {
      event.preventDefault();
      if (!event.repeat) openGameMenu();
      return;
    }
    if (this.gameOver) return;
    const ability = /^Digit([1-4])$/.exec(event.code);
    if (ability && this.storyStage?.abilities?.[Number(ability[1]) - 1] && !event.altKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      if (!event.repeat) void this.useAbility(Number(ability[1]) - 1);
      return;
    }
    if (this.availableToolCharges && event.code === 'KeyR' && !event.altKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      if (!event.repeat) this.toggleTool();
      this.refreshCursor();
      return;
    }
    const delta = keyDirection(event);
    const activates = keyActivates(event);
    const dropsRow = this.dropButton && event.code === 'KeyE' && !event.altKey && !event.ctrlKey && !event.metaKey;
    if (!delta && !activates && !dropsRow) return;
    event.preventDefault();
    if (dropsRow) this.registry.set('keyboardInput', true);
    if (delta) this.selected = moveBoardCursor(this.selected, delta, this.level.board);
    this.refreshCursor();
    if (activates && !event.repeat) this.requestRemoval(this.selected);
    if (dropsRow && !event.repeat) this.requestDrop();
  }

  private animate(targets: GameObjects.Image[], values: object, duration: number): Promise<void> {
    if (!targets.length) return Promise.resolve();
    return new Promise(resolve => this.tweens.add({ targets, ...values, duration: this.reducedMotion ? 1 : duration * this.animationScale, ease: 'Cubic.easeOut', onComplete: () => resolve() }));
  }

  private async flipTile(view: TileView, color: number, onFlip?: () => void): Promise<void> {
    const flip = () => {
      if (this.pendingTile === view) this.pendingTile = null;
      this.setTileTexture(view.sprite, color);
      onFlip?.();
    };
    if (this.reducedMotion) flip();
    else await this.animate([view.sprite], { displayWidth: 0, yoyo: true, onYoyo: flip }, 100);
  }

  private spinAway(targets: GameObjects.Image[], duration: number): Promise<void> {
    if (this.reducedMotion) return this.animate(targets, { alpha: 0 }, 1);
    return new Promise(resolve => {
      this.tweens.addCounter({
        from: 0, to: 1, duration: duration * this.animationScale, ease: 'Linear',
        onUpdate: tween => {
          const progress = tween.getValue() ?? 0;
          // Project a rotating tile onto its horizontal width: front, edge, back, edge.
          const width = 64 * Math.cos(progress * Math.PI * 2.5);
          targets.forEach(sprite => sprite.setDisplaySize(width, 64).setAlpha(1 - progress * progress));
        },
        onComplete: () => resolve()
      });
    });
  }

  private wait(duration: number): Promise<void> {
    return new Promise(resolve => this.time.delayedCall(duration, resolve));
  }

  private advanceChallenge(event: StoryChallengeEvent): void {
    this.challengeProgress = this.activeChallenge?.advance?.(this.challengeProgress, event) ?? this.challengeProgress;
    this.secretProgress = this.storyStage?.fourthStar?.advance?.(this.secretProgress, event) ?? this.secretProgress;
  }

  private async playTool(pos: Position): Promise<void> {
    if (this.toolIcon) await this.playArrow(this.toolIcon.x, this.toolIcon.y, pos);
  }

  private async playArrow(x: number, y: number, pos: Position): Promise<void> {
    if (this.reducedMotion) return;
    const targetX = pos.col * 64 + 32;
    const targetY = pos.row * 64 + 32;
    const arrow = this.add.text(x, y, '➜', { color: '#ffdf9d', fontSize: '37px' })
      .setOrigin(0.5).setRotation(Math.atan2(targetY - y, targetX - x));
    this.boardContainer.add(arrow);
    await new Promise<void>(resolve => this.tweens.add({
      targets: arrow, x: targetX, y: targetY, duration: 220 * this.animationScale, onComplete: () => resolve()
    }));
    arrow.destroy();
  }

  private makeOpponentCue({ row, col }: Position, offset: number): GameObjects.Image[] {
    const x = col * 64 + 32;
    const y = row * 64 + 32;
    const texture = this.tileTexture(opponentCueTile);
    if (this.storyStage?.iconImages?.[opponentCueTile]) {
      const crown = this.add.image(x, y - 27 - offset, texture).setDisplaySize(52, 52);
      this.boardContainer.add(crown);
      return [crown];
    }
    const upper = this.add.image(x, y - offset, texture);
    const lower = this.add.image(x, y + offset, texture).setFlipY(true);
    this.boardContainer.add([upper, lower]);
    return [upper, lower];
  }

  private async playOpponentCue(pos: Position): Promise<void> {
    if (!this.storyIcons.has(opponentCueTile)) return;
    this.opponentCuePosition = pos;
    const offset = this.reducedMotion ? 0 : 34;
    this.opponentCueSprites = this.makeOpponentCue(pos, offset);
    if (offset) await this.animate(this.opponentCueSprites, { y: this.opponentCueSprites[0].y + offset }, 260);
    if (!this.storyStage?.iconImages?.[opponentCueTile]) {
      this.opponentCueSprites.forEach(sprite => sprite.setAlpha(0.7));
    }
  }

  private async applyRuleEffects(effects: RuleEffects | void): Promise<void> {
    if (!effects) return;
    for (const { row, col } of effects.redraw ?? []) {
      const sprite = this.board[row][col]?.sprite;
      if (sprite) this.setTileTexture(sprite, this.state.grid[row][col]);
    }
    const moves = (effects.moves ?? []).map(({ from, to }) => ({
      tile: this.board[from.row][from.col]!, color: this.state.grid[from.row][from.col], to
    }));
    const removeTile = ({ row, col }: Position) => {
      const tile = this.board[row][col]!;
      this.board[row][col] = null;
      this.state.grid[row][col] = -1;
      return tile.sprite;
    };
    const exits = (effects.exits ?? []).map(removeTile);
    const escapes = (effects.escapes ?? []).map(removeTile);
    for (const { tile } of moves) {
      this.board[tile.row][tile.col] = null;
      this.state.grid[tile.row][tile.col] = -1;
    }
    for (const { tile, color, to } of moves) {
      Object.assign(tile, to);
      this.board[to.row][to.col] = tile;
      this.state.grid[to.row][to.col] = color;
    }
    for (const { row, col, replacement } of effects.escapes ?? []) {
      this.board[row][col] = this.makeTile(row, col, replacement);
      this.state.grid[row][col] = replacement;
    }
    await Promise.all([
      ...(effects.flips ?? []).map(({ row, col }) => this.flipTile(this.board[row][col]!, this.state.grid[row][col])),
      ...moves.map(({ tile, to }) => this.animate([tile.sprite], { x: to.col * 64 + 32, y: to.row * 64 + 32 }, 180)),
      this.animate(exits, { y: this.boardHeight + 40, alpha: 0 }, 300),
      this.animate(escapes, { y: -40, alpha: 0 }, 300)
    ]);
    [...exits, ...escapes].forEach(sprite => sprite.destroy());
  }

  private finishRuleTurn(effects?: RuleEffects | void): boolean {
    if (this.rule?.imperfect !== undefined) this.challengeProgress = Number(this.rule.imperfect);
    const livesLost = (effects?.escapes?.length ?? 0) + (this.runLives === undefined ? 0 : effects?.damage ?? 0);
    const cost = livesLost * rowsPerLife;
    const outOfLives = livesLost > 0 && this.lifeCharge < cost;
    if (livesLost) this.chargeLives(cost);
    if (!outOfLives && !this.rule?.failed) {
      if (this.finishStoryStage()) return true;
      if (!isStaticBoard(this.level) || this.state.grid.some((cells, row) =>
        cells.some((tile, col) => tile >= 0 && (tile === cells[col + 1] || tile === this.state.grid[row + 1]?.[col])))) return false;
      if (!this.finishStoryStage(this.rule?.completeOnStalemate === true)) {
        if (this.playback?.replay.turns[this.playbackIndex]?.[1] === -2) return false;
        this.puzzleLost = !this.playingWholeStory && !!this.puzzleButtons;
        this.loseRound(t('No groups left'));
      }
      return true;
    }
    for (const { row, col, tile } of this.rule?.failureReveals ?? []) {
      const hidden = this.makeTile(row, col, tile);
      if (this.state.grid[row][col] === tile) hidden.sprite.setDisplaySize(64 * 0.55, 64 * 0.55).setPosition(col * 64 + 46, row * 64 + 46);
    }
    this.loseRound();
    return true;
  }

  private async remove(pos: Position, incomingItem = this.refillItemRemaining <= 0, ability?: number): Promise<boolean> {
    if (ability === undefined && this.selectRuleTile(pos)) return true;
    const result = await this.clearTurn(pos, incomingItem, false, ability);
    if (!result) return false;
    const rule = this.rule;
    if (rule?.opponentMove && !rule.extraTaps && !result.keepTurn) {
      while (!this.gameOver) {
        this.opponentCueSprites.forEach(sprite => sprite.destroy());
        this.opponentCueSprites = [];
        this.opponentCuePosition = undefined;
        const effects = rule.beforeOpponentTurn?.(this.state);
        if (effects) {
          this.isProcessing = true;
          await this.applyRuleEffects(effects);
          this.isProcessing = false;
          if (this.finishRuleTurn(effects)) break;
        }
        const next = rule.opponentMove(this.state);
        if (next) await this.clearTurn(next, false, true);
        else if (rule.recolorTurn) await this.recolorTurn(true);
        if (this.gameOver || rule.canPlay?.(this.state, this.availableToolCharges) !== false) break;
        if (rule.recolorTurn) await this.recolorTurn(false);
        else if (!next) {
          this.loseRound(this.storyStage?.stalemateText?.[getPreferences().language]);
          return true;
        }
      }
    }
    this.processPending();
    return true;
  }

  private selectRuleTile(pos: Position): boolean {
    if (this.isProcessing || this.gameOver || this.remaining <= 0 || !this.rule?.select?.(this.state, pos)) return false;
    this.recording?.turns.push([Math.round(this.elapsed), pos.row, pos.col, 0]);
    this.showGroup(null);
    this.updateHUD();
    return true;
  }

  private async recolorTurn(opponent: boolean): Promise<void> {
    const changed = this.rule?.recolorTurn?.(this.state, opponent) ?? [];
    this.isProcessing = true;
    this.opponentPlaying = opponent;
    this.showGroup(null);
    this.updateHUD();
    await Promise.all(changed.map(({ row, col }) => this.flipTile(this.board[row][col]!, this.state.grid[row][col])));
    this.isProcessing = false;
    this.opponentPlaying = false;
    if (!this.finishRuleTurn()) this.updateHUD();
  }

  private async clearTurn(pos: Position, incomingItem: boolean, opponent = false, ability?: number): Promise<StoryClear | undefined> {
    if (this.isProcessing || this.gameOver || this.remaining <= 0) return;
    const usingTool = ability === undefined && !opponent && this.toolArmed;
    if (!this.state.grid[pos.row] || pos.col >= this.state.grid[pos.row].length) return;
    if (usingTool && (!this.availableToolCharges || !this.rule?.canTarget?.(this.state, pos))) return;
    const toolCostsLife = usingTool && this.runLives !== undefined && this.stageTool?.disabledWithoutLives;
    const rule = this.rule;
    const reveal = rule?.revealTile?.bind(rule, this.state);
    const plan = ability === undefined && !opponent ? rule?.planClear?.(this.state, pos) : undefined;
    const result: StoryClear | undefined = ability !== undefined ? rule?.useAbility?.(this.state, ability) :
      rule?.clear?.(this.state, pos, usingTool, opponent) ?? clearAt(this.state, pos, this.level, incomingItem, usingTool ? [pos] : plan?.removed, reveal, plan?.held);
    if (!result) return;
    if (ability !== undefined) {
      this.abilityUsed = true;
      this.recording?.turns.push([Math.round(this.elapsed), -3, ability, 0]);
      if (!result.removed.length) {
        if (!result.setupOnly) this.playerMoves++;
        this.state = result.state;
        if (!this.finishRuleTurn()) this.updateHUD();
        return result;
      }
    } else if (!result.removed.length) return;
    this.savePuzzleUndo();
    if (!opponent) this.playerMoves++;
    const hint = this.puzzleHint;
    const next = hint?.path[0];
    if (hint && next) {
      if (result.removed.some(({ row, col }) => row === next.row && col === next.col)) {
        hint.path.shift();
      } else {
        hint.path = [];
        hint.pressed = false;
      }
    }
    if (!opponent && ability === undefined) this.recording?.turns.push([Math.round(this.elapsed), pos.row, pos.col, Number(usingTool) | (Number(incomingItem) << 1)]);
    if (usingTool) {
      this.toolCharges--;
      if (toolCostsLife) this.chargeLives(rowsPerLife);
      this.toolArmed = false;
    }
    const effects = this.rule?.afterClear?.(this.state, result, this.availableToolCharges);
    const activated = ability === undefined ? this.state.grid[pos.row][pos.col] : -1;
    const rowClear = activated === ROW_CLEAR_ITEM;
    const columnClear = activated === COLUMN_CLEAR_ITEM;
    const removedTiles = result.removed.map(({ row, col }) => this.state.grid[row][col]);
    const tilesCleared = removedTiles.filter(tile => tile < STORY_ITEM).length;
    if (!this.playback) vibrate('match');
    this.isProcessing = true;
    this.opponentPlaying = opponent;
    this.showGroup(null);
    this.refreshPuzzleHint();
    const started = this.time.now;
    this.updateHUD();
    const removed = result.removed.map(p => this.board[p.row][p.col]!);
    const deliveries = result.deliveries.map(({ from, to }) => ({ tile: this.board[from.row][from.col]!, to }));
    this.removingTiles = new Set([...removed, ...deliveries.map(({ tile }) => tile)]);
    const revealed = new Set(result.reveals?.map(({ from }) => from));
    const survivors = result.motions.filter(motion => motion !== result.recruit && !revealed.has(motion.from))
      .map(({ from, to }) => ({ tile: this.board[from.row][from.col]!, to }));
    const slide = !this.level.refillAfterRemoval && (!rowClear || survivors.some(({ tile, to }) => tile.col !== to.col));
    const { rows, cols } = this.level.board;
    const previewBoard = Array.from({ length: rows }, () => Array<TileView | null>(cols).fill(null));
    for (const { tile, to } of survivors) previewBoard[to.row][to.col] = tile;
    this.settlingPreview = { grid: result.state.grid, board: previewBoard };
    const turnMs = turnDuration(this.state.rowsAdded, this.level);
    if (usingTool) await this.playTool(pos);
    if (opponent) await this.playOpponentCue(pos);
    const arrows = result.arrows ?? plan?.arrows;
    if (arrows?.length) await Promise.all(arrows.map(({ from, to }) =>
      this.playArrow(from.col * 64 + 32, from.row * 64 + 32, to)));
    const { shots } = result;
    if (shots?.length) {
      const hitTiles = new Set(shots.map(({ to }) => this.board[to.row][to.col]!.sprite));
      const projectiles = shots.map(({ from, to }) => ({ sprite: this.board[from.row][from.col]!.sprite, to }));
      const animated = new Set([...hitTiles, ...projectiles.map(({ sprite }) => sprite)]);
      await Promise.all([
        ...projectiles.map(({ sprite, to }) => {
          this.boardContainer.bringToTop(sprite);
          return this.animate([sprite], { y: to.row * 64 + 32, alpha: 0.3 }, turnMs * 0.48);
        }),
        this.spinAway(removed.map(tile => tile.sprite).filter(sprite => !animated.has(sprite)), turnMs * 0.48)
      ]);
      if (!this.reducedMotion) await this.animate([...hitTiles], { x: '+=5', yoyo: true }, 65);
    } else if (this.columnTargets.size) {
      removed.forEach(tile => this.boardContainer.bringToTop(tile.sprite));
      await this.animate(removed.map(tile => tile.sprite), { y: this.columnTargetY, alpha: 0.3 }, turnMs * 0.48);
    } else if ((rowClear || columnClear) && !removedTiles.includes(BOMB_ITEM) && !this.reducedMotion) {
      const axis = rowClear ? 'col' : 'row';
      const step = turnMs * 0.30 / Math.max(1, (rowClear ? cols : rows) - 1);
      await Promise.all(removed.map(tile => this.animate([tile.sprite], {
        alpha: 0, displayWidth: 16, displayHeight: 16, delay: Math.abs(tile[axis] - pos[axis]) * step * this.animationScale
      }, turnMs * 0.18)));
    } else {
      await this.spinAway(removed.map(tile => tile.sprite), turnMs * 0.48);
    }
    removed.forEach(tile => tile.sprite.destroy());
    this.boardBoundary?.clear();
    if (this.rule?.covered) this.drawGoalOverlay();
    const goalProgressBefore = this.goal?.progress ?? 0;
    this.updateGoal(result.removed.map((cell, index) => ({ ...cell, color: removedTiles[index] })));
    if (this.activeChallenge?.advance || this.storyStage?.fourthStar?.advance) {
      this.advanceChallenge({
        type: 'clear',
        grid: result.state.grid,
        count: removedTiles.length,
        clearedTiles: tilesCleared,
        color: activated < STORY_ITEM ? activated : undefined,
        powerUp: powerUps.get(activated),
        removedPowerUps: removedTiles.flatMap(tile => powerUps.get(tile) ?? []),
        destroyedItems: removedTiles.filter(tile => tile === STORY_ITEM).length,
        deliveredItems: result.deliveries.length,
        itemsOnBoard: result.state.grid.flat().filter(tile => tile === STORY_ITEM).length,
        removedRecruits: removedTiles.filter(tile => tile === RECRUIT_TILE).length,
        goalGained: Math.min(this.goal?.progress ?? 0, this.storyStage?.target ?? 0) - goalProgressBefore,
        columnHealth: this.goal?.health,
        coveredCells: this.goal?.covered
      });
    }
    if (result.recruit) {
      const { from, to } = result.recruit;
      const tile = this.makeTile(from.row, from.col, RECRUIT_TILE);
      survivors.push({ tile, to });
      previewBoard[to.row][to.col] = tile;
    }
    for (const { from, to, tile: color } of result.reveals ?? []) {
      const tile = this.makeTile(from.row, from.col, color);
      survivors.push({ tile, to });
      previewBoard[to.row][to.col] = tile;
    }
    const { replacement } = result;
    const settledColor = ({ row, col }: Position) => replacement?.row === row && replacement.col === col
      ? replacement.previous : result.state.grid[row][col];
    const refills = result.refills.map(({ from, to }) => {
      const tile = this.makeTile(to.row, to.col, settledColor(to), from.row * 64 + 32);
      previewBoard[to.row][to.col] = tile;
      return { tile, to };
    });
    await Promise.all([...survivors, ...deliveries, ...refills].map(({ tile, to }) =>
      this.animate([tile.sprite], { y: to.row * 64 + 32 }, turnMs * (slide || this.level.refillAfterRemoval ? 0.28 : 0.48))));
    const deliveredSprites = deliveries.map(({ tile }) => tile.sprite);
    await Promise.all([
      ...(slide ? survivors.map(({ tile, to }) => this.animate([tile.sprite], { x: to.col * 64 + 32 }, turnMs * 0.20)) : []),
      this.animate(deliveredSprites, this.storyStage?.footerIcon ? { y: this.boardHeight + 37, alpha: 0 } : { alpha: 0 }, turnMs * 0.20)
    ]);
    deliveredSprites.forEach(sprite => sprite.destroy());
    for (const { tile, to } of survivors) {
      const color = settledColor(to);
      if (this.state.grid[tile.row][tile.col] !== color) this.setTileTexture(tile.sprite, color);
      Object.assign(tile, to);
    }
    if (replacement) await this.flipTile(previewBoard[replacement.row][replacement.col]!, STORY_ITEM);
    this.board = previewBoard;
    if (this.level.delivery && 'firstClear' in this.level.delivery) {
      const sameCell = (a: Position, b: Position) => a.row === b.row && a.col === b.col;
      this.deliverySlots = this.deliverySlots.map(slot => slot === 'done' ||
        result.deliveries.some(({ from }) => sameCell(slot, from)) ? 'done' :
        result.motions.find(({ from }) => sameCell(slot, from))?.to ?? slot);
      if (replacement) this.deliverySlots.push({ row: replacement.row, col: replacement.col });
    }
    this.state = result.state;
    this.settlingPreview = null;
    if (this.boardBoundary) this.boardContainer.bringToTop(this.boardBoundary);
    this.drawBoardBoundary();
    this.syncTileMarkers();
    if (effects) await this.applyRuleEffects(effects);
    if (effects?.reveal) await this.playRuleReveal(effects.reveal);
    this.drawTileHealth();
    this.opponentCueSprites.forEach(sprite => this.boardContainer.bringToTop(sprite));
    // Reduced motion and short falls retain the same gameplay rate limit.
    await this.wait(Math.max(1, turnMs * this.animationScale - (this.time.now - started)));
    this.removingTiles.clear();
    if (this.storyStage && !this.level.delivery) {
      this.cleared += tilesCleared;
      if (powerUps.has(activated)) this.buffUsed = true;
    }
    this.isProcessing = false;
    this.opponentPlaying = false;
    this.refreshPuzzleHint();
    if (!this.finishRuleTurn(effects)) this.updateHUD();
    return result;
  }

  private updateGoal(removed: (Position & { color: number })[]): void {
    if (!this.goal) return;
    const groupCount = this.goal.groupColors.length;
    const { hits, found } = this.goal.clear(removed);
    this.updateGroupMarkers();
    this.drawGoalOverlay();
    const config = this.storyStage?.goal;
    if (config?.kind === 'columns' && !this.reducedMotion) {
      for (const col of hits) {
        const target = this.columnTargets.get(col)!;
        this.tweens.add({ targets: target, x: target.x + 5, duration: 65, yoyo: true });
      }
    } else if (config?.kind === 'uncover') {
      for (const cell of found) this.playGoalPopup(cell);
    } else if (config?.kind === 'groups' && this.goal.groupColors.length > groupCount && this.storyIcons.has(goalPopupTile)) {
      this.playGoalPopup({
        row: removed.reduce((sum, cell) => sum + cell.row, 0) / removed.length,
        col: removed.reduce((sum, cell) => sum + cell.col, 0) / removed.length
      });
    }
  }

  private playGoalPopup({ row, col }: Position): void {
    const size = this.storyStage?.goalPopupSize ?? 40;
    const icon = this.add.image(col * 64 + 32, row * 64 + 32, this.tileTexture(goalPopupTile)).setDisplaySize(size, size);
    this.boardContainer.add(icon);
    const duration = this.storyStage?.goalPopupDurationMs;
    const blur = duration && !this.reducedMotion ? icon.preFX?.addBlur(0, 0, 0) : undefined;
    const source = icon.texture.getSourceImage() as HTMLCanvasElement;
    const padding = 12;
    const canvas = duration && !this.reducedMotion && !blur
      ? this.textures.createCanvas(Utils.String.UUID(), source.width + padding * 2, source.height + padding * 2)
      : undefined;
    if (canvas) {
      icon.setTexture(canvas.key).setDisplaySize(size * canvas.width / source.width, size * canvas.height / source.height);
      icon.once('destroy', () => this.textures.remove(canvas));
    }
    const updateBlur = () => {
      const radius = 3 * (1 - icon.alpha);
      if (blur) blur.x = blur.y = radius;
      if (canvas) {
        const ctx = canvas.context;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.filter = `blur(${radius}px)`;
        ctx.drawImage(source, padding, padding);
        canvas.refresh();
      }
    };
    if (canvas) updateBlur();
    this.tweens.add({
      targets: icon, y: icon.y - (this.reducedMotion ? 0 : 22), alpha: 0,
      duration: duration ?? 420, ease: duration ? 'Sine.easeInOut' : 'Linear',
      onUpdate: blur || canvas ? updateBlur : undefined,
      onComplete: () => icon.destroy()
    });
  }

  private updateGroupMarkers(): void {
    this.groupMarkers.forEach(({ empty, tile }, index) => {
      const color = this.goal?.groupColors[index];
      empty.setVisible(color === undefined);
      tile.setVisible(color !== undefined);
      if (color !== undefined) this.setTileTexture(tile, color);
    });
  }

  private finishStoryStage(goalReached = this.storyGoalReached): boolean {
    const mode: unknown = this.registry.get('gameMode');
    if (this.gameOver || !this.story || !goalReached || !isStoryMode(mode)) return false;

    this.gameOver = true;
    this.refreshCursor();
    this.pendingTile = null;
    this.updateHUD();

    const victory = this.storyStage?.victory;
    const outcome = victory && this.rule?.victory?.(this.state);
    if (!victory || !outcome) {
      void this.showStoryVictory(mode);
      return true;
    }
    const finish = (ending: number) => {
      const split = outcome.split?.ending === ending ? outcome.split : undefined;
      void this.showStoryVictory(mode, ending, split);
    };
    const [first, second] = outcome.endings;
    if (this.playback) {
      const ending = this.playback.replay.ending;
      if (ending === undefined || !outcome.endings.includes(ending)) this.endReplayPlayback();
      else finish(ending);
    } else if (second === undefined) {
      finish(first);
    } else {
      const { language } = getPreferences();
      const cleanup = showStoryResult(victory.prompt[language], victory.endings[first].choice![language], () => finish(first), {
        secondary: { label: victory.endings[second].choice![language], action: () => finish(second) }
      });
      this.events.once('shutdown', cleanup);
    }
    return true;
  }

  private async splitVictoryIcons({ positions, y }: { positions: Position[]; y: number }): Promise<void> {
    const tops = positions.flatMap(({ row, col }) => {
      const color = this.state.grid[row][col];
      const icon = this.storyStage?.extraIcons?.[color];
      const sprite = this.board[row][col]?.sprite;
      const artwork = this.storyStage?.iconImages?.[color] && this.storyIcons.get(color);
      if ((!icon && !artwork) || !sprite) return [];
      const topKey = `stage-split-top-${color}`;
      const bottomKey = `stage-split-bottom-${color}`;
      if (!this.textures.exists(topKey)) {
        const top = this.textures.createCanvas(topKey, 64, 64)!;
        const bottom = this.textures.createCanvas(bottomKey, 64, 64)!;
        if (artwork) {
          for (const [texture, start, height] of [[top, 0, y], [bottom, y, 64 - y]] as const) {
            texture.context.save();
            texture.context.beginPath();
            texture.context.rect(0, start, 64, height);
            texture.context.clip();
            texture.context.drawImage(artwork.canvas, 0, 0, 64, 64);
            texture.context.restore();
            texture.refresh();
          }
        } else if (icon) {
          drawStoryIcon(top, icon, { y, top: true });
          drawStoryIcon(bottom, icon, { y, top: false });
        }
        this.events.once('shutdown', () => {
          this.textures.remove(top);
          this.textures.remove(bottom);
        });
      }
      const { displayWidth, displayHeight } = sprite;
      sprite.setTexture(bottomKey).setDisplaySize(displayWidth, displayHeight);
      const top = this.add.image(sprite.x, sprite.y, topKey).setDisplaySize(displayWidth, displayHeight);
      this.boardContainer.add(top);
      return [top];
    });
    await this.animate(tops, { x: '+=3', y: '-=3', angle: 10 }, 340);
  }

  private async showStoryVictory(mode: StoryMode, ending?: number, split?: { positions: Position[]; y: number }): Promise<void> {
    const story = this.story!;
    const stage = this.storyStage!;
    const next = this.levelIndex + 1;
    const finished = !story.stages[next] ||
      (!this.storyRun && (stage.opensWith !== undefined || story.stages[next].opensWith !== undefined));
    const singleStar = stage.singleStar;
    const tier = stage.clearBoardSeeds && this.puzzleSeed !== undefined ? puzzleTier(this.puzzleSeed) : undefined;
    const earnedSecondStar = tier === undefined ? !singleStar && (this.rule?.secondStar ?? !this.lifeLost) : tier >= 1;
    const earnedThirdStar = tier === undefined
      ? !singleStar && this.activeChallenge?.qualifies(this.state.grid, this.challengeProgress) === true : tier >= 2;
    const earnedBlueStar = tier === undefined ? !singleStar && (this.rule?.blueStar ?? (earnedThirdStar && earnedSecondStar)) : tier === 3;
    const milestone = stage.milestoneStar;
    const groupColors = this.goal?.groupColors;
    if (!this.playback && milestone && this.rule?.milestones) {
      saveStoryMilestones(mode, this.levelIndex, this.rule.milestones, milestone.mask, this.speed);
    }
    if (!this.playback && milestone?.groupColors && groupColors?.length &&
        groupColors.every(color => color === groupColors[0])) {
      saveStoryMilestones(mode, this.levelIndex, 1 << groupColors[0], milestone.mask, this.speed);
    }
    const awards = getStoryAwards(mode, this.levelIndex);
    const endings = awards.endings ?? [];
    const victory = stage.victory;
    const endingStars = ending !== undefined && victory ? victoryEndingStars(victory, [...endings, ending]) : undefined;
    const hadFourthStar = !!awardSpeed(awards, 3);
    const blueFourthStar = !this.playback && victory !== undefined && endingStars?.blue === true &&
      (!hadFourthStar || !victoryEndingStars(victory, endings).blue);
    const endingStar = this.playback ? this.playback.replay.endingStar === true :
      (endingStars?.fourth === true && !hadFourthStar) || blueFourthStar;
    const earnedFourthStar = !singleStar && (stage.fourthStar?.qualifies(this.state.grid, this.secretProgress) === true ||
      (stage.ruleFourthStar === true && this.rule?.fourthStar === true) || endingStar === true ||
      (!!stage.milestoneStar && (this.playback ? this.playback.replay.milestoneStar === true :
        ((awards.milestones ?? 0) & stage.milestoneStar.mask) === stage.milestoneStar.mask)));
    if (!this.playback) {
      if (!this.debugClearBoard) {
        saveStoryCheckpoint(mode, next, { second: earnedSecondStar, third: earnedThirdStar, fourth: earnedFourthStar, blue: earnedBlueStar, speed: this.speed, ending });
      }
      if (this.recording && ending !== undefined) {
        this.recording.ending = ending;
        if (endingStar) this.recording.endingStar = true;
      }
      if (this.recording && stage.milestoneStar && earnedFourthStar) this.recording.milestoneStar = true;
    }
    let runStars = 0;
    if (this.storyRun) {
      const allThirdStars = this.storyRun.allThirdStars && earnedThirdStar;
      if (finished) {
        runStars = 1 | (Number(!this.storyRun.lifeLost) << 1) | (Number(allThirdStars) << 2);
        saveStoryRun(mode, undefined, runStars);
      } else {
        saveStoryRun(mode, {
          ...this.storyRun, level: next, allThirdStars,
          lives: this.withoutLives ? 0 : this.storyRun.lives + 1
        });
      }
    }
    if (!this.playback && !this.debugClearBoard) {
      unlockEligibleStoryAchievements(mode, this.abilityUsed ? undefined : this.levelIndex);
    }
    if (split) {
      let stopped = false;
      const stop = () => { stopped = true; };
      this.events.once('shutdown', stop);
      this.isProcessing = true;
      await this.splitVictoryIcons(split);
      if (stopped) return;
      this.events.off('shutdown', stop);
      this.isProcessing = false;
    }
    if (this.playback) {
      const starCount = 1 + Number(earnedSecondStar) + Number(earnedThirdStar) + Number(earnedFourthStar);
      this.endReplayPlayback('won', starCount);
      return;
    }
    const { language } = getPreferences();
    const messages = story.messages[language];
    const details = document.createElement('div');
    details.className = 'story-result-rating';
    const stars = storyStars({ [this.speed]: 1 | (Number(earnedSecondStar) << 1) | (Number(earnedThirdStar) << 2) |
      (Number(earnedFourthStar) << 3) | (Number(earnedBlueStar) << 4) }, 'story-attempt-stars', singleStar, blueFourthStar);
    details.append(stars, storyStarHelpButton(this.activeChallenge, this.hasLives, stage,
      revealedFourthStar(mode, this.levelIndex, stage),
      tier === undefined ? undefined : () => puzzleAwardRules(stage.clearBoardSeeds?.length)));
    if (runStars) {
      const rating = document.createElement('div');
      rating.className = 'story-attempt-stars';
      rating.textContent = '★'.repeat(1 + Number(!!(runStars & 2)) + Number(!!(runStars & 4)));
      details.replaceChildren(rating);
    }
    const recording = this.finishRecording('won');
    if (this.level.clearBoardLastGroup && this.puzzleSeed !== undefined) {
      this.nextFixedPuzzle = prepareStoryPuzzle(this.level, undefined, this.puzzleSeed);
      this.nextFixedPuzzle?.select(puzzleTier(this.puzzleSeed));
    }
    const endingTitle = ending === undefined ? undefined : stage.victory?.endings[ending]?.title[language];
    const cleanup = showStoryResult(
      endingTitle ?? (finished && stage.opensWith === undefined ? messages.victory : messages.levelComplete),
      finished ? t('Back to map') : t('Next'),
      () => {
        if (finished) this.game.events.emit('return-to-story-map', mode);
        else this.scene.restart({ levelIndex: next, storyRun: this.storyRun ? getStoryRunProgress(mode).run : undefined });
      },
      { details, extraActions: recording, secondary: this.storyRun
        ? (finished ? undefined : { label: t('Back to map'), action: () => this.game.events.emit('return-to-story-map', mode) })
        : { label: t('Play again'), action: () => this.restartRound() } }
    );
    this.events.once('shutdown', cleanup);
  }

  private chargeLives(cost: number): void {
    this.lifeLost = true;
    this.lifeCharge = Math.max(0, this.lifeCharge - cost);
    this.displayedLifeCharge = this.lifeCharge;
    const mode: unknown = this.registry.get('gameMode');
    if (this.storyRun && isStoryMode(mode)) {
      this.storyRun = { ...this.storyRun, lifeLost: true, lives: this.lifeCharge / rowsPerLife };
      saveStoryRun(mode, this.storyRun);
    }
    this.lifeCounter?.setText(String(this.lifeCharge / rowsPerLife));
    if (this.hasLives) renderStoryLives(this.hearts, this.displayedLifeCharge);
    if (!this.playback) vibrate('loss');
  }

  private async spendLife(): Promise<void> {
    this.chargeLives(rowsPerLife);
    const result = recoverOverflow(this.state);
    const effects = this.rule?.afterOverflow?.(result);
    const board = this.board.map(row => [...row]);
    const removed = result.removed.map(({ row, col }) => this.board[row][col]!);
    const survivors = result.motions.map(({ from, to }) => ({ tile: this.board[from.row][from.col]!, to }));
    this.removingTiles = new Set(removed);
    for (const { row, col } of [...result.removed, ...result.motions.map(({ from }) => from)]) {
      board[row][col] = null;
    }
    for (const { tile, to } of survivors) board[to.row][to.col] = tile;
    this.settlingPreview = { grid: result.state.grid, board };
    await Promise.all([
      ...survivors.map(({ tile, to }) => this.animate([tile.sprite], { y: to.row * 64 + 32 }, 280)),
      this.animate(removed.map(tile => tile.sprite), { y: '+=192', alpha: 0 }, 280)
    ]);
    removed.forEach(tile => tile.sprite.destroy());
    for (const { tile, to } of survivors) Object.assign(tile, to);
    this.board = board;
    this.state = result.state;
    if (effects?.held) {
      const { row, col, tile } = effects.held;
      this.board[row][col] = this.makeTile(row, col, tile);
    }
    this.syncTileMarkers();
    if (effects?.reveal) await this.playRuleReveal(effects.reveal);
    this.advanceChallenge({ type: 'board', grid: this.state.grid });
    this.settlingPreview = null;
    this.removingTiles.clear();
    this.droppingRow = this.isProcessing = false;
    if (!effects?.reveal?.rows || effects.reveal.nextRowDelayMs === undefined) {
      this.extraRowDelay = 0;
      this.remaining = rowInterval(this.state.rowsAdded, this.level) + this.previewHold;
    }
    if (this.finishRuleTurn(effects)) return;
    this.updateHUD();
    this.processPending();
  }

  restartRound(): void {
    const mode: unknown = this.registry.get('gameMode');
    if (this.storyRun && isStoryMode(mode)) {
      this.scene.restart({ storyRun: startStoryRun(mode) });
      return;
    }
    const puzzle = this.puzzleSeed === undefined ? undefined :
      this.nextFixedPuzzle ?? prepareStoryPuzzle(this.level, this.storyStage?.clearBoardSeeds, this.puzzleSeed);
    if (puzzle && this.puzzleSeed !== undefined) {
      const levelIndex = this.levelIndex;
      this.isProcessing = true;
      this.events.once('shutdown', puzzle.cancel);
      if (!this.nextFixedPuzzle) puzzle.select(puzzleTier(this.puzzleSeed));
      puzzle.start(puzzleSeed => {
        this.events.off('shutdown', puzzle.cancel);
        this.scene.restart({ levelIndex, skipBriefing: true, puzzleSeed });
      });
      return;
    }
    this.scene.restart({ levelIndex: this.levelIndex, skipBriefing: true, groupCount: this.level.clearBoardGroups });
  }

  private loseRound(title?: string): void {
    const mode: unknown = this.registry.get('gameMode');
    if (this.storyRun && isStoryMode(mode)) saveStoryRun(mode);
    this.gameOver = true;
    this.refreshCursor();
    this.pendingTile = null;
    this.drawPendingOutline();
    if (!this.playback) vibrate('loss');
    this.isProcessing = false;
    this.droppingRow = false;
    this.createHUD();
    if (this.playback) {
      this.endReplayPlayback('lost');
      return;
    }
    const cleanup = this.storyStage
      ? showStoryResult(title ?? this.storyStage?.defeatText?.[getPreferences().language] ?? t('Board full'), t(this.storyRun ? 'Restart story' : 'Play again'), () => this.restartRound(), {
        extraActions: this.finishRecording('lost'), secondary: { label: t('View board') }
      })
      : showFallingLeaderboard(this.state.score, this.state.rowsAdded, () => this.scene.restart(), this.registry.get('gameMode') === 'zen',
        this.speed, this.finishRecording('lost'));
    this.events.once('shutdown', cleanup);
  }

  private async dropRow(): Promise<void> {
    if (this.isProcessing || this.gameOver || isStaticBoard(this.level)) return;
    this.isProcessing = true;
    this.droppingRow = true;
    this.recording?.turns.push([Math.round(this.elapsed), -1, 0, 0]);
    this.updateHUD();
    this.showGroup(null);
    const result = addFallingRow(this.state, this.level);
    if (result.overflow) {
      if (this.hasLives && this.lifeCharge >= rowsPerLife) await this.spendLife();
      else this.loseRound();
      return;
    }
    const effects = await this.animateFallingRow(result);
    if (this.hasLives && this.runLives === undefined) this.lifeCharge = Math.min(maxLifeCharge, this.lifeCharge + 1);
    this.droppingRow = this.isProcessing = false;
    this.createHUD();
    if (this.finishRuleTurn(effects)) return;
    this.processPending();
  }

  private async playRuleReveal(reveal: NonNullable<RuleEffects['reveal']>): Promise<void> {
    const { row, col, rows, pauseMs, travelMs, rainbow, nextRowDelayMs, clearTiles } = reveal;
    const { sprite: revealed } = this.board[row][col]!;
    this.boardContainer.bringToTop(revealed);
    if (rows) {
      this.remaining = Infinity;
      this.board[row][col] = null;
      this.boardContainer.setDepth(11);
      await this.animate([revealed], { y: -108, displayWidth: 44, displayHeight: 44 }, travelMs);
    } else {
      await this.wait(pauseMs);
      if (!reveal.splitOnReveal) revealed.destroy();
    }
    const cleared = clearTiles ? this.state.grid.flatMap((cells, row) => cells.flatMap((tile, col) =>
      clearTiles.includes(tile) ? [{ row, col }] : [])) : [];
    if (reveal.splitOnReveal) cleared.push({ row, col });
    if (cleared.length) {
      const tiles = cleared.map(({ row, col }) => this.board[row][col]!);
      tiles.forEach(tile => this.removingTiles.add(tile));
      if (this.pendingTile && this.removingTiles.has(this.pendingTile)) {
        this.pendingTile = null;
        this.drawPendingOutline();
      }
      const leftHalves = tiles.map(tile => tile.sprite);
      const rightHalves = leftHalves.map(sprite => {
        const { x, y, width, height, displayWidth, displayHeight } = sprite;
        const middle = Math.floor(width / 2);
        sprite.setCrop(0, 0, middle, height);
        const right = this.add.image(x, y, sprite.texture.key, sprite.frame.name)
          .setDisplaySize(displayWidth, displayHeight)
          .setCrop(middle, 0, width - middle, height);
        this.boardContainer.add(right);
        return right;
      });
      await Promise.all([
        this.animate(leftHalves, { x: '-=10', angle: -16 }, 180),
        this.animate(rightHalves, { x: '+=10', angle: 16 }, 180)
      ]);
      [...leftHalves, ...rightHalves].forEach(half => half.destroy());
      for (const { row, col } of cleared) this.board[row][col] = null;
    }
    const result = releaseHeldTile(this.state, reveal, cleared);
    const board = this.board.map(cells => cells.map((): TileView | null => null));
    const survivors = result.motions.map(({ from, to }) => {
      const tile = this.board[from.row][from.col]!;
      board[to.row][to.col] = tile;
      return { tile, from, to };
    });
    const delivered = result.deliveries.map(({ from }) => this.board[from.row][from.col]!.sprite);
    this.settlingPreview = { grid: result.state.grid, board };
    await Promise.all([
      ...survivors.filter(({ from, to }) => from.row !== to.row || from.col !== to.col)
        .map(({ tile, to }) => this.animate([tile.sprite], { x: to.col * 64 + 32, y: to.row * 64 + 32 }, 200)),
      this.animate(delivered, { alpha: 0 }, 200)
    ]);
    delivered.forEach(sprite => sprite.destroy());
    for (const { tile, to } of survivors) Object.assign(tile, to);
    this.board = board;
    this.state = result.state;
    this.settlingPreview = null;
    if (rows) {
      for (let i = 0; i < rows; i++) {
        const result = addFallingRow(this.state, this.level, true);
        if (!result.added.length) break;
        await this.animateFallingRow(result, true);
      }
      await this.wait(pauseMs);
      const trail: GameObjects.Arc[] = [];
      const trailSpacing = 8;
      const maxTrailParticles = 28;
      let lastX = revealed.x;
      let lastY = revealed.y;
      const leaveTrail = () => {
        const dx = revealed.x - lastX;
        const dy = revealed.y - lastY;
        const distance = Math.hypot(dx, dy);
        if (distance < trailSpacing) return;
        const color = rainbow ? Display.Color.HSVToRGB((this.time.now % 420) / 420, 0.8, 1).color : 0xffffff;
        for (let offset = trailSpacing; offset <= distance; offset += trailSpacing) {
          lastX += dx * trailSpacing / distance;
          lastY += dy * trailSpacing / distance;
          const particle = this.add.circle(lastX, lastY, 7, color);
          this.boardContainer.addAt(particle, this.boardContainer.getIndex(revealed));
          trail.push(particle);
          if (trail.length > maxTrailParticles) trail.shift()!.destroy();
        }
        trail.forEach((particle, index) => {
          const strength = 1 - (trail.length - 1 - index) / maxTrailParticles;
          particle.setAlpha(0.65 * strength).setScale(0.3 + 0.7 * strength);
        });
      };
      this.boardContainer.bringToTop(revealed);
      const targets = this.rule?.afterReveal?.(this.state) ?? [];
      for (const target of targets) {
        await this.animate([revealed], {
          x: target.col * 64 + 32, y: target.row * 64 + 32,
          onUpdate: this.reducedMotion ? undefined : leaveTrail
        }, travelMs);
        const marked = this.board[target.row][target.col];
        if (marked && this.rule?.markedTiles) this.markedTiles.push(marked);
      }
      revealed.destroy();
      if (trail.length) this.tweens.add({
        targets: trail, alpha: 0, duration: 140 * this.animationScale,
        onComplete: () => trail.forEach(particle => particle.destroy())
      });
      if (this.reducedMotion) await this.wait(targets.length * travelMs * this.animationScale);
      this.boardContainer.setDepth(0);
      this.extraRowDelay = (nextRowDelayMs ?? 0) / this.timeScale;
      this.remaining = rowInterval(this.state.rowsAdded, this.level) + this.previewHold + this.extraRowDelay;
    }
    this.syncTileMarkers();
    this.createHUD();
  }

  private async animateFallingRow(result: ReturnType<typeof addFallingRow>, pausePreview = false): Promise<RuleEffects | void> {
    const { nextRow: incoming, grid, delivered } = this.state;
    this.state = { ...result.state, grid: grid.map(row => [...row]), delivered };
    this.extraRowDelay = 0;
    // Start the next interval when the row is released, including its fall time.
    this.remaining = pausePreview ? Infinity : rowInterval(this.state.rowsAdded, this.level) + this.previewHold;
    const tiles = result.added.map(pos => {
      const tile = this.makeTile(pos.row, pos.col, incoming[pos.col], -52);
      this.state.grid[pos.row][pos.col] = incoming[pos.col];
      this.board[pos.row][pos.col] = tile;
      return tile;
    });
    this.advanceChallenge({ type: 'board', grid: this.state.grid });
    this.refreshCursor();
    const deliveries = result.deliveries.map(({ from }) => this.board[from.row][from.col]!);
    this.removingTiles = new Set(deliveries);
    const animations = tiles.map(tile => this.animate([tile.sprite], { y: tile.row * 64 + 32 }, 280));
    if (result.buff) {
      const { row, col, tile } = result.buff;
      animations.push(this.flipTile(this.board[row][col]!, tile, () => {
        this.state.grid[row][col] = tile;
      }));
    }
    await Promise.all(animations);
    const board = this.board.map(row => row.map((): TileView | null => null));
    const survivors = result.motions.map(({ from, to }) => {
      const tile = this.board[from.row][from.col]!;
      board[to.row][to.col] = tile;
      return { tile, to };
    });
    this.settlingPreview = { grid: result.state.grid, board };
    await Promise.all([
      this.animate(deliveries.map(tile => tile.sprite), { alpha: 0 }, 100),
      ...survivors.filter(({ tile, to }) => tile.col !== to.col).map(({ tile, to }) =>
        this.animate([tile.sprite], { x: to.col * 64 + 32 }, 100))
    ]);
    deliveries.forEach(tile => tile.sprite.destroy());
    for (const { tile, to } of survivors) Object.assign(tile, to);
    this.board = board;
    this.state = result.state;
    this.advanceChallenge({ type: 'board', grid: this.state.grid, afterRow: true, deliveredItems: result.deliveries.length });
    const effects = this.rule?.afterRow?.(this.state, result);
    this.syncTileMarkers();
    if (effects) await this.applyRuleEffects(effects);
    this.settlingPreview = null;
    this.removingTiles.clear();
    this.previewRow = [...this.state.nextRow];
    return effects;
  }
}
