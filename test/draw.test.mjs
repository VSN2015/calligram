import test from 'node:test';
import assert from 'node:assert/strict';
import { drawPrompt, DRAW_SYSTEM_PROMPT, DRAW_TIMEOUT_MS, svgFromOutput } from '../lib/draw.mjs';

const GOOD = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000"><defs><radialGradient id="g"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#003"/></radialGradient></defs><rect width="1600" height="1000" fill="url(#g)"/><circle cx="800" cy="500" r="300" fill="#fc0"/></svg>';

test('the prompt carries the phrase and nothing else that varies, and the system prompt is fixed', () => {
  assert.equal(drawPrompt('con mèo ngắm trăng'), '<subject>\ncon mèo ngắm trăng\n</subject>');
  assert.equal(typeof DRAW_SYSTEM_PROMPT, 'string');
  assert.match(DRAW_SYSTEM_PROMPT, /viewBox="0 0 1600 1000"/);
  assert.match(DRAW_SYSTEM_PROMPT, /<subject>/);
  assert.equal(DRAW_TIMEOUT_MS, 120000);
});
test('the system prompt asks for text-art friendly drawings: one large centred subject, strong subject/background contrast, no text', () => {
  for (const re of [/one main subject/i, /40.{1,4}70%/, /centred/i, /contrast/i, /light subject on a dark background/i,
    /not share (its|their) tone/i, /no fine detail/i, /no thin lines/i, /no text and no letters/i, /viewBox="0 0 1600 1000"/, /exactly one <svg> element/]) {
    assert.match(DRAW_SYSTEM_PROMPT, re, String(re));
  }
});
test('the user prompt holds only the phrase', () => {
  assert.equal(drawPrompt('a red fox'), '<subject>\na red fox\n</subject>');
  assert.equal(drawPrompt('x').replace(/<\/?subject>|\n|x/g, ''), '');
});
test('svgFromOutput accepts an SVG inside a fence and prose, and turns every other shape into bad_output', () => {
  const ok = svgFromOutput('Here:\n```svg\n' + GOOD + '\n```\n hope you like it');
  assert.equal(ok.ok, true); assert.match(ok.svg, /^<svg xmlns=/); assert.equal(ok.width, 1024); assert.equal(ok.elements > 0, true);
  for (const bad of ['just words', GOOD.slice(0, 200), '', GOOD + GOOD, '<svg viewBox="0 0 10 10"><text>Hi</text></svg>',
    '<!DOCTYPE svg [<!ENTITY x "y">]>' + GOOD, '<?xml version="1.0"?>' + GOOD, null, 5]) {
    assert.deepEqual(svgFromOutput(bad), { ok: false, code: 'bad_output' }, String(bad).slice(0, 40));
  }
});
