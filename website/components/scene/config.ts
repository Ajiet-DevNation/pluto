import * as THREE from "three";

export const sceneConfig = {
  pathStart: -0.35,
  pathExtent: 1.43,
  pathSegments: 420,
  pathSides: 8,
  cameraHeight: 2.7,
  cameraDistance: 11,
  starCount: 420,
  rockCount: 16,
  maxPixelRatio: 2,
  frameInterval: 1000 / 45,
} as const;

export function positionAt(progress: number, target: THREE.Vector3): THREE.Vector3 {
  // Ease below the hero copy before climbing back to Pluto without a sharp dip.
  const entrance = Math.max(0, Math.min(1, (progress + 0.35) / 0.18));
  const rise = Math.max(0, Math.min(1, (progress + 0.17) / 0.17));
  const smooth = (value: number) => value * value * (3 - 2 * value);
  const heroY = progress < -0.17 ? -2 - 1.2 * smooth(entrance) : -3.2 + 7.2 * smooth(rise);
  return target.set(
    progress * 70,
    progress < 0 ? heroY : 4 * Math.cos(progress * 2.5 * Math.PI),
    3.5 * Math.sin(progress * 2.2 * Math.PI),
  );
}
