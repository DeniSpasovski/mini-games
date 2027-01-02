import { BufferAttribute, BufferGeometry } from 'three';
import { WHEEL_RIM } from '../../engine/people-cast.data';

/**
 * A car's alloy rim, its own mesh (axle along X, the face towards +X), `width` wide and scaled to a wheel of `radius`
 * (its flange comes out at about 0.64 of that): the wheel the crew carries and the spare wheels of the service park.
 */
export function wheelRim(width: number, radius: number): BufferGeometry {
  const view = (b: Uint8Array): [ArrayBufferLike, number, number] => [
    b.buffer,
    b.byteOffset,
    b.byteLength,
  ];
  const [pb, po, pn] = view(WHEEL_RIM.position);
  const [nb, no, nn] = view(WHEEL_RIM.normal);
  const [ib, io, inn] = view(WHEEL_RIM.index);
  const g = new BufferGeometry();
  g.setAttribute(
    'position',
    new BufferAttribute(new Float32Array(pb, po, pn / 4).slice(), 3),
  );
  g.setAttribute(
    'normal',
    new BufferAttribute(
      Float32Array.from(new Int8Array(nb, no, nn), (n) => n / 127),
      3,
    ),
  );
  g.setIndex(new BufferAttribute(new Uint16Array(ib, io, inn / 2), 1));
  g.scale(width, radius, radius);
  return g;
}
