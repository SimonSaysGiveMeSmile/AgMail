export type Excerpt = { subject: string; snippet: string };
export type Mailbox = { provider: string; rows: Excerpt[]; start: number; hasNext: boolean; tabId: number; url: string };

const hosts = ['mail.google.com', 'outlook.office.com', 'outlook.live.com', 'outlook.office365.com'];

// Execute in Chrome's isolated world on demand. This also works for tabs opened
// before the extension was installed, without a reload or content-script listener.
function readVisibleRows(allowed: string[], expected: string, start: number) {
  if (location.protocol !== 'https:' || !allowed.includes(location.hostname) || location.href !== expected) return { rows: [], hasNext: false };
  const gmail = location.hostname === 'mail.google.com';
  const selector = gmail
    ? '[role="main"] tr.zA, [role="main"] tr:has([data-legacy-thread-id]), tr.zA'
    : '[role="listbox"] [role="option"], [role="listbox"] [role="listitem"], [data-convid][role="option"]';
  const result: { subject: string; snippet: string }[] = [];
  let index = 0;
  const clean = (value?: string | null) => (value ?? '').replace(/\s+/g, ' ').trim();
  for (const row of document.querySelectorAll<HTMLElement>(selector)) {
    if (!row.getClientRects().length || row.closest('[aria-hidden="true"]') || getComputedStyle(row).visibility === 'hidden') continue;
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

export async function readMailbox(start = 0): Promise<Mailbox | null> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url) return null;
  const url = new URL(tab.url);
  if (url.protocol !== 'https:' || !hosts.includes(url.hostname)) return null;
  const [data] = await chrome.scripting.executeScript({
    target: { tabId: tab.id }, func: readVisibleRows, args: [hosts, tab.url, start],
  });
  return { provider: url.hostname === 'mail.google.com' ? 'Gmail' : 'Outlook',
    rows: data?.result?.rows ?? [], start, hasNext: !!data?.result?.hasNext, tabId: tab.id, url: tab.url };
}
