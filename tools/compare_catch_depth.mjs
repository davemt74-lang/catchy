import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CatchDepthGesture as Current } from '../catch-natural-throw.js';
import { hand, aspect } from '../tests/helpers/catch-harness.mjs';

const baseline = 'cdbe9fa547cb6f8faec866c2d5910a22bc6b64bc';
const temp = mkdtempSync(join(tmpdir(), 'catch-depth-comparison-'));
try {
  for (const name of ['catch-natural-throw', 'catch-throw-geometry']) {
    const source = execFileSync('git', ['show', `${baseline}:${name}.js`], { encoding: 'utf8' })
      .replaceAll("'./catch-throw-geometry.js'", "'./catch-throw-geometry.mjs'");
    writeFileSync(join(temp, `${name}.mjs`), source);
  }
  const { CatchDepthGesture: Previous } = await import(pathToFileURL(join(temp, 'catch-natural-throw.mjs')));
  const run = (Type, sample) => {
    const d = new Type();
    for (const [at, raw] of sample) d.observe(raw, at, true, aspect);
    return d.read(sample.at(-1)[0]);
  };
  const comparison = { baseline, environment: process.version, equivalentDepth: [], rotationOnly: {} };
  for (const fps of [10,15,20,30,60]) {
    const samples = Array.from({ length: fps * 2 + 1 }, (_, i) => {
      const at = 400 + i * 1000 / fps;
      const log = at <= 1400 ? -.22 * (at - 400) / 1000 : -.22 + .3 * (at - 1400) / 1000;
      return [at, hand({ scale: Math.exp(log) })];
    });
    comparison.equivalentDepth.push({ fps, before: run(Previous, samples).power, after: run(Current, samples).power });
  }
  const rotation = Array.from({ length: 19 }, (_, i) => {
    const at = 400 + i * 100;
    return [at, hand({ width: at <= 1300 ? 1 - (at - 400) * .00045 : .595 + (at - 1300) * .00055 })];
  });
  comparison.rotationOnly = { before: run(Previous, rotation).power, after: run(Current, rotation).power };
  console.log(JSON.stringify(comparison, null, 2));
} finally { rmSync(temp, { recursive: true, force: true }); }
