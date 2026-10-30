# 悬浮窗改造像素分析：淡入淡出（歌词行亮度） newcomposite色块签名
# 输出全部 ASCII，避免 GBK 控制台炸码
import sys
from PIL import Image, ImageChops

BASE = "quality-verification/verify/"
D = 2.75  # 设备 density（1080p @2.75）


def band_box(f):
    # 歌词行区域：窗顶以下 padding(6dp) 起、一行高（16sp ≈ 44px）+ 余量
    x1, y1, x2, y2 = f
    return (x1 + 40, y1 + 16, x2 - 40, min(y1 + 90, y2))


def region_lum(img, box):
    crop = img.crop(box).convert("L")
    px = list(crop.getdata())
    return sum(px) / len(px)


def lum_in(img, box):
    crop = img.crop(box).convert("RGB")
    px = list(crop.getdata())
    return px


def load(tag):
    try:
        return Image.open(BASE + tag + ".png").convert("RGB")
    except FileNotFoundError:
        return None


# frames 由 mjs 打印后手工传入：x1 y1 x2 y2
frames = {}
for arg in sys.argv[1:]:
    name, geom = arg.split("=")
    frames[name] = tuple(int(v) for v in geom.replace("[", "").replace("]", "").split(","))

caps = {}
for tag in ["ov-show", "ov-hide", "ov-panel", "ov-drag-mid", "ov-drag-end", "ov-back-online"]:
    im = load(tag)
    if im:
        caps[tag] = im

# 绯红色块签名（新色板 #FF0844）：只数 ov-panel 面板区域
if "ov-panel" in caps and "panel" in frames:
    f = frames["panel"]
    region = caps["ov-panel"].crop(f).convert("RGB")
    px = list(region.getdata())
    hit = 0
    for (r, g, b) in px:
        if 235 <= r <= 255 and 0 <= g <= 40 and 50 <= b <= 90:
            hit += 1
    print("CRIMSON_SWATCH", "PASS" if hit >= 100 else "FAIL", "pixels=", hit)

# 亮度单调性：歌词行区域（暂停态文本相同，只有 alpha 影响亮度）
if "panel" in frames:
    bb = band_box(frames["panel"])
    vals = {}
    for tag in ["ov-panel", "ov-drag-mid", "ov-drag-end", "ov-back-online"]:
        if tag in caps:
            vals[tag] = region_lum(caps[tag], bb)
    print("LYRIC_BAND_LUMA", {k: round(v, 2) for k, v in vals.items()})
    if len(vals) == 4:
        a = vals["ov-panel"]; m = vals["ov-drag-mid"]; e = vals["ov-drag-end"]; bk = vals["ov-back-online"]
        # 拖动中/结束应显著低于面板基线；回写 100 后应回升到接近基线
        ok1 = m < a - 4 and e < a - 4
        ok2 = bk > e + 4
        mono = "PASS" if (ok1 and ok2) else "FAIL"
        print("FADE_MONOTONE", mono, f"panel={a:.1f} dragmid={m:.1f} dragend={e:.1f} back={bk:.1f}")

# 文本冻结自证：diff(基线, 回升帧) 窗内变化量应很小——
# 若暂停后歌词真的冻结，亮度变化全部来自 alpha 而不是换行文本
if "panel" in frames and "ov-panel" in caps and "ov-back-online" in caps:
    f = frames["panel"]
    a_im = caps["ov-panel"].crop(f)
    b_im = caps["ov-back-online"].crop(f)
    diff = ImageChops.difference(a_im.convert("L"), b_im.convert("L"))
    px = list(diff.getdata())
    mean_d = sum(px) / len(px)
    moved = sum(1 for v in px if v > 24)
    print("TEXT_FROZEN_CHECK", "PASS" if moved < 4000 else "WARN",
          f"changed_px>{24}={moved} mean_diff={mean_d:.2f} area={len(px)}")

