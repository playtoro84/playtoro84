#!/usr/bin/env python3
"""Genera le icone PWA e le splash iOS in web/icons/ (richiede Pillow).

    python3 -m pip install --user pillow
    python3 tools/make-icons.py

I file prodotti sono versionati: la build (build.sh / tools/build-webapp.sh)
non ha bisogno di Pillow, copia solo i PNG gia' pronti.
"""
import os

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'android', 'res', 'mipmap-xxxhdpi', 'ic_launcher.png')
OUT = os.path.join(ROOT, 'web', 'icons')
CREAM = (247, 243, 234, 255)

# iPhone (punti CSS) -> pixel dell'immagine di avvio
SPLASH = [
    (375, 667, 2), (375, 812, 3), (390, 844, 3), (393, 852, 3),
    (414, 896, 2), (414, 896, 3), (428, 926, 3), (430, 932, 3),
]


def main():
    os.makedirs(OUT, exist_ok=True)
    src = Image.open(SRC).convert('RGBA')
    side = src.size[0]

    # 192: quella originale dell'APK
    src.save(os.path.join(OUT, 'icon-192.png'))

    # 512: ingrandita a blocchi netti, non sfocata
    src.resize((512, 512), Image.NEAREST).save(os.path.join(OUT, 'icon-512.png'))

    # maskable: tutta l'icona a 512, con gli angoli trasparenti riempiti del
    # suo blu (Android la ritaglia in cerchio: i blocchi restano nella zona
    # sicura, il bordo sparisce sotto la maschera)
    bg = src.getpixel((4, 4))[:3]
    mask = Image.new('RGBA', (512, 512), bg + (255,))
    mask.alpha_composite(src.resize((512, 512), Image.NEAREST))
    mask.save(os.path.join(OUT, 'icon-maskable-512.png'))

    # iOS non arrotonda da sola l'icona della home: 180 px, quadrata
    src.resize((180, 180), Image.NEAREST).save(os.path.join(OUT, 'apple-touch-icon.png'))

    # splash iOS: pergamena del gioco con l'icona al centro
    for w, h, dpr in SPLASH:
        pw, ph = w * dpr, h * dpr
        img = Image.new('RGBA', (pw, ph), CREAM)
        size = round(min(pw, ph) * 0.32)
        icon = src.resize((size, size), Image.NEAREST)
        img.alpha_composite(icon, ((pw - size) // 2, (ph - size) // 2))
        img.convert('RGB').save(os.path.join(OUT, 'splash-%dx%d.png' % (pw, ph)))

    print('icone e splash in', OUT)


if __name__ == '__main__':
    main()
