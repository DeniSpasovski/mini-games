import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from '@rstest/core';
import { Box3, Matrix4, Vector3 } from 'three';
import {
  DRIVER_BONES,
  codriverPose,
  codriverRig,
  buildCrew,
  crewSit,
  driverPose,
  driverRig,
} from '../../src/games/rally/assets/builders/crew';
import { BONE, BONES } from '../../src/games/rally/assets/builders/people-body';
import { wheelAt } from '../../src/games/rally/cars/shared/cockpit';
import { helmet } from '../../src/games/rally/assets/builders/crew-helmet';
import {
  PAINT_SIZE,
  paintSuit,
} from '../../src/games/rally/assets/builders/crew-suit-paint';
import { CREW_SUIT } from '../../src/games/rally/engine/crew-suit.data';
import { ALL_CARS } from '../../src/games/rally/cars';
import {
  crewLivery,
  liveryInfo,
  type CrewLivery,
  type CrewMotif,
} from '../../src/games/rally/cars/shared/livery';

const MOTIFS: CrewMotif[] = [
  'plain',
  'stripes',
  'slant',
  'split',
  'peaks',
  'swoosh',
  'checker',
];
const livery = (motif: CrewMotif): CrewLivery => ({
  main: '#1f4fb5',
  second: '#f2f2f2',
  third: '#f0c020',
  motif,
});
const tris = (parts: ReturnType<typeof buildCrew>): number =>
  parts.reduce(
    (n, p) =>
      n +
      (p.geometry.index?.count ?? p.geometry.getAttribute('position').count) /
        3,
    0,
  );

describe('rally crew in the seats', () => {
  const cars = ALL_CARS.filter((c) => c.model.cockpit);

  test('every car with a glazed cockpit model seats a crew', () => {
    expect(cars.length).toBeGreaterThan(10);
    for (const c of ALL_CARS)
      if (c.model.cockpit) expect(c.model.glass, c.id).toBeTruthy();
  });

  test('lowering the seats of an imported model moves its seats only', () => {
    for (const c of cars) {
      const { drop, parts } = c.model.cockpit!.seat;
      const file = `public/models/cars/${c.model.gltf?.file}`;
      if (!drop || !existsSync(file)) continue;
      const glb = readFileSync(file);
      const { materials } = JSON.parse(
        glb.subarray(20, 20 + glb.readUInt32LE(12)).toString(),
      ) as { materials: { name: string }[] };
      expect(parts?.length, c.id).toBeGreaterThan(0);
      for (const part of parts!) {
        expect(
          materials.map((m) => m.name),
          c.id,
        ).toContain(part);
        // The shell shares the seats' space: moving it holes the roof and drops the door cards below the sills.
        expect(part, c.id).not.toMatch(/^(body|trim|glass|interiorgrey)/);
      }
    }
  });

  test('driver on the wheel side, both under the roof, one size', () => {
    for (const c of cars) {
      const cp = c.model.cockpit!;
      const d = crewSit(cp, false);
      const k = crewSit(cp, true);
      expect(Math.sign(d.hip.x), c.id).toBe(Math.sign(cp.wheel.at[0]));
      expect(Math.sign(k.hip.x), c.id).toBe(-Math.sign(cp.wheel.at[0]));
      expect(d.scale, c.id).toBe(k.scale);
      expect(d.scale, c.id).toBeGreaterThanOrEqual(0.9);
      // Both sit back in their seats: the wheel comes to the driver (cockpit.wheel.pull), not the driver to the wheel.
      // Sat up, the driver's hips go a little further back into the seat than the slouched co-driver's.
      expect(d.hip.z - k.hip.z, c.id).toBeGreaterThan(-0.05);
      expect(d.hip.z - k.hip.z, c.id).toBeLessThan(0.06);
      for (const codriver of [false, true]) {
        const box = new Box3();
        for (const p of buildCrew(codriver, 1, {
          cockpit: cp,
          livery: livery('plain'),
        })) {
          p.geometry.computeBoundingBox();
          box.union(p.geometry.boundingBox!);
        }
        expect(box.max.y, c.id).toBeLessThanOrEqual(cp.roof);
        expect(box.min.y, c.id).toBeGreaterThan(0);
        expect(Math.abs(box.max.x) + Math.abs(box.min.x), c.id).toBeLessThan(2);
      }
    }
  });

  test('dressed for the livery: its own colours, a motif where it has graphics', () => {
    const of = (id: string): CrewLivery => {
      const def = ALL_CARS.find((c) => c.id === id)!;
      return crewLivery(def, liveryInfo(def, 0));
    };
    expect(of('fiesta').motif).toBe('peaks');
    expect(of('lancer_evo_6').motif).toBe('stripes');
    expect(of('subie_22b').motif).toBe('swoosh');
    const plain = of('peugeot_206');
    expect(plain.motif).toBe('plain');
    expect(plain.main).toBe(
      ALL_CARS.find((c) => c.id === 'peugeot_206')!.model.paints[0].base,
    );
    // Every livery gives a motif and three different colours.
    for (const c of ALL_CARS)
      c.model.paints.forEach((p, i) => {
        const lv = crewLivery(c, liveryInfo(c, i));
        const what = `${c.id} ${p.name}`;
        expect(MOTIFS, what).toContain(lv.motif);
        expect(lv.motif === 'plain', what).toBe(!p.design);
        expect(new Set([lv.main, lv.second, lv.third]).size, what).toBe(3);
      });
  });

  test('each suit design paints its graphics and leaves the name patches white', () => {
    const seen = new Set<string>();
    for (const c of cars)
      c.model.paints.forEach((_, i) => {
        const lv = crewLivery(c, liveryInfo(c, i));
        if (!lv.suit || seen.has(lv.suit)) return;
        seen.add(lv.suit);
        const data = paintSuit(lv);
        const texel = (u: number, v: number): number[] => {
          const at =
            Math.floor(v * PAINT_SIZE) * PAINT_SIZE +
            Math.floor(u * PAINT_SIZE);
          return [...data.subarray(at * 4, at * 4 + 3)];
        };
        for (const [u, v, w, h] of CREW_SUIT.labels)
          expect(texel(u + w / 2, v + h / 2), lv.suit).toEqual([255, 255, 255]);
        const colours = new Set<string>();
        for (let u = 0; u < 1; u += 0.013)
          for (let v = 0; v < 1; v += 0.013) colours.add(String(texel(u, v)));
        expect(colours.size, lv.suit).toBeGreaterThan(3);
      });
    expect(seen.size).toBe(11);
  });

  test('every motif stays within the triangle budget', () => {
    const cp = cars.find((c) => c.id === 'skoda_rally')!.model.cockpit!;
    for (const motif of MOTIFS)
      for (const codriver of [false, true]) {
        const of = (lod: number): number =>
          tris(
            buildCrew(codriver, lod, { cockpit: cp, livery: livery(motif) }),
          );
        expect(of(0), motif).toBeLessThan(30000);
        expect(of(1), motif).toBeLessThan(12000);
      }
  });

  test('helmet shell faces outward in every design', () => {
    for (const motif of MOTIFS) {
      const h = helmet(livery(motif), true);
      const p = h.shell.getAttribute('position');
      const n = h.shell.getAttribute('normal');
      let out = 0;
      for (let i = 0; i < p.count; i++)
        if (
          p.getX(i) * n.getX(i) +
            p.getY(i) * n.getY(i) +
            p.getZ(i) * n.getZ(i) >
          0
        )
          out++;
      // The modelled shell's recesses (eye port, vents) face a little inwards.
      expect(out / p.count, motif).toBeGreaterThan(0.95);
    }
  });

  test('rigged crew: posed at rest each figure is the built one', () => {
    for (const c of cars) {
      const cp = c.model.cockpit!;
      const lv = livery('slant');
      for (const codriver of [false, true]) {
        const built = buildCrew(codriver, 1, { cockpit: cp, livery: lv });
        const rigged = buildCrew(codriver, 1, {
          cockpit: cp,
          livery: lv,
          rigged: true,
        });
        const bones = Array.from({ length: DRIVER_BONES }, () => new Matrix4());
        if (codriver) codriverPose(codriverRig(cp), bones);
        else driverPose(driverRig(cp), 0, bones);
        rigged.forEach((part, k) => {
          const g = part.geometry;
          const pos = g.getAttribute('position');
          const want = built[k].geometry.getAttribute('position');
          expect(pos.count, c.id).toBe(want.count);
          const si = g.getAttribute('skinIndex');
          const sw = g.getAttribute('skinWeight');
          const p = new Vector3();
          const q = new Vector3();
          const sum = new Vector3();
          let worst = 0;
          for (let i = 0; i < pos.count; i++) {
            p.fromBufferAttribute(pos, i);
            sum.set(0, 0, 0);
            let w = 0;
            for (let j = 0; j < 4; j++) {
              const x = sw.getComponent(i, j);
              w += x;
              if (x > 0)
                sum.addScaledVector(
                  q.copy(p).applyMatrix4(bones[si.getComponent(i, j)]),
                  x,
                );
            }
            expect(Math.abs(w - 1), c.id).toBeLessThan(1e-4);
            worst = Math.max(
              worst,
              sum.distanceTo(q.fromBufferAttribute(want, i)),
            );
          }
          expect(worst, `${c.id} part ${k}`).toBeLessThan(1e-3);
        });
      }
    }
  });

  test('rigged driver: the hands stay on the rim and the wrists in the gloves through the lock', () => {
    for (const c of cars) {
      const cp = c.model.cockpit!;
      const rig = driverRig(cp);
      const bones = Array.from({ length: DRIVER_BONES }, () => new Matrix4());
      const hub = wheelAt(cp);
      let last = [0, 0];
      for (let a = -90; a <= 90; a += 15) {
        const angle = (a * Math.PI) / 180;
        const turned = driverPose(rig, angle, bones);
        rig.arms.forEach((arm, i) => {
          const tag = `${c.id} at ${a} deg, hand ${i}`;
          // With the wheel, never past it, and without a jump from one step to the next.
          expect(turned[i] * angle, tag).toBeGreaterThanOrEqual(0);
          expect(Math.abs(turned[i]), tag).toBeLessThanOrEqual(
            Math.abs(angle) + 1e-9,
          );
          if (a > -90)
            expect(Math.abs(turned[i] - last[i]), tag).toBeLessThan(0.45);
          // The fist stays round the rim.
          const at = arm.grip.at.clone().applyMatrix4(bones[BONES + i]);
          expect(Math.abs(at.distanceTo(hub) - cp.wheel.r), tag).toBeLessThan(
            0.004,
          );
          // The forearm ends in the glove's wrist.
          const glove = arm.wrist.clone().applyMatrix4(bones[BONES + i]);
          const wrist = arm.mid.clone().applyMatrix4(bones[BONE.foreL + i]);
          expect(glove.distanceTo(wrist), tag).toBeLessThan(0.006);
        });
        last = turned;
      }
    }
  });

  test('the hand goes to the levers and comes back to the rim', () => {
    for (const c of cars) {
      const cp = c.model.cockpit!;
      const rig = driverRig(cp);
      const bones = Array.from({ length: DRIVER_BONES }, () => new Matrix4());
      const { grips, hand } = rig.levers!;
      const arm = rig.arms[hand];
      // The levers are on the middle of the car, inside the reach of that arm.
      grips.forEach((g, brake) => {
        driverPose(rig, 0, bones, {
          breath: 0,
          bob: 0,
          sway: 0,
          lever: 1,
          brake,
        });
        const rest = (p: Vector3): Vector3 =>
          p.applyMatrix4(
            rig.place
              .clone()
              .invert()
              .multiply(bones[BONES + hand]),
          );
        expect(rest(arm.grip.at.clone()).distanceTo(g.at), c.id).toBeLessThan(
          1e-4,
        );
        const glove = arm.wrist.clone().applyMatrix4(bones[BONES + hand]);
        const wrist = arm.mid.clone().applyMatrix4(bones[BONE.foreL + hand]);
        expect(glove.distanceTo(wrist), c.id).toBeLessThan(0.02);
      });
    }
  });

  test('the co-driver keeps both hands on the notes while thrown about', () => {
    for (const c of cars) {
      const rig = codriverRig(c.model.cockpit!);
      const bones = Array.from({ length: DRIVER_BONES }, () => new Matrix4());
      for (const [pitch, roll, page] of [
        [0.2, 0, 0],
        [-0.06, 0.17, 0],
        [0.1, -0.17, 0.4],
      ]) {
        codriverPose(rig, bones, {
          breath: 0,
          bob: 0,
          sway: 0,
          pitch,
          roll,
          page,
          glance: 1,
        });
        rig.arms.forEach((arm, i) => {
          const glove = arm.wrist.clone().applyMatrix4(bones[BONES + i]);
          const wrist = arm.mid.clone().applyMatrix4(bones[BONE.foreL + i]);
          expect(glove.distanceTo(wrist), `${c.id} hand ${i}`).toBeLessThan(
            0.02,
          );
        });
      }
    }
  });
});
