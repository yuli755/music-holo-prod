/**
 * 生产上线前诊断 · UI 功能矩阵补测
 * ------------------------------------------------------------------
 * 只补 e2e.mjs / dev-mobile-ui.mjs 未覆盖的 5 项交互：
 *   1 收藏 ♥（状态切换 + 二次点击回滚，不污染 favorites 表）
 *   2 加入队列（列表行 ⋮ → 歌曲操作面板 → 队列计数 +1）
 *   3 定时关闭（面板 15分 档 → aria-pressed 选中 → 「关闭」取消）
 *   4 进度条 seek（点击 60% 处 → aria-valuenow 跳变）
 *   5 设置持久化（公开直链兜底 toggle → 刷新后 localStorage 单一事实源 → 恢复原值）
 * 附：全程零 JS 异常。
 * 运行：node quality-verification/verify/ui-matrix.mjs   BASE 环境变量指定目标（默认 3001 生产容器）
 */
import { chromium } from 'playwright';

const BASE = process.env.BASE || 'http://localhost:3001';
const TAG = process.env.TAG || (BASE.includes('3211') ? 'dev' : 'prod');
const SHOTS = 'quality-verification/verify/shots';
/** 搜索列表行：桌面是 li.cursor-pointer，窄屏是 SwipeRow 的「播放 {歌名}」按钮 */
const ROW = 'li.cursor-pointer, [role="button"][aria-label^="播放 "]';

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
};
const info = (msg) => console.log(`INFO ${msg}`);

const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: true,
  args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'],
});
const page = await (await browser.newContext({ viewport: { width: 430, height: 900 }, locale: 'zh-CN' })).newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message.slice(0, 160)));
page.on('console', (m) => {
  const t = m.text();
  const u = (m.location() || {}).url || '';
  if (m.type() === 'error' && !/webpack-hmr|favicon|504 \(Gateway Timeout\)/.test(t) && !(/401/.test(t) && /\/api\/user/.test(u))) {
    pageErrors.push('console: ' + t.slice(0, 120));
  }
});

const shot = (n) => page.screenshot({ path: `${SHOTS}/${TAG}-uimax-${n}.png` }).catch(() => {});
const visible = (sel) => page.locator(sel).locator('visible=true').first();
const dlg = page.locator('[role="dialog"][aria-label="歌曲操作"]');
const footerSlider = () => visible('[role="slider"][aria-label="播放进度"]');
const toastText = () => page.evaluate(() => {
  const el = document.querySelector('[role="status"]');
  return el ? (el.textContent || '').trim() : '';
});
const queueCount = async () => {
  const raw = (await visible('footer button[aria-label^="播放列表"]').getAttribute('aria-label')) || '';
  const m = raw.match(/(\d+)/);
  return m ? Number(m[1]) : -1;
};
const lsSettings = () => page.evaluate(() => {
  try { return JSON.parse(localStorage.getItem('music-holo-settings-v1') || '{}'); } catch { return {}; }
});

try {
  /* ---------- 前置：搜索并起播（e2e 同款，不计入矩阵） ---------- */
  await page.goto(BASE, { waitUntil: 'networkidle', timeout: 120000 });
  await page.waitForTimeout(4000);

  /* 鉴权准备：库里已有注册用户时 /api/user 全部 401，收藏会被后端直接拒绝。
   * 探测到 401 → 注册一次性测试账号（跑完 deleteAccount 级联注销，不留痕）；
   * 开放模式（200 + data:null）绝不注册，避免首位注册抢注成管理员。 */
  let authCleanup = null;
  const authProbe = await page.evaluate(async () => {
    try {
      const res = await fetch('/api/user?type=favorites', { cache: 'no-store' });
      return { status: res.status };
    } catch { return { status: -1 }; }
  });
  if (authProbe.status === 401) {
    const uname = 'uicprobe_' + Date.now().toString(36);
    const upwd = 'UicProbe#2026';
    const reg = await page.evaluate(async (args) => {
      const r = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'register', username: args[0], password: args[1] }),
      });
      return { status: r.status, json: await r.json().catch(() => null) };
    }, [uname, upwd]);
    const regOk = reg.status === 200 && reg.json && reg.json.success;
    info(`收藏鉴权: /api/user 401 → 注册临时账号 ${uname} ${regOk ? '成功' : '失败(' + reg.status + ' ' + JSON.stringify(reg.json) + ')'}`);
    if (regOk) authCleanup = { uname, upwd };
  } else {
    info(`收藏鉴权: /api/user 状态=${authProbe.status}（开放模式或已登录，无需注册）`);
  }

  const input = visible('input[aria-label="搜索歌曲、歌手或专辑"]');
  await input.click();
  await input.fill('海阔天空');
  await page.waitForTimeout(300);
  await input.press('Enter');
  let rowCount = 0;
  for (let i = 0; i < 10 && rowCount === 0; i++) {
    await page.waitForTimeout(3000);
    rowCount = await page.locator(ROW).locator('visible=true').count();
  }
  info(`搜索完成 rows=${rowCount}`);

  await visible(ROW).click();
  let progressA = -1;
  for (let i = 0; i < 7 && progressA <= 0; i++) {
    await page.waitForTimeout(i === 0 ? 7000 : 4000);
    progressA = await page.evaluate(() => {
      const s = document.querySelector('[role="slider"][aria-label="播放进度"]');
      return s ? Number(s.getAttribute('aria-valuenow')) : -1;
    });
  }
  info(`播放启动 progress=${progressA}s（矩阵测试的前置条件）`);
  if (progressA <= 0) info('!! 起播失败，后续与播放相关的用例可能连锁失败');
  await shot('01-playing');

  /* ---------- 1 收藏 ♥（播放条心形：aria-label 翻转 + toast；点两次回滚） ---------- */
  try {
    const favBtnLoc = () => visible('footer button[aria-label="收藏"], footer button[aria-label="取消收藏"]');
    const before = await favBtnLoc().getAttribute('aria-label');
    await favBtnLoc().click();
    await page.waitForTimeout(900);
    const mid = await favBtnLoc().getAttribute('aria-label');
    const toast1 = await toastText();
    const flipped = before !== mid && mid === (before === '收藏' ? '取消收藏' : '收藏');
    const toastOk = /已加入我的收藏|已取消收藏/.test(toast1);
    check('收藏-状态切换', flipped && toastOk, `aria-label ${before}→${mid} toast「${toast1}」`);
    await shot('02-fav-on');

    await favBtnLoc().click();
    await page.waitForTimeout(900);
    const back = await favBtnLoc().getAttribute('aria-label');
    const toast2 = await toastText();
    const toastOk2 = /已加入我的收藏|已取消收藏/.test(toast2);
    check('收藏-二次点击回滚', back === before && toastOk2, `aria-label ${mid}→${back} toast「${toast2}」（favorites 表回到原状）`);
  } catch (e) {
    check('收藏-状态切换', false, '定位/交互异常：' + String(e).slice(0, 100));
    check('收藏-二次点击回滚', false, '连锁异常');
  }

  /* ---------- 2 加入队列（第 3 行 ⋮ → 面板「加入队列」→ footer 队列计数 +1） ---------- */
  try {
    const moreBtns = page.locator('button[aria-label^="更多操作："]').locator('visible=true');
    const mb = await moreBtns.count();
    const pickIdx = mb > 2 ? 2 : mb - 1;
    const labelBefore = await moreBtns.nth(pickIdx).getAttribute('aria-label');
    await moreBtns.nth(pickIdx).click();
    await page.waitForTimeout(1000);
    const qBefore = await queueCount();
    const addBtn = dlg.locator('button:has-text("加入队列")').first();
    const hasAdd = await addBtn.count();
    if (!hasAdd) {
      check('加入队列', false, '面板内未见「加入队列」按钮');
    } else {
      await addBtn.click();
      await page.waitForTimeout(1200);
      const qAfter = await queueCount();
      const closed = !(await dlg.isVisible().catch(() => false));
      check('加入队列', qAfter === qBefore + 1 && closed,
        `${labelBefore} :: 队列计数 ${qBefore}→${qAfter}，面板自动关闭=${closed}`);
      await shot('03-queue');
    }
  } catch (e) {
    check('加入队列', false, '定位/交互异常：' + String(e).slice(0, 100));
  }

  /* ---------- 3 定时关闭（窄屏入口在设置中心「播放」的睡眠定时，操作面板已不含此档） ---------- */
  try {
    await page.locator('nav[aria-label="移动端底部导航"] button[aria-label="设置"]').first().click();
    await page.waitForTimeout(1000);
    await page.locator('nav[aria-label="设置分类"] button').filter({ hasText: /^播放$/ }).first().click();
    await page.waitForTimeout(1000);
    const sleep15 = page.locator('button').filter({ hasText: /^15 分钟$/ }).first();
    await sleep15.scrollIntoViewIfNeeded().catch(() => {});
    if (!(await sleep15.count())) {
      check('定时关闭-选中', false, '播放设置内未见「15 分钟」睡眠定时档');
      check('定时关闭-取消', false, '连锁跳过');
    } else {
      await sleep15.click();
      await page.waitForTimeout(700);
      const active = ((await sleep15.getAttribute('class')) || '').includes('font-bold');
      const group = sleep15.locator('..');
      const cancelBtn = group.locator('button').filter({ hasText: /^关闭$/ }).first();
      const hasCancel = await cancelBtn.count();
      check('定时关闭-选中', active && hasCancel > 0, `15 分钟选中=${active}，「关闭」档同排=${hasCancel > 0}`);
      await shot('04-sleep-on');

      await cancelBtn.click();
      await page.waitForTimeout(700);
      const active2 = ((await sleep15.getAttribute('class')) || '').includes('font-bold');
      check('定时关闭-取消', !active2, `点「关闭」后 15 分钟选中=${active2}`);
      await shot('04-sleep-off');
    }
  } catch (e) {
    check('定时关闭-选中', false, '定位/交互异常：' + String(e).slice(0, 100));
    check('定时关闭-取消', false, '连锁异常');
  }
  // 回到发现页，seek 要点播放条进度条（设置页会把主列表让位）
  await page.locator('nav[aria-label="移动端底部导航"] button[aria-label="发现"]').first().click().catch(() => {});
  await page.waitForTimeout(1500);

  /* ---------- 4 进度条 seek（点击 60% 处 → aria-valuenow 跳变，mediaSeek 语义） ---------- */
  try {
    // 更新/安装提示浮条固定在 bottom-[128px] z-[75]，正好压在播放条进度条上；先关掉再点
    for (const label of ['稍后', '不再提示']) {
      const b = page.locator(`button[aria-label="${label}"]`).locator('visible=true').first();
      if (await b.count().catch(() => 0)) await b.click().catch(() => {});
    }
    await page.waitForTimeout(500);
    const slider = footerSlider();
    // 等 duration 就绪（aria-valuemax > 0），否则 seekFromEvent 直接 return
    let dur = 0;
    for (let i = 0; i < 10 && dur <= 0; i++) {
      dur = Number(await slider.getAttribute('aria-valuemax')) || 0;
      if (dur <= 0) await page.waitForTimeout(2000);
    }
    const before = Number(await slider.getAttribute('aria-valuenow'));
    const box = await slider.boundingBox();
    const diag = await page.evaluate(() => {
      const els = [...document.querySelectorAll('[role="slider"][aria-label="播放进度"]')];
      return {
        n: els.length,
        rects: els.map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map((v) => Math.round(v)); }),
        topAtFooter: (() => { const e = document.elementFromPoint(215, 770); return e ? (e.tagName + ' ' + (e.getAttribute('aria-label') || '') + ' ' + (e.className || '').toString().slice(0, 40)) : 'none'; })(),
      };
    });
    info(`seek 诊断: ${JSON.stringify(diag)} box=${JSON.stringify(box)}`);
    if (dur <= 0 || !box) {
      check('进度条-seek', false, `duration 未就绪 max=${dur}`);
    } else {
      await slider.click({ position: { x: Math.round(box.width * 0.6), y: Math.round(box.height / 2) }, timeout: 5000 });
      await shot('05-seek-click');
      const target = dur * 0.6;
      let now = before;
      for (let i = 0; i < 8; i++) {
        await page.waitForTimeout(1000);
        now = Number(await footerSlider().getAttribute('aria-valuenow'));
        if (Math.abs(now - target) <= 3) break;
      }
      check('进度条-seek', Math.abs(now - target) <= 3,
        `点击 60% 处：valuenow ${before}s → ${now}s（期望 ${Math.round(target)}s，容差 3s，max=${dur}s）`);
      await shot('05-seek');
    }
  } catch (e) {
    check('进度条-seek', false, '定位/交互异常：' + String(e).slice(0, 100));
  }

  /* ---------- 5 设置持久化（公开直链兜底 toggle → 刷新 → 恢复） ---------- */
  const gotoSourceSection = async () => {
    await page.locator('nav[aria-label="移动端底部导航"] button[aria-label="设置"]').first().click();
    await page.waitForTimeout(1200);
    const sec = page.locator('nav[aria-label="设置分类"] button[aria-label="音源与解析"]').first();
    await sec.scrollIntoViewIfNeeded().catch(() => {});
    await sec.click();
    await page.waitForTimeout(800);
  };
  const sw = page.locator('[role="switch"][aria-label="公开直链兜底开关"]').first();
  try {
    await gotoSourceSection();
    await sw.waitFor({ state: 'visible', timeout: 8000 }).catch(() => {});
    if (!(await sw.count())) {
      check('设置-toggle 生效', false, '「音源与解析」分区内未找到「公开直链兜底开关」');
      check('设置-刷新持久', false, '连锁跳过');
      check('设置-恢复原值', false, '连锁跳过');
    } else {
      const swLoc = () => page.locator('[role="switch"][aria-label="公开直链兜底开关"]').first();
      const orig = (await swLoc().getAttribute('aria-checked')) === 'true';
      const ls0 = (await lsSettings()).publicFallback;
      await swLoc().click();
      await page.waitForTimeout(700);
      const after = (await swLoc().getAttribute('aria-checked')) === 'true';
      const ls1 = (await lsSettings()).publicFallback;
      check('设置-toggle 生效', after !== orig && ls1 === after,
        `aria-checked ${orig}→${after}，localStorage.publicFallback=${ls1}（原 ${ls0}）`);
      await shot('06-settings-toggle');

      await page.reload({ waitUntil: 'networkidle', timeout: 60000 });
      await page.waitForTimeout(3500);
      await gotoSourceSection();
      const afterReload = (await swLoc().getAttribute('aria-checked')) === 'true';
      const ls2 = (await lsSettings()).publicFallback;
      check('设置-刷新持久', afterReload === after && ls2 === after,
        `刷新后 aria-checked=${afterReload}，localStorage.publicFallback=${ls2}（改后值 ${after}）`);

      await swLoc().click();
      await page.waitForTimeout(700);
      const restored = (await swLoc().getAttribute('aria-checked')) === 'true';
      const ls3 = (await lsSettings()).publicFallback;
      check('设置-恢复原值', restored === orig && ls3 === orig,
        `恢复后 aria-checked=${restored}（初始 ${orig}），localStorage.publicFallback=${ls3}`);
    }
  } catch (e) {
    check('设置-toggle 生效', false, '定位/交互异常：' + String(e).slice(0, 100));
    check('设置-刷新持久', false, '连锁异常');
    check('设置-恢复原值', false, '连锁异常');
  }

  await page.waitForTimeout(2500);
  check('零 JS 异常', pageErrors.length === 0, pageErrors.slice(0, 3).join(' || '));
  await shot('07-final');

  /* ---------- 清理：注销测试账号（级联清掉它写入的 favorites 行，不留痕） ---------- */
  if (authCleanup) {
    const del = await page.evaluate(async (args) => {
      const r = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'deleteAccount', password: args[1] }),
      });
      return { status: r.status, json: await r.json().catch(() => null) };
    }, [authCleanup.uname, authCleanup.upwd]);
    const gone = await page.evaluate(async () => {
      const r = await fetch('/api/user?type=favorites', { cache: 'no-store' });
      return r.status;
    });
    info(`清理临时账号 ${authCleanup.uname}: deleteAccount HTTP=${del.status} ok=${!!(del.json && del.json.success)}，随后 /api/user 状态=${gone}（401=已登出）`);
  }
} catch (e) {
  console.log('FAIL 脚本级异常 — ' + String(e).slice(0, 200));
}

const pass = results.filter((r) => r.ok).length;
console.log(`\n== ${pass}/${results.length} ==`);
await browser.close();
process.exit(pass === results.length ? 0 : 1);
