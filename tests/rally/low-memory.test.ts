import { afterEach, describe, expect, rs, test } from '@rstest/core';
import {
  type BufferAttribute,
  BoxGeometry,
  DataTexture,
  type Texture,
} from 'three';
import {
  freeOnUpload,
  freePicture,
  setFreeArrays,
} from '../../src/games/rally/engine/free-arrays';
import {
  decodeSmall,
  pictureSize,
  setSmallPictures,
  smallPicture,
  smallLevels,
} from '../../src/games/rally/engine/small-pictures';
import { Bucket } from '../../src/games/rally/maps/ajvatovci/start-row/build/kit';
import {
  atlasShape,
  dropAtlases,
  spriteAtlas,
} from '../../src/games/rally/trees/leaftex';
import {
  handOverSprites,
  spriteTextures,
} from '../../src/games/rally/trees/materials';
import { limitWorkers, workerCount } from '../../src/shared/worker-pool';

afterEach(() => {
  setSmallPictures(false);
  setFreeArrays(false);
  limitWorkers(Infinity);
});

const levels = (...sizes: number[]) =>
  sizes.map((width) => ({
    data: new Uint8Array(width * width * 4),
    width,
    height: width,
  }));
const picture = (mips: ReturnType<typeof levels>) => {
  const t = new DataTexture(mips[0].data, mips[0].width, mips[0].height);
  t.mipmaps = mips;
  return t;
};

describe('pictures on Low', () => {
  test('large ones are halved, the others and every other quality level keep theirs', () => {
    expect(pictureSize(2048, 1024)).toEqual([2048, 1024]);
    expect(decodeSmall(1024, 1024)).not.toHaveProperty('resizeWidth');
    setSmallPictures(true);
    expect(pictureSize(2048, 1024)).toEqual([1024, 512]);
    expect(pictureSize(512, 512)).toEqual([512, 512]);
    expect(decodeSmall(1024, 512)).toMatchObject({
      resizeWidth: 512,
      resizeHeight: 256,
    });
  });

  test('a browser that cannot shrink while it decodes draws them smaller', async () => {
    const image = {
      naturalWidth: 1024,
      naturalHeight: 512,
    } as HTMLImageElement;
    const canvas = { width: 0, height: 0, getContext: () => null };
    const close = rs.fn();
    setSmallPictures(true);
    rs.stubGlobal('document', { createElement: () => canvas });
    for (const decode of [
      () => Promise.reject(new TypeError()),
      () => Promise.resolve({ width: 1024, height: 512, close }),
    ]) {
      rs.stubGlobal('createImageBitmap', decode);
      expect(await smallPicture(image, true)).toBe(canvas);
      expect(canvas).toMatchObject({ width: 512, height: 256 });
    }
    expect(close).toHaveBeenCalledTimes(1);
    rs.unstubAllGlobals();
  });

  test('one with its levels made loses the sharpest', () => {
    const t = picture(levels(1024, 512, 256));
    smallLevels(t);
    expect(t.image.width).toBe(1024);
    setSmallPictures(true);
    smallLevels(t);
    expect(t.mipmaps!.map((m) => m.width)).toEqual([512, 256]);
    expect(t.image).toBe(t.mipmaps![0]);
  });
});

describe('copies the page lets go', () => {
  test('a picture goes with its upload, and what the disk cache still has to write stays', () => {
    const mips = levels(8, 4);
    const kept = picture(mips);
    freePicture(kept);
    expect(kept.onUpdate).toBeNull();
    setFreeArrays(true);
    const t = picture(mips);
    freePicture(t);
    t.onUpdate!(t);
    expect(t.image).toMatchObject({ data: null, width: 8 });
    expect(t.mipmaps).toHaveLength(0);
    expect(mips.map((m) => m.data.length)).toEqual([256, 64]);
  });

  test('a shape with arrays of its own gives their memory back at once', () => {
    const [own, shared] = [new BoxGeometry(), new BoxGeometry()];
    const array = (g: BoxGeometry) => g.attributes.position.array;
    const [a, b] = [array(own), array(shared)];
    freeOnUpload(own, true);
    freeOnUpload(shared);
    for (const g of [own, shared])
      (g.attributes.position as BufferAttribute).onUploadCallback();
    expect(array(own)).toHaveLength(0);
    expect(array(shared)).toHaveLength(0);
    expect(a.buffer.byteLength).toBe(0);
    expect(b).toHaveLength(72);
  });

  test('leaves: the pixels go, the outlines the trees are cut from stay', () => {
    const atlas = spriteAtlas('juniper');
    const { outlines, mean, width } = atlas;
    dropAtlases();
    expect(atlasShape('juniper')).not.toHaveProperty('albedo');
    expect(atlasShape('juniper')).toMatchObject({ outlines, mean, width });
  });

  test('leaves: Low uploads them without the sharpest level', () => {
    const { albedo } = spriteTextures('small');
    const width = (albedo.image as { width: number }).width;
    const uploaded: number[] = [];
    handOverSprites(
      {
        initTexture: (t: Texture) =>
          uploaded.push((t.image as { width: number }).width),
      },
      'small',
      1,
    );
    expect(uploaded[0]).toBe(width / 2);
    expect(albedo.image).toMatchObject({ data: null });
  });

  test('a start row bucket keeps its count and lets what it wrote go', () => {
    const bucket = new Bucket();
    const soup = () => bucket.soup('a', 'render');
    const first = soup();
    first.pos.push(0, 0, 0, 1, 0, 0, 0, 0, 1);
    first.nor.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
    first.uv.push(0, 0, 1, 0, 0, 1);
    first.col.push(1, 1, 1, 1, 1, 1, 1, 1, 1);
    expect(bucket.triangles).toBe(1);
    expect(bucket.build('row', { plain: true }).children).toHaveLength(1);
    expect(bucket.triangles).toBe(1);
    expect(soup()).not.toBe(first);
  });
});

test('a page short of memory runs fewer workers', () => {
  expect(workerCount()).toBeGreaterThanOrEqual(4);
  limitWorkers(2);
  expect(workerCount()).toBe(2);
});
