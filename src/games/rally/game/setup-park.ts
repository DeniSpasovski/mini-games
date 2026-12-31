/**
 * The setup screen's scene round the turntable car: the worn mat, the four axle stands the car goes up on for a tyre
 * change and, above Low graphics, the service park (`setup-park-layout.ts`) built from the stages' own assets.
 */
import {
  type BufferGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  Quaternion,
  Vector3,
} from 'three';
import { jackStand, loadSimready } from '../assets/builders/simready';
import { getAssetMeta } from '../assets/catalog';
import { getAsset, hasAsset, requestAsset } from '../assets/library';
import { canRequestPerson } from '../assets/people-pool';
import { createServiceMat } from './service-mat';
import {
  parkLayout,
  type CarSize,
  type ParkItem,
  type SetupShot,
  shownIn,
  turnsWithView,
} from './setup-park-layout';

const Y = new Vector3(0, 1, 0);
const ONE = new Vector3(1, 1, 1);
/** Further from the car than this (m), the park is background. */
const FAR = 7.5;
const isFar = (it: ParkItem): boolean => Math.hypot(it.x, it.z) > FAR;

export class SetupPark {
  readonly group = new Group();
  /** Resolves once everything is in the group. */
  readonly ready: Promise<void>;
  private mat: Mesh;
  /** The four axle stands, in the order of `standSpots`. */
  private stands: Group[] = [];
  private standGeometries: BufferGeometry[] = [];
  private standTop = 1;
  private instanced: InstancedMesh[] = [];
  /** The park round the car's mechanics: behind the car from the camera, however the car is turned (`setSpin`). */
  private around = new Group();
  /** One group per kind of item that comes and goes with the shot (`setShot`), by `ParkItem` flags. */
  private groups = new Map<string, { group: Group; like: ParkItem }>();
  private shot: SetupShot = 'park';
  private disposed = false;

  /** Where the stands go: under the sills, inboard of each wheel and towards the middle of the car. */
  readonly standSpots: [number, number][];

  /** `full`: with the crew, kit and trucks; else only the mat and the stands. */
  constructor(car: CarSize, team: number, full: boolean, anisotropy: number) {
    this.mat = createServiceMat(car, anisotropy);
    this.group.add(this.mat, this.around);
    const x = car.halfTrack - 0.2;
    this.standSpots = [car.frontZ - 0.55, car.rearZ + 0.55].flatMap(
      (z): [number, number][] => [
        [x, z],
        [-x, z],
      ],
    );
    this.ready = this.build(full ? parkLayout(car, team) : []);
  }

  private async build(items: ParkItem[]): Promise<void> {
    await loadSimready(
      ...(items.length ? (['park', 'yard'] as const) : (['park'] as const)),
    );
    if (this.disposed) return;
    this.buildStands();
    const groups = new Map<string, ParkItem[]>();
    for (const it of items) {
      const key = [
        it.asset,
        it.variant,
        it.near,
        it.gearOnly,
        isFar(it),
      ].join();
      const g = groups.get(key);
      if (g) g.push(it);
      else groups.set(key, [it]);
    }
    // The tents and trucks first: the people take a moment each to build, and the park shouldn't stand empty.
    const order = [...groups.values()].sort(
      (a, b) =>
        Number(canRequestPerson(a[0].asset)) -
        Number(canRequestPerson(b[0].asset)),
    );
    for (const list of order) {
      const { asset, variant } = list[0];
      // Out in the blur and past the sun map: a level down, and no shadow.
      const far = isFar(list[0]);
      const lod = far ? Math.min(1, getAssetMeta(asset).lods.length - 1) : 0;
      const into = this.groupOf(list[0]);
      // People build in their worker where there is one: a dozen of them would stall the menu for a second.
      await new Promise<void>((done) => {
        if (
          hasAsset(asset, variant, lod) ||
          !requestAsset(asset, variant, lod, done)
        )
          done();
      });
      if (this.disposed) return;
      for (const part of getAsset(asset, variant, lod).parts) {
        const mesh = new InstancedMesh(
          part.geometry,
          part.material,
          list.length,
        );
        const m = new Matrix4();
        const q = new Quaternion();
        list.forEach((it, i) =>
          mesh.setMatrixAt(
            i,
            m.compose(
              new Vector3(it.x, 0, it.z),
              q.setFromAxisAngle(Y, it.rotY),
              ONE,
            ),
          ),
        );
        mesh.computeBoundingSphere();
        mesh.castShadow = !far;
        mesh.receiveShadow = true;
        this.instanced.push(mesh);
        into.add(mesh);
      }
    }
  }

  private groupOf(it: ParkItem): Group {
    const turns = turnsWithView(it);
    const key = [turns, it.near, it.gearOnly].join();
    let g = this.groups.get(key);
    if (!g) {
      g = { group: new Group(), like: it };
      g.group.visible = shownIn(it, this.shot);
      (turns ? this.around : this.group).add(g.group);
      this.groups.set(key, g);
    }
    return g.group;
  }

  private buildStands(): void {
    const { parts } = jackStand();
    let top = 0;
    for (const p of parts) {
      p.geometry.computeBoundingBox();
      top = Math.max(top, p.geometry.boundingBox!.max.y);
      this.standGeometries.push(p.geometry);
    }
    this.standTop = top;
    for (const [x, z] of this.standSpots) {
      const stand = new Group();
      stand.position.set(x, 0, z);
      stand.visible = false;
      for (const p of parts) {
        const mesh = new Mesh(p.geometry, p.material);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        stand.add(mesh);
      }
      this.stands.push(stand);
      this.group.add(stand);
    }
  }

  /** Who is in the picture for `shot` (`shownIn`). */
  setShot(shot: SetupShot): void {
    this.shot = shot;
    for (const { group, like } of this.groups.values())
      group.visible = shownIn(like, shot);
  }

  /** The camera has gone `yaw` (rad) round from the shot's own view: the park goes with it. */
  setSpin(yaw: number): void {
    this.around.rotation.y = yaw;
  }

  /** Stand `i` (`standSpots`) stands `heights[i]` m tall (0 = put away: the car is on its wheels). */
  setStands(heights: readonly number[]): void {
    this.stands.forEach((s, i) => {
      s.visible = heights[i] > 0;
      s.scale.y = Math.max(0.01, heights[i] / this.standTop);
    });
  }

  dispose(): void {
    this.disposed = true;
    this.group.removeFromParent();
    // (the props' geometries and materials are the asset library's, shared with the stages)
    for (const m of this.instanced) m.dispose();
    for (const g of this.standGeometries) g.dispose();
    this.mat.geometry.dispose();
    const material = this.mat.material as import('three').MeshStandardMaterial;
    material.map?.dispose();
    material.dispose();
  }
}
