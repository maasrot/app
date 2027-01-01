import math
from PIL import Image, ImageDraw

INK = (25, 23, 19, 255)
PAPER = (247, 243, 236, 255)
ACCENT = (44, 107, 87, 255)

GAP_START, GAP_END = 248, 292          # a tenth, at the top; 0 = east, clockwise
# geometry as fractions of the canvas, shared by the PNG icons and the SVG mark
PIE_R, PIE_CY = 0.354, 0.635
SLICE_R, SLICE_CY = 0.229, 0.26


def draw_mark(size, bg, ink, accent, scale=1.0, rounded=True):
    S = size * 4
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if bg:
        if rounded:
            d.rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.22), fill=bg)
        else:
            d.rectangle([0, 0, S, S], fill=bg)

    cx = S / 2
    r = S * PIE_R * scale
    cy = S * PIE_CY
    d.pieslice([cx - r, cy - r, cx + r, cy + r], GAP_END, GAP_START, fill=ink)

    sr = S * SLICE_R * scale
    scy = S * SLICE_CY
    d.pieslice([cx - sr, scy - sr, cx + sr, scy + sr], GAP_START, GAP_END, fill=accent)
    return img.resize((size, size), Image.LANCZOS)


def svg_paths():
    cx, cy, r = 24.0, 30.5, 17.0
    def pt(angle, rr):
        a = math.radians(angle)
        return (cx + rr * math.cos(a), cy + rr * math.sin(a))
    b1, b2 = pt(GAP_START, r), pt(GAP_END, r)
    body = f"M{cx} {cy} L{b2[0]:.2f} {b2[1]:.2f} A{r} {r} 0 1 1 {b1[0]:.2f} {b1[1]:.2f} Z"

    scy, sr = 12.5, 11.0
    def spt(angle):
        a = math.radians(angle)
        return (cx + sr * math.cos(a), scy + sr * math.sin(a))
    s1, s2 = spt(GAP_START), spt(GAP_END)
    wedge = f"M{cx} {scy:.2f} L{s1[0]:.2f} {s1[1]:.2f} A{sr} {sr} 0 0 1 {s2[0]:.2f} {s2[1]:.2f} Z"
    return body, wedge


body, wedge = svg_paths()
open('public/favicon.svg', 'w').write(f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">
  <rect width="48" height="48" rx="11" fill="#F7F3EC"/>
  <path d="{body}" fill="#191713"/>
  <path d="{wedge}" fill="#2C6B57"/>
</svg>
''')

draw_mark(192, PAPER, INK, ACCENT).save('public/icons/icon-192.png')
draw_mark(512, PAPER, INK, ACCENT).save('public/icons/icon-512.png')
draw_mark(512, INK, PAPER, ACCENT, scale=0.86, rounded=False).save('public/icons/icon-maskable-512.png')
draw_mark(180, PAPER, INK, ACCENT, rounded=False).save('public/apple-touch-icon.png')
print(body)
print(wedge)
