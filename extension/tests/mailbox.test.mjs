import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readMailbox } from '../src/sidepanel/mailbox.ts';

function fixture(url, location = url) {
  const injections = [];
  globalThis.chrome = {
    tabs: { query: async query => {
      assert.deepEqual(query, { active: true, currentWindow: true });
      return [{ url, id: 17 }];
    } },
    scripting: { executeScript: async ({ target, func, args }) => {
      injections.push(target);
      globalThis.location = new URL(location);
      globalThis.getComputedStyle = () => ({ visibility: 'visible' });
      globalThis.document = { querySelectorAll: () => Array.from({ length: 6 }, (_, i) => ({
        getClientRects: () => i === 0 ? [] : [1],
        closest: () => null,
        querySelector: selector => ({
          textContent: selector.includes('.bog') || selector.includes('message-subject')
            ? 'Message ' + i : ' — ' + 'snippet '.repeat(80),
        }),
      })) };
      return [{ result: func(...args) }];
    } },
  };
  return injections;
}

test('Only allowed HTTPS inbox hosts receive a script', async () => {
  for (const url of ['https://mail.google.com.invalid/', 'http://mail.google.com/', 'https://example.org/']) {
    const calls = fixture(url);
    assert.equal(await readMailbox(), null);
    assert.equal(calls.length, 0);
  }
});

test('A navigation between query and injection does not expose another folder', async () => {
  fixture('https://mail.google.com/#inbox', 'https://mail.google.com/#sent');
  assert.deepEqual((await readMailbox()).rows, []);
});

test('Visible Gmail and Outlook rows are bounded and paged without hidden content', async () => {
  for (const host of ['mail.google.com', 'outlook.office.com', 'outlook.live.com', 'outlook.office365.com']) {
    const calls = fixture('https://' + host + '/');
    const first = await readMailbox();
    assert.deepEqual(calls, [{ tabId: 17 }]);
    assert.equal(first.provider, host === 'mail.google.com' ? 'Gmail' : 'Outlook');
    assert.equal(first.rows.length, 3);
    assert.equal(first.rows[0].subject, 'Message 1');
    assert.equal(first.hasNext, true);
    for (const item of first.rows) {
      assert.ok(item.snippet.startsWith('snippet'));
      assert.ok(item.subject.length + item.snippet.length <= 297);
    }
    const last = await readMailbox(3);
    assert.deepEqual(last.rows.map(r => r.subject), ['Message 4', 'Message 5']);
    assert.equal(last.hasNext, false);
  }
});
