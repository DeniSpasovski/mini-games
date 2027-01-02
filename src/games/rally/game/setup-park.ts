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
  type Object3D,
  Quaternion,
  type SkinnedMesh,
  Vector3,
} from 'three';
import { jackStand, loadSimready } from '../assets/builders/simready';
import { loadVehicles, VEHICLE_ASSETS } from '../assets/builders/vehicle-data';
import { getAssetMeta } from '../assets/catalog';
import { getAsset, hasAsset, requestAsset } from '../assets/library';
import { canRequestPerson } from '../assets/people-pool';
import { createServiceMat } from './service-mat';
import { SideProfile } from './setup-clearance';
import {
  parkLayout,
  type CarSize,
  type ParkItem,
  type SetupShot,
  shownIn,
  givesWay,
  inTheWay,
  type Footprint,
} from './setup-park-layout';

const Y = new Vector3(0, 1, 0);
const ONE = new Vector3(1, 1, 1);
const GONE = new Matrix4().makeScale(0, 0, 0);
/** Further from the car than this (m), the park is background. */
const FAR = 7.5;
const isFar = (it: ParkItem): boolean => Math.hypot(it.x, it.z) > FAR;
const placed = (it: ParkItem): Matrix4 =>
  new Matrix4().compose(
    new Vector3(it.x, 0, it.z),
    new Quaternion().setFromAxisAngle(Y, it.rotY),
    ONE,
  );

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
  /** What is left out while it stands in the camera's way (`setView`). */
  private movable: {
    item: ParkItem;
    foot: Footprint;
    at: Matrix4;
    meshes: InstancedMesh[];
    index: number;
    hidden: boolean;
  }[] = [];
  private view?: [number, number];
  /** One group per kind of item that comes and goes with the shot (`setShot`), by `ParkItem` flags. */
  private groups = new Map<string, { group: Group; like: ParkItem }>();
  private shot: SetupShot = 'park';
  private disposed = false;
  /** The mechanics kneeling at the car, and the car they make way for (`clearCar`). */
  private kneelers: { items: ParkItem[]; meshes: InstancedMesh[] }[] = [];
  private profile?: SideProfile;

  /** Where the stands go: under the sills, inboard of each wheel and towards the middle of the car. */
  readonly standSpots: [number, number][];

  /** `full`: with the crew, kit and trucks; else only the mat and the stands. */
  constructor(
    private car: CarSize,
    team: number,
    full: boolean,
    anisotropy: number,
  ) {
    this.mat = createServiceMat(car, anisotropy);
    this.group.add(this.mat);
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
    await Promise.all([
      loadSimready(
        ...(items.length ? (['park', 'yard'] as const) : (['park'] as const)),
      ),
      // (no stage is loaded here: its lorries come from no map)
      loadVehicles(...items.flatMap((it) => VEHICLE_ASSETS[it.asset] ?? [])),
    ]);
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
      const meshes: InstancedMesh[] = [];
      for (const part of getAsset(asset, variant, lod).parts) {
        const mesh = new InstancedMesh(
          part.geometry,
          part.material,
          list.length,
        );
        list.forEach((it, i) => mesh.setMatrixAt(i, placed(it)));
        mesh.computeBoundingSphere();
        mesh.castShadow = !far;
        mesh.receiveShadow = true;
        this.instanced.push(mesh);
        meshes.push(mesh);
        into.add(mesh);
      }
      if (givesWay(list[0])) this.addMovable(list, meshes);
      if (asset === 'mechanic' && !list[0].gearOnly) {
        const kneeler = { items: list, meshes };
        this.kneelers.push(kneeler);
        this.standBack(kneeler);
      }
    }
  }

  /**
   * Stand the kneeling mechanics clear of the car in the showroom. `lifted`: how high the car stands now; `lift`: how
   * high its stands may take it.
   */
  clearCar(car: Object3D, lifted: number, lift: number): void {
    const profile = new SideProfile(lift);
    const p = [new Vector3(), new Vector3(), new Vector3()];
    const m = new Matrix4();
    car.updateMatrixWorld(true);
    car.traverseVisible((o) => {
      const mesh = o as InstancedMesh;
      // (the crew in the seats are skinned, and well inside)
      if (!mesh.isMesh || (o as SkinnedMesh).isSkinnedMesh) return;
      const pos = mesh.geometry.getAttribute('position');
      const index = mesh.geometry.index;
      const n = index ? index.count : pos.count;
      for (let k = 0; k < (mesh.isInstancedMesh ? mesh.count : 1); k++) {
        if (mesh.isInstancedMesh) {
          mesh.getMatrixAt(k, m);
          m.premultiply(mesh.matrixWorld);
        } else m.copy(mesh.matrixWorld);
        for (let i = 0; i < n; i += 3) {
          p.forEach((v, j) => {
            v.fromBufferAttribute(pos, index ? index.getX(i + j) : i + j);
            v.applyMatrix4(m).y -= lifted;
          });
          profile.add(p[0], p[1], p[2]);
        }
      }
    });
    this.profile = profile;
    for (const k of this.kneelers) this.standBack(k);
  }

  private standBack({ items, meshes }: SetupPark['kneelers'][number]): void {
    const profile = this.profile;
    if (!profile) return;
    items.forEach((it, i) => {
      const m = placed(it);
      const side = Math.sign(it.x);
      const p = new Vector3();
      const off = profile.standOff(
        (function* () {
          for (const mesh of meshes) {
            const pos = mesh.geometry.getAttribute('position');
            for (let v = 0; v < pos.count; v++)
              yield p.fromBufferAttribute(pos, v).applyMatrix4(m);
          }
        })(),
        side,
      );
      m.elements[12] += side * off;
      for (const mesh of meshes) mesh.setMatrixAt(i, m);
    });
    for (const mesh of meshes) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  }

  private addMovable(list: ParkItem[], meshes: InstancedMesh[]): void {
    // The first part is the thing itself: a truck's awning and stripes come after it, and one sees under an awning.
    const { geometry } = meshes[0];
    geometry.computeBoundingBox();
    const box = geometry.boundingBox!;
    const mid = box.getCenter(new Vector3());
    const size = box.getSize(new Vector3());
    list.forEach((it, index) => {
      const at = placed(it);
      const c = mid.clone().applyMatrix4(at);
      const m = {
        item: it,
        foot: {
          x: c.x,
          z: c.z,
          hx: size.x / 2,
          hz: size.z / 2,
          rotY: it.rotY,
        },
        at,
        meshes,
        index,
        hidden: false,
      };
      this.movable.push(m);
      if (this.view) this.give(m, ...this.view);
    });
  }

  private give(m: SetupPark['movable'][number], x: number, z: number): void {
    const hidden = inTheWay(m.item, m.foot, x, z, this.car);
    if (hidden === m.hidden) return;
    m.hidden = hidden;
    for (const mesh of m.meshes) {
      mesh.setMatrixAt(m.index, hidden ? GONE : m.at);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  private groupOf(it: ParkItem): Group {
    const key = [it.near, it.gearOnly].join();
    let g = this.groups.get(key);
    if (!g) {
      g = { group: new Group(), like: it };
      g.group.visible = shownIn(it, this.shot);
      this.group.add(g.group);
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

  /** The camera stands over (x, z): what is now between it and the car is left out. */
  setView(x: number, z: number): void {
    this.view = [x, z];
    for (const m of this.movable) this.give(m, x, z);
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
