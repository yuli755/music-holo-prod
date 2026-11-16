/**
 * 验收购物车：队列播完自动续播（相似歌曲）
 * ------------------------------------------------------------------
 * 用真实浏览器驱动，覆盖四个可证伪的用户路径：
 *   1. 设置页开关存在、默认开启、关闭后可跨刷新持久化；
 *   2. 开启时，单曲队列点「下一首」→ 队尾追加 3 首相似曲（计数 1 → 4）；
 *   3. 关闭时，同一操作保持队列 1 首并顺序回环（不追加）；
 *   4. 相似抓取被拦截/无结果时，回落为顺序回环，页面不崩。
 *
 * 用法:
 *   BASE=http://localhost:3001 node quality-verification/verify/probe-autocontinue.mjs
 * 依赖: quality-verification/verify 下的 playwright（见同目录 README）
 */
import { chromium } from 'playwright';

const BASE = process.env.BASE || 'http://localhost:3001';
const TAG = process.env.TAG || 'auto';
const SHOTS = 'quality-verification/verify/shots';

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' :: ' + detail : ''}`);
};

const sleep = (page, ms) => page.waitForTimeout(ms);

async function newPage(browser) {
  const ctx = await browser.newContext({ viewport: { width: 430, height: 900 }, locale: 'zh-CN' });
  const page = await ctx.newPage();
  const errors = [];
  const searchReqs = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message.slice(0, 140)));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const text = m.text();
    const url = (m.location() || {}).url || '';
    if (/webpack-hmr|favicon|504 \(Gateway Timeout\)/.test(text)) return;
    if (/401/.test(text) && /\/api\/user/.test(url)) return;
    errors.push('console: ' + text.slice(0, 120));
  });
  page.on('request', (r) => {
    if (r.url().includes('/api/music/search')) searchReqs.push(r.url());
  });
  return { ctx, page, errors, searchReqs };
}

/** 播放器公开状态：队列长度 / 当前曲名 / 播放进度（音频不在 DOM，进度条是唯一真值） */
const readState = (page) =>
  page.evaluate(() => {
    const label = document.querySelector('[data-testid="queue-toggle"]')?.getAttribute('aria-label') || '';
    const m = label.match(/播放列表\s*(\d+)\s*首/);
    const titleBtn = Array.from(document.querySelectorAll('button[title]')).find((b) => {
      const t = b.getAttribute('title') || '';
      return t.startsWith('展开《') && t.endsWith('播放器');
    });
    const slider = document.querySelector('[role="slider"][aria-label="播放进度"]');
    return {
      queue: m ? Number(m[1]) : 0,
      title: (titleBtn?.textContent || '').trim(),
      progress: Number(slider?.getAttribute('aria-valuenow') ?? -1),
    };
  });

async function openApp(page) {
  await page.goto(BASE, { waitUntil: 'networkidle', timeout: 90000 });
  await sleep(page, 3500);
}

const mobileNav = (page, name) =>
  page.locator(`nav[aria-label="移动端底部导航"] [aria-label="${name}"]`).first();

async function openPlaybackSettings(page) {
  await mobileNav(page, '设置').click();
  await sleep(page, 700);
  await page.locator('nav[aria-label="设置分类"] button').filter({ hasText: /^播放$/ }).first().click();
  await sleep(page, 700);
}

async function goDiscover(page) {
  await mobileNav(page, '发现').click();
  await sleep(page, 2000);
}

const SWITCH = '[aria-label="播完自动续播开关"]';
const switchChecked = (page) => page.locator(SWITCH).first().getAttribute('aria-checked');
const storedAutoContinue = (page) =>
  page.evaluate(() => {
    const raw = localStorage.getItem('music-holo-settings-v1');
    if (!raw) return undefined;
    try {
      return JSON.parse(raw).autoContinue;
    } catch {
      return undefined;
    }
  });

/** 搜索页起播：用确定可检索的种子（李佳薇），保证相似搜索有结果可续 */
async function playSeedViaSearch(page) {
  const input = page.locator('input[aria-label="搜索歌曲、歌手或专辑"]').locator('visible=true').first();
  await input.click();
  await input.fill('李佳薇');
  await sleep(page, 300);
  await input.press('Enter');
  const rows = page.locator('[role="button"][aria-label^="播放 "]').locator('visible=true');
  await rows.first().waitFor({ timeout: 30000 });
  await rows.first().click();
  let st = await readState(page);
  for (let i = 0; i < 10 && st.progress <= 0.5; i++) {
    await sleep(page, 2500);
    st = await readState(page);
  }
  return st;
}

const clickNext = (page) => page.locator('[aria-label="下一首"]').first().click();

const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: true,
  args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'],
});

/* ---------- 1. 设置开关：默认开、可关、跨刷新持久化 ---------- */
{
  const { ctx, page, errors } = await newPage(browser);
  await openApp(page);
  await openPlaybackSettings(page);
  const initial = await switchChecked(page);
  check('设置项存在且默认开启', initial === 'true', `aria-checked=${initial}`);
  await page.locator(SWITCH).first().click();
  await sleep(page, 400);
  const off = await switchChecked(page);
  const storedOff = await storedAutoContinue(page);
  check('关闭即时生效并落盘', off === 'false' && storedOff === false, `checked=${off} stored=${storedOff}`);
  await page.screenshot({ path: `${SHOTS}/${TAG}-01-settings-off.png` });

  await page.reload({ waitUntil: 'networkidle', timeout: 90000 });
  await sleep(page, 2500);
  const storedAfterReload = await storedAutoContinue(page);
  await openPlaybackSettings(page);
  const offAfterReload = await switchChecked(page);
  check('关闭状态跨刷新持久化', offAfterReload === 'false' && storedAfterReload === false, `checked=${offAfterReload} stored=${storedAfterReload}`);

  await page.locator(SWITCH).first().click();
  await sleep(page, 400);
  const onAgain = await switchChecked(page);
  check('可重新开启', onAgain === 'true', `aria-checked=${onAgain}`);
  await page.screenshot({ path: `${SHOTS}/${TAG}-02-settings-on.png` });
  check('设置页无 JS 异常', errors.length === 0, errors.slice(0, 2).join(' | '));
  await ctx.close();
}

/* ---------- 2. 开启：队列播完追加 3 首相似曲 ---------- */
{
  const { ctx, page, errors, searchReqs } = await newPage(browser);
  await openApp(page);
  const seed = await playSeedViaSearch(page);
  check('起播后队列仅 1 首', seed.queue === 1, `queue=${seed.queue} progress=${seed.progress}`);

  searchReqs.length = 0;
  await clickNext(page);
  let after = await readState(page);
  for (let i = 0; i < 15 && !(after.queue >= 4 && after.title && after.title !== seed.title); i++) {
    await sleep(page, 2000);
    after = await readState(page);
  }
  check('队尾追加相似曲（1 → 4）', after.queue >= 4, `queue=${after.queue}`);
  check('已切到相似曲目而非回环', after.title !== seed.title, `${seed.title} → ${after.title}`);
  check('抓取走了目录搜索接口', searchReqs.length > 0, `${searchReqs.length} 次`);

  await page.screenshot({ path: `${SHOTS}/${TAG}-03-continued.png` });
  await page.locator('[data-testid="queue-toggle"]').first().click();
  await sleep(page, 500);
  const drawerText = (await page.locator('[data-testid="queue-drawer"]').first().textContent()) || '';
  const drawerCount = Number((drawerText.match(/播放列表\s*\((\d+)\)/) || [])[1] ?? 0);
  check('队列抽屉展示追加曲目', drawerCount >= 4, `drawer=${drawerCount}`);
  await page.screenshot({ path: `${SHOTS}/${TAG}-04-queue.png` });
  check('续播路径无 JS 异常', errors.length === 0, errors.slice(0, 2).join(' | '));
  await ctx.close();
}

/* ---------- 3. 关闭：同一操作顺序回环、不追加 ---------- */
{
  const { ctx, page, errors } = await newPage(browser);
  await openApp(page);
  await openPlaybackSettings(page);
  if ((await switchChecked(page)) === 'true') await page.locator(SWITCH).first().click();
  await sleep(page, 400);
  await goDiscover(page);

  const seed = await playSeedViaSearch(page);
  check('关闭态起播队列 1 首', seed.queue === 1, `queue=${seed.queue}`);
  await clickNext(page);
  await sleep(page, 4000);
  const after = await readState(page);
  check('关闭态不追加相似曲', after.queue === 1, `queue=${after.queue}`);
  check('关闭态回到队列第一首', after.title === seed.title, `${seed.title} → ${after.title}`);
  await page.screenshot({ path: `${SHOTS}/${TAG}-05-off-wrap.png` });
  check('关闭态无 JS 异常', errors.length === 0, errors.slice(0, 2).join(' | '));
  await ctx.close();
}

/* ---------- 4. 相似抓取失败：回落顺序回环，不阻塞播放 ---------- */
{
  const { ctx, page, errors, searchReqs } = await newPage(browser);
  await openApp(page);

  const seed = await playSeedViaSearch(page);
  const before = await readState(page);
  // 种子必须通过真实搜索取得；拦截放在起播之后，只影响续播抓取
  await page.route('**/api/music/search**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, platform: 'all', keyword: '', total: 0, counts: {}, errors: {}, data: [] }),
    })
  );
  searchReqs.length = 0;
  await clickNext(page);
  await sleep(page, 4000);
  const after = await readState(page);
  check('空结果不追加队列', after.queue === 1, `queue=${after.queue}`);
  check('空结果回落顺序回环', after.title === seed.title || after.title === before.title, `${seed.title} → ${after.title}`);
  check('空结果路径无 JS 异常', errors.length === 0, errors.slice(0, 2).join(' | '));
  await page.screenshot({ path: `${SHOTS}/${TAG}-06-empty-fallback.png` });
  await ctx.close();
}

await browser.close();

const passed = results.filter((r) => r.ok).length;
console.log(`\n结果: ${passed}/${results.length} 通过`);
process.exit(passed === results.length ? 0 : 1);
