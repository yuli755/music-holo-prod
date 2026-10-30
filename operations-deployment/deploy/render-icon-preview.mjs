// 把矢量图标光栅化成 ASCII，让我自己"看见"形状。
// 为什么需要：我这轮换图标换了三轮，全靠猜。语法校验 + 包围盒只能证明
// "解析不报错、没跑出视口"，证明不了"这颗心画出来像颗心"。
// 这里展平贝塞尔 -> 线框 -> 奇偶/非零环绕判定 -> 打格打印。
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const CMD_SET = new Set("MmLlHhVvCcSsQqTtAaZz".split(""));
const isCmd = (ch) => CMD_SET.has(ch);

function tokenize(d) {
  const toks = []; let i = 0;
  while (i < d.length) {
    while (i < d.length && " \n\t".includes(d[i])) i++;
    if (i >= d.length) break;
    const c = d[i];
    if (!isCmd(c)) throw new Error("unknown char " + c);
    const m = { cmd: c, nums: [] }; i++;
    while (i < d.length) {
      while (i < d.length && " ,\n\t".includes(d[i])) i++;
      if (i >= d.length || isCmd(d[i])) break;
      let num = "";
      while (i < d.length && /[0-9+\-.]/.test(d[i])) {
        const ch = d[i];
        if (num !== "" && (ch === "+" || ch === "-") && !/[eE]/.test(d[i - 1])) break;
        num += ch; i++;
      }
      if (num === "") break;
      m.nums.push(Number(num));
      if (d[i] === ",") i++;
    }
    toks.push(m);
  }
  return toks;
}

/** 三次贝塞尔采样 */
function cubic(p0, p1, p2, p3, out) {
  for (let t = 0; t <= 1.0001; t += 0.08) {
    const u = 1 - t;
    out.push([
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
    ]);
  }
}

/**
 * SVG 椭圆弧（endpoint parameterization）——标准实现。
 * 之前图省事按"当前点到终点的中点"画了一整个 360° 椭圆，
 * 那是不对的：A 命令只画从当前点到终点的那一段弧。
 * 结果圆角全变成绕角一周的整圈，lyrics 图标就是这么被糟蹋成糊的。
 */
function svgArc(px, py, rx, ry, phiDeg, largeArc, sweep, x2, y2, out) {
  if (rx === 0 || ry === 0) { out.push([x2, y2]); return; }
  if (px === x2 && py === y2) return;
  const phi = (phiDeg * Math.PI) / 180;
  const cosP = Math.cos(phi), sinP = Math.sin(phi);
  const dx2 = (px - x2) / 2, dy2 = (py - y2) / 2;
  const x1p = cosP * dx2 + sinP * dy2;
  const y1p = -sinP * dx2 + cosP * dy2;
  rx = Math.abs(rx); ry = Math.abs(ry);
  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lambda > 1) { const s = Math.sqrt(lambda); rx *= s; ry *= s; }
  const sign = largeArc !== sweep ? 1 : -1;
  let num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  if (num < 0) num = 0;
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  const co = den === 0 ? 0 : sign * Math.sqrt(num / den);
  const cxp = co * (rx * y1p / ry);
  const cyp = co * (-ry * x1p / rx);
  const cx = cosP * cxp - sinP * cyp + (px + x2) / 2;
  const cy = sinP * cxp + cosP * cyp + (py + y2) / 2;
  const angle = (ux, uy, vx, vy) => {
    const dot = ux * vx + uy * vy;
    const len = Math.sqrt(ux * ux + uy * uy) * Math.sqrt(vx * vx + vy * vy);
    const a = Math.acos(Math.min(1, Math.max(-1, dot / len)));
    return ux * vy - uy * vx < 0 ? -a : a;
  };
  const theta1 = angle(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dtheta = angle((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!sweep && dtheta > 0) dtheta -= 2 * Math.PI;
  if (sweep && dtheta < 0) dtheta += 2 * Math.PI;
  const steps = 28;
  for (let i = 1; i <= steps; i++) {
    const t = theta1 + (dtheta * i) / steps;
    out.push([
      cosP * rx * Math.cos(t) - sinP * ry * Math.sin(t) + cx,
      sinP * rx * Math.cos(t) + cosP * ry * Math.sin(t) + cy,
    ]);
  }
}

/** 把 pathData 展平成若干条闭合子路径 */
function flatten(d) {
  const toks = tokenize(d);
  const subs = [];
  let cur = [];
  let px = 0, py = 0, sx = 0, sy = 0;
  let prevCtl = null;
  for (const t of toks) {
    const up = t.cmd.toUpperCase();
    const rel = t.cmd === t.cmd.toLowerCase();
    const n = t.nums;
    const P = (k) => [rel ? px + n[k] : n[k], rel ? py + n[k + 1] : n[k + 1]];
    if (up === "Z") { if (cur.length) { cur.push([sx, sy]); subs.push(cur); cur = []; } px = sx; py = sy; prevCtl = null; continue; }
    if (up === "M") { if (cur.length) subs.push(cur); for (let k = 0; k < n.length; k += 2) { const p = P(k); if (k === 0) { px = p[0]; py = p[1]; sx = p[0]; sy = p[1]; cur = [[px, py]]; } else { cur.push(p); px = p[0]; py = p[1]; } } prevCtl = null; continue; }
    if (up === "L" || up === "T") { for (let k = 0; k < n.length; k += 2) { const p = P(k); cur.push(p); px = p[0]; py = p[1]; } prevCtl = null; continue; }
    if (up === "H") { for (let k = 0; k < n.length; k += 1) { const x = rel ? px + n[k] : n[k]; cur.push([x, py]); px = x; } prevCtl = null; continue; }
    if (up === "V") { for (let k = 0; k < n.length; k += 1) { const y = rel ? py + n[k] : n[k]; cur.push([px, y]); py = y; } prevCtl = null; continue; }
    if (up === "C") { for (let k = 0; k < n.length; k += 6) { const c1 = P(k), c2 = [rel ? px + n[k + 2] : n[k + 2], rel ? py + n[k + 3] : n[k + 3]], c3 = [rel ? px + n[k + 4] : n[k + 4], rel ? py + n[k + 5] : n[k + 5]]; cubic([px, py], c1, c2, c3, cur); px = c3[0]; py = c3[1]; prevCtl = c2; } continue; }
    if (up === "S") { const c0 = prevCtl ? [2 * px - prevCtl[0], 2 * py - prevCtl[1]] : [px, py]; for (let k = 0; k < n.length; k += 4) { const c2 = P(k), end = [rel ? px + n[k + 2] : n[k + 2], rel ? py + n[k + 3] : n[k + 3]]; cubic([px, py], c0, c2, end, cur); px = end[0]; py = end[1]; prevCtl = c2; } continue; }
    if (up === "Q") { for (let k = 0; k < n.length; k += 4) { const c = P(k), end = [rel ? px + n[k + 2] : n[k + 2], rel ? py + n[k + 3] : n[k + 3]]; const p0 = [px, py]; for (let s = 0; s <= 1.0001; s += 0.08) { const u = 1 - s; cur.push([u * u * p0[0] + 2 * u * s * c[0] + s * s * end[0], u * u * p0[1] + 2 * u * s * c[1] + s * s * end[1]]); } px = end[0]; py = end[1]; } prevCtl = null; continue; }
    if (up === "A") { for (let k = 0; k < n.length; k += 7) { const end = P(k + 5); svgArc(px, py, n[k], n[k + 1], n[k + 2], n[k + 3], n[k + 4], end[0], end[1], cur); cur.push(end); px = end[0]; py = end[1]; } prevCtl = null; continue; }
  }
  if (cur.length) subs.push(cur);
  return subs;
}

/** 射线法判断点是否在多边形内（用于非零/奇偶都近似可用：轮廓通常简单） */
function inside(sub, x, y) {
  let c = false;
  for (let i = 0, j = sub.length - 1; i < sub.length; j = i++) {
    const [xi, yi] = sub[i], [xj, yj] = sub[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** 把若干子路径的边合并，做一次射线求交 —— 这才是 evenOdd 的正确判定 */
/** 点到线段的距离 */
function distToSeg(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function render(name, W, H, paths, cols = 46) {
  const rows = Math.round((cols * H) / W / 2);
  // 逐条 path 收集：边表 + 是否填充 + 线宽
  const items = paths.map((p) => {
    const edges = [];
    for (const s of flatten(p.d)) {
      // 注意下限是 2 不是 3：Lucide 的 "M7 15h4" 是独立的两点线段，
      // 写成 <3 会把所有单线段（文字行、prev/next 的竖杠、skip 的 M3 20V4）
      // 整条丢掉，渲出来的图标就缺零件。
      if (s.length < 2) continue;
      for (let i = 0; i + 1 < s.length; i++) {
        edges.push([s[i][0], s[i][1], s[i + 1][0], s[i + 1][1]]);
      }
      if (s.length > 2) {
        const a = s[s.length - 1], b = s[0];
        edges.push([a[0], a[1], b[0], b[1]]);
      }
    }
    return { edges, doFill: !/^#00000000$/i.test(p.fill), sw: p.sw || 0 };
  });

  let out = "\n  " + name + "  (" + W + "x" + H + ")\n";
  for (let r = 0; r < rows; r++) {
    let line = "  ";
    for (let cIdx = 0; cIdx < cols; cIdx++) {
      const x = ((cIdx + 0.5) / cols) * W;
      const y = ((r + 0.5) / rows) * H;
      let on = false;
      for (const it of items) {
        // 填充：透明填充色则跳过（这正是纯描边图标的正确行为）
        if (it.doFill) {
          let c = 0;
          for (const [x1, y1, x2, y2] of it.edges) {
            if ((y1 > y) !== (y2 > y) && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) c++;
          }
          if (c % 2 === 1) { on = true; break; }
        }
        // 描边：点到任一边的距离小于半线宽即在笔迹上
        if (it.sw > 0) {
          const half = it.sw / 2;
          for (const [x1, y1, x2, y2] of it.edges) {
            if (distToSeg(x, y, x1, y1, x2, y2) <= half) { on = true; break; }
          }
          if (on) break;
        }
      }
      line += on ? "#" : ".";
    }
    out += line.replace(/\s+$/, "") + "\n";
  }
  return out;
}

const DIR = "android/app/src/main/res/drawable";
const targets = process.argv.slice(2).length ? process.argv.slice(2)
  : ["ic_notification_liked.xml", "ic_notification_like.xml", "ic_notification_lyrics.xml", "ic_notification_lyrics_off.xml", "ic_media_previous.xml", "ic_media_next.xml", "ic_media_play.xml", "ic_media_pause.xml"];
for (const f of targets) {
  const xml = readFileSync(join(DIR, f), "utf8");
  const W = Number([...xml.matchAll(/android:viewportWidth="([\d.]+)"/g)][0][1]);
  const H = Number([...xml.matchAll(/android:viewportHeight="([\d.]+)"/g)][0][1]);
  const pds = [...xml.matchAll(/<path\b([^>]*)\/?>/g)].map((m) => {
    const at = m[1];
    const fill = (/android:fillColor="([^"]*)"/.exec(at) || [, "#FF000000"])[1];
    const sw = Number((/android:strokeWidth="([\d.]+)"/.exec(at) || [, 0])[1]);
    return { d: (/android:pathData="([^"]+)"/.exec(at) || [, ""])[1], fill, sw };
  }).filter((p) => p.d);
  process.stdout.write(render(f.replace(".xml", ""), W, H, pds));
}
