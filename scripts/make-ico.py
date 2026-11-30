"""Builds build/icon.ico from build/icon.png (32-256 px) and build/icon-small.png
(16-24 px, simplified art that stays legible). Run after make-icons.cjs.

Usage: python scripts/make-ico.py
"""
from pathlib import Path
from PIL import Image

root = Path(__file__).resolve().parent.parent
full = Image.open(root / 'build' / 'icon.png').convert('RGBA')
small = Image.open(root / 'build' / 'icon-small.png').convert('RGBA')
SMALL = [16, 20, 24]
LARGE = [32, 40, 48, 64, 128, 256]
frames = [small.resize((s, s), Image.Resampling.LANCZOS) for s in SMALL] + [full.resize((s, s), Image.Resampling.LANCZOS) for s in LARGE]
# Largest first; append the rest so each size keeps its own artwork.
frames[-1].save(root / 'build' / 'icon.ico', format='ICO', append_images=frames[:-1], sizes=[f.size for f in frames])

# Preview strip of the small sizes, for checking legibility.
strip = Image.new('RGBA', (16 + 20 + 24 + 32 + 40 + 48 + 70, 52), (40, 40, 44, 255))
x = 5
for f in frames[:6]:
    strip.alpha_composite(f, (x, (52 - f.size[1]) // 2))
    x += f.size[0] + 10
strip.save(root / 'build' / 'icon-preview-small.png')
print('wrote build/icon.ico', [f.size[0] for f in frames])
