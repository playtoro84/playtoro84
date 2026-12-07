#!/usr/bin/env python3
"""Genera le icone PNG dell'app (nessuna dipendenza esterna).

Icona: fondo a gradiente menta -> cielo (niente piu' placca blu notte), una
piccola tavola di righe di blocchi e, al centro, il blocco scintilla dorato
con alone e stellina: e' il simbolo del gioco.
"""
import os
import struct
import zlib

PALETTE = [
    (58, 211, 92),    # smeraldo
    (247, 201, 72),   # oro
    (63, 211, 230),   # diamante
    (239, 77, 77),    # redstone
    (74, 125, 255),   # lapislazzuli
    (168, 107, 255),  # ametista
    (255, 139, 61),   # rame
    (232, 227, 211),  # quarzo
]

BG_A = (96, 235, 198)   # menta (alto a sinistra)
BG_B = (44, 130, 236)   # cielo (basso a destra)

# colori delle 3 righe di blocchi (dall'alto al basso)
ROWS = [
    [PALETTE[4], PALETTE[2], PALETTE[3]],
    [PALETTE[0], PALETTE[1], PALETTE[6]],
    [PALETTE[5], PALETTE[3], PALETTE[2]],
]
SPARK_ROW = 1
SPARK_COL = 1


def write_png(path, w, h, px):
    raw = bytearray()
    for y in range(h):
        raw.append(0)
        raw.extend(px[y])

    def chunk(tag, data):
        return (struct.pack('>I', len(data)) + tag + data +
                struct.pack('>I', zlib.crc32(tag + data) & 0xffffffff))

    out = b'\x89PNG\r\n\x1a\n'
    out += chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0))
    out += chunk(b'IDAT', zlib.compress(bytes(raw), 9))
    out += chunk(b'IEND', b'')
    with open(path, 'wb') as f:
        f.write(out)


def clamp(v):
    return 0 if v < 0 else (255 if v > 255 else int(v))


def make(size):
    ss = 4 if size * 4 <= 2048 else 2
    S = size * ss
    buf = [[0.0, 0.0, 0.0, 0.0] for _ in range(S * S)]

    def blend(x, y, rgb, a):
        if a <= 0 or x < 0 or y < 0 or x >= S or y >= S:
            return
        i = y * S + x
        p = buf[i]
        p[0] += (rgb[0] - p[0]) * a
        p[1] += (rgb[1] - p[1]) * a
        p[2] += (rgb[2] - p[2]) * a
        p[3] += (1.0 - p[3]) * a

    # ---- fondo: gradiente diagonale dentro un quadrato arrotondato ----
    radius = S * 0.22
    for y in range(S):
        for x in range(S):
            dx = min(x, S - 1 - x)
            dy = min(y, S - 1 - y)
            if dx < radius and dy < radius:
                ddx = radius - dx
                ddy = radius - dy
                if ddx * ddx + ddy * ddy > radius * radius:
                    continue
            t = (x / float(S) * 0.55 + y / float(S) * 0.45)
            r = BG_A[0] + (BG_B[0] - BG_A[0]) * t
            g = BG_A[1] + (BG_B[1] - BG_A[1]) * t
            b = BG_A[2] + (BG_B[2] - BG_A[2]) * t
            # luce soffusa in alto a sinistra
            shine = max(0.0, 1.0 - (x / float(S) * 1.3 + y / float(S) * 0.9)) * 0.22
            buf[y * S + x] = [r + (255 - r) * shine,
                              g + (255 - g) * shine,
                              b + (255 - b) * shine,
                              1.0]

    def rect(x0, y0, x1, y1, rgb, a=1.0):
        for yy in range(max(0, int(y0)), min(S, int(y1))):
            for xx in range(max(0, int(x0)), min(S, int(x1))):
                blend(xx, yy, rgb, a)

    # ---- tavola di blocchi: 3 righe x 3 colonne ----
    pad = S * 0.155
    gap = S * 0.035
    box = (S - 2 * pad - 2 * gap) / 3.0
    edge = max(1.0, box * 0.14)
    step = max(2.0, box * 0.3)
    for row in range(3):
        for col in range(3):
            x0 = pad + col * (box + gap)
            y0 = pad + row * (box + gap)
            x1 = x0 + box
            y1 = y0 + box
            base = ROWS[row][col]
            is_spark = (row == SPARK_ROW and col == SPARK_COL)
            if is_spark:
                base = PALETTE[1]
            rect(x0, y0, x1, y1, base)
            # luce alto/sinistra, ombra basso/destra
            rect(x0, y0, x1, y0 + edge, (base[0] + 70, base[1] + 70, base[2] + 70))
            rect(x0, y0, x0 + edge, y1, (base[0] + 52, base[1] + 52, base[2] + 52))
            rect(x0, y1 - edge, x1, y1, (base[0] - 82, base[1] - 82, base[2] - 82))
            rect(x1 - edge, y0, x1, y1, (base[0] - 62, base[1] - 62, base[2] - 62))
            # texture a pixel
            k = 0
            for yy in range(int(y0 + edge * 1.7), int(y1 - edge * 1.7), int(step)):
                for xx in range(int(x0 + edge * 1.7), int(x1 - edge * 1.7), int(step)):
                    if (k + row + col) % 3 == 0 and not is_spark:
                        rect(xx, yy, xx + step * 0.45, yy + step * 0.45,
                             (base[0] - 40, base[1] - 40, base[2] - 40))

    # centro del blocco scintilla
    cx = pad + SPARK_COL * (box + gap) + box / 2.0
    cy = pad + SPARK_ROW * (box + gap) + box / 2.0

    # ---- alone dorato attorno al blocco scintilla ----
    glow_r = box * 1.15
    for y in range(int(cy - glow_r), int(cy + glow_r) + 1):
        for x in range(int(cx - glow_r), int(cx + glow_r) + 1):
            d = ((x - cx) ** 2 + (y - cy) ** 2) ** 0.5
            if d >= glow_r:
                continue
            a = (1.0 - d / glow_r) ** 2.1 * 0.75
            blend(x, y, (255, 234, 128), a)

    # ---- stellina a quattro punte sul blocco ----
    star_r = box * 0.62
    for y in range(int(cy - star_r), int(cy + star_r) + 1):
        for x in range(int(cx - star_r), int(cx + star_r) + 1):
            u = abs(x - cx) / star_r
            v = abs(y - cy) / star_r
            if u >= 1.0 or v >= 1.0:
                continue
            s = 1.0 - (u ** 0.55 + v ** 0.55)
            if s > 0:
                blend(x, y, (255, 255, 245), min(1.0, s * 1.9))
    # nucleo pieno
    for y in range(int(cy - star_r * 0.16), int(cy + star_r * 0.16) + 1):
        for x in range(int(cx - star_r * 0.16), int(cx + star_r * 0.16) + 1):
            blend(x, y, (255, 255, 255), 1.0)

    # ---- riduzione con media dei pixel (bordi morbidi) ----
    rows = []
    for y in range(size):
        row = bytearray(size * 4)
        for x in range(size):
            r = g = b = a = 0.0
            for sy in range(ss):
                base = (y * ss + sy) * S + x * ss
                for sx in range(ss):
                    p = buf[base + sx]
                    r += p[0] * p[3]
                    g += p[1] * p[3]
                    b += p[2] * p[3]
                    a += p[3]
            n = ss * ss
            if a > 0:
                i = x * 4
                row[i] = clamp(r / a)
                row[i + 1] = clamp(g / a)
                row[i + 2] = clamp(b / a)
                row[i + 3] = clamp(a / n * 255.0)
        rows.append(row)
    return rows


def main():
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    out = os.path.join(root, 'android', 'res')
    densities = [('mdpi', 48), ('hdpi', 72), ('xhdpi', 96), ('xxhdpi', 144), ('xxxhdpi', 192)]
    for name, size in densities:
        folder = os.path.join(out, 'mipmap-' + name)
        if not os.path.isdir(folder):
            os.makedirs(folder)
        write_png(os.path.join(folder, 'ic_launcher.png'), size, size, make(size))
        print('icona', name, size)

    # anteprima grande per il controllo a occhio
    shots = os.path.join(root, 'shots')
    if not os.path.isdir(shots):
        os.makedirs(shots)
    write_png(os.path.join(shots, 'icona.png'), 512, 512, make(512))
    print('anteprima shots/icona.png (512)')


if __name__ == '__main__':
    main()
