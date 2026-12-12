import { Display, type GameObjects, type Scene } from 'phaser';
import type { HudMarkers } from '../levels/storyRule';
import { heartTexture } from './storyLives';

export function drawHudLock(scene: Scene, parent: GameObjects.Container, x: number, y: number, scale = 0.68): void {
  const lock = scene.add.graphics().setPosition(x, y - 3).setScale(scale);
  lock.lineStyle(4, 0xffffff).beginPath().arc(0, -4, 4, Math.PI, 0).strokePath();
  lock.lineStyle(2, 0x777982).beginPath().arc(0, -4, 4, Math.PI, 0).strokePath();
  lock.fillStyle(0x777982).fillRoundedRect(-7, -4, 14, 11, 2);
  lock.lineStyle(1.5, 0xffffff).strokeRoundedRect(-7, -4, 14, 11, 2);
  lock.fillStyle(0x333540).fillCircle(0, 1, 1.5);
  parent.add(lock);
}

export function drawHudMarkers(
  scene: Scene, parent: GameObjects.Container, strips: readonly HudMarkers[], width: number,
  texture: (tile: number) => string, reducedMotion: boolean,
): void {
  const gap = 7;
  const reserve = strips.find(strip => strip.right);
  const reserveStep = 24;
  const reserveWidth = (reserve?.count ?? 0) * reserveStep;
  const goals = strips.filter(strip => !strip.right);
  const count = goals.reduce((total, strip) => total + Math.min(strip.count, strip.columns ?? strip.count), 0);
  const goalWidth = width - reserveWidth - (reserve ? 24 : 0);
  const goalStep = Math.min(24, (goalWidth - gap * Math.max(0, goals.length - 1)) / Math.max(1, count));
  let left = 0;
  for (const strip of strips) {
    const columns = strip.columns ?? strip.count;
    const step = strip.right ? reserveStep : goalStep;
    const radius = step * 0.43;
    const start = strip.right ? width - reserveWidth : strip.symbol === 'skull' ? goalWidth - columns * step : left;
    for (let index = 0; index < strip.count; index++) {
      const x = start + (index % columns + 0.5) * step;
      const y = strip.right || strip.symbol === 'skull' ? 7 : Math.floor(index / columns) * 24;
      const state = strip.states?.[index] ?? (index < (strip.done ?? 0) ? 'done'
        : index < (strip.shown ?? strip.count) ? 'shown' : 'hidden');
      const item = scene.add.container(x, y);
      parent.add(item);
      if (state === 'hidden') {
        const outline = scene.add.graphics().lineStyle(1.5, 0xe4cfad, 0.8);
        if (strip.square) outline.strokeRoundedRect(-radius, -radius, radius * 2, radius * 2, 2);
        else outline.strokeCircle(0, 0, radius);
        item.add(outline);
        continue;
      }
      const icon = strip.symbol === 'heart'
        ? scene.add.image(0, 0, heartTexture(scene, true)).setDisplaySize(22, 22)
        : strip.symbol === 'skull' ? drawSkull(scene, radius)
        : scene.add.image(0, 0, texture(strip.tile!)).setDisplaySize(radius * 2, radius * 2);
      item.add(icon);
      if (index < (strip.spent ?? 0)) icon.setAlpha(0.24);
      if (strip.locked) drawHudLock(scene, item, 0, 0);
      if (state === 'done' || state === 'lost') {
        icon.setAlpha(0.55);
        const mark = scene.add.graphics();
        const color = state === 'done' ? 0x85f8a3 : 0xff676f;
        if (state === 'done') mark.fillStyle(0x12613a, 0.48).fillCircle(0, 0, radius);
        mark.lineStyle(Math.max(1.4, radius * 0.2), color, 0.92);
        const span = radius * 0.49;
        if (state === 'done') {
          mark.beginPath().moveTo(-span, 0).lineTo(-span * 0.25, span * 0.65)
            .lineTo(span, -span * 0.65).strokePath();
        } else {
          mark.lineBetween(-span, -span, span, span).lineBetween(-span, span, span, -span);
        }
        item.add(mark);
      }
      if (strip.final && index === strip.count - 1 && icon.type === 'Image') {
        const crown = icon as GameObjects.Image;
        if (reducedMotion) crown.setTint(0xffce84);
        else {
          const tween = scene.tweens.addCounter({ from: 0, to: 1, duration: 1600, repeat: -1, onUpdate: animation => {
            const phase = animation.getValue() ?? 0;
            const angle = phase * Math.PI * 8;
            crown.setPosition(Math.cos(angle), Math.sin(angle)).setRotation(Math.sin(angle) * 0.09);
            crown.setTint(Display.Color.HSVToRGB(phase, 0.32, 1).color);
          } });
          crown.once('destroy', () => tween.remove());
        }
      }
    }
    if (!strip.right) left += Math.min(columns, strip.count) * step + gap;
  }
}

function drawSkull(scene: Scene, radius: number): GameObjects.Graphics {
  return scene.add.graphics().setScale(radius / 10)
    .fillStyle(0xffffff).fillEllipse(0, -2, 19, 16).fillRoundedRect(-5, 1, 10, 8, 2)
    .fillStyle(0x16213e).fillCircle(-3.6, -2, 2.4).fillCircle(3.6, -2, 2.4)
    .fillTriangle(0, 0.9, -1.3, 3.6, 1.3, 3.6)
    .fillRect(-2, 6, 1, 3).fillRect(1, 6, 1, 3);
}
