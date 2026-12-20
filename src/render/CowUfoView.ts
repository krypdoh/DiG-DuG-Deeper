import * as THREE from 'three';
import { toWorldX, toWorldY } from '../core/constants';
import type { CowUfo } from '../entities/CowUfo';
import { lambert, unitBox, voxelMesh } from './VoxelModel';
import { cowVoxels, ufoVoxels } from './models/cowUfo';
import type { View } from './Views';

const COW_VOX = 0.062;
const UFO_VOX = 0.058;
const ORIGIN = { x: 0, y: 0 };
const YAW = 0.55;
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Voxel cow, saucer, tractor beam, and light-speed streak for the surface easter egg. */
export class CowUfoView implements View {
  readonly root = new THREE.Group();
  private readonly cowFlip = new THREE.Group();
  private readonly cowWalkA: THREE.InstancedMesh;
  private readonly cowWalkB: THREE.InstancedMesh;
  private readonly cowGraze: THREE.InstancedMesh;
  private readonly ufo: THREE.InstancedMesh;
  private readonly beam: THREE.Mesh;
  private readonly streak: THREE.Mesh;
  private readonly cowMat = lambert();
  private readonly ufoMat = lambert(0x102030);

  constructor() {
    this.cowWalkA = voxelMesh(cowVoxels(0), COW_VOX, this.cowMat, ORIGIN);
    this.cowWalkB = voxelMesh(cowVoxels(1), COW_VOX, this.cowMat, ORIGIN);
    this.cowGraze = voxelMesh(cowVoxels(2), COW_VOX, this.cowMat, ORIGIN);
    this.cowFlip.add(this.cowWalkA, this.cowWalkB, this.cowGraze);
    this.cowFlip.position.z = 0.12;
    this.cowFlip.rotation.y = -YAW;

    this.ufo = voxelMesh(ufoVoxels(), UFO_VOX, this.ufoMat, ORIGIN);
    this.ufo.position.z = 0.2;

    this.beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.55, 1, 10, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x9cff7a,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.beam.frustumCulled = false;

    this.streak = new THREE.Mesh(
      unitBox,
      new THREE.MeshBasicMaterial({ color: 0xe8f6ff, transparent: true, opacity: 0, depthWrite: false }),
    );
    this.streak.frustumCulled = false;

    this.root.add(this.cowFlip, this.ufo, this.beam, this.streak);
    this.root.visible = false;
  }

  update(show: CowUfo, alpha: number, tick: number): void {
    this.root.visible = show.active;
    if (!show.active) return;

    const cowX = toWorldX(lerp(show.cowPx, show.cowX, alpha) + 8);
    const cowY = toWorldY(lerp(show.cowPy, show.cowY, alpha) + 10);
    this.cowFlip.visible = show.cowVisible;
    this.cowFlip.position.set(cowX, cowY + 0.18, 0);
    const grazing = show.phase === 'graze' || (show.phase === 'beam' && show.lift < 0.08);
    const walkFrame = Math.floor(show.animT / 8) % 2;
    this.cowWalkA.visible = show.cowVisible && !grazing && walkFrame === 0;
    this.cowWalkB.visible = show.cowVisible && !grazing && walkFrame === 1;
    this.cowGraze.visible = show.cowVisible && grazing;
    const bob = show.phase === 'walk' ? Math.sin(show.animT * 0.45) * 0.03 : 0;
    this.cowFlip.position.y += bob;
    const shrink = 1 - show.lift * 0.55;
    this.cowFlip.scale.setScalar(shrink);
    this.cowFlip.rotation.z = show.lift * 0.35;

    const ufoX = toWorldX(lerp(show.ufoPx, show.ufoX, alpha) + 8);
    const ufoY = toWorldY(lerp(show.ufoPy, show.ufoY, alpha) + 8);
    this.ufo.visible = show.ufoVisible;
    this.ufo.position.set(ufoX, ufoY + 0.55, 0.15);
    this.ufo.rotation.y = tick * 0.08;
    this.ufo.scale.set(1 + show.warp * 2.4, 1 - show.warp * 0.35, 1 - show.warp * 0.2);

    const beamOn = show.beam > 0.02 && show.cowVisible;
    this.beam.visible = beamOn;
    const beamMat = this.beam.material as THREE.MeshBasicMaterial;
    beamMat.opacity = beamOn ? 0.22 + show.beam * 0.28 + Math.sin(tick * 0.4) * 0.06 : 0;
    const top = ufoY + 0.2;
    const bot = cowY + 0.1;
    const h = Math.max(0.2, top - bot);
    this.beam.position.set((ufoX + cowX) / 2, (top + bot) / 2, 0.18);
    this.beam.scale.set(1, h, 1);

    const streakOn = show.phase === 'depart';
    this.streak.visible = streakOn;
    const streakMat = this.streak.material as THREE.MeshBasicMaterial;
    streakMat.opacity = streakOn ? 0.7 * (1 - show.phaseT / 36) : 0;
    this.streak.position.set(ufoX - 1.6, ufoY + 0.55, 0.1);
    this.streak.scale.set(3.2 + show.warp * 4, 0.12, 0.12);
  }

  dispose(): void {
    this.beam.geometry.dispose();
    this.root.traverse((c) => {
      if (c instanceof THREE.InstancedMesh) c.dispose();
      if (c instanceof THREE.Mesh) {
        const m = c.material;
        if (Array.isArray(m)) m.forEach((x) => x.dispose());
        else m.dispose();
      }
    });
  }
}
