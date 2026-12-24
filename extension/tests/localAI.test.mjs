import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localReady, askLocal, localStartCommand } from '../src/sidepanel/localAI.ts';

const ready = { details: { family: 'qwen2', format: 'gguf' }, capabilities: ['completion'] };
const signal = new AbortController().signal;
const request = { task: 'Find deadlines', mail: ['Review by Friday'] };

test('Checking the fixed local endpoint sends no mail and accepts only a local chat model', async () => {
  for (const [model, expected] of [
    [ready, true], [{}, false], [{ ...ready, remote_host: 'https://remote.invalid' }, false],
    [{ ...ready, remote_model: 'anything' }, false], [{ ...ready, capabilities: ['embedding'] }, false],
  ]) {
    const result = await localReady(async (url, opts) => {
      assert.equal(url, 'http://127.0.0.1:11435/api/show');
      assert.deepEqual(JSON.parse(opts.body), { model: 'qwen2.5:3b' });
      assert.equal(opts.redirect, 'error');
      assert.equal(opts.credentials, 'omit');
      return Response.json(model);
    });
    assert.equal(result, expected);
  }
  assert.equal(await localReady(async () => { throw Error('offline'); }), false);
});

test('Local model only receives the selected plain text, with tools and streaming off', async () => {
  let calls = 0;
  const answer = await askLocal({ ...request, url: 'private tab', id: 'secret' }, signal, async (url, opts) => {
    calls++;
    assert.equal(url, 'http://127.0.0.1:11435/api/chat');
    assert.equal(opts.signal, signal);
    assert.equal(opts.cache, 'no-store');
    assert.equal(opts.redirect, 'error');
    assert.equal(opts.credentials, 'omit');
    assert.equal(opts.headers.Authorization, undefined);
    const data = JSON.parse(opts.body);
    assert.equal(data.stream, false);
    assert.equal(data.model, 'qwen2.5:3b');
    assert.equal(data.tools, undefined);
    assert.deepEqual(JSON.parse(data.messages[1].content), request);
    assert.doesNotMatch(opts.body, /private tab|secret/);
    return Response.json({ message: { content: ' Review by Friday. ' } });
  });
  assert.equal(calls, 1);
  assert.equal(answer, 'Review by Friday.');
});

test('An unavailable or empty local reply never falls back to another service', async () => {
  for (const response of [new Response('private error', { status: 403 }), Response.json({ message: { content: '' } })]) {
    const urls = [];
    await assert.rejects(askLocal(request, signal, async url => { urls.push(url); return response; }), /Local inference failed/);
    assert.deepEqual(urls, ['http://127.0.0.1:11435/api/chat']);
  }
});

test('Startup command binds only to this computer and allows just this extension origin', () => {
  const id = 'a'.repeat(32);
  const cmd = localStartCommand(id);
  assert.ok(cmd.includes('OLLAMA_ORIGINS=chrome-extension://' + id));
  assert.match(cmd, /OLLAMA_HOST=127\.0\.0\.1:11435/);
  assert.match(cmd, /OLLAMA_NO_CLOUD=1/);
  assert.doesNotMatch(cmd, /\*/);
  assert.throws(() => localStartCommand('bad; echo bad'));
});

test('A greeting needs no inbox data', async () => {
  await askLocal({ ...request, task: 'hi' }, signal, async (_, opts) => {
    assert.doesNotMatch(opts.body, /Review by Friday/);
    assert.equal(JSON.parse(opts.body).messages[1].content, 'hi');
    return Response.json({ message: { content: 'Hello!' } });
  });
});
