#!/usr/bin/env bash
# Crea la versione INSTALLABILE di Pixel Rows (PWA): una cartella da mettere su
# un sito web con dentro il gioco in un solo file, il manifest, il service
# worker (funziona anche senza connessione) e l'icona. Da un indirizzo https il
# telefono puo' fare "Installa app" / "Aggiungi a Home" e il gioco parte a
# tutto schermo, come un'app.
#
# Un file .html aperto dal telefono non si puo' installare: serve un indirizzo.
#
# Uso: tools/build-webapp.sh <versione> [cartella-di-uscita]
#   tools/build-webapp.sh 1.29            -> ./webapp
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VNAME="${1:-dev}"
OUT="${2:-$ROOT/webapp}"

rm -rf "$OUT"
mkdir -p "$OUT"

# il gioco: un solo file, con CSS e JavaScript dentro
bash "$ROOT/tools/build-html.sh" "$VNAME" "$OUT/index.html"

python3 - "$ROOT" "$VNAME" "$OUT" <<'PY'
import json, os, re, shutil, sys

root, vname, out = sys.argv[1], sys.argv[2], sys.argv[3]

# icone e splash iOS gia' pronti in web/icons (li fa tools/make-icons.py):
# 192 e 512 normali, 512 maskable per Android, 180 per la home di iOS
icons_dir = os.path.join(root, 'web', 'icons')
icons = sorted(f for f in os.listdir(icons_dir) if f.endswith('.png'))
for f in icons:
    shutil.copyfile(os.path.join(icons_dir, f), os.path.join(out, f))

# manifest: nome, colori, avvio a tutto schermo, icona
manifest = {
    'name': 'Pixel Rows',
    'short_name': 'Pixel Rows',
    'description': 'Righe di blocchi che salgono dal basso: scoppia le righe '
                   'piene prima che la pila tocchi il soffitto.',
    'lang': 'it',
    'start_url': './',
    'scope': './',
    'display': 'standalone',
    'orientation': 'portrait',
    'background_color': '#f7f3ea',
    'theme_color': '#f7f3ea',
    'id': './',
    'icons': [
        {'src': 'icon-192.png', 'sizes': '192x192', 'type': 'image/png', 'purpose': 'any'},
        {'src': 'icon-512.png', 'sizes': '512x512', 'type': 'image/png', 'purpose': 'any'},
        {'src': 'icon-maskable-512.png', 'sizes': '512x512', 'type': 'image/png',
         'purpose': 'maskable'}
    ]
}
with open(os.path.join(out, 'manifest.webmanifest'), 'w', encoding='utf-8') as f:
    json.dump(manifest, f, ensure_ascii=False, indent=2)

# service worker: mette il gioco in cache, cosi' si apre anche in aereo
sw = """/* Pixel Rows %s - il gioco resta in cache: si apre anche senza rete. */
const CACHE = 'pixel-rows-%s';
const FILES = %s;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))
  )).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  // la pagina si prende prima dalla rete: cosi' una versione nuova si vede
  // subito, la cache serve solo quando non c'e' connessione
  const nav = e.request.mode === 'navigate' || e.request.destination === 'document';
  if (nav) {
    e.respondWith(fetch(e.request).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put('./index.html', copy)).catch(() => {});
      return res;
    }).catch(() => caches.match('./index.html')));
    return;
  }
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
      return res;
    }))
  );
});
""" % (vname, vname, json.dumps(['./', './index.html', './manifest.webmanifest'] + ['./' + f for f in icons if not f.startswith('splash-')]))
with open(os.path.join(out, 'sw.js'), 'w', encoding='utf-8') as f:
    f.write(sw)

# il gioco deve sapere del manifest e del service worker
page = os.path.join(out, 'index.html')
with open(page, encoding='utf-8') as f:
    html = f.read()

# l'HTML singolo ha l'icona in base64: qui serve il file vero (iOS accetta
# solo un URL per apple-touch-icon), quindi si toglie e si rimette sotto
html = re.sub(r'\s*<link rel="apple-touch-icon"[^>]*>\n?', '\n', html)

# iOS: icona della home, barra di stato e schermata di avvio (le splash
# esistono solo su iOS installata, quindi si aggiungono solo alla webapp)
head = ['<link rel="manifest" href="manifest.webmanifest" />',
        '<meta name="apple-mobile-web-app-status-bar-style" content="default" />',
        '<link rel="apple-touch-icon" href="apple-touch-icon.png" />']
for w, h, dpr in [(375, 667, 2), (375, 812, 3), (390, 844, 3), (393, 852, 3),
                  (414, 896, 2), (414, 896, 3), (428, 926, 3), (430, 932, 3)]:
    head.append('<link rel="apple-touch-startup-image" href="splash-%dx%d.png" media="'
                '(device-width: %dpx) and (device-height: %dpx) and '
                '(-webkit-device-pixel-ratio: %d) and (orientation: portrait)" />'
                % (w * dpr, h * dpr, w, h, dpr))
if '<link rel="manifest"' not in html:
    html = html.replace('</head>', '\n'.join(head) + '\n</head>', 1)

register = ('<script>\n'
            '  if (\'serviceWorker\' in navigator) {\n'
            '    var hadSW = !!navigator.serviceWorker.controller;\n'
            '    var reloaded = false;\n'
            '    // versione nuova pronta: la app installata si ricarica da sola,\n'
            '    // altrimenti resta per giorni sulla copia vecchia\n'
            '    navigator.serviceWorker.addEventListener(\'controllerchange\', function () {\n'
            '      if (!hadSW || reloaded) return;\n'
            '      reloaded = true;\n'
            '      window.location.reload();\n'
            '    });\n'
            '    window.addEventListener(\'load\', function () {\n'
            '      navigator.serviceWorker.register(\'sw.js\').catch(function () { /* niente */ });\n'
            '    });\n'
            '  }\n'
            '</script>\n')
if 'serviceWorker.register' not in html:
    html = html.replace('</body>', register + '</body>', 1)

if '<link rel="manifest"' not in html or 'serviceWorker.register' not in html:
    sys.exit('ERRORE: index.html non ha manifest / service worker')

with open(page, 'w', encoding='utf-8') as f:
    f.write(html)
PY

# cartella pronta da trascinare su un sito (Netlify, GitHub Pages, ecc.)
rm -f "$ROOT/pixel-rows-webapp.zip"
(cd "$OUT" && zip -q -r "$ROOT/pixel-rows-webapp.zip" .)

echo "webapp: $OUT (versione $VNAME)"
echo "zip:    $ROOT/pixel-rows-webapp.zip"
