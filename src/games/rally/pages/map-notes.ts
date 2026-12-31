import {
  BoxGeometry,
  CylinderGeometry,
  EdgesGeometry,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  type Object3D,
  type Ray,
} from 'three';
import type { PanelSection } from '../../../shared/debug-panel';
import { BESIDE, describeIssue, placementIssues } from '../tools/map/checks';
import { crownOn, pick, thingsAlong } from '../tools/map/pin';
import { alongOf, around, thingsIn, type Thing } from '../tools/map/things';
import type { World } from '../world/world';

/**
 * Map viewer "Notes" and "Badly placed things" (tools/map/): a click names the object under it, a line of what is wrong
 * makes a note, and "Copy notes" gives the whole list to paste into a thread. Each note carries its ray, so
 * `node scripts/rally/map.mjs pin --stage <id> --ray <ray>` names the object and the code that places it. Notes stay in
 * the browser (localStorage) until removed.
 */

interface Note {
  text: string;
  what: string;
  ray: string;
}

export interface MapNotesOptions {
  world: World;
  /** The season shown: the things differ by it. */
  season: string;
  parent: Object3D;
  section: PanelSection;
  checks: PanelSection;
  target: () => { x: number; z: number };
  fly: (x: number, z: number) => void;
}

/** The square round the camera's target that the checks look at (m, each way). */
const REACH = 75;

export class MapNotes {
  private readonly key: string;
  private notes: Note[];
  private current: { what: string; ray: string } | undefined;
  private readonly box: LineSegments;
  private readonly marks = new Group();
  private readonly where: ReturnType<typeof alongOf>;
  private readonly picked: HTMLElement;
  private readonly list: HTMLElement;
  private readonly found: HTMLElement;
  private readonly input = document.createElement('input');

  constructor(private readonly o: MapNotesOptions) {
    this.key = `rally-map-notes:${o.world.stageDef.id}`;
    this.notes = load(this.key);
    this.where = alongOf(o.world);
    this.box = new LineSegments(
      new EdgesGeometry(new BoxGeometry(1, 1, 1)),
      new LineBasicMaterial({ color: 0xff00ff, depthTest: false }),
    );
    this.box.renderOrder = 10;
    this.box.visible = false;
    o.parent.add(this.box, this.marks);

    this.picked = o.section.note('Click a thing to name it.');
    const row = o.section.html('');
    this.input.type = 'text';
    this.input.placeholder = "What's wrong with it?";
    this.input.style.width = '100%';
    this.input.addEventListener('keydown', (e) => {
      // (typing is not flying the camera)
      e.stopPropagation();
      if (e.key === 'Enter') this.add();
    });
    row.append(this.input);
    o.section.buttons([
      ['Add note', () => this.add()],
      ['Copy notes', () => this.copy()],
      ['Clear', () => this.set([])],
    ]);
    this.list = o.section.html('');
    this.render();

    o.checks.buttons([
      ['Check round here', () => this.check()],
      ['Hide', () => this.clearMarks()],
    ]);
    this.found = o.checks.html('');
  }

  /** A click in the viewer: name what the ray meets. */
  click(ray: Ray): void {
    const r = { o: ray.origin.clone(), d: ray.direction.clone() };
    const things = thingsAlong(this.o.world, r);
    const hit = pick(this.o.world, things, r);
    const at = hit.thing?.point ?? hit.ground;
    const w = this.where(at.x, at.z);
    const place = w
      ? `${w.along.toFixed(0)} m, ${Math.abs(w.off).toFixed(1)} m ${w.off >= 0 ? 'left' : 'right'}`
      : `x ${at.x.toFixed(0)}, z ${at.z.toFixed(0)}`;
    const leaves = crownOn(things, r, r.o.distanceTo(at))?.thing;
    const thing = hit.thing?.thing;
    this.current = {
      what:
        `${place}: ${thing?.name ?? 'the ground or a hand-built part'}` +
        (leaves ? ` (through the leaves of ${leaves.name})` : ''),
      ray: [r.o.x, r.o.y, r.o.z, r.d.x, r.d.y, r.d.z]
        .map((n, i) => n.toFixed(i < 3 ? 2 : 4))
        .join(','),
    };
    this.picked.textContent = this.current.what;
    this.outline(thing ?? leaves);
  }

  private outline(t: Thing | undefined): void {
    this.box.visible = !!t;
    if (!t) return;
    const h = Math.max(0.2, t.top - t.y);
    this.box.position.set(t.x, t.y + h / 2, t.z);
    this.box.scale.set(2 * t.hx, h, 2 * t.hz);
    this.box.rotation.set(0, t.rot, 0);
  }

  private add(): void {
    const text = this.input.value.trim();
    if (!text || !this.current) return;
    this.input.value = '';
    this.set([...this.notes, { text, ...this.current }]);
  }

  private set(notes: Note[]): void {
    this.notes = notes;
    try {
      localStorage.setItem(this.key, JSON.stringify(notes));
    } catch {
      // (private window: the notes last as long as the page)
    }
    this.render();
  }

  private text(): string {
    const { id } = this.o.world.stageDef;
    return [
      `Map notes, stage ${id} (--season ${this.o.season}):`,
      ...this.notes.map(
        (n, i) => `${i + 1}. ${n.text} (${n.what}) [ray ${n.ray}]`,
      ),
    ].join('\n');
  }

  private copy(): void {
    const text = this.text();
    void navigator.clipboard?.writeText(text).catch(() => undefined);
    // (shown too, to copy by hand where the clipboard is shut)
    const area = document.createElement('textarea');
    area.value = text;
    area.rows = 6;
    area.style.width = '100%';
    this.list.append(area);
    area.select();
  }

  private render(): void {
    this.list.replaceChildren(
      ...this.notes.map((n, i) => {
        const div = document.createElement('div');
        div.className = 'mn-row';
        div.textContent = `${i + 1}. ${n.text} — ${n.what}`;
        const x = document.createElement('button');
        x.textContent = '✕';
        x.title = 'Remove';
        x.addEventListener('click', () =>
          this.set(this.notes.filter((_, k) => k !== i)),
        );
        div.append(' ', x);
        return div;
      }),
    );
  }

  private clearMarks(): void {
    for (const m of this.marks.children) (m as Mesh).geometry.dispose();
    this.marks.clear();
    this.found.replaceChildren();
  }

  /** The placement checks on what stands round the camera's target: a red post on each, a row to fly to it. */
  private check(): void {
    this.clearMarks();
    const { x, z } = this.o.target();
    const things = thingsIn(this.o.world, [around(x, z, REACH + BESIDE)]);
    const issues = placementIssues(this.o.world, things).filter(
      (i) => Math.max(Math.abs(i.x - x), Math.abs(i.z - z)) <= REACH,
    );
    const red = new MeshBasicMaterial({ color: 0xff1744 });
    const head = document.createElement('div');
    head.textContent = `${issues.length} to look at within ${REACH} m`;
    this.found.append(head);
    for (const i of issues) {
      const post = new Mesh(new CylinderGeometry(0.12, 0.12, 6, 6), red);
      post.position.set(i.x, this.o.world.heightAt(i.x, i.z) + 3, i.z);
      this.marks.add(post);
      const row = document.createElement('div');
      row.className = 'mn-row mn-go';
      row.textContent = describeIssue(i);
      row.addEventListener('click', () => {
        this.o.fly(i.x, i.z);
        this.outline(i.thing);
      });
      this.found.append(row);
    }
  }
}

function load(key: string): Note[] {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '[]') as Note[];
  } catch {
    return [];
  }
}

export function addMapNotesStyles(): void {
  const st = document.createElement('style');
  st.textContent = `
    .mn-row { font-size: 11px; padding: 2px 0; border-bottom: 1px solid rgb(255 255 255 / 0.08); }
    .mn-go { cursor: pointer; white-space: pre-wrap; }
    .mn-go:hover { background: rgb(255 255 255 / 0.08); }
  `;
  document.head.append(st);
}
