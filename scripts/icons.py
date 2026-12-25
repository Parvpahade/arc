"""Draws the Arc icon and the iPhone opening screens. Run: python3 scripts/icons.py"""
from PIL import Image, ImageDraw, ImageFilter
import math, os
OUT = os.path.join(os.path.dirname(__file__), '..', 'public')
V, V2, G, BG, BG2 = (0x88, 0x75, 0xF5), (0xA1, 0x8B, 0xFF), (0xE8, 0xBD, 0x70), (0x0B, 0x10, 0x20), (0x1B, 0x25, 0x40)
mix = lambda a, b, t: tuple(round(x + (y - x) * t) for x, y in zip(a, b))
def mark(size, span, stroke, track=True):
    """The arc itself on a clear square, drawn big and scaled down so the edges are smooth."""
    S = size * 4; im = Image.new('RGBA', (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(im); r = S * span / 2; w = S * stroke; cx, cy = S / 2, S / 2 + r * 0.36
    dot = lambda a, col: d.ellipse([cx - r * math.cos(a) - w / 2, cy - r * math.sin(a) - w / 2, cx - r * math.cos(a) + w / 2, cy - r * math.sin(a) + w / 2], fill=col)
    N = 1400
    if track:
        for i in range(N + 1): dot(math.pi * i / N, (0x2F, 0x3B, 0x5C, 255))
    end = 0.72
    for i in range(N + 1): dot(math.pi * end * i / N, mix(V, G, i / N) + (255,))
    k = w * 0.62; d.ellipse([cx - k, cy - r * 0.02 - k, cx + k, cy - r * 0.02 + k], fill=(0xF4, 0xF5, 0xFA, 255))
    return im.resize((size, size), Image.LANCZOS)
def back(size):
    im = Image.new('RGB', (size, size)); px = im.load()
    for y in range(size):
        for x in range(size): px[x, y] = mix(BG2, BG, min(1, math.hypot(x - size * .5, y - size * .15) / (size * .95)))
    return im.convert('RGBA')
def icon(size, span=.62): b = back(size); b.alpha_composite(mark(size, span, span * .145)); return b.convert('RGB')
big = icon(1024)
for s, n in ((180, 'icon-180'), (192, 'icon-192'), (512, 'icon-512')): big.resize((s, s), Image.LANCZOS).save(f'{OUT}/icons/{n}.png', optimize=True)
icon(512, .5).save(f'{OUT}/icons/maskable-512.png', optimize=True); big.resize((48, 48), Image.LANCZOS).save(f'{OUT}/icons/icon-48.png', optimize=True)
for w, h, r in ((402, 874, 3), (440, 956, 3), (420, 912, 3), (393, 852, 3), (430, 932, 3), (390, 844, 3), (428, 926, 3), (375, 812, 3), (414, 896, 2), (375, 667, 2)):
    im = Image.new('RGBA', (w * r, h * r), BG + (255,)); m = mark(120 * r, .8, .11); im.alpha_composite(m, ((w * r - m.width) // 2, (h * r - m.height) // 2)); im.convert('RGB').quantize(128).save(f'{OUT}/splash/{w}x{h}.png', optimize=True)
