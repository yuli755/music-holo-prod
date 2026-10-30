# 在整屏找面板六色色块的包围盒；输出纯 ASCII
import sys
from PIL import Image

tag = sys.argv[1]
im = Image.open(f"quality-verification/verify/{tag}.png").convert("RGB")
W, H = im.size
rgb = im.load()
PAL = [("white", 255, 255, 255), ("cyan", 56, 239, 125), ("crimson", 255, 8, 68),
       ("gold", 246, 211, 101), ("violet", 178, 36, 239), ("emerald", 0, 176, 155)]
TOL = 26
for name, r0, g0, b0 in PAL:
    pts = []
    for j in range(H):
        for i in range(W):
            r, g, b = rgb[i, j]
            if abs(r - r0) <= TOL and abs(g - g0) <= TOL and abs(b - b0) <= TOL:
                pts.append((i, j))
    if pts:
        xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
        print(f"{name:8s} n={len(pts):6d} bbox x[{min(xs)},{max(xs)}] y[{min(ys)},{max(ys)}]")
    else:
        print(f"{name:8s} n=0")
