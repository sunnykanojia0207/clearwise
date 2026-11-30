"""Builds build/icon.ico (16-256 px) from build/icon.png. Run after make-icons.cjs.

Usage: python scripts/make-ico.py
"""
from pathlib import Path
from PIL import Image

root = Path(__file__).resolve().parent.parent
src = Image.open(root / 'build' / 'icon.png').convert('RGBA')
sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256]
src.save(root / 'build' / 'icon.ico', sizes=[(s, s) for s in sizes])

# Preview strip of the small sizes, for checking legibility.
strip = Image.new('RGBA', (sum(sizes[:6]) + 10 * 6, 48), (40, 40, 44, 255))
x = 5
for s in sizes[:6]:
    strip.alpha_composite(src.resize((s, s), Image.Resampling.LANCZOS), (x, (48 - s) // 2))
    x += s + 10
strip.save(root / 'build' / 'icon-preview-small.png')
print('wrote build/icon.ico', sizes)
