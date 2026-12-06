import type { Textures } from 'phaser';
import type { StoryTileImage } from '../levels/story';
import type { StoryIcon } from '../levels/storyGoal';

const roundedSquare = 'M19 7 H45 A12 12 0 0 1 57 19 V45 A12 12 0 0 1 45 57 H19 A12 12 0 0 1 7 45 V19 A12 12 0 0 1 19 7 Z';

const tileImages = new Map<string, HTMLImageElement>();

export async function prepareStoryTileImages(images: StoryTileImage[]): Promise<void> {
  const sources = images.flatMap(image => typeof image === 'string' ? [image] : [image.desktop, image.mobile]);
  await Promise.all([...new Set(sources)].map(async source => {
    if (tileImages.has(source)) return;
    const image = new Image();
    image.src = source;
    await image.decode();
    tileImages.set(source, image);
  }));
}

export function createStoryTileTexture(textures: Textures.TextureManager, key: string, source: string): Textures.CanvasTexture {
  const image = tileImages.get(source)!;
  const { naturalWidth: width, naturalHeight: height } = image;
  const texture = textures.createCanvas(key, width, height)!;
  const insetX = width * 0.05;
  const insetY = height * 0.05;
  texture.context.drawImage(image, insetX, insetY, width - 2 * insetX, height - 2 * insetY);
  texture.refresh();
  return texture;
}

export function drawStoryIcon(
  texture: Textures.CanvasTexture, icon: StoryIcon, split?: { y: number; top: boolean }
): void {
  const appearance = icon.round ?? icon;
  const { color, ink } = appearance;
  const ctx = texture.context;
  ctx.clearRect(0, 0, 64, 64);
  if (icon.shape === 'none' && 'path' in appearance) {
    const path = new Path2D(appearance.path);
    ctx.fillStyle = color;
    ctx.fill(path, 'evenodd');
    ctx.strokeStyle = ink ?? '#252039';
    ctx.lineWidth = 2;
    ctx.stroke(path);
    texture.refresh();
    return;
  }
  const outline = new Path2D(icon.shape === 'rounded-square' ? roundedSquare : undefined);
  if (!icon.shape) outline.arc(32, 32, 27, 0, Math.PI * 2);
  if (!split?.top) {
    ctx.fillStyle = color;
    ctx.fill(outline);
    ctx.strokeStyle = ink ?? '#252039';
    ctx.lineWidth = ink ? 3 : 2;
    ctx.stroke(outline);
  }
  ctx.save();
  if (split) {
    ctx.beginPath();
    ctx.rect(0, split.top ? 0 : split.y, 64, split.top ? split.y : 64 - split.y);
    ctx.clip();
  }
  if ('path' in appearance) {
    ctx.fillStyle = ink ?? '#eff6ff';
    ctx.fill(new Path2D(appearance.path), 'evenodd');
  } else {
    ctx.font = '34px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff';
    ctx.fillText(appearance.glyph, 32, 34, 48);
  }
  ctx.restore();
  texture.refresh();
}
