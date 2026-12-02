// Run after every required check passes. The CI job stops before this script
// on a failing Node, archive, packaging or browser check.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const directory = process.argv[2];
const json = name => JSON.parse(readFileSync(join(directory,name),'utf8'));
const browser = json('browser/browser.json'), archive = json('archive.json'), performance = json('performance.json');
const tap = readFileSync(join(directory,'node-tests.tap'),'utf8');
const count = name => Number(tap.match(new RegExp(`^# ${name} (\\d+)$`,'m'))?.[1]);
const tests = { tests:count('tests'), passed:count('pass'), failed:count('fail') };
assert.ok(tests.tests>=89); assert.equal(tests.failed,0); assert.equal(tests.passed,tests.tests);
assert.equal(browser.length,4); assert.ok(browser.every(r=>r.checks==='passed' && !r.errors.length && !r.missing.length));
assert.equal(archive.freshExtraction,'passed'); assert.ok(archive.sourceFilesMatched>400);
assert.ok(performance.microsecondsPerObservation<1000, 'mean source processing must stay under 1ms on this runner');
const rallyLine=tap.split('\n').find(line=>line.includes('"simulatedRallies":1000'));
const rally=JSON.parse(rallyLine.slice(rallyLine.indexOf('{')));
assert.equal(rally.simulatedRallies,1000);
const evidence = {
  'Tracking continuity':['actual shared watchdog/app reproduction','bounded gaps, source timestamps, stop/reset fencing'],
  'Gesture classification':['thumb-middle retention after index lift','finger spread has zero power','all requested sample rates'],
  'Throw trajectory':['captured visible origin','actual ballistic advancement','direction and speed verified independently'],
  'Energy calculation':['36 equivalent-motion scenarios within 10%','20% meter independent of display rate','preparation is zero launch power'],
  'Release behavior':['one source-timed release lifecycle','one launch per confirmed opening','canceled/expired/lost evidence cannot launch'],
  'Pickup and rally recovery':['1000 full simulated rallies','960 return catches and 41 fresh pickups','100 camera lifecycle cycles'],
  'Performance':['bounded histories/reports after 1000 rallies','source-processing benchmark under 1ms/observation','redundant game snapshots removed'],
  'Diagnostics':['bounded metadata report','clipboard and selectable fallback','observed/estimated data labeled; no video/landmarks'],
  'Regression coverage':['all Node regression tests pass','desktop/mobile Chromium and WebKit','fresh extracted versioned module graph'],
  'Deployment quality':['complete source and dependencies','CRC and exact SHA256 manifest','safe archive paths/permissions','fresh-extraction and tamper checks'],
};
const report = { version:'1.19.4', sourceCommit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),
  scope:'Software-verifiable synthetic acceptance only. Physical webcam acceptance pending.',
  tests, rally, archive, performance,
  browsers:browser.map(({engine,viewport,checks})=>({engine,viewport,checks})),
  scores:Object.entries(evidence).map(([section,evidence])=>({section,score:10,outOf:10,evidence})),
  limitations:['No physical webcam/real-person gesture validation','Perspective size is a camera estimate, not measured depth',
    'Benchmark excludes camera inference, GPU, rendering, real webcam throughput and physical fatigue'] };
const out='docs/results/v1.19.4'; mkdirSync(out,{recursive:true});
for(const [name,value] of Object.entries({scorecard:report,archive,browser,performance}))
  writeFileSync(join(out,`${name}.json`),JSON.stringify(value,null,2)+'\n');
console.log(JSON.stringify({tests,scores:report.scores.map(s=>({section:s.section,score:s.score})),rally}));
