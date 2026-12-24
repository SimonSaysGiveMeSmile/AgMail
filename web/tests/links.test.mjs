import { readFileSync, existsSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';

// Vercel's Next.js adapter can move prerendered pages out of .next after building.
function homePagePath() {
  if (process.env.AGMAIL_HTML) return process.env.AGMAIL_HTML;
  const entries = ['.vercel/output/static/index.html', '.next/server/app/index.html'];
  const file = entries.find(entry => existsSync(entry));
  if (file) return file;

  const pages = ['.vercel/output', '.next/server', 'out']
    .filter(dir => existsSync(dir))
    .flatMap(dir => readdirSync(dir, { recursive: true })
      .filter(name => name.endsWith('.html'))
      .map(name => `${dir}/${name}`));

  const home = pages.find(path => readFileSync(path, 'utf8').includes('id="download"'));
  if (!home) throw new Error(`No built homepage found. Run npm run build first. Pages: ${pages.join(', ')}`);
  return home;
}

const home = readFileSync(homePagePath(), 'utf8');
const legacy = readFileSync('website/index.html', 'utf8');
const canonical = 'https://www.agmail.app/';
const archive = '/downloads/AgMail-1.4.0.zip';
const digest = '54967f3a5ecf9237bdd9dc59a571183e2a322aba524e5edc75e9d86713858c00';
const ids = (html) => [...html.matchAll(/\sid="([^"]+)"/g)].map(match => match[1]);
const links = (html) => [...html.matchAll(/<a\s[^>]*?href="([^"]*)"[^>]*>/g)].map(match => match[1]);

for (const [page, html] of [['Home', home], ['Static site', legacy]]) {
  test(`${page} has valid destinations and unique fragment targets`, () => {
    const targets = links(html);
    assert.ok(targets.length > 0);
    for (const href of targets) {
      assert.ok(href && href !== '#', 'Missing link destination');
      assert.doesNotMatch(href, /your-repo|example\.com|\[.*\]|javascript:/i);
      const url = new URL(href, canonical);
      assert.equal(url.protocol, 'https:', href);
      if (url.origin !== new URL(canonical).origin) continue;

      if (url.hash) {
        const targetPage = href.startsWith('#') ? html : home;
        const matches = ids(targetPage).filter(id => id === url.hash.slice(1));
        assert.equal(matches.length, 1, href);
      }
      if (url.pathname !== '/') {
        assert.ok(existsSync('public' + url.pathname), href);
      }
    }
  });
}

test('Download links serve the tested Chrome ZIP without requiring email', () => {
  const bytes = readFileSync('public' + archive);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), digest);
  assert.equal(links(home).filter(href => href === archive).length, 3);
  assert.ok(links(legacy).some(href => href === new URL(archive, canonical).href));
  for (const html of [home, legacy]) {
    assert.equal(/mailto:|request extension|request source|by email/i.test(html), false);
  }
});

test('Visitors can reach setup, the interactive demo, help and extension access', () => {
  const targets = links(home);
  for (const target of ['#download', '#demo', '#docs', '#support']) {
    assert.ok(targets.includes(target), `No link to ${target}`);
  }
  assert.ok(targets.filter(href => href === '#demo').length >= 2, 'Both demo actions must link to the demo');
  for (const match of home.matchAll(/<img\s[^>]*?src="([^"]+)"/g)) {
    // Vercel adds ?dpl=… to assets so each deployment can cache them separately.
    const image = new URL(match[1], canonical);
    assert.ok(existsSync('public' + image.pathname), match[1]);
  }
});

test('The public site guide points to real sections', () => {
  const guide = readFileSync('public/llms.txt', 'utf8');
  assert.ok(guide.includes(new URL(archive, canonical).href));
  for (const [, fragment] of guide.matchAll(/https:\/\/www\.agmail\.app\/#([a-z-]+)/g)) {
    assert.ok(ids(home).includes(fragment), fragment);
  }
});

test('No alert or fake download remains in site controls', () => {
  for (const file of ['components/Hero.tsx', 'components/Download.tsx', 'components/Footer.tsx', 'website/script.js']) {
    const source = readFileSync(file, 'utf8');
    assert.equal(/\balert\s*\(|\[[A-Z_]+_LINK\]|coming soon/i.test(source), false, file);
  }
});

test('Visitors can find the author, public source and real mailbox guide', () => {
  const targets = links(home);
  assert.ok(targets.includes('https://github.com/SimonSaysGiveMeSmile'));
  assert.ok(targets.includes('https://github.com/SimonSaysGiveMeSmile/AgMail'));
  assert.match(home, /Made with [^]*?aria-label="love"[^]*?by Simon/);
  assert.match(home, /from the active tab/);
  assert.match(home, /Show in Gmail/);
  assert.match(home, /Include message text/);
  assert.match(home, /On device/);
  assert.match(home, /Shared AI/);
  assert.match(home, /ollama pull qwen2[.]5:3b/);
  assert.doesNotMatch(home, /Preview my inbox|Use samples|API Key Required/);
  assert.match(home, /data-liquid-glass-navigation/);
  assert.match(home, /data-liquid-glass-surface/);
});
