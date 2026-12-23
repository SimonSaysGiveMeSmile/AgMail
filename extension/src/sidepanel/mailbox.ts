export type Excerpt = { subject: string; snippet: string };
type OpenMessage = { id: string; characters: number; elements: number; sections: number };
type Preview = { rows: Excerpt[]; hasNext: boolean; open?: OpenMessage };
export type Mailbox = Preview & { provider: string; start: number; tabId: number; url: string };

const hosts = ['mail.google.com', 'outlook.office.com', 'outlook.live.com', 'outlook.office365.com'];

// Execute in Chrome's isolated world on demand. This also works for tabs opened
// before the extension was installed, without a reload or content-script listener.
function readVisibleMail(allowed: string[], expected: string, start: number, highlight: string | null): Preview {
  if (location.protocol !== 'https:' || !allowed.includes(location.hostname) || location.href !== expected) return { rows: [], hasNext: false };
  const gmail = location.hostname === 'mail.google.com';
  const visible = (node: HTMLElement) => node.getClientRects().length > 0 &&
    !node.closest('[aria-hidden="true"], [contenteditable="true"]') && getComputedStyle(node).visibility === 'visible';
  const clean = (value?: string | null) => (value ?? '').replace(/\s+/g, ' ').trim();

  if (gmail) {
    // Gmail may keep the inbox in the DOM while displaying a conversation.
    const bodies = [...document.querySelectorAll<HTMLElement>('[role="main"] [data-message-id] .a3s, [role="main"] .a3s[data-message-id]')];
    const body = bodies.reverse().find(visible);
    if (body) {
      const id = body.closest('[data-message-id]')?.getAttribute('data-message-id');
      const text = body.innerText.trim();
      if (!id || !text || (highlight && id !== highlight)) return { rows: [], hasNext: false };
      const heading = [...document.querySelectorAll<HTMLElement>('[role="main"] h2.hP')].find(visible);
      const subject = clean(heading?.innerText).slice(0, 132);
      // Leave headroom for the subject within the 6,000-character payload.
      const sections: string[] = [];
      for (let offset = 0; offset < text.length;) {
        let end = Math.min(offset + 5600, text.length);
        if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end--;
        sections.push(text.slice(offset, end));
        offset = end;
      }
      if (!sections[start]) return { rows: [], hasNext: false };
      if (highlight) {
        body.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
        body.animate([{ outline: '3px solid #5868ed', outlineOffset: '3px' },
          { outline: '3px solid transparent', outlineOffset: '3px' }], { duration: 1800 });
      }
      return {
        rows: [{ subject, snippet: sections[start] }], hasNext: start + 1 < sections.length,
        open: { id, characters: text.length, elements: body.querySelectorAll('*').length, sections: sections.length },
      };
    }
    // Wait for the new thread to render instead of selecting stale list rows.
    if (highlight || /^#(?:inbox|all|sent|drafts|trash|spam|starred|important|snoozed)\/[\w-]{15,}/.test(location.hash)) {
      return { rows: [], hasNext: false };
    }
  }
  const selector = gmail
    ? '[role="main"] tr.zA, [role="main"] tr:has([data-legacy-thread-id]), tr.zA'
    : '[role="listbox"] [role="option"], [role="listbox"] [role="listitem"], [data-convid][role="option"]';
  const result: Excerpt[] = [];
  let index = 0;
  for (const row of document.querySelectorAll<HTMLElement>(selector)) {
    if (!visible(row)) continue;
    const subjectEl = row.querySelector(gmail
      ? '.bog, .y6 span, [data-legacy-thread-id]'
      : '[data-testid="message-subject"], [data-testid="subject"], span[title]');
    const subject = clean(subjectEl?.textContent || subjectEl?.getAttribute('title')).slice(0, 132);
    const snippetEl = row.querySelector(gmail ? '.y2' : '[data-testid="message-preview"], [data-testid="preview"]');
    const snippet = clean(snippetEl?.textContent ||
      (!gmail ? row.querySelectorAll('span')[2]?.textContent || row.getAttribute('aria-label') : ''))
      .replace(/^[–—-]\s*/, '').slice(0, 297 - subject.length);
    if (!subject && !snippet) continue;
    if (index++ < start) continue;
    if (result.length === 3) return { rows: result, hasNext: true };
    result.push({ subject, snippet });
  }
  return { rows: result, hasNext: false };
}

export async function readMailbox(start = 0, highlight?: Mailbox): Promise<Mailbox | null> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url) return null;
  if (highlight && (!highlight.open || highlight.tabId !== tab.id || highlight.url !== tab.url)) return null;
  const url = new URL(tab.url);
  if (url.protocol !== 'https:' || !hosts.includes(url.hostname)) return null;
  const [data] = await chrome.scripting.executeScript({
    target: { tabId: tab.id }, func: readVisibleMail, args: [hosts, tab.url, start, highlight?.open?.id ?? null],
  });
  return { provider: url.hostname === 'mail.google.com' ? 'Gmail' : 'Outlook',
    rows: data?.result?.rows ?? [], open: data?.result?.open, start, hasNext: !!data?.result?.hasNext, tabId: tab.id, url: tab.url };
}

export async function highlightMessage(box: Mailbox): Promise<boolean> {
  return !!box.open && (await readMailbox(box.start, box))?.open?.id === box.open.id;
}
