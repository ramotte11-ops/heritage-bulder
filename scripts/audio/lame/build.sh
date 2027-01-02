#!/usr/bin/env bash
# Reconstruit l'encodeur MP3 servi par HERITAGE depuis ses sources complètes.
#   1. décompresser lame-3.100-source.tar.gz ;
#   2. dans le dossier obtenu : docker run --rm -v "$PWD:/src" -w /src emscripten/emsdk:2.0.8 bash build.sh
# (image utilisée : sha256:68672cb7faba80d4bb3d93d7f3df9f7543b2b91878bd673f0057a49485ceb1f4)
# Résultat : lame-3.100.wasm, à l'octet près celui du site tant que rien n'est modifié.
set -euo pipefail
cd "$(dirname "$0")"
flags="-Oz -flto"
mkdir -p out/lame
( cd out/lame
  emconfigure ../../lame/configure CFLAGS="-DNDEBUG -DNO_STDIO $flags" LDFLAGS="$flags" --prefix="$PWD" \
    --disable-dependency-tracking --disable-shared --disable-gtktest --disable-analyzer-hooks \
    --disable-decoder --disable-frontend
  emmake make -j"$(nproc)"
  emmake make install ) > out/build.log 2>&1 || { tail -30 out/build.log; exit 1; }
emcc out/lame/lib/libmp3lame.a wrapper/lame/lame_enc.c -DNDEBUG \
  '-DNODE_PACKAGE_VERSION="wasm-media-encoders-0.7.0"' '-DMIME_TYPE="audio/mpeg"' \
  $flags -Wl,--strip-all -Iout/lame/include --no-entry \
  -s MALLOC=emmalloc -s ALLOW_MEMORY_GROWTH -s STANDALONE_WASM -s NO_SUPPORT_ERRNO -o out/full.wasm
/emsdk/upstream/bin/wasm-metadce --graph-file wrapper/minify_graph.json -o lame-3.100.wasm out/full.wasm > /dev/null
sha256sum lame-3.100.wasm
