import { atOnce } from '../../../engine/slices';
import type { AtlasKit } from '../atlas-painter';
import type { LiveryInfo } from '../livery';
import type { CarAtlas } from '../types';
import { blocksCrew, pixelBlocks, type BlocksFit, type Girth } from './blocks';
import { flag, flagCrew, type FlagFit } from './flag';
import { tricolour, tricolourCrew, type TricolourFit } from './tricolour';

/** One Bimmer's measurements for the three liveries the Bimmers share. */
export interface BimmerFit {
  girth: Girth;
  blocks: BlocksFit;
  flag: FlagFit;
  tricolour: TricolourFit;
  /** Which of them a parked team car wears in its team's colours. */
  team: 'blocks' | 'flag';
}

/** `paint` + `crew` of a Bimmer: plain, or one of the shared liveries. */
export function bimmerLivery(
  kit: AtlasKit,
  fit: BimmerFit,
): Required<Pick<CarAtlas, 'paint' | 'paintSteps' | 'crew'>> {
  const drawBlocks = pixelBlocks(kit, fit.girth, fit.blocks);
  const pick = (info: LiveryInfo) =>
    info.design === 'team' ? fit.team : info.design;
  function* paintSteps(
    ctx: CanvasRenderingContext2D,
    info: LiveryInfo,
  ): Generator<void, void> {
    const design = pick(info);
    if (design === 'blocks') yield* drawBlocks(ctx, info);
    else if (design === 'flag') flag(ctx, kit, info, fit.flag);
    else if (design === 'tricolour') tricolour(ctx, kit, info, fit.tricolour);
    else kit.baseCoat(ctx, info.base);
  }
  return {
    paint: (ctx, info) => atOnce(paintSteps(ctx, info)),
    paintSteps,
    crew(info) {
      const design = pick(info);
      if (design === 'blocks') return blocksCrew(info);
      return design === 'flag' ? flagCrew(info) : tricolourCrew(info);
    },
  };
}
