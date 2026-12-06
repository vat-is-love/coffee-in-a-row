import { keyActivates, keyDirection, moveBoardCursor } from '../../ui/keyboard';
import { installPauseMask } from '../render/pauseMask';
import { createBoardCursor, createBoardSurface, showBoardCursor } from '../render/boardSurface';
import { showClassicLeaderboard, formatDuration } from '../../ui/fallingLeaderboard';
import { createHud, openGameMenu } from '../render/hud';
import { configureDisplayCamera } from '../render/display';
import { gameSpeeds, getPreferences, t, vibrate } from '../../ui/preferences';
import { Scene, GameObjects, Input } from 'phaser';
import { startMatch3, match3Level } from '../levels/match3';
import { levelSeed } from '../levels/initial';
import { competitiveReplayRevision, replayActions, replayControls, replayFingerprint, startReplay, swapDirections,
  type GameReplay, type ReplayOptions } from '../../ui/replays';
import {
  simulateMove, areAdjacent, MAX_CASCADES,
  type BoardState, type GameConfig, type Position, type ResolutionFrame
} from '../logic';

const TILE_SIZE = 64;
const BOARD_PADDING = 12;
const HUD_BOTTOM = 120;
const VIEW_MARGIN = 12;

interface TileView extends Position {
  sprite: GameObjects.Image;
}

/** Rendering follows the pure engine's frames; input stays locked until all tweens finish. */
export class GameScene extends Scene {
  private speed = getPreferences().gameSpeed;
  private config!: GameConfig;
  private clearedCells = new Set<string>();
  private coating!: GameObjects.Graphics;
  private completed = false;
  private elapsed = 0;
  private timerStarted = false;
  private state!: BoardState;
  private board: TileView[][] = [];
  private activeCell!: Position;
  private cursor!: GameObjects.Graphics;
  private selectedTile: TileView | null = null;
  private highlight: GameObjects.Image | null = null;
  private gesture: { tile: TileView; x: number; y: number; id: number } | null = null;
  private isProcessing = false;
  private failed = false;
  private movesPlayed = 0;
  private reducedMotion = false;
  private boardContainer!: GameObjects.Container;
  private hudContainer!: GameObjects.Container;
  private background!: GameObjects.Graphics;
  private scoreText!: GameObjects.Text;
  private movesText!: GameObjects.Text;
  private statusText!: GameObjects.Text;
  private recording?: GameReplay;
  private playback?: GameReplay;
  private replayControl?: ReturnType<typeof replayControls>;
  private replayFrames: { state: BoardState; clearedCells: Set<string>; elapsed: number; movesPlayed: number }[] = [];
  private playbackIndex = 0;
  private playbackRate = 1;
  private playbackPaused = false;
  private playbackMessage = '';
  get watchingReplay() { return !!this.playback; }

  constructor() { super({ key: 'GameScene' }); }

  create({ playback }: { playback?: ReplayOptions } = {}): void {
    configureDisplayCamera(this);
    this.completed = false;
    this.playback = playback?.replay;
    this.recording = undefined;
    this.playbackIndex = 0;
    this.playbackRate = 1;
    this.playbackPaused = false;
    this.playbackMessage = '';
    this.speed = this.playback?.speed ?? getPreferences().gameSpeed;
    this.elapsed = 0;
    this.timerStarted = false;
    this.clearedCells = new Set();
    this.board = [];
    this.isProcessing = false;
    this.failed = false;
    this.movesPlayed = 0;
    this.selectedTile = null;
    this.gesture = null;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    try {
      const seed = this.playback?.seed ?? levelSeed(match3Level.random);
      const { config, state } = startMatch3(match3Level, seed);
      this.config = config;
      this.state = state;
      if (!this.playback) this.recording = startReplay('classic', 0, competitiveReplayRevision('classic')!, seed, this.speed);
    } catch (error) {
      console.error('Unable to load Match-3 level', error);
      this.failed = true;
      window.CoffeeRecovery?.fail('invalid-match3-level');
      return;
    }
    this.background = this.add.graphics();
    this.boardContainer = this.add.container(0, 0);
    installPauseMask(this, () => [this.boardContainer],
      () => this.sys.isPaused(), () => this.completed || this.failed, this.reducedMotion);
    this.createBoardSurface();
    this.activeCell = { row: 0, col: Math.floor(this.config.cols / 2) };
    this.cursor = createBoardCursor(this, this.boardContainer);
    if (this.playback) this.installReplayControls();
    this.resizeLayout();
    try {
      this.renderBoard();
      this.refreshCursor();
      this.updateHUD();
    } catch (error) { this.showError(error); }
    this.input.on('pointerdown', this.pointerDown, this);
    this.input.on('pointerup', this.pointerUp, this);
    this.input.on('pointerupoutside', this.cancelGesture, this);
    this.input.on('gameout', this.cancelGesture, this);
    this.input.keyboard?.on('keydown', this.keyDown, this);
    this.scale.on('resize', this.resizeLayout, this);
    this.game.events.on('language-changed', this.resizeLayout, this);
    const hideSelection = () => {
      this.cancelGesture();
      this.clearSelection();
      showBoardCursor(this.boardContainer, this.cursor, null);
    };
    this.events.on('pause', hideSelection);
    this.events.on('resume', this.refreshCursor, this);
    this.events.once('shutdown', () => {
      this.events.off('pause', hideSelection);
      this.events.off('resume', this.refreshCursor, this);
      this.scale.off('resize', this.resizeLayout, this);
      this.game.events.off('language-changed', this.resizeLayout, this);
      this.input.off('pointerdown', this.pointerDown, this);
      this.input.off('pointerup', this.pointerUp, this);
      this.input.off('pointerupoutside', this.cancelGesture, this);
      this.input.off('gameout', this.cancelGesture, this);
      this.input.keyboard?.off('keydown', this.keyDown, this);
      this.gesture = null;
      this.replayControl?.remove();
      this.replayControl = undefined;
      this.replayFrames = [];
    });
  }

  private createBoardSurface(): void {
    this.boardContainer.add(createBoardSurface(this, this.config));
    this.coating = this.add.graphics();
    this.boardContainer.add(this.coating);
    this.drawCoating();
  }

  private drawCoating(): void {
    this.coating.clear().fillStyle(0xffffff, 0.10);
    for (let row = 0; row < this.config.rows; row++) for (let col = 0; col < this.config.cols; col++) {
      if (!this.clearedCells.has(`${row},${col}`)) this.coating.fillRect(col * 64 + 1, row * 64 + 1, 62, 62);
    }
  }

  update(_time: number, delta: number): void {
    if (this.failed) return;
    if (this.playback) {
      if (this.playbackPaused || this.playbackMessage || document.hidden) return;
      this.elapsed += delta * this.playbackRate;
      const next = this.playback.turns[this.playbackIndex];
      if (!this.isProcessing && next && this.elapsed >= next[0]) void this.playReplayTurn();
      this.updateProgress();
      return;
    }
    if (!this.timerStarted || this.completed || document.hidden) return;
    this.elapsed += delta;
    this.updateProgress();
  }

  private createHUD(): void {
    this.hudContainer?.destroy();
    const hud = createHud(this, t('Match three'), this.completed && !this.playback ? () => this.scene.restart() : undefined, !this.playback);
    this.hudContainer = hud.container;
    this.scoreText = hud.score;
    this.movesText = hud.progress;
    this.statusText = hud.status;
    if (this.state) this.updateHUD();
  }

  private resizeLayout(): void {
    const { width, height } = this.scale.displaySize;
    this.cancelGesture();
    this.background.clear().fillStyle(0x1a1a2e).fillRect(0, 0, width, height);
    this.createHUD();
    const boardWidth = this.config.cols * TILE_SIZE;
    const boardHeight = this.config.rows * TILE_SIZE;
    const availableHeight = Math.max(1, height - HUD_BOTTOM - VIEW_MARGIN * 2 - (this.replayControl?.height ?? 0));
    const scale = Math.min(1.15, (width - 24) / (boardWidth + 24), availableHeight / (boardHeight + 24));
    this.boardContainer.setScale(scale).setPosition(
      (width - boardWidth * scale) / 2,
      HUD_BOTTOM + VIEW_MARGIN + BOARD_PADDING * scale +
        (availableHeight - (boardHeight + 24) * scale) / 2
    );
  }

  private updateHUD(message = t('Swipe or tap two tiles · Arrows + Space')): void {
    this.updateProgress();
    this.scoreText.setText(`${t('Score')}: ${this.state.score}`);
    this.statusText.setText(this.failed ? t('Board error. Reload to try again.') : message);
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
    this.refreshReplayControls();
  }

  private refreshReplayControls(): void {
    this.replayControl?.update(this.playbackIndex, this.playback!.turns.length, this.playbackPaused,
      this.playbackRate, this.isProcessing, this.playbackMessage);
  }

  private saveReplayFrame(): void {
    this.replayFrames[this.playbackIndex] = {
      state: this.state, clearedCells: new Set(this.clearedCells), elapsed: this.elapsed, movesPlayed: this.movesPlayed
    };
  }

  private restoreReplayFrame(index: number): void {
    const frame = this.replayFrames[index];
    if (this.isProcessing || !frame) return;
    this.state = frame.state;
    this.clearedCells = new Set(frame.clearedCells);
    this.elapsed = frame.elapsed;
    this.movesPlayed = frame.movesPlayed;
    this.playbackIndex = index;
    this.playbackMessage = '';
    this.playbackPaused = true;
    this.completed = this.failed = false;
    this.renderBoard();
    this.drawCoating();
    this.updateHUD('');
    this.refreshReplayControls();
  }

  private async playReplayTurn(): Promise<void> {
    if (this.isProcessing || this.playbackMessage || !this.playback) return;
    const turn = this.playback.turns[this.playbackIndex];
    if (!turn) return;
    const [time, row, col, direction] = turn;
    const [dr, dc] = swapDirections[direction];
    const a = this.board[row]?.[col];
    const b = this.board[row + dr]?.[col + dc];
    if (a && b) {
      this.elapsed = time;
      this.playbackIndex++;
      const swap = this.attemptSwap(a, b);
      this.refreshReplayControls();
      await swap;
    }
    const atEnd = this.playbackIndex === this.playback.turns.length;
    if (!a || !b || this.failed || this.completed || atEnd) {
      const valid = !this.failed && this.completed && atEnd && this.replayResultHash() === this.playback.end;
      this.playbackMessage = t(valid ? 'Replay complete.' : 'Invalid or incompatible replay.');
      this.playbackPaused = true;
      if (valid) {
        this.elapsed = this.playback.durationMs!;
        this.updateHUD('');
      }
    } else this.saveReplayFrame();
    this.refreshReplayControls();
  }

  private replayResultHash(): string {
    return replayFingerprint([this.state, [...this.clearedCells]]);
  }

  private finishRecording(): HTMLElement | undefined {
    if (!this.recording) return;
    this.recording.outcome = 'won';
    this.recording.end = this.replayResultHash();
    this.recording.durationMs = Math.round(this.elapsed);
    return replayActions(this.recording);
  }

  private updateProgress(): void {
    this.movesText.setText(`${t('Cleared')}: ${this.clearedCells.size}/${match3Level.objective.targetCells} · ${t('Time')}: ${formatDuration(this.elapsed)}`);
  }

  private createTile(row: number, col: number, type: number, y = row * 64 + 32): TileView {
    const sprite = this.add.image(col * 64 + 32, y, `tile-${type}`).setDisplaySize(64, 64);
    this.boardContainer.add(sprite);
    return { row, col, sprite };
  }

  private renderBoard(): void {
    this.clearSelection();
    for (const row of this.board) for (const tile of row) tile.sprite.destroy();
    this.board = this.state.grid.map((row, r) => row.map((tile, c) => this.createTile(r, c, tile.type)));
  }

  private tileAt(x: number, y: number): TileView | null {
    const col = Math.floor((x - this.boardContainer.x) / this.boardContainer.scaleX / 64);
    const row = Math.floor((y - this.boardContainer.y) / this.boardContainer.scaleY / 64);
    return this.board[row]?.[col] ?? null;
  }

  private pointerDown(pointer: Input.Pointer): void {
    if (this.playback) return;
    showBoardCursor(this.boardContainer, this.cursor, null);
    if (this.isProcessing || this.failed || this.completed || this.gesture) return;
    const x = pointer.x * this.scale.zoom;
    const y = pointer.y * this.scale.zoom;
    const tile = this.tileAt(x, y);
    if (tile) {
      this.activeCell = { row: tile.row, col: tile.col };
      this.gesture = { tile, x, y, id: pointer.id };
    } else this.clearSelection();
  }

  private pointerUp(pointer: Input.Pointer): void {
    const start = this.gesture;
    if (!start || start.id !== pointer.id) return;
    this.gesture = null;
    if (this.isProcessing || this.failed || this.completed) return;
    const x = pointer.x * this.scale.zoom;
    const y = pointer.y * this.scale.zoom;
    const dx = x - start.x;
    const dy = y - start.y;
    const threshold = Math.max(8, 64 * this.boardContainer.scaleX * 0.25);
    if (Math.max(Math.abs(dx), Math.abs(dy)) >= threshold) {
      const row = start.tile.row + (Math.abs(dy) > Math.abs(dx) ? Math.sign(dy) : 0);
      const col = start.tile.col + (Math.abs(dx) >= Math.abs(dy) ? Math.sign(dx) : 0);
      const target = this.board[row]?.[col];
      if (target) void this.attemptSwap(start.tile, target);
      else this.clearSelection();
    } else if (this.tileAt(x, y) === start.tile) {
      this.selectTile(start.tile);
    }
  }

  private cancelGesture(): void { this.gesture = null; }

  private selectTile(tile: TileView): void {
    if (this.selectedTile === tile) { this.clearSelection(); return; }
    if (this.selectedTile && areAdjacent(this.selectedTile, tile)) {
      void this.attemptSwap(this.selectedTile, tile);
      return;
    }
    this.clearSelection();
    this.selectedTile = tile;
    this.highlight = this.add.image(tile.col * 64 + 32, tile.row * 64 + 32, 'selection-highlight');
    this.boardContainer.add(this.highlight);
  }

  private clearSelection(): void {
    this.highlight?.destroy();
    this.highlight = null;
    this.selectedTile = null;
  }

  private refreshCursor(): void {
    const visible = !this.playback && this.registry.get('keyboardInput') && !this.failed && !this.completed;
    showBoardCursor(this.boardContainer, this.cursor, visible ? this.activeCell : null);
  }

  private keyDown(event: KeyboardEvent): void {
    if (this.playback) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      if (!event.repeat) openGameMenu();
      return;
    }
    if (this.failed || this.completed) return;
    const delta = keyDirection(event);
    const activates = keyActivates(event);
    if (!delta && !activates) return;
    event.preventDefault();
    const previous = this.activeCell;
    if (delta) {
      this.activeCell = moveBoardCursor(previous, delta, this.config);
      if (!this.isProcessing && event.shiftKey && areAdjacent(previous, this.activeCell)) {
        void this.attemptSwap(this.board[previous.row][previous.col], this.board[this.activeCell.row][this.activeCell.col]);
      }
    } else if (!this.isProcessing && !event.repeat) {
      this.selectTile(this.board[previous.row][previous.col]);
    }
    this.refreshCursor();
  }

  private animate(targets: GameObjects.Image | GameObjects.Image[], values: object, duration: number): Promise<void> {
    return new Promise(resolve => {
      this.tweens.add({ targets, ...values, duration: this.reducedMotion ? 1 : duration * gameSpeeds[this.speed] / this.playbackRate,
        ease: 'Cubic.easeOut', onComplete: () => resolve() });
    });
  }

  private async attemptSwap(a: TileView, b: TileView): Promise<void> {
    if (this.isProcessing || this.failed || this.completed) return;
    this.timerStarted = true;
    this.isProcessing = true;
    if (this.recording) {
      const direction = swapDirections.findIndex(([dr, dc]) => b.row - a.row === dr && b.col - a.col === dc);
      this.recording.turns.push([Math.round(this.elapsed), a.row, a.col, direction]);
    }
    this.refreshCursor();
    this.clearSelection();
    this.cancelGesture();
    try {
      const result = simulateMove(this.config, this.state, a, b, { endless: true });
      const moveTo = (tile: TileView, { row, col }: Position) =>
        this.animate(tile.sprite, { x: col * TILE_SIZE + TILE_SIZE / 2, y: row * TILE_SIZE + TILE_SIZE / 2 }, 150);
      await Promise.all([moveTo(a, b), moveTo(b, a)]);
      if (!result.valid) {
        await Promise.all([moveTo(a, a), moveTo(b, b)]);
        this.updateHUD(t('Try a swap that makes a line of 3'));
        return;
      }
      const ar = a.row, ac = a.col, br = b.row, bc = b.col;
      this.board[ar][ac] = b; this.board[br][bc] = a;
      a.row = br; a.col = bc; b.row = ar; b.col = ac;
      this.movesPlayed++;
      for (let i = 0; i < result.frames.length; i++) {
        this.updateHUD(i === 0 ? t('Match!') : `${t('Cascade')} ×${i + 1}`);
        await this.playFrame(result.frames[i]);
      }
      if (result.gameOver === 'reshuffle' || result.cascades >= MAX_CASCADES) {
        this.updateHUD(t('No moves · Shuffling…'));
        const sprites = this.board.flat().map(tile => tile.sprite);
        await this.animate(sprites, { alpha: 0.2 }, 250);
      }
      this.state = result.boardState;
      this.renderBoard();
      if (this.clearedCells.size === match3Level.objective.targetCells) {
        this.completed = true;
        this.clearSelection();
        this.createHUD();
        if (!this.playback) {
          const cleanup = showClassicLeaderboard(this.state.score, this.elapsed, () => this.scene.restart(), this.speed, this.finishRecording());
          this.events.once('shutdown', cleanup);
        }
      }
      this.updateHUD(result.gameOver === 'reshuffle' ? t('Board shuffled · Keep playing') : t('Swipe or tap two tiles · Shift + Arrow swaps'));
    } catch (error) { this.showError(error); }
    finally {
      this.isProcessing = false;
      this.refreshCursor();
    }
  }

  private async playFrame(frame: ResolutionFrame): Promise<void> {
    if (!this.playback) vibrate('match');
    const cleared = new Set(frame.matches.flatMap(match => match.tiles.map(pos => `${pos.row},${pos.col}`)));
    const removed = this.board.flat().filter(tile => cleared.has(`${tile.row},${tile.col}`));
    await this.animate(removed.map(tile => tile.sprite), { scaleX: 0, scaleY: 0, alpha: 0 }, 170);
    cleared.forEach(cell => this.clearedCells.add(cell));
    this.drawCoating();
    removed.forEach(tile => tile.sprite.destroy());
    const next: TileView[][] = Array.from({ length: this.config.rows }, () => []);
    const falls: Promise<void>[] = [];
    for (let col = 0; col < this.config.cols; col++) {
      const survivors = this.board.map(row => row[col]).filter(tile => !cleared.has(`${tile.row},${tile.col}`));
      const missing = this.config.rows - survivors.length;
      for (let row = 0; row < this.config.rows; row++) {
        const tile = row < missing
          ? this.createTile(row, col, frame.boardState.grid[row][col].type, (row - missing) * 64 + 32)
          : survivors[row - missing];
        tile.row = row; tile.col = col;
        next[row][col] = tile;
        falls.push(this.animate(tile.sprite, { y: row * 64 + 32 }, 240));
      }
    }
    this.board = next;
    this.refreshCursor();
    await Promise.all(falls);
    this.state = { ...frame.boardState, score: this.state.score + frame.scoreDelta };
    this.updateHUD(t('Resolving…'));
  }

  private showError(error: unknown): void {
    console.error('Unable to render board', error);
    this.failed = true;
    this.clearSelection();
    this.statusText.setText(t('Board error. Reload to try again.'));
  }
}
