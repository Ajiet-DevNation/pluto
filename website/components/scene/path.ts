import * as THREE from "three";
import { positionAt, sceneConfig } from "./config";

type Track = <T extends THREE.BufferGeometry | THREE.Material>(resource: T) => T;

export function createPath(scene: THREE.Scene, track: Track) {
  const { pathStart, pathExtent, pathSegments, pathSides } = sceneConfig;
  const points = Array.from({ length: pathSegments + 1 }, (_, i) =>
    positionAt(pathStart + (i / pathSegments) * pathExtent, new THREE.Vector3()),
  );
  const curve = new THREE.CatmullRomCurve3(points, false, "catmullrom", 0.05);

  function tube(radius: number, color: number, opacity: number) {
    const mesh = new THREE.Mesh(
      track(new THREE.TubeGeometry(curve, pathSegments, radius, pathSides, false)),
      track(new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false })),
    );
    scene.add(mesh);
    return mesh;
  }

  tube(0.075, 0x8f77e6, 0.04);
  tube(0.022, 0xc0aaff, 0.75);
}
