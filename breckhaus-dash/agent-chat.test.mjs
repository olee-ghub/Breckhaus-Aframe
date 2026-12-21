import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { answerQuestion, callGemini, groundedReply } from './agentChat.js';

const packet = {
  play: 'Gap Bridge',
  spec_pct: -15,
  night: 'Dec 20 at $640',
  idea: 'Orphan seat',
  from: 'Airlines',
  how: 'Fill the hole between two booked nights.',
  weighed: [{ k: 'Demand gaps', text: '4 open nights in a row' }],
  check: '12 nights scored',
  decision: 'Bridge the gap before cutting the weekend.',
  connected: [],
};

test('a gemini reply that stays inside the page numbers is kept', async () => {
  const live = await answerQuestion({
    packet,
    question: 'Should we drop the open nights?',
    history: [],
    gemini: async () => 'Keep the bridge on Dec 20 at $640. The weekend can wait.',
  });
  assert.equal(live.mode, 'gemini');
  assert.equal(live.provider, 'gemini');
  assert.equal(live.ready, true);
  assert.match(live.reply, /\$640/);
});

test('a gemini reply that invents a rate falls back to the page', async () => {
  const invented = await answerQuestion({
    packet,
    question: 'What rate should we post?',
    history: [],
    gemini: async () => 'Post $1234 tonight.',
  });
  assert.equal(invented.mode, 'grounded');
  assert.equal(invented.ready, true);
  assert.doesNotMatch(invented.reply, /1234/);
  assert.match(invented.reply, /Gap Bridge/);
});

test('a week question answers from that horizon and does not restate every card', () => {
  const reply = groundedReply('What should we do this week?', {
    ...packet,
    brief: {
      headline: 'The next 60 nights are 14 points behind last year.',
      horizons: [
        { label: 'This week', call: '4 open nights sit together.', action: 'Price that run so one stay can cover it.' },
        { label: 'Versus nearby cabins', call: 'Open nights are 14% above the nearby median.', action: 'Keep the public rate.' },
      ],
    },
  });
  assert.match(reply, /4 open nights sit together/);
  assert.match(reply, /Gap Bridge/);
  assert.doesNotMatch(reply, /Versus nearby cabins/);
});

test('without the key the chat still answers from the page and names the secret', async () => {
  const waiting = await answerQuestion({ packet, question: 'What about Airbnb?', history: [] });
  assert.equal(waiting.provider, 'gemini');
  assert.equal(waiting.ready, false);
  assert.equal(waiting.mode, 'grounded');
  assert.match(waiting.reply, /GEMINI_API_KEY/);
  assert.match(waiting.reply, /Airbnb/);
  assert.match(waiting.reply, /does not change a Hospitable or PriceLabs rate|Nothing in this conversation changes/);
});

test('the key is a worker secret, the dock fits a phone and a desktop, and the key is not in the page', async () => {
  const worker = fs.readFileSync(new URL('./worker.js', import.meta.url), 'utf8');
  const app = fs.readFileSync(new URL('./public/app.js', import.meta.url), 'utf8');
  const html = fs.readFileSync(new URL('./public/index.html', import.meta.url), 'utf8');
  const css = fs.readFileSync(new URL('./public/style.css', import.meta.url), 'utf8');
  const source = worker + app + html + css;
  assert.match(worker, /env\.GEMINI_API_KEY/);
  assert.match(worker, /env\.GEMINI_MODEL/);
  assert.match(worker, /\/api\/agent-chat/);
  assert.doesNotMatch(source, /AIza[0-9A-Za-z_-]{10}/);
  assert.doesNotMatch(source, /x-goog-api-key":\s*"[^"]+"/);
  assert.match(html, /id="chatdock"/);
  assert.match(app, /data-chat="open"/);
  assert.match(app, /\/api\/agent-chat/);
  assert.match(css, /\.chatdock\{position:fixed/);
  assert.match(css, /\.chathead \.btn,\.chatform \.btn\{min-height:44px/);
  assert.match(css, /@media \(min-width:760px\)\{\s*\.chatdock\{left:auto/);
  assert.match(css, /body\.chat-open header\.topbar,body\.chat-open \.wrap\{padding-right:min\(22rem,42vw\)\}/);
  assert.match(css, /@media \(min-width:1120px\)\{\s*\.chatdock\{width:min\(24rem,100%\)\}/);

  let called;
  const text = await callGemini({
    apiKey: 'stored-later',
    model: 'gemini-2.5-flash',
    packet: { play: 'Hold Firm' },
    question: 'Hold?',
    history: [{ role: 'assistant', content: 'Earlier note' }],
    fetchImpl: async (url, opts) => {
      called = { url, headers: opts.headers, body: JSON.parse(opts.body) };
      return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: 'Hold Firm stays.' }] } }] }) };
    },
  });
  assert.equal(text, 'Hold Firm stays.');
  assert.match(called.url, /models\/gemini-2\.5-flash:generateContent$/);
  assert.equal(called.headers['x-goog-api-key'], 'stored-later');
  assert.doesNotMatch(called.url, /stored-later/);
  assert.equal(called.body.contents[0].role, 'model');
  assert.equal(called.body.contents[1].role, 'user');
});
