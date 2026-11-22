import type { Textures } from 'phaser';
import type { StoryIcon } from '../levels/storyGoal';

export function addStoryIcon(textures: Textures.TextureManager, key: string, icon: StoryIcon): void {
  const texture = textures.createCanvas(key, 64, 64)!;
  const ctx = texture.context;
  ctx.beginPath();
  ctx.arc(32, 32, 27, 0, Math.PI * 2);
  ctx.fillStyle = icon.color;
  ctx.fill();
  ctx.strokeStyle = '#252039';
  ctx.lineWidth = 2;
  ctx.stroke();
  if ('path' in icon) {
    ctx.fillStyle = '#eff6ff';
    ctx.fill(new Path2D(icon.path), 'evenodd');
  } else {
    ctx.font = '34px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff';
    ctx.fillText(icon.glyph, 32, 34, 48);
  }
  texture.refresh();
}
