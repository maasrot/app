"""Draws the Maasrot mark and writes every icon the app ships.

The mark is a pie with a tenth taken out, the slice lifted clear of the gap. It is
drawn at 4x and placed by its own bounding box, so the artwork sits centred with the
same margin at every size and nothing important lands where a launcher mask cuts.
"""
import math
from PIL import Image, ImageDraw

INK = (25, 23, 19, 255)
PAPER = (247, 243, 236, 255)
ACCENT = (44, 107, 87, 255)
WARN = (156, 85, 40, 255)
# the tile: a solid warm tone, not black and not white
TILE = (228, 216, 195, 255)

GAP = 44.0                      # degrees of the pie that are missing
GAP_A, GAP_B = 270 - GAP / 2, 270 + GAP / 2   # 0 = east, clockwise; 270 = top
LIFT = 0.062                    # how far the slice sits above the pie centre
PIE_R = 0.30                    # radius as a fraction of the mark box


def mark_layer(px=1024, ink=ACCENT, accent=WARN):
    """The mark alone on a transparent square, drawn big and then trimmed to its box."""
    S = px
    layer = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    cx = cy = S / 2
    r = S * PIE_R

    # the pie, with the slice's wedge missing (pieslice runs clockwise from start to end)
    d.pieslice([cx - r, cy - r, cx + r, cy + r], GAP_B, GAP_A, fill=ink)
    # the slice, lifted just clear of the gap along the same angles
    sy = cy - S * LIFT
    d.pieslice([cx - r, sy - r, cx + r, sy + r], GAP_A, GAP_B, fill=accent)

    box = layer.getbbox()
    return layer.crop(box)


def icon(size, bg=TILE, height=0.62, ink=ACCENT, accent=WARN, radius=0.0):
    """A full-bleed icon: background, then the mark scaled to `height` of the canvas."""
    S = size * 4
    img = Image.new('RGBA', (S, S), bg)
    if radius:
        img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
        d = ImageDraw.Draw(img)
        d.rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * radius), fill=bg)

    mark = mark_layer(1024, ink, accent)
    target = int(S * height)
    w = max(1, round(mark.width * target / mark.height))
    mark = mark.resize((w, target), Image.LANCZOS)
    img.alpha_composite(mark, ((S - w) // 2, (S - target) // 2))
    return img.resize((size, size), Image.LANCZOS)


def mark_paths(box=48.0, height=0.62):
    """The two path strings (pie, lifted slice) in a square box, sized to `height`."""
    cx = cy = box / 2
    r = box * PIE_R
    sy = cy - box * LIFT
    xs, ys = [], []
    for a in range(0, 360, 5):
        xs.append(cx + r * math.cos(math.radians(a)))
        ys.append(cy + r * math.sin(math.radians(a)))
        ys.append(sy + r * math.sin(math.radians(a)))
    left, right, top, bottom = min(xs), max(xs), min(ys), max(ys)
    scale = (box * height) / (bottom - top)
    ox = box / 2 - ((left + right) / 2) * scale
    oy = box / 2 - ((top + bottom) / 2) * scale
    rr = r * scale

    def p(angle, ccy):
        a = math.radians(angle)
        return f"{(cx + r * math.cos(a)) * scale + ox:.2f} {(ccy + r * math.sin(a)) * scale + oy:.2f}"

    c = f"{cx * scale + ox:.2f} {cy * scale + oy:.2f}"
    s = f"{cx * scale + ox:.2f} {sy * scale + oy:.2f}"
    body = f"M{c} L{p(GAP_B, cy)} A{rr:.2f} {rr:.2f} 0 1 1 {p(GAP_A, cy)} Z"
    wedge = f"M{s} L{p(GAP_A, sy)} A{rr:.2f} {rr:.2f} 0 0 1 {p(GAP_B, sy)} Z"
    return body, wedge


def svg():
    body, wedge = mark_paths(48.0, 0.62)
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">
  <rect width="48" height="48" fill="#E4D8C3"/>
  <path d="{body}" fill="#2C6B57"/>
  <path d="{wedge}" fill="#9C5528"/>
</svg>
'''


if __name__ == '__main__':
    # any: shown as-is; maskable: Android crops the outer sixth, so it gets more room
    icon(192, TILE, height=0.62).save('public/icons/icon-192.png')
    icon(512, TILE, height=0.62).save('public/icons/icon-512.png')
    icon(512, TILE, height=0.56).save('public/icons/icon-maskable-512.png')
    icon(192, TILE, height=0.56).save('public/icons/icon-maskable-192.png')
    icon(180, TILE, height=0.60).save('public/apple-touch-icon.png')
    open('public/favicon.svg', 'w').write(svg())
    print('icons written')
