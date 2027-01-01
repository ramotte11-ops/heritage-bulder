#!/usr/bin/env bash
# Assemble l'archive des sources de LAME publiée dans public/lame/.
#   bash scripts/audio/lame/package.sh <dépôt wasm-media-encoders v0.7.0, sous-module LAME compris> <destination>
# L'archive est reproductible : mêmes sources, même empreinte.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; upstream="$1"; out="$2"
lame="$upstream/src/wasm/lame/lame-src"
[ "$(git -C "$upstream" rev-parse 'v0.7.0^{commit}')" = "$(git -C "$upstream" rev-parse HEAD)" ]
[ "$(git -C "$lame" rev-parse HEAD)" = 98db548e8e851defbba3184125ce10725355c332 ]
work="$(mktemp -d)"; root="$work/lame-3.100-source"; mkdir -p "$root/lame" "$root/wrapper/lame"
git -C "$lame" archive HEAD | tar x -C "$root/lame"
sed -i '1i /* Modified 2020-12-22 by arseneyr: lame_report_def() prints nothing when NO_STDIO is defined. */' "$root/lame/libmp3lame/util.c"
git -C "$upstream" show HEAD:src/wasm/lame/lame_enc.c > "$root/wrapper/lame/lame_enc.c"
git -C "$upstream" show HEAD:src/wasm/common_params.h > "$root/wrapper/common_params.h"
git -C "$upstream" show HEAD:src/wasm/minify_graph.json > "$root/wrapper/minify_graph.json"
git -C "$upstream" show HEAD:LICENSE > "$root/wrapper/LICENSE"
cp "$here/build.sh" "$here/CHANGES.txt" "$here"/../../../public/lame/{LISEZ-MOI,NOTICES,COPYING}.txt "$root/"
tar --sort=name --mtime='2027-01-01 00:00Z' --owner=0 --group=0 --numeric-owner -C "$work" -cf - lame-3.100-source | gzip -9n > "$out"
sha256sum "$out"
