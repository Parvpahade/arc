#!/bin/sh
# On a Mac: PLAYWRIGHT=<folder of playwright-core> node tests/screens/<name>.mjs
# Screen tests in the real WebKit engine. Needs Linux with: webkit2gtk-driver, gir1.2-webkit2-4.1, python3-gi, xvfb. Build first: npm run build
cd "$(dirname "$0")/../.." || exit 1; bad=0
run() { xvfb-run -a -s "-screen 0 3200x2400x24" node "tests/screens/$1.mjs" || bad=1; }
for z in 402x874 1280x800; do export SIZE=$z; for t in money split limit import settings ask stress; do run $t; done; done
export SIZE=402x874; run first; run offline; for t in Home Activity Split Accounts Insights "Ask Arc" Settings; do TAB="$t" run press; done; exit $bad
