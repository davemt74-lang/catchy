import { performance } from 'node:perf_hooks';
import { harness, hand } from '../tests/helpers/catch-harness.mjs';

const frames = Number(process.env.CATCH_BENCH_FRAMES) || 20000;
const samples = Array.from({ length: 120 }, (_, i) => hand({
  x: .5 + .12 * Math.sin(i / 20), y: .5 + .03 * Math.cos(i / 20),
  scale: Math.exp(.10 * Math.sin(i / 30)) }));
function run(count) {
  const h = harness({assisted:true}); h.pickup();
  const start = performance.now();
  for (let i = 0; i < count; i++) h.send(400 + i * (1000 / 30), samples[i % samples.length]);
  return { milliseconds: performance.now() - start, diagnosticFrames: h.app.diagnostics.frames.count,
    historySamples: h.app.motion._hands.right.history.length,
    throws: h.app.game.getSnapshot().stats.throws };
}
run(2000);
const runs = Array.from({ length: 3 }, () => run(frames));
const median = runs.map(r => r.milliseconds).sort((a,b) => a-b)[1];
console.log(JSON.stringify({ environment: process.version, framesPerRun: frames,
  medianMs: median, microsecondsPerObservation: median * 1000 / frames, runs }, null, 2));
