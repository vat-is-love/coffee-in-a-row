import type { Scene } from 'phaser';

/** Keep scene coordinates in CSS pixels while rendering to the full backing buffer. */
export function configureDisplayCamera(scene: Scene): void {
  scene.cameras.main.setOrigin(0).setZoom(1 / scene.scale.zoom);
}
