import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync}from'node:fs';
import {createHash}from'node:crypto';
const sha=value=>createHash('sha256').update(value).digest('hex');

test('assisted toss preserves the original UI markup structure, controls and stylesheet',()=>{
  const html=readFileSync(new URL('../catch-v1.19.0.html',import.meta.url),'utf8');
  const tags=(html.match(/<[^>]*>/g)||[]).join('');
  assert.equal(sha(tags),'d32939e02761534a2aeb71f00be1b32ea4d09757a6ce9b34351305d3ed896360');
  for(const name of['catch.css','catch-v1.19.0.css'])
    assert.equal(sha(readFileSync(new URL('../'+name,import.meta.url))),'e20181750fb9075a3efe32ab435f925cac6356bdf4b67a7fb6c2143a7c6f0349');
  assert.match(html,/stationary release starts at 25%/);
  assert.doesNotMatch(html,/still release drops the ball|Watch for PULLING BACK/);
});
