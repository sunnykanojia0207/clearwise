"""Builds build/splash.bmp, shown by the portable .exe while it unpacks.

Usage: python scripts/make-splash.py   (after make-icons.cjs, which makes build/icon.png)
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

root = Path(__file__).resolve().parent.parent
W, H = 520, 300
img = Image.new('RGB', (W, H), (16, 18, 24))

# Soft blue glow from the top-left, matching the app's accent.
glow = Image.new('L', (W, H), 0)
gd = ImageDraw.Draw(glow)
for r in range(320, 0, -4):
    gd.ellipse((-140 - r // 3, -170 - r // 3, -140 + r * 2, -170 + r * 2), fill=int(60 * (1 - r / 320)))
img.paste(Image.new('RGB', (W, H), (31, 95, 224)), (0, 0), glow)

logo = Image.open(root / 'build' / 'icon.png').convert('RGBA').resize((96, 96), Image.Resampling.LANCZOS)
img.paste(logo, (W // 2 - 48, 58), logo)

def font(names, size):
    for n in names:
        p = Path('C:/Windows/Fonts') / n
        if p.exists():
            return ImageFont.truetype(str(p), size)
    return ImageFont.load_default()

d = ImageDraw.Draw(img)
title = font(['seguisb.ttf', 'segoeuib.ttf', 'arialbd.ttf'], 30)
small = font(['segoeui.ttf', 'arial.ttf'], 15)
for text, f, y, fill in [('Clearwise', title, 172, (245, 245, 247)), ('Starting…', small, 222, (150, 156, 168))]:
    w = d.textlength(text, font=f)
    d.text(((W - w) / 2, y), text, font=f, fill=fill)

img.save(root / 'build' / 'splash.bmp')
print('wrote build/splash.bmp', img.size)
