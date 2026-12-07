import type { Scene } from 'phaser';
import type { StoryBoardWalker } from '../levels/story';

const frameMs = 125;
const stepMs = frameMs * 3;
const textureKey = 'story-board-walker';

export function createBoardWalker(scene: Scene, config: StoryBoardWalker, reducedMotion: boolean) {
  const sprite = scene.add.image(0, 0, '__DEFAULT').setOrigin(0.5, 1).setVisible(false);
  const image = new Image();
  let ready = false;
  let left = 0;
  let right = 0;
  let direction = 1;
  let pause = 450;
  let walking = 0;
  let phase = 0;

  image.onload = () => {
    const { frameWidth, frameHeight } = config;
    if (image.width !== frameWidth * 3 || image.height !== frameHeight * 2) return;
    ready = !!scene.textures.addSpriteSheet(textureKey, image, { frameWidth, frameHeight });
    if (ready) sprite.setTexture(textureKey, 0).setVisible(sprite.scaleY > 0);
  };
  image.src = config.source;
  scene.events.once('shutdown', () => {
    image.onload = null;
    if (ready) scene.textures.remove(textureKey);
  });

  return {
    layout(x: number, width: number, top: number, bottom: number) {
      const height = Math.max(0, Math.min(104, bottom - top));
      const scale = height / config.frameHeight;
      const inset = Math.min(width / 2, 12 + config.frameWidth * scale / 2);
      left = x + inset;
      right = x + width - inset;
      sprite.setScale(scale).setPosition(sprite.x ? Math.max(left, Math.min(right, sprite.x)) : x + width / 2, bottom)
        .setVisible(ready && height > 0);
    },
    update(delta: number) {
      if (!ready || reducedMotion || !sprite.visible || left === right) return;
      if (pause > 0) {
        pause -= delta;
        return;
      }
      if (walking === 0) {
        const stride = sprite.displayHeight * 0.26;
        direction = sprite.x - left < stride ? 1 : right - sprite.x < stride ? -1 : Math.random() < 0.5 ? -1 : 1;
        walking = (2 + Math.floor(Math.random() * 4)) * stepMs;
        sprite.setFlipX(direction < 0);
      }
      const elapsed = Math.min(delta, walking);
      const next = sprite.x + direction * elapsed * sprite.displayHeight * 0.26 / stepMs;
      sprite.x = Math.max(left, Math.min(right, next));
      phase = (phase + elapsed) % (frameMs * 6);
      walking -= elapsed;
      if (walking === 0 || next !== sprite.x) {
        walking = 0;
        pause = 350 + Math.random() * 750;
        phase = Math.round(phase / stepMs) * stepMs % (frameMs * 6);
      }
      sprite.setFrame(Math.floor(phase / frameMs));
    }
  };
}
