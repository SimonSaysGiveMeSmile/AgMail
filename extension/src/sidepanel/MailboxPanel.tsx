import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUp, CheckSquare, FileText, Loader2, PenLine, Sparkles, RefreshCw, Inbox, ChevronLeft, ChevronRight, ScanLine, Laptop, Cloud } from 'lucide-react';
import { highlightMessage, readMailbox, type Mailbox } from './mailbox';
import { askLocal, localReady, localStartCommand } from './localAI';
import './mailbox.css';

type Engine = 'local' | 'shared';

const tasks = [
  { label: 'Daily brief', icon: FileText, task: 'Summarize these emails, starting with the most urgent.' },
  { label: 'To-do list', icon: CheckSquare, task: 'List only my action items and any deadlines.' },
  { label: 'Draft reply', icon: PenLine, task: 'Draft a short reply to the first selected email. Avoid commitments I have not confirmed.' },
];
const messageTasks = [
  { label: 'Summarize', icon: FileText, task: 'Summarize the supplied email text. Include any requests and deadlines.' },
  ...tasks.slice(1),
];
const errors: Record<string, string> = {
  slow_down: 'Several requests were made recently. Try again in five minutes.',
  limit: 'The shared allowance has run out. Local previews still work.',
  provider_quota: 'The shared AI provider is out of credit. You can use an on-device model or a personal key.',
  offline: 'Start the local Qwen model, then try again. Your request stayed on this device.',
  local: 'The local model couldn’t finish. Your request stayed on this device. Try again or select less text.',
  busy: 'AgMail is busy. Try again in a moment.',
  provider: 'The model didn’t return a reply. Try again shortly.',
};

export default function MailboxPanel() {
  const [engine, setEngine] = useState<Engine | null>(null);
  const [commandCopied, setCommandCopied] = useState(false);
  const local = engine === 'local';
  const [box, setBox] = useState<Mailbox | null>(null);
  const [selected, setSelected] = useState<boolean[]>([]);
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [answer, setAnswer] = useState('');
  const [title, setTitle] = useState('');
  const [highlighted, setHighlighted] = useState(false);
  const [copied, setCopied] = useState(false);
  const output = useRef<HTMLDivElement>(null);
  const controller = useRef<AbortController | null>(null);
  const seq = useRef(0);

  // Only the availability check runs automatically. Remember a local choice
  // even if the service is offline the next time the panel opens.
  useEffect(() => {
    let active = true;
    void (async () => {
      const prefs = await chrome.storage.local.get(['mailEngine', 'privacyMode']);
      const saved = prefs.mailEngine;
      const detected = saved === 'shared' || saved === 'local' ? saved :
        !prefs.privacyMode && await localReady() ? 'local' : 'shared';
      if (!active) return;
      setEngine(detected);
      if (detected === 'local' && !saved) await chrome.storage.local.set({ mailEngine: 'local' });
    })().catch(() => { if (active) setEngine('local'); });
    return () => { active = false; };
  }, []);

  const chooseEngine = (value: Engine) => {
    if (busy || !engine || value === engine) return;
    setEngine(value);
    setError('');
    setAnswer('');
    setCommandCopied(false);
    void chrome.storage.local.set({ mailEngine: value });
  };

  const refresh = useCallback(async (start = 0) => {
    const token = ++seq.current;
    controller.current?.abort();
    setBusy(false);
    setLoading(true);
    setBox(null);
    setHighlighted(false);
    setSelected([]);
    setError('');
    setQuestion('');
    setAnswer('');
    try {
      if ((await chrome.storage.local.get('privacyMode')).privacyMode) {
        if (token === seq.current) setError('Privacy mode is on. Turn it off under Settings → API & Privacy to read your mailbox.');
        return;
      }
      for (let i = 0; i < 5 && seq.current === token; i++) {
        let next = await readMailbox(start);
        if (start > 0 && next && !next.rows.length && seq.current === token) next = await readMailbox();
        if (seq.current !== token) return;
        if (!next || next.rows.length || i === 4) {
          setBox(next);
          setSelected(next?.rows.map(() => !next.open) ?? []);
          return;
        }
        await new Promise(resolve => window.setTimeout(resolve, 650));
      }
    } catch {
      if (seq.current === token) setError('Chrome couldn’t read this tab. Check AgMail’s site access and try Refresh.');
    } finally {
      if (seq.current === token) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const changeTab = (info: chrome.tabs.TabActiveInfo) => {
      void chrome.windows.getCurrent().then(win => { if (info.windowId === win.id) void refresh(); });
    };
    const updateTab = (_: number, change: chrome.tabs.TabChangeInfo, tab: chrome.tabs.Tab) => {
      if (tab.active && (change.url || change.status === 'complete')) {
        void chrome.windows.getCurrent().then(win => { if (tab.windowId === win.id) void refresh(); });
      }
    };
    const privacy = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && changes.privacyMode) void refresh();
    };
    chrome.tabs.onActivated.addListener(changeTab);
    chrome.tabs.onUpdated.addListener(updateTab);
    chrome.storage.onChanged.addListener(privacy);
    return () => {
      ++seq.current;
      controller.current?.abort();
      chrome.tabs.onActivated.removeListener(changeTab);
      chrome.tabs.onUpdated.removeListener(updateTab);
      chrome.storage.onChanged.removeListener(privacy);
    };
  }, [refresh]);

  useEffect(() => {
    if (answer || error || busy) output.current?.scrollIntoView({ block: 'nearest' });
  }, [answer, error, busy]);

  const open = box?.open;
  const step = open ? 1 : 3;
  const locate = async () => {
    if (!box?.open) return;
    const token = seq.current;
    try {
      if ((await chrome.storage.local.get('privacyMode')).privacyMode) return void refresh();
      const found = await highlightMessage(box);
      if (token !== seq.current) return;
      if (!found) return void refresh();
      setHighlighted(true);
      window.setTimeout(() => { if (token === seq.current) setHighlighted(false); }, 1800);
    } catch {
      if (token === seq.current) setError('Couldn’t locate this message. Open it in Gmail and choose Refresh.');
    }
  };

  const mail = box?.rows.filter((_, i) => selected[i])
    .map(row => [row.subject, row.snippet].filter(Boolean).join(' — ')) ?? [];
  const ask = async (task: string, label: string) => {
    if (!engine || !box || !mail.length || busy || !task.trim()) return;
    const token = seq.current;
    setError('');
    setAnswer('');
    setCopied(false);
    setTitle(label);
    setBusy(true);
    const abort = new AbortController();
    controller.current = abort;
    const timer = window.setTimeout(() => abort.abort(), 60000);
    try {
      if (local && !(await localReady())) {
        if (seq.current === token) setError(errors.offline);
        return;
      }
      if (seq.current !== token) return;
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id !== box.tabId || tab.url !== box.url || (await chrome.storage.local.get('privacyMode')).privacyMode) {
        void refresh();
        return;
      }
      if (seq.current !== token) return;
      if (open) {
        // Gmail can collapse or replace a message without changing the tab URL.
        const current = await readMailbox(box.start);
        if (seq.current !== token) return;
        if (current?.tabId !== box.tabId || current.url !== box.url || current.open?.id !== open.id ||
            current.rows[0]?.subject !== box.rows[0].subject || current.rows[0]?.snippet !== box.rows[0].snippet ||
            (await chrome.storage.local.get('privacyMode')).privacyMode) return void refresh();
        if (seq.current !== token) return;
      }
      const request = { task: task.trim(), mail: label === 'Draft reply' ? mail.slice(0, 1) : mail };
      if (local) {
        const reply = await askLocal({ ...request, kind: label }, abort.signal);
        if (seq.current === token) { setAnswer(reply); setQuestion(''); }
        return;
      }
      const response = await fetch('https://www.agmail.app/api/mail', {
        method: 'POST', credentials: 'omit', cache: 'no-store', redirect: 'error',
        headers: { 'Content-Type': 'application/json', 'X-AgMail-Client': 'chrome' },
        body: JSON.stringify({ ...request, ...(open && { source: 'open-message' }) }),
        signal: abort.signal,
      });
      const result = await response.json();
      if (seq.current !== token) return;
      if (!response.ok || typeof result.answer !== 'string') {
        const code = result.error === 'limit' && result.reason === 'provider_quota' ? 'provider_quota' : result.error;
        setError(errors[code] ?? 'AgMail is temporarily unavailable. Try again later.');
        return;
      }
      setAnswer(result.answer);
      setQuestion('');
    } catch {
      if (seq.current === token) setError(local ? errors.local : 'Couldn’t reach AgMail. Check your connection and try again.');
    } finally {
      window.clearTimeout(timer);
      if (seq.current === token) { controller.current = null; setBusy(false); }
    }
  };

  return (
    <main className="mail-panel">
      <div className="mail-scroll">
        <div className="mail-heading">
          <h2>{open ? 'Gmail message' : box ? box.provider + ' inbox' : 'Your inbox'}</h2>
          <button disabled={loading || busy} type="button" onClick={() => refresh()}><RefreshCw size={14}/> Refresh</button>
        </div>
        {loading ? <p role="status">Reading inbox…</p> : !box?.rows.length ? (
          <div className="mail-empty">
            <Inbox size={34} />
            <h3>{box ? 'No messages found' : 'Open your mailbox'}</h3>
            <p>{box ? 'Open your inbox or expand a message in Gmail, then choose Refresh.' : 'Open your Gmail or Outlook inbox, or a message in Gmail, in this window.'}</p>
            <button onClick={() => chrome.tabs.create({ url: 'https://mail.google.com/mail/u/0/#inbox' })}>Open Gmail</button>
            <button onClick={() => chrome.tabs.create({ url: 'https://outlook.live.com/mail/0/inbox' })}>Open Outlook</button>
          </div>
        ) : (
          <>
            <div role="group" aria-label="AI provider" className="mail-engines">
              <button type="button" aria-pressed={local} disabled={!engine || busy} onClick={() => chooseEngine('local')}>
                <Laptop size={15} aria-hidden />On device
              </button>
              <button type="button" aria-pressed={engine === 'shared'} disabled={!engine || busy} onClick={() => chooseEngine('shared')}>
                <Cloud size={15} aria-hidden />Shared AI
              </button>
            </div>
            {open && <div className="mail-access">
              <div><span>Last expanded message</span>
                <button type="button" onClick={locate} disabled={busy || highlighted}>
                  <ScanLine size={15} aria-hidden />{highlighted ? 'Highlighted' : 'Show in Gmail'}
                </button>
              </div>
              <p>{open.characters.toLocaleString()} characters · {open.elements.toLocaleString()} HTML elements</p>
            </div>}
            {(box.start > 0 || box.hasNext) && <div className="mail-pages">
              <span>{open ? 'Section ' + (box.start + 1) + ' of ' + open.sections :
                'Messages ' + (box.start + 1) + '–' + (box.start + box.rows.length)}</span>
              <button type="button" aria-label={open ? 'Previous section' : 'Previous messages'} disabled={busy || !box.start}
                onClick={() => refresh(Math.max(0, box.start - step))}><ChevronLeft size={17}/></button>
              <button type="button" aria-label={open ? 'Next section' : 'Next messages'} disabled={busy || !box.hasNext}
                onClick={() => refresh(box.start + step)}><ChevronRight size={17}/></button>
            </div>}
            {open ? <div className="mail-list mail-message">
              <strong>{box.rows[0].subject || '(no subject)'}</strong>
              <p tabIndex={0}>{box.rows[0].snippet}</p>
              <label>
                <input type="checkbox" checked={!!selected[0]} disabled={busy}
                  onChange={e => { setSelected([e.target.checked]); setAnswer(''); setError(''); }}/>
                {open.sections > 1 ? 'Include this section' : 'Include message text'}
              </label>
            </div> : <div className="mail-list">
              {box.rows.map(({ subject, snippet }, i) => (
                <label key={i}>
                  <input type="checkbox" aria-label={'Include message ' + (i + 1)} disabled={busy} checked={!!selected[i]}
                    onChange={() => { setSelected(old => old.map((v, index) => index === i ? !v : v)); setAnswer(''); setError(''); }} />
                  <div><strong>{subject || '(no subject)'}</strong>{snippet && <p>{snippet}</p>}</div>
                </label>
              ))}
            </div>}
            <p className="mail-info">
              {!engine ? 'Checking local AI…' : <>
                {!open && mail.length + ' selected. '}
                {local ? 'Qwen 2.5 processes the selected text on this device via Ollama.' :
                  'Running a task shares your request and ' + (open ? 'the subject and displayed text' : 'selected excerpts') + ' with AgMail and us.nbwcode.top.'}
                {!open && ' Draft reply uses the first selection.'}
              </>}
            </p>
            <div className="mail-actions">
              {(open ? messageTasks : tasks).map(({ icon: Icon, label, task }) =>
                <button type="button" key={label} onClick={() => ask(task, label)} disabled={!engine || busy || !mail.length}>
                  <Icon size={17} aria-hidden />{label}
                </button>)}
            </div>
          </>
        )}
        <div ref={output} role="status" aria-live="polite">
          {busy && <p className="mail-busy"><Loader2 className="spin" size={16} /> {local ? 'Working on this device…' : 'Working…'}</p>}
          {error && <div className="mail-error">
            <p>{error}</p>
            {(error === errors.provider_quota || error === errors.limit) && <>
              <button type="button" onClick={() => chooseEngine('local')}>Use on-device AI</button>
              <button type="button" onClick={() => chrome.runtime.openOptionsPage()}>Set up a personal Anthropic key</button>
            </>}
            {error === errors.offline && <details>
              <summary>Set up Ollama on this device</summary>
              <p>Install Ollama and run <code>ollama pull qwen2.5:3b</code> once. Then run this command in a Mac or Linux terminal and leave it open.</p>
              <code>{localStartCommand(chrome.runtime.id)}</code>
              <button type="button" onClick={async () => {
                try { await navigator.clipboard.writeText(localStartCommand(chrome.runtime.id)); setCommandCopied(true); }
                catch { setCommandCopied(false); }
              }}>{commandCopied ? 'Copied' : 'Copy start command'}</button>
            </details>}
          </div>}
          {answer && <article className="mail-result">
            <h3><Sparkles size={16} aria-hidden />{title}</h3>
            <p>{answer}</p>
            {title === 'Draft reply' && <p className="mail-info">Check the facts and commitments before sending.</p>}
            <button onClick={async () => {
              try { await navigator.clipboard.writeText(answer); setCopied(true); }
              catch { setError('Select the answer and press Copy to copy it manually.'); }
            }}>{copied ? 'Copied' : 'Copy text'}</button>
          </article>}
        </div>
      </div>
      <div className="mail-compose">
        <form onSubmit={e => { e.preventDefault(); ask(question, question); }}>
          <input aria-label="Ask about these emails" placeholder={open ? "Ask about this message…" : "Ask about selected messages…"} value={question}
            onChange={e => setQuestion(e.target.value)} maxLength={280} disabled={!engine || busy || !mail.length} />
          <button type="submit" aria-label="Ask AgMail" disabled={!engine || busy || !mail.length || !question.trim()}><ArrowUp size={19} /></button>
        </form>
        <a href="https://github.com/SimonSaysGiveMeSmile" target="_blank" rel="noreferrer" className="mail-credit">
          Made with <svg width="13" height="13" viewBox="0 0 24 24" role="img" aria-label="love"><path fill="#ec5269" d="M12 21 3 12C-4 4 6-2 12 5c6-7 16-1 9 7z"/></svg> by Simon
        </a>
      </div>
    </main>
  );
}
