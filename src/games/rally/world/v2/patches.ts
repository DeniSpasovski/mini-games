import { SURFACINGS, type PropSpan } from './props';
import type { EdgeData, NetworkData, NetworkPatch } from './types';

/**
 * Applies a map's hand edits (network-patches.json) to the imported graph, by stable id. Unknown ids are reported, never
 * silently skipped: a re-import that drops an id shows up in the dev console and the network test. Pure, but for the
 * stage route's spans (`setStructure` on `stage`), set on the map's own stage data.
 */
export interface PatchResult {
  data: NetworkData;
  /** Node pins (m, world height) from `pinHeight`. */
  pins: Map<number, number>;
  /** Street level over a tunnel edge's two openings from `roofLevel` (m, world height). */
  roofLevels: Map<string, [number, number]>;
  /** An edge's own heights at stations along it from `holdHeights` ([m, world height]). */
  heldHeights: Map<string, [number, number][]>;
  /** Nodes placed by `moveNode` with `hold`: the layout passes leave them there. */
  held: Set<number>;
  /** Edges whose line `holdLine` keeps where the data (with its `movePoint`s) has it. */
  heldLines: Set<string>;
  /** Edge sides `plainSide` leaves without a kerb or planted strip ("<edge>/<side>"), with their apron (m). */
  plainSides: Map<string, number>;
  /** ... and how far from the stage road's barrier line their paving may run on to it (`plainSide` `gore`, m). */
  plainGores: Map<string, number>;
  /** ... and the step to that road its barrier hides (`plainSide` `step`, m). */
  plainSteps: Map<string, number>;
  /** Edge sides `streetSide` keeps an ordinary street side ("<edge>/<side>"): never a median strip. */
  streetSides: Set<string>;
  /** An edge's own half widths and sidewalks, left / right (m), from `sideWidths`. */
  sideWidths: Map<
    string,
    {
      pave: [number, number];
      walk?: [number, number];
      cut?: [number, number];
    }
  >;
  /** Sand barrel rows per rigid nose from `cushion` ("<edge>/<side>" -> its noses' rows, by `nose`). */
  cushions: Map<string, { rows: number[]; nose: number }[]>;
  /** Jersey dividers from `divider` ("<edge>/<side>" -> [from, to] m along the edge). */
  dividers: Map<string, [number, number][]>;
  /** Property spans per edge id (`stage` = the stage road) from `setProps`, in patch order. */
  props: Map<string, PropSpan[]>;
  /** Painted gores from `paintGore` ("<edge>/<side>" -> [tip, wide end] m along the edge). */
  paintGores: Map<string, [number, number][]>;
  /** Structure overrides per edge id. */
  structures: Map<string, { from: number; to: number; kind: string }[]>;
  /** Patches whose target was not found. */
  missing: NetworkPatch[];
}

export function applyPatches(
  src: NetworkData,
  patches: readonly NetworkPatch[] = [],
): PatchResult {
  const nodes = src.nodes.map((n) => [...n] as NetworkData['nodes'][number]);
  let edges: EdgeData[] = src.edges.map((e) => ({ ...e }));
  const sets = [...src.tagSets];
  const byId = () => new Map(edges.map((e) => [e.id, e]));
  let ids = byId();
  const pins = new Map<number, number>();
  const roofLevels = new Map<string, [number, number]>();
  const heldHeights = new Map<string, [number, number][]>();
  const held = new Set<number>();
  const heldLines = new Set<string>();
  const plainSides = new Map<string, number>();
  const plainGores = new Map<string, number>();
  const plainSteps = new Map<string, number>();
  const streetSides = new Set<string>();
  const sideWidths: PatchResult['sideWidths'] = new Map();
  const cushions = new Map<string, { rows: number[]; nose: number }[]>();
  const dividers = new Map<string, [number, number][]>();
  const props = new Map<string, PropSpan[]>();
  const paintGores = new Map<string, [number, number][]>();
  const structures = new Map<
    string,
    { from: number; to: number; kind: string }[]
  >();
  const missing: NetworkPatch[] = [];
  let spans = src.stage.spans;
  for (const p of patches) {
    switch (p.op) {
      case 'moveNode': {
        const n = nodes.find((q) => q[0] === p.node);
        if (!n) {
          missing.push(p);
          break;
        }
        const [, ox, oz] = n;
        if (p.hold) held.add(p.node);
        n[1] = p.to[0];
        n[2] = p.to[1];
        // every edge vertex on the node moves with it
        for (const e of edges) {
          if (!e.nodes.includes(p.node)) continue;
          const pts = [...e.pts];
          for (let k = 0; k < pts.length; k += 2)
            if (Math.hypot(pts[k] - ox, pts[k + 1] - oz) < 0.05) {
              pts[k] = p.to[0];
              pts[k + 1] = p.to[1];
            }
          e.pts = pts;
        }
        break;
      }
      case 'movePoint': {
        // one vertex of an edge (not a node's: `moveNode`), traced on the aerial
        const e = ids.get(p.edge);
        const pts = e ? [...e.pts] : [];
        let k = 0;
        while (
          k < pts.length &&
          Math.hypot(pts[k] - p.at[0], pts[k + 1] - p.at[1]) > 0.1
        )
          k += 2;
        if (!e || k >= pts.length) {
          missing.push(p);
          break;
        }
        pts[k] = p.to[0];
        pts[k + 1] = p.to[1];
        e.pts = pts;
        break;
      }
      case 'dropEdge':
        if (!ids.has(p.edge)) missing.push(p);
        edges = edges.filter((e) => e.id !== p.edge);
        ids = byId();
        break;
      case 'addEdge':
        if (p.tagSet) {
          sets.push(p.tagSet);
          edges.push({ ...p.edge, tags: [[0, sets.length - 1]] });
        } else edges.push(p.edge);
        ids = byId();
        break;
      case 'goreNose': {
        const e = ids.get(p.edge);
        if (e) e.goreNose = p.nose;
        else missing.push(p);
        break;
      }
      case 'mergeInto': {
        const e = ids.get(p.edge);
        if (e && ids.has(p.into)) e.mergeInto = p.into;
        else missing.push(p);
        break;
      }
      case 'setTemplate': {
        const e = ids.get(p.edge);
        if (e) e.template = p.template;
        else missing.push(p);
        break;
      }
      case 'setProps': {
        // (an unknown paving is reported like an unknown edge)
        if (
          (p.edge !== 'stage' && !ids.has(p.edge)) ||
          (p.material !== undefined && !SURFACINGS[p.material])
        ) {
          missing.push(p);
          break;
        }
        const { op: _op, edge: _edge, note: _note, ...span } = p;
        const l = props.get(p.edge) ?? [];
        l.push(span);
        props.set(p.edge, l);
        break;
      }
      case 'setLanes': {
        const e = ids.get(p.edge);
        if (!e) {
          missing.push(p);
          break;
        }
        // a new tag set with the lanes overridden on every segment
        e.tags = e.tags.map(([seg, ti]) => {
          const t = {
            ...sets[ti],
            lanesFwd: p.fwd,
            lanesBack: p.back ?? 0,
            lanes: p.fwd + (p.back ?? 0),
          };
          sets.push(t);
          return [seg, sets.length - 1] as [number, number];
        });
        break;
      }
      case 'setSidewalk': {
        const e = ids.get(p.edge);
        if (!e) {
          missing.push(p);
          break;
        }
        e.tags = e.tags.map(([seg, ti]) => {
          sets.push({ ...sets[ti], sidewalk: p.sides });
          return [seg, sets.length - 1] as [number, number];
        });
        break;
      }
      case 'addNode':
        if (!nodes.some((q) => q[0] === p.node[0])) nodes.push([...p.node]);
        break;
      case 'pinHeight':
        pins.set(p.node, p.y);
        break;
      case 'roofLevel':
        if (ids.has(p.edge)) roofLevels.set(p.edge, p.y);
        else missing.push(p);
        break;
      case 'holdHeights':
        if (ids.has(p.edge)) heldHeights.set(p.edge, p.at);
        else missing.push(p);
        break;
      case 'holdLine':
        if (ids.has(p.edge)) heldLines.add(p.edge);
        else missing.push(p);
        break;
      case 'plainSide':
        if (ids.has(p.edge)) {
          plainSides.set(`${p.edge}/${p.side}`, p.apron ?? 0);
          if (p.gore !== undefined)
            plainGores.set(`${p.edge}/${p.side}`, p.gore);
          if (p.step !== undefined)
            plainSteps.set(`${p.edge}/${p.side}`, p.step);
        } else missing.push(p);
        break;
      case 'streetSide':
        if (ids.has(p.edge)) streetSides.add(`${p.edge}/${p.side}`);
        else missing.push(p);
        break;
      case 'sideWidths':
        if (ids.has(p.edge))
          sideWidths.set(p.edge, { pave: p.pave, walk: p.walk, cut: p.cut });
        else missing.push(p);
        break;
      case 'cushion': {
        if (!ids.has(p.edge)) {
          missing.push(p);
          break;
        }
        const k = `${p.edge}/${p.side}`;
        cushions.set(k, [
          ...(cushions.get(k) ?? []),
          { rows: p.rows, nose: p.nose ?? 0 },
        ]);
        break;
      }
      case 'divider': {
        if (!ids.has(p.edge)) {
          missing.push(p);
          break;
        }
        const k = `${p.edge}/${p.side}`;
        dividers.set(k, [...(dividers.get(k) ?? []), [p.from, p.to]]);
        break;
      }
      case 'paintGore': {
        if (!ids.has(p.edge)) {
          missing.push(p);
          break;
        }
        const k = `${p.edge}/${p.side}`;
        paintGores.set(k, [...(paintGores.get(k) ?? []), [p.from, p.to]]);
        break;
      }
      case 'setStructure': {
        if (p.edge === 'stage') {
          // the stage route's own OSM spans: cut [from, to] out of them, then lay the new kind there
          spans = spans.flatMap((sp) =>
            sp.to <= p.from || sp.from >= p.to
              ? [sp]
              : [
                  ...(sp.from < p.from ? [{ ...sp, to: p.from }] : []),
                  ...(sp.to > p.to ? [{ ...sp, from: p.to }] : []),
                ],
          );
          if (p.kind !== 'ground')
            spans = [
              ...spans,
              {
                kind:
                  p.kind === 'bridge'
                    ? ('bridge' as const)
                    : ('under' as const),
                from: p.from,
                to: p.to,
              },
            ].sort((a, b) => a.from - b.from);
          break;
        }
        if (!ids.has(p.edge)) {
          missing.push(p);
          break;
        }
        const l = structures.get(p.edge) ?? [];
        l.push({ from: p.from, to: p.to, kind: p.kind });
        structures.set(p.edge, l);
        break;
      }
    }
  }
  return {
    data: {
      ...src,
      // (the same stage object: the network narrows its `widths` in place and the map's data shows that; re-cutting the
      // spans gives the same spans)
      stage: Object.assign(src.stage, { spans }),
      nodes,
      edges,
      tagSets: sets,
    },
    pins,
    roofLevels,
    heldHeights,
    held,
    heldLines,
    plainSides,
    plainGores,
    plainSteps,
    streetSides,
    sideWidths,
    cushions,
    dividers,
    props,
    paintGores,
    structures,
    missing,
  };
}
