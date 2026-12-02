import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { estimateCatchThrow } from '../catch-game.js';
import { harness, hand } from './helpers/catch-harness.mjs';

test('confirmed release follows the captured ballistic origin, direction and game power', () => {
  const h = harness(); h.pickup();
  h.send(400, hand({ x: .56, y: .49 }));
  h.send(480, hand({ x: .65, y: .47 }));
  h.send(560, hand({ x: .74, y: .45 }));
  const candidate = h.send(640, hand({ x: .8, y: .4, index: .8, middle: .8 }));
  const release = h.send(740, hand({ x: .9, y: .35, index: .8, middle: .8 }));
  assert.equal(release.game.phase, 'outbound');
  const report = release.game.lastThrow;
  assert.equal(report.releasePoint.x, candidate.game.ball.x);
  assert.equal(report.releasePoint.y, candidate.game.ball.y);
  const trajectory = estimateCatchThrow(report.releasePoint, report);
  assert.deepEqual(release.game.ball.velocity, trajectory.velocity);
  const after = h.tick(840).ball;
  assert.ok(Math.abs(after.x - (report.releasePoint.x + trajectory.velocity.x * .1)) < 1e-6);
  assert.ok(Math.abs(after.y - (report.releasePoint.y + trajectory.velocity.y * .1 - 3 * .1 ** 2)) < 1e-6);
  assert.ok(Math.abs(after.z - trajectory.velocity.z * .1) < 1e-6);
});

test('heading and loft depend on observed direction, without solving for Orbit', () => {
  const origin = { x: -2, y: 3, z: 0 };
  const reports = [.15,.4,.8].map(power => estimateCatchThrow(origin, { throwMode: 'natural', power,
    handVelocity: { x: 2, y: 1 }, aim: { x: 0, y: 0 } }));
  const slopes = reports.map(r => r.velocity.y / r.velocity.z);
  assert.ok(slopes.every(s => Math.abs(s - slopes[0]) < 1e-12));
  assert.ok(reports[2].speed > reports[1].speed && reports[1].speed > reports[0].speed);
  const opposite = estimateCatchThrow(origin, { throwMode: 'natural', power: .4,
    handVelocity: { x: -2, y: 1 } });
  assert.ok(opposite.velocity.x < 0); assert.ok(reports[1].velocity.x > 0);
});

test('active and filename-versioned Catch modules are identical apart from import paths', () => {
  for (const name of ['catch-assisted-toss','catch-game','catch-natural-throw','catch-motion','catch-app','catch-camera','catch-feedback','catch-diagnostics']) {
    const source = readFileSync(new URL(`../${name}.js`, import.meta.url), 'utf8');
    const versioned = readFileSync(new URL(`../${name}-v1.19.0.js`, import.meta.url), 'utf8');
    assert.equal(versioned, source.replace(/(from '\.\/[a-z0-9-]+)(\.js')/g, '$1-v1.19.0$2'), name);
  }
});
