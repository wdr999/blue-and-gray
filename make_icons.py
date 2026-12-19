"""Draws the app icons: a shield split blue / gray with a star. Run to regenerate."""
import math
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(__file__).parent / 'icons'
S = 1024
BG, BLUE, GRAY, CREAM = '#1c1912', '#2f6fa8', '#8a6d46', '#f4ecd8'


def shield_points(scale):
    """Shield outline centred on the canvas; scale is its height as a fraction of S."""
    h = S * scale
    w = h * 0.84
    cx, top = S / 2, (S - h) / 2
    right = [(cx + w / 2, top), (cx + w / 2, top + h * 0.45)]
    # Quadratic curve from the right flank down to the point.
    p0, p1, p2 = right[-1], (cx + w / 2, top + h * 0.80), (cx, top + h)
    for i in range(1, 41):
        t = i / 40
        right.append(tuple((1 - t) ** 2 * p0[k] + 2 * (1 - t) * t * p1[k] + t * t * p2[k] for k in (0, 1)))
    left = [(2 * cx - x, y) for x, y in reversed(right[:-1])]
    return right + left


def icon(scale):
    img = Image.new('RGB', (S, S), BG)
    mask = Image.new('L', (S, S), 0)
    pts = shield_points(scale)
    ImageDraw.Draw(mask).polygon(pts, fill=255)

    halves = Image.new('RGB', (S, S), BLUE)
    ImageDraw.Draw(halves).rectangle([S / 2, 0, S, S], fill=GRAY)
    img.paste(halves, (0, 0), mask)

    d = ImageDraw.Draw(img)
    d.line(pts + pts[:2], fill=CREAM, width=int(S * scale * 0.035), joint='curve')

    r = S * scale * 0.23
    cy = S / 2 - S * scale * 0.06
    star = []
    for i in range(10):
        a = math.radians(-90 + i * 36)
        rad = r if i % 2 == 0 else r * 0.40
        star.append((S / 2 + rad * math.cos(a), cy + rad * math.sin(a)))
    d.polygon(star, fill=CREAM)
    return img


def save(img, size, name):
    img.resize((size, size), Image.LANCZOS).save(OUT / name)


OUT.mkdir(exist_ok=True)
regular = icon(0.84)
save(regular, 192, 'icon-192.png')
save(regular, 512, 'icon-512.png')
save(regular, 180, 'apple-touch-icon.png')
# Maskable icons get cropped to a circle or squircle, so keep the art well inside.
save(icon(0.64), 512, 'icon-maskable-512.png')
