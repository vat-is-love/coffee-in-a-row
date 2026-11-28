import type { Textures } from 'phaser';
import type { StoryIcon } from '../levels/storyGoal';

const roundedSquare = 'M19 7 H45 A12 12 0 0 1 57 19 V45 A12 12 0 0 1 45 57 H19 A12 12 0 0 1 7 45 V19 A12 12 0 0 1 19 7 Z';

export function drawStoryIcon(texture: Textures.CanvasTexture, icon: StoryIcon, useRound: boolean): void {
  const round = useRound ? icon.round : undefined;
  const ctx = texture.context;
  ctx.clearRect(0, 0, 64, 64);
  const outline = new Path2D(icon.shape === 'rounded-square' ? roundedSquare : undefined);
  if (!icon.shape) outline.arc(32, 32, 27, 0, Math.PI * 2);
  ctx.fillStyle = round?.color ?? icon.color;
  ctx.fill(outline);
  ctx.strokeStyle = round?.ink ?? '#252039';
  ctx.lineWidth = round ? 3 : 2;
  ctx.stroke(outline);
  const vector = round ?? ('path' in icon ? icon : undefined);
  if (vector) {
    ctx.fillStyle = round?.ink ?? '#eff6ff';
    ctx.fill(new Path2D(vector.path), 'evenodd');
  } else if ('glyph' in icon) {
    ctx.font = '34px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff';
    ctx.fillText(icon.glyph, 32, 34, 48);
  }
  texture.refresh();
}
