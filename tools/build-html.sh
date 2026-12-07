#!/usr/bin/env bash
# Crea la versione HTML di Pixel Rows: UN SOLO file autonomo (.html) con CSS e
# JavaScript dentro, nessuna risorsa esterna. E' lo stesso gioco dell'APK, da
# aprire in Safari su iPhone/iPad (o inviare per mail/AirDrop).
#
# Uso: tools/build-html.sh <versione> [file-di-uscita]
#   tools/build-html.sh 1.24            -> ./pixel-rows.html
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VNAME="${1:-dev}"
OUT="${2:-$ROOT/pixel-rows.html}"

python3 - "$ROOT" "$VNAME" "$OUT" <<'PY'
import base64, os, sys

root, vname, out = sys.argv[1], sys.argv[2], sys.argv[3]
web = os.path.join(root, 'web')

def read(name):
    with open(os.path.join(web, name), encoding='utf-8') as f:
        return f.read()

html = read('index.html')
css = read('style.css')
js = read('game.js')

# CSS e JS dentro il file: niente piu' richieste esterne
import re
html, n1 = re.subn(r'<link\s+rel="stylesheet"\s+href="style\.css"\s*/?>',
                   lambda m: '<style>\n' + css + '\n</style>', html)
html, n2 = re.subn(r'<script\s+src="game\.js"\s*>\s*</script>',
                   lambda m: '<script>\n' + js.replace('</script', '<\\/script') + '\n</script>', html)
if n1 != 1 or n2 != 1:
    sys.exit('ERRORE: index.html non ha piu\' i tag style.css / game.js attesi')

# versione nel file
html = html.replace('content="dev"', 'content="%s"' % vname)

# icone per "Aggiungi a Home" su iPhone/iPad
icon = os.path.join(root, 'android', 'res', 'mipmap-xxxhdpi', 'ic_launcher.png')
with open(icon, 'rb') as f:
    icon_uri = 'data:image/png;base64,' + base64.b64encode(f.read()).decode('ascii')

extra = ('<meta name="format-detection" content="telephone=no" />\n'
         '<meta name="apple-mobile-web-app-status-bar-style" content="default" />\n'
         '<meta name="apple-mobile-web-app-title" content="Pixel Rows" />\n'
         '<link rel="apple-touch-icon" href="%s" />\n' % icon_uri)
html = html.replace('</head>', extra + '</head>', 1)

# ritocchi solo per Safari/iOS (barra degli indirizzi che si apre e chiude)
ios_css = ('\n/* --- versione HTML: Safari iOS --- */\n'
           '@supports (height: 100dvh) {\n'
           '  html, body { height: 100dvh; }\n'
           '}\n'
           'body { -webkit-text-size-adjust: 100%; -webkit-touch-callout: none; }\n')
html = html.replace('</style>', ios_css + '</style>', 1)

header = ('<!-- Pixel Rows %s - versione HTML autonoma (CSS e JS dentro il file).\n'
          '     Stesso gioco dell\'APK: apri questo file in Safari su iPhone/iPad\n'
          '     oppure condividilo per mail/AirDrop. Nessuna connessione richiesta. -->\n'
          % vname)
html = header + html

for leftover in ('href="style.css"', 'src="game.js"'):
    if leftover in html:
        sys.exit('ERRORE: il file HTML usa ancora %s' % leftover)

with open(out, 'w', encoding='utf-8') as f:
    f.write(html)
print('html: %s (%d KB, versione %s)' % (out, len(html.encode('utf-8')) // 1024, vname))
PY
