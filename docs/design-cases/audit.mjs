// node audit.mjs <name> <url> [cookie]  — Lighthouse mobile (медиана из 3) + axe 375/1440 → ../audit/<name>.json
import lighthouse from 'lighthouse';
import * as chromeLauncher from 'chrome-launcher';
import { chromium } from 'playwright';
import { AxeBuilder } from '@axe-core/playwright';
import { mkdirSync, writeFileSync } from 'node:fs';

const [name, url, cookie] = process.argv.slice(2);
const OUT = new URL('../audit/', import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
mkdirSync(OUT, { recursive: true });

const runs = [];
for (let i = 0; i < 3; i++) {
  const chrome = await chromeLauncher.launch({ chromeFlags: ['--headless=new', '--no-sandbox'] });
  const r = await lighthouse(url, { port: chrome.port, output: i === 0 ? 'html' : 'json', logLevel: 'error', extraHeaders: cookie ? { Cookie: cookie } : undefined });
  if (i === 0) writeFileSync(`${OUT}${name}-lh.html`, r.report);
  const a = r.lhr.audits, c = r.lhr.categories;
  runs.push({
    perf: Math.round(c.performance.score * 100), a11y: Math.round(c.accessibility.score * 100),
    bp: Math.round(c['best-practices'].score * 100), seo: Math.round(c.seo.score * 100),
    fcp: a['first-contentful-paint'].numericValue, lcp: a['largest-contentful-paint'].numericValue,
    tbt: a['total-blocking-time'].numericValue, cls: a['cumulative-layout-shift'].numericValue,
    si: a['speed-index'].numericValue, bytes: a['total-byte-weight'].numericValue,
    finalUrl: r.lhr.finalDisplayedUrl,
    failedA11y: Object.values(r.lhr.audits).filter((x) => x.score === 0 && r.lhr.categories.accessibility.auditRefs.some((ref) => ref.id === x.id)).map((x) => x.id),
  });
  await chrome.kill();
}
const med = (k) => { const v = runs.map((r) => r[k]).sort((x, y) => x - y); return v[1]; };
const lh = Object.fromEntries(['perf', 'a11y', 'bp', 'seo', 'fcp', 'lcp', 'tbt', 'cls', 'si', 'bytes'].map((k) => [k, med(k)]));
lh.runsPerf = runs.map((r) => r.perf); lh.runsLcp = runs.map((r) => Math.round(r.lcp));
lh.failedA11y = runs[0].failedA11y; lh.finalUrl = runs[0].finalUrl;

const browser = await chromium.launch({ channel: 'chrome' });
const axe = {};
for (const w of [375, 1440]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 900 } });
  if (cookie) {
    const u = new URL(url);
    await ctx.addCookies(cookie.split('; ').map((kv) => { const i = kv.indexOf('='); return { name: kv.slice(0, i), value: kv.slice(i + 1), domain: u.hostname, path: '/' }; }));
  }
  const page = await ctx.newPage();
  await page.goto(url, { waitUntil: 'networkidle' }).catch(() => {});
  await page.waitForTimeout(1500);
  const res = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice']).analyze();
  axe[w] = res.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, help: v.help }));
  await ctx.close();
}
await browser.close();
const out = { name, url, date: new Date().toISOString(), lighthouseMobile: lh, axe };
writeFileSync(`${OUT}${name}.json`, JSON.stringify(out, null, 2));
console.log(name, JSON.stringify({ perf: lh.perf, a11y: lh.a11y, bp: lh.bp, seo: lh.seo, lcp: Math.round(lh.lcp), tbt: Math.round(lh.tbt), cls: lh.cls, kb: Math.round(lh.bytes / 1024), runs: lh.runsPerf, failed: lh.failedA11y }));
for (const w of [375, 1440]) console.log('  axe', w, axe[w].map((v) => `${v.id}:${v.impact}:${v.nodes}`).join(', ') || 'clean');
