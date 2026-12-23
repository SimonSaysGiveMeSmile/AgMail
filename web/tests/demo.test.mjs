import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { handleDemo } from '../server/demo.mjs';

const origin = 'chrome-extension://' + 'a'.repeat(32);
const body = { task: 'What is due?', mail: ['Review the proof by 4 pm'] };

function harness({ used = 0, cents, fail = false, quotaOk = true } = {}) {
  let raw = cents === undefined ? undefined : JSON.stringify({ cents, windowId: 1, clients: {} });
  const calls = [];
  const key = 'test-placeholder';
  let version = 0;
  const store = {
    async get(_, opts) {
      assert.equal(opts.useCache, false);
      return raw && { statusCode: 200, stream: raw, blob: { etag: 'v' + version } };
    },
    async put(_, value, opts) {
      if (fail || (raw ? opts.ifMatch !== 'v' + version : opts.allowOverwrite !== false)) throw Error('Conflict');
      raw = value;
      version++;
      return { etag: 'v' + version };
    },
  };
  const http = async (url, opts) => {
    assert.equal(opts.headers.Authorization, 'Bearer ' + key);
    assert.equal(opts.redirect, 'error');
    if (url === 'https://us.nbwcode.top/api/usage/token/') {
      return Response.json({ data: quotaOk ? { total_used: used, unlimited_quota: true } : {} });
    }
    assert.equal(url, 'https://us.nbwcode.top/v1/chat/completions');
    calls.push(JSON.parse(opts.body));
    return Response.json({ choices: [{ message: { content: ' Review by 4 pm.' } }] });
  };
  const send = (input = body, from = origin, overrides = {}) => handleDemo(new Request('https://www.agmail.app/api/demo', {
    method: 'POST', headers: { origin: from, 'content-type': 'application/json', 'x-agmail-client': 'chrome' },
    body: JSON.stringify(input),
  }), { key, http, store, now: 300000, ...overrides });
  return { send, calls, ledger: () => raw };
}

test('Demo uses a fixed bounded mail call and returns only the answer', async () => {
  const { send, calls, ledger } = harness();
  const result = await send();
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { answer: 'Review by 4 pm.' });
  assert.equal(calls[0].model, 'gpt-6.2-sol');
  assert.equal(calls[0].max_completion_tokens, 480);
  assert.equal(calls[0].messages.length, 2);
  assert.doesNotMatch(ledger(), /proof|test-placeholder|4 pm|local/);
});

test('Demo rejects other websites, arbitrary upstream settings and excessive input', async () => {
  const { send, calls } = harness();
  assert.equal((await send(body, 'https://other.invalid')).status, 403);
  for (const input of [{ ...body, model: 'other' }, { ...body, task: 'x'.repeat(281) },
    { ...body, mail: [] }, { ...body, mail: [42] }, { ...body, mail: ['x'.repeat(301)] }]) {
    assert.equal((await send(input)).status, 400);
  }
  assert.equal(calls.length, 0);
});

test('No inference without the secret, quota data, a committed reservation and budget', async () => {
  for (const options of [{ used: 10000000 }, { cents: 1981 }, { fail: true }, { quotaOk: false }, { cents: -1 }]) {
    const { send, calls } = harness(options);
    assert.ok((await send()).status >= 400);
    assert.equal(calls.length, 0);
  }
  assert.equal((await harness().send(body, origin, { key: '' })).status, 503);
});

test('Parallel requests cannot double-spend the last reservation or initialize twice', async () => {
  for (const opts of [{}, { cents: 1980 }]) {
    const { send, calls } = harness(opts);
    const results = await Promise.all([send(), send(), send()]);
    assert.equal(results.filter(r => r.ok).length, 1);
    assert.equal(calls.length, 1);
  }
});

test('Failed inference keeps its reservation, and the client limit rolls over without resetting total spend', async () => {
  const { send, calls, ledger } = harness();
  const failure = await send(body, origin, { http: async url => url.endsWith('/token/')
    ? Response.json({ data: { unlimited_quota: true, total_used: 0 } })
    : new Response('sensitive upstream failure', { status: 502 }) });
  assert.equal(failure.status, 502);
  assert.equal((await failure.json()).error, 'provider');
  for (let i = 0; i < 5; i++) assert.ok((await send()).ok);
  assert.equal((await send()).status, 429);
  assert.equal(calls.length, 5);
  assert.ok((await send(body, origin, { now: 600000 })).ok);
  assert.equal(JSON.parse(ledger()).cents, 140);
});

test('A single Gmail section is opt-in, bounded, and charged to the same ledger', async () => {
  const { send, calls, ledger } = harness({ cents: 1980 });
  const open = { ...body, source: 'open-message', mail: ['Review\n' + '📬'.repeat(2996)] };
  for (const input of [{ ...open, source: 'other' }, { ...open, mail: ['one', 'two'] },
    { ...open, mail: ['x'.repeat(6001)] }, { ...open, html: '<p>private</p>' }, { ...open, id: 'thread' }]) {
    assert.equal((await send(input)).status, 400);
  }
  assert.equal(calls.length, 0);
  assert.equal((await send(open)).status, 200);
  assert.deepEqual(JSON.parse(calls[0].messages[1].content), { task: body.task, mail: open.mail });
  assert.equal(JSON.parse(ledger()).cents, 2000);
  assert.doesNotMatch(ledger(), /Review|📬/);
  assert.equal((await send(body)).status, 429);
  assert.equal(calls.length, 1);
});

const denied = { error: 'limit', reason: 'provider_quota' };
const rejectQuota = () => Response.json({ error: {
  type: 'new_api_error', code: 'insufficient_user_quota', message: 'private provider balance and request ID',
} }, { status: 403 });
const quotaHttp = (onChat, used = 0) => async url => url.endsWith('/token/')
  ? Response.json({ data: { unlimited_quota: true, total_used: used } })
  : onChat();

test('Provider account quota can fail with a valid unlimited key. Suppress repeats, then recover', async () => {
  const { send, calls, ledger } = harness({ cents: 1980 });
  const result = await send(body, origin, { http: quotaHttp(rejectQuota) });
  assert.equal(result.status, 429);
  assert.deepEqual(await result.json(), denied);
  assert.equal(JSON.parse(ledger()).cents, 1980);
  assert.doesNotMatch(ledger(), /provider balance|test-placeholder|Review|proof/);
  assert.deepEqual(await (await send(body, origin, { now: 359999 })).json(), denied);
  assert.equal(calls.length, 0);
  assert.equal((await send(body, origin, { now: 360001 })).status, 200);
  assert.equal(calls.length, 1);
  assert.equal(JSON.parse(ledger()).cents, 2000);
  assert.deepEqual(await (await send()).json(), { error: 'limit' });
});

test('A rejected reservation keeps previous token use and cannot roll back a newer reservation', async () => {
  const { send, ledger } = harness();
  await send(body, origin, { http: quotaHttp(rejectQuota, 12001) });
  assert.equal(JSON.parse(ledger()).cents, 3);
  const newer = harness();
  const slow = quotaHttp(async () => {
    assert.equal((await newer.send()).status, 200);
    return rejectQuota();
  });
  assert.deepEqual(await (await newer.send(body, origin, { http: slow })).json(), denied);
  assert.equal(JSON.parse(newer.ledger()).cents, 40);
});

test('Uncertain failures keep the reservation and never disclose upstream messages', async () => {
  for (const response of [
    Response.json({ error: { code: 'insufficient_user_quota', message: 'secret' } }, { status: 500 }),
    Response.json({ error: { code: 'unknown', message: 'secret' } }, { status: 403 }),
    Response.json({ choices: [{ message: { content: ' ' } }] }),
    new Response('secret', { status: 502 }),
  ]) {
    const { send, ledger } = harness();
    const reply = await send(body, origin, { http: quotaHttp(() => response) });
    assert.equal(reply.status, 502);
    assert.deepEqual(await reply.json(), { error: 'provider' });
    assert.equal(JSON.parse(ledger()).cents, 20);
  }
});
