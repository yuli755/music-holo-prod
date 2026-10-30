// 校验矢量图标：路径语法 + 几何包围盒 + 字形大小
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const DIR = "android/app/src/main/res/drawable";
const CMD_SET = new Set("MmLlHhVvCcSsQqTtAaZz".split(""));
const isCmd = (ch) => CMD_SET.has(ch);
const ARGS = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };

function tokenize(d) {
  const toks = [];
  let i = 0;
  while (i < d.length) {
    while (i < d.length && " \n\t".includes(d[i])) i++;
    if (i >= d.length) break;
    const c = d[i];
    if (!isCmd(c)) throw new Error("unknown char " + c);
    const m = { cmd: c, nums: [] };
    i++;
    while (i < d.length) {
      while (i < d.length && " ,\n\t".includes(d[i])) i++;
      if (i >= d.length || isCmd(d[i])) break;
      let num = "";
      while (i < d.length && /[0-9+\-.]/.test(d[i])) {
        const ch = d[i];
        if (num !== "" && (ch === "+" || ch === "-") && !/[eE]/.test(d[i - 1])) break;
        num += ch;
        i++;
      }
      if (num === "") break;
      const v = Number(num);
      if (!Number.isFinite(v)) throw new Error("bad number " + num);
      m.nums.push(v);
      if (d[i] === ",") i++;
    }
    toks.push(m);
  }
  return toks;
}

function bboxOf(d) {
  const toks = tokenize(d);
  if (!toks.length) throw new Error("empty path");
  let x = 0, y = 0, sx = 0, sy = 0;
  const pts = [];
  for (const t of toks) {
    const up = t.cmd.toUpperCase();
    const rel = t.cmd === t.cmd.toLowerCase();
    const need = ARGS[up.toLowerCase()];
    const n = t.nums;
    if (up === "Z") { pts.push([sx, sy]); x = sx; y = sy; continue; }
    if (up === "A") {
      const px = rel ? x + n[5] : n[5];
      const py = rel ? y + n[6] : n[6];
      pts.push([x, y], [px, py]); x = px; y = py; continue;
    }
    if (n.length === 0 || n.length % need !== 0) {
      throw new Error("cmd " + t.cmd + " has " + n.length + " args, need multiple of " + need);
    }
    for (let k = 0; k < n.length; k += need) {
      const a = n.slice(k, k + need);
      if (up === "M" || up === "L" || up === "T") {
        x = rel ? x + a[0] : a[0]; y = rel ? y + a[1] : a[1];
        pts.push([x, y]);
        if (up === "M") { sx = x; sy = y; }
      } else if (up === "H") { x = rel ? x + a[0] : a[0]; pts.push([x, y]); }
      else if (up === "V") { y = rel ? y + a[0] : a[0]; pts.push([x, y]); }
      else {
        for (let p = 0; p < a.length; p += 2) {
          pts.push([rel ? x + a[p] : a[p], rel ? y + a[p + 1] : a[p + 1]]);
        }
        x = rel ? x + a[a.length - 2] : a[a.length - 2];
        y = rel ? y + a[a.length - 1] : a[a.length - 1];
      }
    }
  }
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

let bad = 0;
for (const f of readdirSync(DIR).filter((x) => x.endsWith(".xml"))) {
  const xml = readFileSync(join(DIR, f), "utf8");
  const W = Number([...xml.matchAll(/android:viewportWidth="([\d.]+)"/g)][0]?.[1] ?? 24);
  const H = Number([...xml.matchAll(/android:viewportHeight="([\d.]+)"/g)][0]?.[1] ?? 24);
  const paths = [...xml.matchAll(/android:pathData="([^"]+)"/g)].map((m) => m[1]);
  if (!paths.length) continue;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, err = null;
  try {
    for (const pd of paths) {
      const b = bboxOf(pd);
      minX = Math.min(minX, b.minX); minY = Math.min(minY, b.minY);
      maxX = Math.max(maxX, b.maxX); maxY = Math.max(maxY, b.maxY);
    }
  } catch (e) { err = e.message; }
  if (err) { console.log("  XX " + f.padEnd(30) + " " + err); bad++; continue; }
  const w = maxX - minX, h = maxY - minY;
  const problems = [];
  if (minX < -0.5 || minY < -0.5 || maxX > W + 0.5 || maxY > H + 0.5) {
    problems.push("outside " + W + "x" + H + ": bbox=[" + minX.toFixed(1) + "," + minY.toFixed(1) + "]-[" + maxX.toFixed(1) + "," + maxY.toFixed(1) + "]");
  }
  if (w < 3 || h < 3) problems.push("degenerate " + w.toFixed(1) + "x" + h.toFixed(1));
  const fill = (w * h) / (W * H);
  if (fill < 0.06) problems.push("glyph too small (" + (fill * 100).toFixed(0) + "% of viewport)");
  if (problems.length) { console.log("  !! " + f.padEnd(30) + " " + problems.join("; ")); bad++; }
  else console.log("  OK " + f.padEnd(30) + " " + W + "x" + H + "  bbox=[" + minX.toFixed(1) + "," + minY.toFixed(1) + "]-[" + maxX.toFixed(1) + "," + maxY.toFixed(1) + "]  glyph " + (fill * 100).toFixed(0) + "%");
}
console.log(bad ? bad + " need fixing" : "ALL PASS: syntax + geometry + glyph size");
