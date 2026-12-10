import { chromium } from 'playwright';

const BASE = process.env.BASE || 'http://localhost:3211';
const TAG = process.env.TAG || 'dev';
const SHOTS = 'quality-verification/verify/shots';

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' :: ' + detail : ''}`);
};

const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: true,
  args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'],
});
const page = await (await browser.newContext({ viewport: { width: 430, height: 900 }, locale: 'zh-CN' })).newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message.slice(0, 160)));
page.on('console', (m) => { const t = m.text(); const u = (m.location() || {}).url || ''; if (m.type() === 'error' && !/webpack-hmr|favicon|504 \(Gateway Timeout\)/.test(t) && !(/401/.test(t) && /\/api\/user/.test(u))) pageErrors.push('console: ' + t.slice(0, 120)); });

const shot = (n) => page.screenshot({ path: `${SHOTS}/${TAG}-${n}.png` });
const visible = (sel) => page.locator(sel).locator('visible=true').first();

await page.goto(BASE, { waitUntil: 'networkidle', timeout: 60000 });
await page.waitForTimeout(4000);
await shot('01-home');

/* 1 首页 */
const home = await page.evaluate(() => {
  const t = document.body.textContent || '';
  return { len: t.length, fiber: Object.keys(document.querySelector('main') || {}).filter(k => k.startsWith('__react')).length, hasDiscover: t.includes('推荐') || t.includes('每日推荐') };
});
check('首页渲染+水合', home.fiber > 0 && home.hasDiscover, `fiber=${home.fiber} 文本=${home.len}`);

/* 2 搜索 */
const input = (await page.locator('input[aria-label="搜索歌曲、歌手或专辑"]').locator('visible=true').first());
await input.click();
await input.fill('海阔天空');
await page.waitForTimeout(300);
await input.press('Enter');
// 轮询到列表真正渲染出可点击行，而不是固定 sleep 后取一次 DOM。
// 旧实现固定等 10s：若此刻仍停在「正在连接平台目录…」骨架，会读到 rows=0 造成偶发假失败
// （实测复跑即绿，属采样时机问题而非产品缺陷）。窄屏行根节点是 div、宽屏是 li，两个都算。
let search = { t: '', rows: 0 };
for (let i = 0; i < 20 && search.rows === 0; i++) {
  await page.waitForTimeout(1000);
  search = await page.evaluate(() => ({
    t: (document.querySelector('main')?.textContent || '').replace(/\s+/g, ' ').slice(0, 80),
    // 只统计列表行：窄屏行根是 ul.md:hidden 里的 div，宽屏是 div.hidden.md:block 里的 li。
    // 不能直接查 div.cursor-pointer —— 播放条进度条也是 div，会把「有行」误判成真。
    rows: document.querySelectorAll('ul.md\\:hidden > div.cursor-pointer, div.hidden.md\\:block ul > li.cursor-pointer').length,
  }));
}
await shot('02-search');
check('搜索出结果', /共\s*\d+\s*条/.test(search.t) && search.rows > 0, `${search.t.slice(0, 46)} rows=${search.rows}`);

/* 3 播放（音频用 new Audio() 不挂 DOM，用进度条 aria-valuenow 递增证明在播放） */
const row = page.locator('ul.md\\:hidden > div.cursor-pointer, div.hidden.md\\:block ul > li.cursor-pointer, [role="button"][aria-label^="播放 "]').locator('visible=true').first();
await row.click();
// 平台侧偶发 504 / 首次解析慢：给足起播窗口，分批探测
let progressA = -1;
for (let i = 0; i < 6 && progressA <= 0; i++) {
  await page.waitForTimeout(i === 0 ? 7000 : 4000);
  progressA = await page.evaluate(() => {
    const s = document.querySelector('[role="slider"][aria-label="播放进度"]');
    return s ? Number(s.getAttribute('aria-valuenow')) : -1;
  });
}
await page.waitForTimeout(4000);
await shot('03-playing');
const progressB = await page.evaluate(() => {
  const s = document.querySelector('[role="slider"][aria-label="播放进度"]');
  return s ? Number(s.getAttribute('aria-valuenow')) : -1;
});
const footerText = await page.evaluate(() => ([...document.querySelectorAll('footer')].map(f => f.textContent).join(' ')).replace(/\s+/g, ' ').slice(0, 70));
check('播放启动（进度递增）', progressB > progressA && progressB > 0, `${progressA}s → ${progressB}s | ${footerText}`);
const play1 = { t: progressB };

/* 4 歌词页（先开舞台：歌曲操作面板入口在舞台顶栏，播放条已不再挂「更多」） */
await page.locator('button[aria-label="展开全屏歌词"]').locator('visible=true').first().click();
await page.waitForTimeout(3000);
await shot('04-stage');
const stage = await page.evaluate(() => {
  const lines = [...document.querySelectorAll('.holo-stage-lyric p')].map(n => n.textContent.trim()).filter(x => x.length > 1);
  return {
    open: !!document.querySelector('.holo-stage-lyric'),
    lineCount: lines.length,
    sample: lines.slice(0, 3),
  };
});
check('歌词页打开', stage.open, `歌词行=${stage.lineCount} ${JSON.stringify(stage.sample)}`);

/* 5 歌曲操作面板 + 音质音源（从舞台顶栏「更多」进入） */
const more = page.locator('button[aria-label="歌曲操作面板"]').locator('visible=true').first();
if (await more.count()) {
  await more.click();
  await page.waitForTimeout(1500);
  await shot('04-track-sheet');
  const dlg = page.locator('[role="dialog"][aria-label="歌曲操作"]');
  const dlgOpen = await dlg.isVisible().catch(() => false);
  const dtext = dlgOpen ? ((await dlg.textContent()) || '').replace(/\s+/g, ' ') : '';
  check('歌曲操作面板', dlgOpen, dtext.slice(0, 90));

  const qs = page.locator('button:has-text("音质音源")').first();
  if (await qs.count()) {
    await qs.click();
    await page.waitForTimeout(10000);
    await shot('05-quality-sheet');
    const qdlg = page.locator('[role="dialog"][aria-label="音质与音源切换"]');
    const qOpen = await qdlg.isVisible().catch(() => false);
    const qtext = qOpen ? ((await qdlg.textContent()) || '').replace(/\s+/g, ' ') : '';
    const curSources = (qtext.match(/当前播放中/g) || []).length;
    const platforms = (qtext.match(/网易云|QQ|酷狗|酷我|匹配 \d+/g) || []).length;
    check('音质音源面板', qOpen && curSources === 1, `当前源=${curSources} 平台命中=${platforms} | ${qtext.slice(0, 110)}`);
    await qdlg.locator('button[aria-label="关闭"], button[aria-label="关闭面板"]').first().click().catch(() => {});
    await page.waitForTimeout(800);
  } else check('音质音源面板', false, '入口不可见');
} else check('歌曲操作面板', false, '舞台顶栏更多按钮不可见');

/* 6 三视图（窄屏顶栏按设计隐藏视图 pill，切宽屏验证） */
await page.setViewportSize({ width: 1280, height: 900 });
await page.waitForTimeout(1200);
const views = [];
for (const [label, tag, expect] of [['巨幅封面', 'cover', 'cover'], ['黑胶唱片', 'vinyl', 'vinyl'], ['单栏歌词', 'lyric', 'none-column']]) {
  const b = page.locator(`button[aria-label="${label}"]`).locator('visible=true').first();
  const has = await b.count();
  if (!has) { views.push(`${tag}:缺失`); continue; }
  await b.click();
  await page.waitForTimeout(1400);
  await shot(`07-view-${tag}`);
  const prop = await page.evaluate(() => document.querySelector('.stage-prop-root')?.getAttribute('data-prop') || 'none-column');
  views.push(`${tag}:${prop}${prop === expect ? '' : '(不符)'}`);
}
check('三视图切换', views.length === 3 && views.every(v => !v.includes('缺失') && !v.includes('不符')), views.join(' | '));
await page.setViewportSize({ width: 430, height: 900 });
await page.waitForTimeout(1200);

/* 6 评论 */
const commentTab = page.locator('button[aria-label="评论"]').locator('visible=true').first();
if (await commentTab.count()) {
  await commentTab.click();
  await page.waitForTimeout(7000);
  await shot('06-comments');
  const c = await page.evaluate(() => {
    const t = document.body.textContent || '';
    const m = t.match(/共\s*([\d,\.w+]+)\s*条/);
    return { total: m ? m[1] : null, hasText: t.includes('评论') };
  });
  check('评论加载', c.hasText, `总数=${c.total}`);
} else check('评论加载', false, '评论页签不可见');


/* 8 播放复核（歌词页内：同一首仍在走，4 秒窗口内至少前进 2 秒） */
await page.waitForTimeout(2500);
const sample = () => page.evaluate(() => {
  const s = document.querySelector('[role="slider"][aria-label="播放进度"]');
  const titleBtn = Array.from(document.querySelectorAll('button[title]')).find((b) => {
    const t = b.getAttribute('title') || '';
    return t.startsWith('展开《') && t.endsWith('播放器');
  });
  return { progress: s ? Number(s.getAttribute('aria-valuenow')) : -1, title: (titleBtn?.textContent || '').trim() };
});
const s1 = await sample();
await page.waitForTimeout(4000);
const s2 = await sample();
check('播放持续未中断', s1.title === s2.title && s2.progress >= s1.progress + 2, `${s1.title} ${s1.progress}s → ${s2.title} ${s2.progress}s`);
await shot('09-final');

check('页面零JS异常', pageErrors.length === 0, pageErrors.slice(0, 3).join(' || '));

const pass = results.filter(r => r.ok).length;
console.log(`\n===== ${TAG} 结果: ${pass}/${results.length} 通过 =====`);
await browser.close();
process.exit(pass === results.length ? 0 : 1);

