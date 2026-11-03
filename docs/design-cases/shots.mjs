// node shots.mjs <project> — скриншоты ключевых экранов на 1440 и 375 в ../shots/<project>/
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const project = process.argv[2];
const OUT = new URL(`../shots/${project}/`, import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
mkdirSync(OUT, { recursive: true });
const WIDTHS = (process.argv[3] || '1440,375').split(',').map(Number);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function settle(page) {
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 600) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); }
    window.scrollTo(0, 0);
  });
  await wait(700);
}

const LK = 'http://127.0.0.1:3101';
const POL = 'http://127.0.0.1:3102';

async function lkLogin(page, who) {
  await page.goto(`${LK}/login`);
  await page.getByRole('button', { name: who === 'admin' ? 'Войти как Админ' : 'Войти как Клиент' }).click();
  await page.waitForURL(/workspace|admin/, { timeout: 20000 });
}

const SCENARIOS = {
  'lk-fd-demo': [
    { name: 'login', run: async (p) => { await p.goto(`${LK}/login`); } },
    { name: 'login-error', run: async (p) => { await p.goto(`${LK}/login`); await p.getByPlaceholder('Логин').fill('nobody@demo'); await p.getByPlaceholder('Пароль').fill('wrong'); await p.getByRole('button', { name: 'Войти', exact: true }).click(); await p.getByText('Неверный логин или пароль').waitFor(); } },
    { name: 'workspace-loading', fold: true, run: async (p) => {
      await lkLogin(p, 'client');
      await p.route('**/api/surfaces?*', async (r) => { await wait(60000); r.continue().catch(() => {}); });
      await p.reload(); await wait(2500);
    } },
    { name: 'workspace-map', fold: true, run: async (p) => { await lkLogin(p, 'client'); await p.locator('.leaflet-marker-icon').first().waitFor({ timeout: 20000 }); await wait(1500); } },
    { name: 'workspace-card', fold: true, run: async (p) => {
      await lkLogin(p, 'client'); await p.getByRole('button', { name: 'Список', exact: true }).click();
      await p.locator('tbody tr').first().click(); await p.getByText('Занятость по месяцам').waitFor(); await wait(800);
    } },
    { name: 'workspace-empty', fold: true, run: async (p) => {
      await lkLogin(p, 'client'); await p.locator('.leaflet-marker-icon').first().waitFor({ timeout: 20000 });
      await p.getByPlaceholder('Поиск по адресу/номеру').fill('нет такого адреса'); await p.getByText('Найдено: 0').waitFor(); await wait(800);
    } },
    { name: 'workspace-error', fold: true, run: async (p) => {
      await lkLogin(p, 'client');
      await p.route('**/api/surfaces?*', (r) => r.fulfill({ status: 500, body: '{"error":"db down"}', contentType: 'application/json' }));
      await p.reload(); await wait(2500);
    } },
    { name: 'admin-dashboard', run: async (p) => { await lkLogin(p, 'admin'); await p.goto(`${LK}/admin`); } },
    { name: 'admin-constructions', run: async (p) => { await lkLogin(p, 'admin'); await p.goto(`${LK}/admin/constructions`); await wait(1500); } },
    { name: 'admin-import', run: async (p) => { await lkLogin(p, 'admin'); await p.goto(`${LK}/admin/import`); } },
  ],
  PoliternalSite: [
    { name: 'home', run: async (p) => { await p.goto(`${POL}/`); } },
    { name: 'shop', run: async (p) => { await p.goto(`${POL}/shop`); } },
    { name: 'shop-empty-search', run: async (p) => {
      await p.goto(`${POL}/shop`); const s = p.getByRole('searchbox').first();
      if (await s.count()) { await s.fill('нет такого товара'); await wait(800); }
    } },
    { name: 'cart-empty', run: async (p) => { await p.goto(`${POL}/cart`); } },
    { name: 'cabinet-guest', run: async (p) => { await p.goto(`${POL}/cabinet`); } },
    { name: 'auth', run: async (p) => { await p.goto(`${POL}/auth`); } },
    { name: 'guide', run: async (p) => { await p.goto(`${POL}/guide`); } },
    { name: 'honor', run: async (p) => { await p.goto(`${POL}/honor`); } },
    { name: 'faq', run: async (p) => { await p.goto(`${POL}/faq`); } },
    { name: 'not-found', run: async (p) => { await p.goto(`${POL}/no-such-page`); } },
    { name: 'admin-login', run: async (p) => { await p.goto(`${POL}/admin/login`); } },
  ],
};

const only = process.argv[4]?.split(',');
const browser = await chromium.launch({ channel: 'chrome' });
for (const w of WIDTHS) {
  for (const sc of SCENARIOS[project]) {
    if (only && !only.includes(sc.name)) continue;
    const ctx = await browser.newContext({ viewport: { width: w, height: w < 768 ? 812 : 900 }, deviceScaleFactor: w < 768 ? 2 : 1, locale: 'ru-RU', reducedMotion: 'no-preference' });
    const page = await ctx.newPage();
    try {
      await sc.run(page);
      await settle(page);
      await page.screenshot({ path: `${OUT}${sc.name}-${w}.png`, fullPage: !sc.fold });
      console.log('ok', sc.name, w);
    } catch (e) {
      console.log('FAIL', sc.name, w, e.message.split('\n')[0]);
      await page.screenshot({ path: `${OUT}${sc.name}-${w}-fail.png` }).catch(() => {});
    }
    await ctx.close();
  }
}
await browser.close();
