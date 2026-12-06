#!/bin/bash
# Renders the Option 1 icons (website/assets/icons/*.svg, made by `node website/icons.mjs`) into:
#   website/assets/apps/<key>.png   160 px app tiles (product cards, download cards, launchers on the web)
#   website/assets/tabs/<key>.png   160 px, and <key>.ico (16, 32, 48 from the heavier small/ art): browser tabs
#   desktop/build/<app>/icon.png    1024 px, plus icon-16/24/32/48.png small art that scripts/make-ico.py prefers
#   desktop/build/<app>/icon.ico    Windows: installers, shortcuts, taskbar, the window
# Needs rsvg-convert and Python 3 with Pillow. The old art stays in website/assets/legacy and desktop/build/legacy.
set -euo pipefail
cd "$(dirname "$0")/.."
I=website/assets/icons; T=$(mktemp -d)
for f in $I/*.svg; do k=$(basename "$f" .svg)
  rsvg-convert -w 160 -h 160 "$f" -o website/assets/apps/$k.png
  cp website/assets/apps/$k.png website/assets/tabs/$k.png
  for s in 16 24 32 48; do rsvg-convert -w $s -h $s "$I/small/$k.svg" -o "$T/$k-$s.png"; done
  rsvg-convert -w 256 -h 256 "$f" -o "$T/$k-256.png"
done
# As Built's product id is "services": its tile is the as-built art (assets/apps/services.png is what pages ask for)
cp website/assets/apps/as-built.png website/assets/apps/services.png; cp website/assets/apps/as-built.png website/assets/tabs/services.png
for f in $T/*-256.png; do k=$(basename "$f" -256.png); mkdir -p "$T/ico"
  cp "$f" "$T/ico/icon.png"; for s in 16 32 48; do cp "$T/$k-$s.png" "$T/ico/icon-$s.png"; done
  python3 desktop/scripts/make-ico.py "$T/ico/icon.png" website/assets/tabs/$k.ico 16,32,48 >/dev/null
done
cp website/assets/tabs/as-built.ico website/assets/tabs/services.ico
# Windows apps in this repo: product -> icon key (desktop/build/<app>; the root build/ is Documents, once "Desk Assistant")
# (1.14.1: the list was one quoted word, so only the last pair ran and Documents got the people icon; Link Office (build/link)
#  is link-office and Link Chat (build/team, Riyeser Team.exe) is the chat bubble, as on the website)
for pair in .:documents central:central link:link-office pdf:pdf services:as-built team:link; do d=${pair%%:*}; k=${pair##*:}
  rsvg-convert -w 1024 -h 1024 "$I/$k.svg" -o desktop/build/$d/icon.png
  for s in 16 24 32 48; do rsvg-convert -w $s -h $s "$I/small/$k.svg" -o desktop/build/$d/icon-$s.png; done
  python3 desktop/scripts/make-ico.py desktop/build/$d/icon.png desktop/build/$d/icon.ico 16,20,24,32,40,48,64,96,128,256 >/dev/null
done
for a in "icon:." "icon-pdf:pdf" "icon-central:central" "icon-services:services" "icon-team:team" "icon-link:link"; do n=${a%%:*}; d=${a##*:}
  cp desktop/build/$d/icon.ico desktop/src/renderer/$n.ico
  k=$(case "$d" in .) echo documents;; services) echo as-built;; team) echo link;; link) echo link-office;; *) echo "$d";; esac)
  rsvg-convert -w 256 -h 256 "$I/$k.svg" -o desktop/src/renderer/$n.png
done
rm -rf "$T"; echo "icons rendered"
# Installed web apps (PWA launchers) and the apps' own tabs: Free Tools, Riyeser Link (team/), As Built (services/), HQ
for f in website/tools/assets/img/apps/tool-*.png; do n=$(basename "$f" .png); k=${n%-192}; k=${k%-512}; [ -f "$I/$k.svg" ] || continue
  case "$n" in *-192) s=192;; *-512) s=512;; *) s=$(python3 -c "from PIL import Image; print(Image.open('$f').size[0])");; esac
  rsvg-convert -w $s -h $s "$I/$k.svg" -o "$f"; done
cp "$I/small/link.svg" website/team/icon.svg; rsvg-convert -w 192 -h 192 "$I/link.svg" -o website/team/icon-192.png
cp "$I/small/as-built.svg" website/services/icon.svg
for s in 192 512; do rsvg-convert -w $s -h $s "$I/as-built.svg" -o website/services/icon-$s.png; done
echo "web app icons rendered"
# Riyeser Central: its home-screen tiles (renderer/logos, by Central's program ids) and the Control centre's icons
L=desktop/src/renderer/logos
for pair in team:link link:link-office invoices:invoices bookings:bookings estimate:estimate accounting-basics:accounting-basics accounting-plus:accounting pos:pos payroll:payroll desk-assistant:documents pdf:pdf services:as-built as-built:as-built; do
  rsvg-convert -w 96 -h 96 "$I/${pair##*:}.svg" -o "$L/${pair%%:*}.png"; done
mkdir -p desktop/src/renderer/icons && cp $I/*.svg desktop/src/renderer/icons/
echo "Central icons rendered"
