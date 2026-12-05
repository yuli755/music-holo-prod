// 内置高可用多通道直链源：LX 兼容格式（globalThis.lx）
// 通道顺序（2026-12-05 真机实测调整）：GD 公开聚合 → 网易云官方 enhance → 星海公开聚合
// 真机数据显示 GD 在移动网络 3/3 可用，星海仅 1/3（12s 连接超时）。
// 不再盲目返回 outer/url（该地址对 VIP 曲目会 302 到 404 HTML，导致 media error 4）
export const BUILTIN_LX_SOURCE_NAME = "Holo 多通道高可用直链源";

export const BUILTIN_LX_SOURCE_CODE = `/*!
 * @name Holo 多通道高可用直链源
 * @description 网易云官方 enhance + 星海公开聚合 + GD 公开聚合三通道降级，覆盖免费与 VIP 曲目
 * @version 3.0.0
 * @author Music Holo
 */
const { EVENT_NAMES, on, send, request } = globalThis.lx;

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

const httpRequest = (url, options) =>
  new Promise((resolve, reject) => {
    request(url, options || { method: 'GET' }, (err, resp) => {
      if (err) return reject(err);
      resolve(resp && resp.body);
    });
  });

// 宽松 JSON 解析：部分通道会返回 503 HTML 或 JSON5，需安全兜住
const parseLoose = (body) => {
  if (!body) return null;
  if (typeof body === 'object') return body;
  if (typeof body !== 'string') return null;
  const text = body.trim();
  if (!text || text.charAt(0) === '<') return null; // HTML 错误页
  try { return JSON.parse(text); } catch (e) { return null; }
};

// 统一升级为 https，规避浏览器 Mixed Content 拦截
const secure = (u) => {
  if (!u) return '';
  let url = String(u).trim();
  if (url.indexOf('//') === 0) url = 'https:' + url;
  if (url.indexOf('http://') === 0) url = 'https://' + url.substring(7);
  return url;
};

// 校验是否像真实音频直链（排除 404 页、登录页）
const looksPlayable = (u) => {
  if (!u || !/^https?:\\/\\//i.test(u)) return false;
  if (u.indexOf('/404') !== -1) return false;
  if (u.indexOf('music.163.com/404') !== -1) return false;
  return true;
};

// 音质 → GD br 参数（实测 128/320 常 503，740=flac 与 999=hires 可用）
const gdBr = (quality) => {
  if (quality === 'flac' || quality === 'hires' || quality === 'flac24bit' || quality === 'master') return [740, 999, 320];
  if (quality === '128k') return [128, 320, 740];
  return [320, 740, 128];
};

// 通道一：网易云官方 enhance/player/url（免费曲目稳定）
const chNetease = async (songmid) => {
  const body = await httpRequest('https://music.163.com/api/song/enhance/player/url', {
    method: 'POST',
    headers: {
      'User-Agent': UA,
      'Referer': 'https://music.163.com/',
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: 'ids=[' + encodeURIComponent(songmid) + ']&br=320000',
    timeout: 9000
  });
  const json = parseLoose(body);
  const item = json && json.data && json.data[0];
  if (item && item.url && looksPlayable(item.url)) return secure(item.url);
  return null;
};

// 通道二：星海公开聚合后端（实测覆盖 VIP 曲目）
const chXinghai = async (musicInfo, songmid, quality) => {
  const mm = Math.floor((musicInfo.interval_sec || 0) / 60);
  const ss = Math.floor((musicInfo.interval_sec || 0) % 60);
  const pad = (n) => (n < 10 ? '0' + n : '' + n);
  const interval = musicInfo.interval || (pad(mm) + ':' + pad(ss));
  const qs = 'source=wy&name=' + encodeURIComponent(musicInfo.name || '') +
    '&singer=' + encodeURIComponent(musicInfo.singer || '') +
    '&songmid=' + encodeURIComponent(songmid) +
    '&interval=' + encodeURIComponent(interval) +
    '&albumName=' + encodeURIComponent(musicInfo.albumName || '') +
    '&quality=' + encodeURIComponent(quality || '320k');
  const body = await httpRequest('https://yy.zddyr.top/lx/api/?' + qs, {
    method: 'GET',
    headers: { 'User-Agent': 'lx-music-desktop' },
    // 真机实测星海常以「连接超时」失败（3 次中 2 次，每次耗尽 12s）。
    // 竞速时它无法贡献速度，只会占满总预算，因此单独给一个短超时。
    timeout: 4000
  });
  const json = parseLoose(body);
  if (json && json.code === 200 && json.url && looksPlayable(json.url)) return secure(json.url);
  return null;
};

// 通道三：GD 公开聚合接口（按音质降级尝试多个 br）
const chGd = async (songmid, quality) => {
  const chain = gdBr(quality);
  for (let i = 0; i < chain.length; i++) {
    const br = chain[i];
    const body = await httpRequest(
      'https://music-api.gdstudio.xyz/api.php?types=url&source=netease&id=' +
        encodeURIComponent(songmid) + '&br=' + br,
      { method: 'GET', headers: { 'User-Agent': UA }, timeout: 9000 }
    );
    const json = parseLoose(body);
    if (json && json.url && looksPlayable(json.url)) return secure(json.url);
  }
  return null;
};

// 并发竞速 + 总时限：任一通道先返回可播放直链即胜出。
// 避免串行等待（enhance 9s + 星海 9s + GD 27s）超出宿主熔断预算。
// tasks: [{ label, run }]，run 返回 Promise<string|null>
const raceChannels = (tasks, totalMs) =>
  new Promise((resolve, reject) => {
    const errors = [];
    let settled = false;
    let pending = tasks.length;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error('通道竞速超时（' + totalMs + 'ms）：' + errors.join(' | ')));
    }, totalMs);

    const finish = (label, err, url) => {
      if (settled) return;
      if (url) {
        settled = true;
        clearTimeout(timer);
        resolve(url);
        return;
      }
      errors.push(label + ': ' + err);
      pending--;
      if (pending <= 0) {
        settled = true;
        clearTimeout(timer);
        reject(new Error('三通道均未取得可播放直链（' + errors.join(' | ') + '）'));
      }
    };

    tasks.forEach((task) => {
      Promise.resolve()
        .then(() => task.run())
        .then((url) => finish(task.label, '无直链', url))
        .catch((e) => finish(task.label, e && e.message ? e.message : String(e), null));
    });
  });

on(EVENT_NAMES.request, async ({ source, action, info }) => {
  if (action !== 'musicUrl') return Promise.reject(new Error('内置源仅支持 musicUrl'));
  if (source !== 'wy') {
    return Promise.reject(new Error('内置源仅覆盖网易云 (wy)，其他平台请导入对应 LX 音源'));
  }

  const musicInfo = (info && info.musicInfo) || {};
  const quality = (info && info.type) || '320k';
  const songmid = String(musicInfo.songmid || musicInfo.id || '');
  if (!songmid) return Promise.reject(new Error('缺少网易云歌曲 ID (songmid)'));

  // 竞速顺序按 2026-12-05 真机实测调整：GD 在移动网络下 3/3 可用，
  // 星海仅 1/3（连接超时）。并发竞速本身不依赖顺序，但错误摘要会按此排列。
  return raceChannels(
    [
      { label: 'GD', run: () => chGd(songmid, quality) },
      { label: 'enhance', run: () => chNetease(songmid) },
      { label: '星海', run: () => chXinghai(musicInfo, songmid, quality) },
    ],
    9000
  );
});

send(EVENT_NAMES.inited, {
  openDevTools: false,
  sources: {
    wy: {
      name: '网易云多通道直连',
      type: 'music',
      actions: ['musicUrl'],
      qualitys: ['128k', '320k', 'flac', 'hires']
    }
  }
});
`;
