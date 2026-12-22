import { describe, expect, test } from '@rstest/core';
import {
  BufferAttribute,
  BufferGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
} from 'three';
import {
  clipPieces,
  collectRoadPieces,
  inspectRoad,
  type IssueKind,
  type PieceKind,
  type RoadPiece,
  surfacesAt,
} from '../../src/games/rally/world/road-inspect';

type V = [number, number, number];

/** A piece from quads (x0, z0, x1, z1, height at each corner or one height), each split as the terrain is, facing up. */
function piece(
  name: string,
  kind: PieceKind,
  quads: [
    number,
    number,
    number,
    number,
    number | [number, number, number, number],
  ][],
  extra: [V, V, V][] = [],
): RoadPiece {
  const pos: number[] = [];
  const idx: number[] = [];
  const at = new Map<string, number>();
  const v = (p: V) => {
    const k = p.join(',');
    let i = at.get(k);
    if (i === undefined) {
      i = pos.length / 3;
      pos.push(...p);
      at.set(k, i);
    }
    return i;
  };
  for (const [x0, z0, x1, z1, h] of quads) {
    const [h00, h01, h11, h10] = typeof h === 'number' ? [h, h, h, h] : h;
    const a = v([x0, h00, z0]);
    const b = v([x0, h01, z1]);
    const c = v([x1, h11, z1]);
    const d = v([x1, h10, z0]);
    idx.push(a, b, c, a, c, d);
  }
  for (const t of extra) idx.push(...t.map(v));
  return {
    name,
    kind,
    path: name,
    doubleSided: false,
    positions: Float32Array.from(pos),
    indices: Uint32Array.from(idx),
  };
}

const kinds = (
  pieces: RoadPiece[],
  groundAt?: (x: number, z: number) => number,
) => [...new Set(inspectRoad(pieces, { groundAt }).map((i) => i.kind))].sort();
const flat = () => -1;

describe('road mesh inspector', () => {
  test('clean: two pieces sharing their edge vertices', () => {
    const a = piece('a', 'stage', [[0, 0, 4, 6, 0]]);
    const b = piece('b', 'network', [[4, 0, 9, 6, 0]]);
    expect(inspectRoad([a, b], { groundAt: flat })).toEqual([]);
  });

  test('clean: an outer road edge and a kerbed island in the paving', () => {
    // a ring of paving round a 2 x 2 m island (its own piece, raised), on low ground
    const road = piece('road', 'stage', [
      [0, 0, 6, 2, 0],
      [0, 4, 6, 6, 0],
      [0, 2, 2, 4, 0],
      [4, 2, 6, 4, 0],
    ]);
    const isl = piece('island', 'island', [[2, 2, 4, 4, 0.15]]);
    expect(inspectRoad([road, isl], { groundAt: flat })).toEqual([]);
  });

  test('crack: one piece whose two halves do not share their vertices', () => {
    const p = piece('p', 'stage', [[0, 0, 3, 4, 0]]);
    const q = piece('q', 'stage', [[3, 0, 6, 4, 0.004]]);
    const one: RoadPiece = {
      ...p,
      positions: Float32Array.from([...p.positions, ...q.positions]),
      indices: Uint32Array.from([
        ...p.indices,
        ...[...q.indices].map((i) => i + p.positions.length / 3),
      ]),
    };
    const issues = inspectRoad([one]);
    expect(issues.map((i) => i.kind)).toContain('crack');
    const c = issues.find((i) => i.kind === 'crack')!;
    expect(c.size).toBeCloseTo(0.004, 3);
    expect(c.pieces).toEqual(['p']);
  });

  test('no crack: other paving lies right under the gap', () => {
    const p = piece('p', 'stage', [
      [0, 0, 3, 4, 0],
      [3.03, 0, 6, 4, 0],
    ]);
    const under = piece('u', 'landmark', [[2, 0, 4, 4, -0.012]]);
    expect(inspectRoad([p]).map((i) => i.kind)).toContain('crack');
    expect(inspectRoad([p, under]).map((i) => i.kind)).not.toContain('crack');
  });

  test('unjoined + overlap: two pieces laid over each other', () => {
    const a = piece('a', 'stage', [[0, 0, 4, 6, 0]]);
    const b = piece('b', 'landmark', [[3.5, 0, 8, 6, 0.01]]);
    const got = kinds([a, b], flat);
    expect(got).toContain('unjoined');
    expect(got).toContain('overlap');
    expect(got).not.toContain('step');
    const o = inspectRoad([a, b]).find((i) => i.kind === 'overlap')!;
    expect(o.size).toBeCloseTo(0.5 * 6, 1);
    expect(o.pieces).toEqual(['a', 'b']);
  });

  test('step: two pieces meeting at different heights', () => {
    const a = piece('a', 'stage', [[0, 0, 4, 6, 0]]);
    const b = piece('b', 'network', [[4, 0, 8, 6, 0.05]]);
    const issues = inspectRoad([a, b], { groundAt: flat });
    expect(issues.map((i) => i.kind).sort()).toEqual(['step', 'unjoined']);
    expect(issues.find((i) => i.kind === 'step')!.size).toBeCloseTo(0.05, 3);
  });

  test('ground: the drawn ground through the asphalt, not at its edge', () => {
    const a = piece('a', 'stage', [[0, 0, 6, 6, 0]]);
    // a bump in the middle, 8 cm over the road
    const bump = (x: number, z: number) =>
      Math.hypot(x - 3, z - 3) < 1 ? 0.08 : -1;
    const issues = inspectRoad([a], { groundAt: bump });
    expect(issues.map((i) => i.kind)).toEqual(['ground']);
    expect(issues[0].size).toBeCloseTo(0.08, 3);
    expect(Math.hypot(issues[0].x - 3, issues[0].z - 3)).toBeLessThan(1);
    // the ground level with the road's edge only: nothing
    const edge = (x: number) => (x < 0.2 ? 0.05 : -1);
    expect(inspectRoad([a], { groundAt: edge })).toEqual([]);
  });

  test('hole: bare land with paving all round', () => {
    const road = piece('road', 'stage', [
      [0, 0, 3, 1, 0],
      [0, 1.4, 3, 3, 0],
      [0, 1, 1, 1.4, 0],
      [1.4, 1, 3, 1.4, 0],
    ]);
    const issues = inspectRoad([road], { groundAt: flat });
    expect(issues.map((i) => i.kind)).toEqual(['hole']);
    expect(issues[0].size).toBeCloseTo(0.16, 2);
  });

  test('sliver: a steep face standing between two paving tops', () => {
    // two levels joined by a wall in one piece: the wall shows between them
    const p = piece(
      'p',
      'stage',
      [
        [0, 0, 2, 4, 0],
        [2, 0, 4, 4, 0.3],
      ],
      [
        [
          [2, 0, 0],
          [2, 0.3, 0],
          [2, 0.3, 4],
        ],
        [
          [2, 0, 0],
          [2, 0.3, 4],
          [2, 0, 4],
        ],
      ],
    );
    expect(kinds([p])).toContain('sliver');
    // a slab's side face at its outer edge is meant to be steep
    const slab = piece(
      'slab',
      'stage',
      [[0, 0, 2, 4, 0]],
      [
        [
          [2, -0.3, 0],
          [2, 0, 0],
          [2, 0, 4],
        ],
      ],
    );
    expect(kinds([slab])).toEqual([]);
  });

  test('flipped: a paving face drawn upside down', () => {
    const p = piece('p', 'stage', [[0, 0, 2, 2, 0]]);
    const flippedIdx = Uint32Array.from(p.indices);
    for (let i = 0; i < flippedIdx.length; i += 3)
      [flippedIdx[i + 1], flippedIdx[i + 2]] = [
        flippedIdx[i + 2],
        flippedIdx[i + 1],
      ];
    expect(kinds([{ ...p, indices: flippedIdx }])).toEqual(['flipped']);
    expect(kinds([{ ...p, indices: flippedIdx, doubleSided: true }])).toEqual(
      [],
    );
  });

  test('the same pieces give the same list, worst first', () => {
    const a = piece('a', 'stage', [[0, 0, 4, 6, 0]]);
    const b = piece('b', 'network', [[4, 0, 8, 6, 0.05]]);
    const c = piece('c', 'landmark', [[8, 0, 12, 6, 0.02]]);
    const one = inspectRoad([a, b, c]);
    expect(inspectRoad([a, b, c])).toEqual(one);
    const score = (k: IssueKind, s: number) =>
      s / ({ step: 0.05, unjoined: 2 } as Record<string, number>)[k];
    for (let i = 1; i < one.length; i++)
      expect(score(one[i - 1].kind, one[i - 1].size)).toBeGreaterThanOrEqual(
        score(one[i].kind, one[i].size),
      );
  });

  test('a box keeps the issues that lie in it', () => {
    const a = piece('a', 'stage', [[0, 0, 4, 6, 0]]);
    const b = piece('b', 'network', [[4, 0, 8, 6, 0.05]]);
    expect(
      inspectRoad([a, b], { box: { minX: 20, minZ: 20, maxX: 30, maxZ: 30 } }),
    ).toEqual([]);
    expect(
      inspectRoad([a, b], { box: { minX: 0, minZ: 0, maxX: 10, maxZ: 10 } })
        .length,
    ).toBeGreaterThan(0);
  });

  test('clipped pieces give the same issues in their box', () => {
    // a 60 m road meeting a raised piece at its end: only the end is in the box
    const a = piece(
      'a',
      'stage',
      Array.from({ length: 30 }, (_, i) => [i * 2, 0, i * 2 + 2, 6, 0]),
    );
    const b = piece('b', 'network', [[60, 0, 64, 6, 0.05]]);
    const box = { minX: 50, minZ: -2, maxX: 70, maxZ: 8 };
    const clipped = clipPieces([a, b], box);
    expect(clipped[0].indices.length).toBeLessThan(a.indices.length);
    expect(inspectRoad(clipped, { box })).toEqual(inspectRoad([a, b], { box }));
    expect(inspectRoad(clipped, { box }).length).toBeGreaterThan(0);
  });

  test('every surface under a point, top to bottom', () => {
    const a = piece('a', 'stage', [[0, 0, 4, 6, 0]]);
    const b = piece('b', 'landmark', [[3, 0, 8, 6, 0.01]]);
    const at = surfacesAt([a, b], 3.5, 3, () => -0.2);
    expect(at.map((s) => s.piece)).toEqual(['b', 'a', 'ground']);
    expect(at[0].gap).toBeCloseTo(0.01, 4);
    expect(at[1].gap).toBeCloseTo(0.2, 4);
  });

  test('pieces from a road group: names, kinds, world positions', () => {
    const quad = () => {
      const g = new BufferGeometry();
      g.setAttribute(
        'position',
        new BufferAttribute(
          Float32Array.from([0, 0, 0, 0, 0, 1, 1, 0, 1, 1, 0, 0]),
          3,
        ),
      );
      g.setIndex([0, 1, 2, 0, 2, 3]);
      return g;
    };
    const mat = new MeshBasicMaterial();
    const road = new Group();
    road.name = 'road';
    road.add(new Mesh(quad(), mat));
    const net = new Group();
    net.name = 'net';
    const lane = new Mesh(quad(), mat);
    lane.name = 'net:road:road';
    const paint = new Mesh(quad(), mat);
    paint.name = 'net:paint';
    const kerb = new Mesh(quad(), mat);
    kerb.name = 'net:kerb';
    net.add(lane, paint, kerb);
    const lm = new Group();
    lm.name = 'vodno-hairpin-islands';
    lm.position.set(100, 2, 50);
    const fill = new Mesh(quad(), mat);
    fill.name = 'hairpin asphalt';
    const solid = new Mesh(quad(), mat);
    solid.name = 'hairpin-islands solid';
    lm.add(fill, solid);
    road.add(net, lm);
    const pieces = collectRoadPieces(road);
    expect(pieces.map((p) => [p.name, p.kind])).toEqual([
      ['stage road', 'stage'],
      ['net:road:road', 'network'],
      ['net:paint', 'paint'],
      ['net:kerb', 'other'],
      ['hairpin asphalt', 'landmark'],
      ['hairpin-islands solid', 'other'],
    ]);
    const f = pieces[4];
    expect([...f.positions.slice(0, 3)]).toEqual([100, 2, 50]);
    expect(f.path).toBe('vodno-hairpin-islands > hairpin asphalt');
  });
});
