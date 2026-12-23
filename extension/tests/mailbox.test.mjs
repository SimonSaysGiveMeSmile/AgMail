import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readMailbox, highlightMessage } from '../src/sidepanel/mailbox.ts';

function fixture(url, location = url, bodies = []) {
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
      globalThis.document = { querySelectorAll: selector => {
        if (selector.includes('.a3s')) return bodies;
        if (selector.includes('h2.hP')) return [{ getClientRects: () => [1], closest: () => null, innerText: 'Review' }];
        return Array.from({ length: 6 }, (_, i) => ({
        getClientRects: () => i === 0 ? [] : [1],
        closest: () => null,
        querySelector: selector => ({
          textContent: selector.includes('.bog') || selector.includes('message-subject')
            ? 'Message ' + i : ' — ' + 'snippet '.repeat(80),
        }),
      })); } };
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

function gmailBody(innerText, id = 'email-1') {
  return {
    innerText, getClientRects: () => [1],
    closest: selector => selector === '[data-message-id]' ? { getAttribute: () => id } : null,
    querySelectorAll: () => [{}, {}, {}],
    scrollIntoView() { this.scrolled = true; },
    animate() { this.highlighted = true; },
  };
}

test('The last expanded Gmail message takes precedence over inbox rows. HTML stays local', async () => {
  const url = 'https://mail.google.com/mail/u/0/#inbox/abcdefghijklmnop';
  const body = gmailBody('Visible text\nsecond line');
  const hidden = { ...gmailBody('Private collapsed body'), getClientRects: () => [] };
  fixture(url, url, [gmailBody('Earlier message'), body, hidden]);
  const box = await readMailbox();
  assert.deepEqual(box.rows, [{subject:'Review', snippet:body.innerText}]);
  assert.equal(box.open.characters, body.innerText.length);
  assert.equal(box.open.elements, 3);
  assert.equal(box.hasNext, false);
  assert.equal(body.highlighted, undefined);
  assert.equal(await highlightMessage(box), true);
  assert.ok(body.scrolled && body.highlighted);
  const changed = gmailBody('Other message', 'email-2');
  fixture(url, url, [changed]);
  assert.equal(await highlightMessage(box), false);
  assert.equal(changed.scrolled, undefined);
  fixture(url, url, [hidden]);
  assert.deepEqual((await readMailbox()).rows, []);
});

test('Long Gmail bodies page without losing emoji or breaking the request limit', async () => {
  const url = 'https://mail.google.com/mail/u/0/#sent/abcdefghijklmnop';
  const text = 'a'.repeat(5599) + '📬' + 'b'.repeat(6200);
  fixture(url, url, [gmailBody(text)]);
  const sections = [];
  let box;
  do {
    box = await readMailbox(sections.length);
    const row = box.rows[0];
    assert.ok(row.subject.length + row.snippet.length + 3 <= 6000);
    assert.equal(row.snippet.isWellFormed(), true);
    sections.push(row.snippet);
  } while (box.hasNext && sections.length < 5);
  assert.equal(box.open.sections, 3);
  assert.equal(sections.join(''), text);
});
