/**
 * The setup screen's parts (menu.ts `setupSelect`): three tabs (tyres, suspension, gearing), each listing every option
 * the car has, the card about the picked one, and the strip about the stage it is for.
 */
import type { CarDef } from '../cars/shared/types';
import {
  applySetup,
  compliance,
  SETUP_COLORS,
  SETUP_IDS,
  SETUP_NAMES,
  setupCharacter,
} from '../physics/car-setup';
import { carGripRating, carTyreLabel } from '../physics/car-tyres';
import {
  applyGearing,
  GEARING_IDS,
  GEARING_NAMES,
  gearTopSpeeds,
  hasGearings,
  topSpeed,
} from '../physics/gearing';
import { SURFACES, type SurfaceId } from '../physics/surfaces';
import { GRIP_LABELS, TYRES, type TyreId } from '../physics/tyres';
import type { CarPhysicsDef, GearingId, SetupId } from '../physics/types';
import { SETUP_ICONS } from './menu-icons';
import type { SetupShot } from './setup-park-layout';
import { stageProfile } from './stage-profile';

export interface SetupPicks {
  tyre: TyreId;
  setup: SetupId;
  gearing: GearingId;
}

export interface SetupInput {
  car: CarDef;
  picks: SetupPicks;
  /** The stage's recommendation. */
  recommended: SetupPicks;
  tyreChoices: readonly TyreId[];
  /** The stage's surfaces in driving order. */
  surfaces: readonly SurfaceId[];
  /** How wet the road is in the picked weather (0..1). */
  wet: number;
}

export interface SetupOption {
  /** The tile: a mark (compound dot, spring) and two lines. */
  html: string;
  on: boolean;
  recommended: boolean;
  patch: Partial<SetupPicks>;
}

export interface SetupTab {
  /** What the camera looks at while this tab is open. */
  shot: SetupShot;
  name: string;
  icon: string;
  /** The picked option's name, under the tab's. */
  current: string;
  options: SetupOption[];
  /** The card about the picked option. */
  info: string;
}

const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;
const reco = '<em class="menu-reco">Recommended</em>';

/** `n` slanted pips, `on` of them lit; `cls` = rating colour `r0`..`r3`, or `n` = a neutral amount (rebound, pull). */
const pips = (on: number, n: number, cls: string): string =>
  `<span class="setup-pips ${cls}">${Array.from({ length: n }, (_, i) => `<i${i < on ? ' class="on"' : ''}></i>`).join('')}</span>`;

const tile = (mark: string, name: string, line: string): string =>
  `${mark}<span class="tx"><b>${name}</b><small>${line}</small></span>`;

const card = (
  title: string,
  recommended: boolean,
  text: string,
  rows: [string, string][],
  extra = '',
): string =>
  `<h3>${title}</h3>${recommended ? reco : ''}<p>${text}</p>
  <dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>${extra}`;

function tyreTab(input: SetupInput): SetupTab {
  const { car, picks, recommended, surfaces, wet } = input;
  const p = applySetup(car.physics, picks.setup);
  const unique = [...new Set(surfaces)];
  // The tile rates the surface most of the stage is on; the card rates each.
  const share = (s: SurfaceId) => surfaces.filter((x) => x === s).length;
  const main = unique.reduce((a, b) => (share(b) > share(a) ? b : a));
  const rating = (id: TyreId, s: SurfaceId) => carGripRating(p, id, s, wet);
  const grip = (r: number) => `${pips(r + 1, 4, `r${r}`)}${GRIP_LABELS[r]}`;
  const tyre = TYRES[picks.tyre];
  return {
    shot: 'tyres',
    name: 'Tyres',
    icon: SETUP_ICONS.tyre,
    current: tyre.name,
    options: input.tyreChoices.map((id) => ({
      html: tile(
        `<i class="menu-tyre-dot" style="background:${hex(TYRES[id].color)}"></i>`,
        TYRES[id].name,
        grip(rating(id, main)),
      ),
      on: id === picks.tyre,
      recommended: id === recommended.tyre,
      patch: { tyre: id },
    })),
    info: card(
      `${tyre.name} tyres`,
      picks.tyre === recommended.tyre,
      `${carTyreLabel(car.physics, picks.tyre)} · ${tyre.blurb}`,
      unique.map((s) => [SURFACES[s].name, grip(rating(picks.tyre, s))]),
    ),
  };
}

/** Ride height against the car's standard one (+ = more ground clearance, higher centre of mass). */
function rideText(ride: number): string {
  const mm = Math.round(ride * 1000);
  return mm === 0 ? 'standard' : `${mm > 0 ? '+' : '−'}${Math.abs(mm)} mm`;
}

/** "Adjustment range": where on soft ... stiff this car's three presets can reach (rally car wide, road car narrow). */
function rangeBar(physics: CarPhysicsDef): string {
  const c = (id: SetupId) => compliance(applySetup(physics, id));
  const left = 100 * (1 - c('soft'));
  const right = 100 * (1 - c('stiff'));
  return `<div class="menu-range" title="How far this car can be set up between soft (gravel) and stiff (tarmac)">
    <span>soft</span><div><i style="left:${left}%;width:${Math.max(4, right - left)}%"></i></div><span>stiff</span></div>`;
}

function suspensionTab(input: SetupInput): SetupTab {
  const { car, picks, recommended } = input;
  const preset = car.physics.setups[picks.setup];
  const travel = (id: SetupId) =>
    `${Math.round(car.physics.setups[id].travel * 1000)} mm`;
  const rebound = Math.min(
    5,
    Math.max(1, Math.round(preset.front.rebound / 1600)),
  );
  return {
    shot: 'susp',
    name: 'Suspension',
    icon: SETUP_ICONS.susp,
    current: SETUP_NAMES[picks.setup],
    options: SETUP_IDS.map((id) => ({
      html: tile(
        `<i class="menu-tyre-dot spring" style="background:${hex(SETUP_COLORS[id])}"></i>`,
        SETUP_NAMES[id],
        `Travel ${travel(id)} · ride ${rideText(car.physics.setups[id].ride)}`,
      ),
      on: id === picks.setup,
      recommended: id === recommended.setup,
      patch: { setup: id },
    })),
    info: card(
      `${SETUP_NAMES[picks.setup]} suspension`,
      picks.setup === recommended.setup,
      setupCharacter(compliance(applySetup(car.physics, picks.setup))),
      [
        ['Travel', travel(picks.setup)],
        ['Ride height', rideText(preset.ride)],
        [
          'Spring',
          `${Math.round(preset.front.spring / 1000)} / ${Math.round(preset.rear.spring / 1000)} N/mm`,
        ],
        ['Rebound', pips(rebound, 5, 'n')],
      ],
      rangeBar(car.physics),
    ),
  };
}

/**
 * Gearing chart: one bar per gear = the road speed at the redline in that gear, capped at the car's real top speed (drag
 * can stop it before the redline - the Zastava tops out at 160 km/h, not 5th gear's 199), shared scale `scale` m/s
 * across the presets so short / medium / long compare at a glance; the top speed printed on the last bar.
 */
function gearChart(def: CarPhysicsDef, scale: number, tyre: TyreId): string {
  const top = topSpeed(def, tyre);
  const speeds = gearTopSpeeds(def, tyre).map((v) => Math.min(v, top));
  const n = speeds.length;
  const w = 220;
  const h = 100;
  const pad = 14;
  const bw = (w - pad * 2) / n - 6;
  const bars = speeds
    .map((v, i) => {
      const bh = Math.max(2, (v / scale) * (h - 30));
      const x = pad + i * ((w - pad * 2) / n) + 3;
      const y = h - 12 - bh;
      const last = i === n - 1;
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="1"${last ? ' class="top"' : ''}/><text x="${(x + bw / 2).toFixed(1)}" y="${h - 1}" text-anchor="middle">${i + 1}</text>${last ? `<text x="${(x + bw / 2).toFixed(1)}" y="${(y - 4).toFixed(1)}" text-anchor="middle" class="top">${Math.round(v * 3.6)}</text>` : ''}`;
    })
    .join('');
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Speed at the redline per gear">${bars}</svg>`;
}

function gearingTab(input: SetupInput): SetupTab {
  const { car, picks, recommended } = input;
  const fixed = !hasGearings(car.physics);
  const gid: GearingId = fixed ? 'medium' : picks.gearing;
  const d = applyGearing(car.physics, gid);
  const kmh = (id: GearingId) =>
    Math.round(topSpeed(applyGearing(car.physics, id), picks.tyre) * 3.6);
  // One speed scale for every gearing: the longest preset's top-gear redline speed.
  const scale = Math.max(
    ...GEARING_IDS.map((id) =>
      Math.max(...gearTopSpeeds(applyGearing(car.physics, id), picks.tyre)),
    ),
  );
  // Wheel torque vs medium, kept modest: the close-ratio boxes make the real 0-100 gap small.
  const pull = Math.min(
    5,
    Math.max(
      1,
      Math.round(
        3 + (d.gearbox.finalDrive / car.physics.gearbox.finalDrive - 1) * 5,
      ),
    ),
  );
  const name = fixed ? 'Standard' : GEARING_NAMES[gid];
  const text = d.engine.electric
    ? 'One fixed gear: the motors pull from standstill to top speed.'
    : fixed
      ? 'No configuration available - road car gearbox.'
      : gid === 'short'
        ? 'Harder pull, lower top speed.'
        : gid === 'long'
          ? 'Higher top speed, softer pull.'
          : 'Standard final drive.';
  return {
    shot: 'gear',
    name: 'Gearing',
    icon: SETUP_ICONS.gear,
    current: name,
    options: (fixed ? (['medium'] as const) : GEARING_IDS).map((id) => ({
      html: tile(
        '',
        fixed ? 'Standard' : GEARING_NAMES[id],
        `${kmh(id)} km/h top speed`,
      ),
      on: id === gid,
      recommended: !fixed && id === recommended.gearing,
      patch: fixed ? {} : { gearing: id },
    })),
    info: card(
      `${name} gearing`,
      !fixed && gid === recommended.gearing,
      text,
      [
        ['Top speed', `${kmh(gid)} km/h`],
        ['Final drive', d.gearbox.finalDrive.toFixed(2)],
        ['Pull', pips(pull, 5, 'n')],
      ],
      `<div class="gear-view" title="Speed at the redline per gear, km/h">${gearChart(d, scale, picks.tyre)}</div>`,
    ),
  };
}

export function setupTabs(input: SetupInput): SetupTab[] {
  return [tyreTab(input), suspensionTab(input), gearingTab(input)];
}

const element = (tag: string, cls: string, html = ''): HTMLElement => {
  const el = document.createElement(tag);
  el.className = cls;
  el.innerHTML = html;
  return el;
};

/** The tab row and the open tab's options. */
export function setupList(
  tabs: readonly SetupTab[],
  open: number,
  openTab: (i: number) => void,
  choose: (patch: Partial<SetupPicks>) => void,
): HTMLElement[] {
  const row = element('div', 'setup-tabs');
  row.setAttribute('role', 'tablist');
  tabs.forEach((t, i) => {
    const b = element(
      'button',
      `menu-card setup-tab${i === open ? ' selected' : ''}`,
      `<span class="ic">${t.icon}</span><span class="k">${t.name}</span><span class="v">${t.current}</span>`,
    );
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(i === open));
    b.addEventListener('click', () => openTab(i));
    row.append(b);
  });
  const list = element('div', `setup-options ${tabs[open].shot}`);
  for (const o of tabs[open].options) {
    const b = element(
      'button',
      `menu-card setup-opt${o.on ? ' on selected' : ''}`,
      // (two tyres to a row: the chip goes under the name, not beside it)
      o.recommended
        ? o.html.replace('</small></span>', `</small>${reco}</span>`)
        : o.html,
    );
    b.setAttribute('aria-pressed', String(o.on));
    b.addEventListener('click', () => choose(o.patch));
    list.append(b);
  }
  return [row, list];
}

export function setupInfo(tab: SetupTab): HTMLElement {
  return element('div', 'setup-info', tab.info);
}

export interface StripStage {
  number: number;
  name: string;
  km: number;
  surfaces: string;
  splits: number;
  /** °C at the hour it runs at; missing when the stage has no time of day. */
  temps?: { air: number; road: number };
  sky: string;
}

const W = 300;
const H = 56;

/** The stage this set-up is for: its profile, length, surface, climb, temperatures and sky. */
export function stageStrip(
  stage: StripStage,
  route: Promise<readonly number[]>,
): HTMLElement {
  const temps = stage.temps
    ? `<dt>Air</dt><dd>${Math.round(stage.temps.air)}°C</dd><dt>Road</dt><dd>${Math.round(stage.temps.road)}°C</dd>`
    : '';
  const el = element(
    'div',
    'setup-stage',
    `<header><b class="n">S${stage.number}</b><div><b>${stage.name}</b><small>${stage.km.toFixed(1)} km · ${stage.surfaces}</small></div></header>
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-label="Height of the road from start to finish"></svg>
    <dl><dt>Climb</dt><dd class="climb">–</dd>${temps}<dt>Sky</dt><dd>${stage.sky}</dd></dl>`,
  );
  void route.then(
    (points) => {
      const p = stageProfile(points, stage.splits, W, H);
      el.querySelector('.climb')!.textContent = `${Math.round(p.climb)} m`;
      el.querySelector('svg')!.innerHTML =
        `<polygon points="0,${H} ${p.line} ${W},${H}"/><polyline points="${p.line}"/>` +
        p.splits
          .map((x) => `<line x1="${x}" y1="0" x2="${x}" y2="${H}"/>`)
          .join('');
    },
    // (no card baked for the stage yet: the strip does without its profile)
    () => el.querySelector('svg')!.remove(),
  );
  return el;
}
