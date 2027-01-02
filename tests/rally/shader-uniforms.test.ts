import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from '@rstest/core';
import { ShaderChunk } from 'three';
// (puts its chunks in on import)
import '../../src/games/rally/engine/world-shading';

/** What is left of GLSL once its `#if`s are decided for a material with these defines. */
function preprocessed(glsl: string, defines: string[]): string {
  const on = new Set(defines);
  const stack: { live: boolean; done: boolean }[] = [];
  const live = () => stack.every((s) => s.live);
  const holds = (expr: string) =>
    Boolean(
      new Function(
        `return ${expr
          .replace(/defined\s*\(?\s*(\w+)\s*\)?/g, (_, k) => `${on.has(k)}`)
          .replace(/\b(?!true\b|false\b)[A-Za-z_]\w*/g, '0')}`,
      )(),
    );
  const out: string[] = [];
  for (const line of glsl.replace(/\/\*[\s\S]*?\*\//g, '').split('\n')) {
    const text = line.replace(/\/\/.*/, '').trim();
    const [, word, rest = ''] = /^#\s*(\w+)\s*(.*)$/.exec(text) ?? [];
    const open = (yes: boolean) => stack.push({ live: yes, done: yes });
    if (word === 'ifdef') open(on.has(rest));
    else if (word === 'ifndef') open(!on.has(rest));
    else if (word === 'if') open(live() && holds(rest));
    else if (word === 'elif' || word === 'else') {
      const top = stack[stack.length - 1];
      top.live = !top.done && (word === 'else' || holds(rest));
      top.done ||= top.live;
    } else if (word === 'endif') stack.pop();
    else if (!live()) continue;
    else if (word === 'define') on.add(rest.split(/[\s(]/)[0]);
    else if (!word) out.push(text);
  }
  return out.join('\n');
}

describe('the world shading of the WebGL materials', () => {
  test.each([
    ['a plain material', []],
    ['a road', ['RALLY_WET', 'RALLY_GROUND']],
    ['a leaf', ['RALLY_FOLIAGE']],
    ['the car', ['RALLY_CAR_DIRT']],
  ])('%s declares every name it uses', (_, defines) => {
    const { common, lights_pars_begin } = ShaderChunk;
    const code = preprocessed(common + '\n' + lights_pars_begin, defines);
    const declared = new Set(
      [
        ...code.matchAll(
          /\b(?:float|u?int|bool|void|[iub]?vec[234]|mat[234]|(?:highp |mediump )?sampler\w+)\s+(ws\w+)/g,
        ),
      ].map((m) => m[1]),
    );
    const used = new Set(code.match(/(?<![.\w])ws[A-Z]\w*/g));
    expect(used.size).toBeGreaterThan(20);
    expect([...used].filter((name) => !declared.has(name))).toEqual([]);
  });

  // Without them a sampler stays on texture unit 0, and WebGL drops the draw where a shadow map is bound there.
  test('every material with its own shader hook passes the world uniforms on', () => {
    const root = join(__dirname, '../../src/games/rally');
    const missing: string[] = [];
    for (const file of readdirSync(root, {
      recursive: true,
      encoding: 'utf8',
    })) {
      if (!file.endsWith('.ts')) continue;
      const code = readFileSync(join(root, file), 'utf8');
      for (const hook of code.matchAll(/\bonBeforeCompile = \(/g)) {
        const body = code.slice(hook.index + 20, hook.index + 350);
        // (handed on: the world's own call, the default hook, the hook it wraps; a shadow pass reads none)
        if (
          !/addWorldUniforms\(|worldUniforms|onBeforeCompile(\.call)?\(|baseHook\.call|before\(shader|shape\??\.apply/.test(
            body,
          )
        )
          missing.push(
            `${file}:${code.slice(0, hook.index).split('\n').length}`,
          );
      }
    }
    expect(missing).toEqual([]);
  });
});
