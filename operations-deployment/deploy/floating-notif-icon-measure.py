# -*- coding: utf-8 -*-
"""
测通知栏按钮里图标的实际渲染尺寸。

为什么要测：热区大小一样（都是 110x110px），但图标内容占多少像素才决定
"看起来大不大"。系统把矢量塞进热区时按视口缩放，视口里有留边看起来就小、
填满看起来就大 —— 这正是用户说"太大"的那件事。

做法：在按钮热区里找"亮且高对比"的像素（图标是白色，背景是深色胶囊），
取外接框，换算成 dp（密度 2.75）。
"""
import sys, json
from PIL import Image

png = sys.argv[1]
density = float(sys.argv[2]) if len(sys.argv) > 2 else 2.75

# (名字, x0, y0, x1, y1) —— 来自 uiautomator dump 的 bounds
BUTTONS = [
    ("collect(action0)", 83, 611, 193, 721),
    ("prev(action1)",    284, 611, 394, 721),
    ("play(action2)",    485, 611, 595, 721),
    ("next(action3)",    686, 611, 796, 721),
    ("lyric(action4)",   887, 611, 997, 721),
]

im = Image.open(png).convert("RGB")
px = im.load()
W, H = im.size

def lum(x, y):
    r, g, b = px[x, y]
    return 0.299 * r + 0.587 * g + 0.114 * b

out = []
out.append("image %dx%d  density %.2f" % (W, H, density))
out.append("")

for name, x0, y0, x1, y1 in BUTTONS:
    if x1 > W or y1 > H:
        out.append("%-18s 超出图像范围" % name)
        continue
    # 阈值：按钮区域内的亮像素。图标是近白（lum>170），背景胶囊深灰(约 30-60)
    pts = [(x, y) for y in range(y0, y1) for x in range(x0, x1) if lum(x, y) > 170]
    if not pts:
        out.append("%-18s 无亮像素（图标可能被 tint 成深色）" % name)
        continue
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    w = max(xs) - min(xs) + 1
    h = max(ys) - min(ys) + 1
    hot_w = x1 - x0
    hot_h = y1 - y0
    out.append("%-18s 热区 %dx%dpx (%.1fdp)  图标 %dx%dpx = %.1f x %.1f dp  占比 %.0f%%"
               % (name, hot_w, hot_h, hot_w / density, w, h, w / density, h / density,
                  100.0 * w / hot_w))
    out.append("%-18s   图标框 x=%d..%d  y=%d..%d  亮像素 %d"
               % ("", min(xs), max(xs), min(ys), max(ys), len(pts)))

out.append("")
out.append("参照：底部导航栏图标 = 22px = 22dp（Web 里 h-[22px] w-[22px]）")
print("\n".join(out))
