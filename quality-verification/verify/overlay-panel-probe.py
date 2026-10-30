# 面板区域 ASCII 图 + 绯红命中坐标，找 alpha 行真实位置（输出纯 ASCII）
import sys
from PIL import Image

tag, x1, y1, x2, y2 = sys.argv[1], *map(int, sys.argv[2].split(","))
im = Image.open(f"quality-verification/verify/{tag}.png").convert("RGB")
crop = im.crop((x1, y1, x2, y2))
W, H = crop.size
sx, sy = max(1, W // 60), max(1, H // 40)
g = crop.convert("L")
px = g.load()
rgb = crop.load()
print(f"crop {W}x{H} from {tag}")
for j in range(0, H, sy):
    row = ""
    for i in range(0, W, sx):
        v = px[i, j]
        row += "#" if v > 170 else ("+" if v > 110 else ("." if v > 60 else " "))
    print(f"{j:4d} |{row}|")
print("CRIMSON pixels (r>=235,g<=40,50<=b<=90):")
hits = [(i, j) for j in range(H) for i in range(W)
        if rgb[i, j][0] >= 235 and rgb[i, j][1] <= 40 and 50 <= rgb[i, j][2] <= 90]
print("count", len(hits), "bbox",
      (min(h[0] for h in hits), min(h[1] for h in hits), max(h[0] for h in hits), max(h[1] for h in hits)) if hits else "-")
