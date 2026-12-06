import { getPreferences, t } from '../../ui/preferences';
/**
 * BootScene - Loading screen with asset loading
 */

import { Scene, GameObjects } from 'phaser';
import { configureDisplayCamera } from '../render/display';
import { BOMB_ITEM, COLUMN_CLEAR_ITEM, ROW_CLEAR_ITEM, STORY_ITEM } from '../logic/falling';
import storyItem from '../render/story-item.svg?url';
import rowClearItem from '../render/row-clear-item.svg?url';
import columnClearItem from '../render/column-clear-item.svg?url';
import bombItem from '../render/bomb-item.svg?url';

// The seventh color is reserved. The game currently uses only the first six beans.
const beanPalette = [0xe74c3c, 0xf39c12, 0x27ae60, 0x9b59b6, 0x3498db, 0xc5cdd7, 0xe91e63];
const beanColors = beanPalette.slice(0, 6);
const roundBeanColors = [
  { circle: 0xf04445, bean: 0xa51c2d },
  { circle: 0xf9e436, bean: 0xaa6500 },
  { circle: 0x42d66b, bean: 0x137332 },
  { circle: 0x8657e8, bean: 0x34186c },
  { circle: 0x32c6ff, bean: 0x08618b },
  { circle: 0xf1f2f5, bean: 0x8592a6 }
];

export class BootScene extends Scene {
  private failed = false;
  private loadingText!: GameObjects.Text;
  private progressBar!: GameObjects.Graphics;

  constructor() {
    super({ key: 'BootScene', active: true });
  }

  preload(): void {
    window.CoffeeRecovery?.stage('boot-scene-preload');
    configureDisplayCamera(this);
    const { width, height } = this.scale.displaySize;

    // Create loading UI
    this.createLoadingUI(width, height);

    this.failed = false;
    try {
      this.generateBeanTextures();
      this.generateSelectionTexture();
      this.load.image(`tile-${STORY_ITEM}`, storyItem);
      this.load.image(`tile-${ROW_CLEAR_ITEM}`, rowClearItem);
      this.load.image(`tile-${COLUMN_CLEAR_ITEM}`, columnClearItem);
      this.load.image(`tile-${BOMB_ITEM}`, bombItem);
    } catch (error) { this.showLoadError(error); }
    this.load.on('loaderror', () => this.showLoadError(new Error('Asset loading failed')));

    this.load.on('progress', this.updateProgress, this);
    this.load.on('complete', this.loadingComplete, this);
  }

  private createLoadingUI(width: number, height: number): void {
    // Background
    this.cameras.main.setBackgroundColor('#1a1a2e');

    // Title
    this.add.text(width / 2, height / 2 - 80, 'COFFEE MATCH', {
      fontFamily: 'Fredoka One, Nunito, cursive',
      fontSize: `${Math.min(48, width / 9)}px`,
      color: '#e8a87c',
      stroke: '#6f4e37',
      strokeThickness: 4
    }).setOrigin(0.5);

    this.add.text(width / 2, height / 2 - 20, t('Match-3 Demo'), {
      fontFamily: 'Nunito, sans-serif',
      fontSize: '24px',
      color: '#f5f0e8'
    }).setOrigin(0.5);

    const progressWidth = Math.min(320, width - 32);
    this.add.graphics().fillStyle(0x16213e, 1)
      .fillRoundedRect((width - progressWidth) / 2, height / 2 + 40, progressWidth, 20, 10);

    // Progress bar
    this.progressBar = this.add.graphics();

    // Loading text
    this.loadingText = this.add.text(width / 2, height / 2 + 100, t('Loading...'), {
      fontFamily: 'Nunito, sans-serif',
      fontSize: '18px',
      color: '#b8a99a'
    }).setOrigin(0.5);
  }

  private generateBeanTextures(): void {
    beanColors.forEach((color, index) => this.generateBeanTexture(`tile-beans-${index}`, color));
    roundBeanColors.forEach(({ circle, bean }, index) => this.generateBeanTexture(`tile-round-beans-${index}`, bean, circle));
    this.generateBeanTexture('tile-paused', 0xffffff);
  }

  private generateBeanTexture(key: string, color: number, circle?: number): void {
    const graphics = this.make.graphics();
    if (circle !== undefined) {
      graphics.fillStyle(circle).fillCircle(32, 32, 21);
      graphics.lineStyle(3, 0x1a1a2e).strokeCircle(32, 32, 21);
      graphics.fillStyle(0x1a1a2e).fillEllipse(32, 32, 31, 22);
    }
    graphics.fillStyle(color).fillEllipse(32, 32, 27, 18);
    graphics.lineStyle(3, 0x1a1a2e).lineBetween(23, 27, 41, 37);
    graphics.fillStyle(0xffffff, 0.2).fillEllipse(28, 28, 8, 8);
    graphics.generateTexture(key, 64, 64);
    graphics.destroy();
  }

  private generateSelectionTexture(): void {
    const highlight = this.make.graphics();
    highlight.lineStyle(4, 0xe8a87c, 1);
    highlight.strokeRoundedRect(2, 2, 60, 60, 10);
    highlight.generateTexture('selection-highlight', 64, 64);
    highlight.destroy();
  }

  private updateProgress(value: number): void {
    const { width, height } = this.scale.displaySize;
    if (this.failed) return;
    const barWidth = Math.min(320, width - 32) - 8;

    this.progressBar.clear();
    this.progressBar.fillStyle(0xe8a87c, 1);
    this.progressBar.fillRoundedRect(
      width / 2 - barWidth / 2,
      height / 2 + 44,
      barWidth * value,
      12,
      6
    );

    this.loadingText.setText(`${t('Loading...')} ${Math.round(value * 100)}%`);
  }

  private showLoadError(error: unknown): void {
    console.error('Unable to load game', error);
    this.failed = true;
    this.loadingText.setText(t('Loading failed. Tap to reload.'))
      .setInteractive({ useHandCursor: true })
      .once('pointerdown', () => window.location.reload());
  }

  private loadingComplete(): void {
    if (this.failed) return;
    // Keep the texture objects used by the board, preview and pause mask stable.
    const textures = this.textures;
    const tiles = beanColors.map((_, index) => textures.createCanvas(`tile-${index}`, 64, 64)!);
    const applyTileStyle = () => {
      const { tileStyle } = getPreferences();
      tiles.forEach((texture, index) => {
        const source = textures.get(`tile-${tileStyle}-${index}`).getSourceImage();
        texture.clear(0, 0, 64, 64, false).draw(0, 0, source as HTMLCanvasElement, false).refresh();
      });
    };
    applyTileStyle();
    this.game.events.on('tile-style-changed', applyTileStyle);
    window.CoffeeRecovery?.stage('boot-assets-ready');
    this.loadingText.setText(t('Ready!'));
    this.time.delayedCall(300, () => {
      this.scene.stop();
      this.game.events.emit('show-main-menu');
    });
  }
}
