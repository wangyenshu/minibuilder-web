#!/usr/bin/env bash
# Builds the static website in ./site. See README.md.
#
# Required tools: bash, curl, git, patch, tar, python3, JDK 9 or later (JDK 21 recommended).
# All other components are downloaded to ./downloads, verified and reused by subsequent builds.
#
# If the environment variable SOURCE_URL is set, the website contains a link to this address.
set -euo pipefail
cd "$(dirname "$0")"
ROOT=$PWD GET=$PWD/downloads WORK=$PWD/work SITE=$PWD/site
unset JAVA_TOOL_OPTIONS _JAVA_OPTIONS

MINIBUILDER=https://github.com/dvictor/minibuilder.git
MINIBUILDER_COMMIT=54f05bcc1efb3c486807bb431d0487c446f7c6c5
JDK=https://repo.prefix.dev/emscripten-forge-4x/emscripten-wasm32/openjdk21-21.0.10-h6887a1b_1.tar.bz2
JDK_SHA=765a6267cc29e3d5e5256c6cbba57d4489df72ef51e175c4ce8eab7d925c864c
FLEX=https://archive.apache.org/dist/flex/4.16.1/binaries/apache-flex-sdk-4.16.1-bin.tar.gz
FLEX_SHA=17fda7ac8d3e476cad3127f345455ef316acfb87c6f4322e5897bd8d9b09388e
RUFFLE=https://registry.npmjs.org/@ruffle-rs/ruffle/-/ruffle-0.8.0.tgz
RUFFLE_SHA=33e36db218a69723bf9263ccaddcabf2a8cf59d4634e28fa89a60d6969357363
# API definitions of Flash Player 11.1 and AIR. They are not part of Apache Flex and are extracted from the Adobe Flex SDK.
ADOBE=https://fpdownload.macromedia.com/pub/flex/sdk/builds/flex4.6/flex_sdk_4.6.0.23201B.zip
PLAYERGLOBAL_SHA=2bbd5ffff3bb20c117db7206080079479b04c4b55d68dd21ab31b6566c99fb6b
AIRGLOBAL_SHA=6132254bee64aa96f3f451e3facf69d6c811bfa57282948774cacaa405a2c43c

say() { printf '\n== %s\n' "$*"; }
check() { echo "$2  $1" | sha256sum -c --quiet - || { echo "Checksum mismatch: $1. Delete the file and run the script again." >&2; exit 1; }; }
download() {   # URL SHA256
	local file=$GET/${1##*/}
	[ -f "$file" ] || { echo "  $1"; curl -fL --retry 5 --retry-all-errors -sS -o "$file.part" "$1"; mv "$file.part" "$file"; }
	check "$file" "$2"
}

for tool in curl git patch tar python3 java javac sha256sum; do
	command -v $tool >/dev/null || { echo "Required tool not found: $tool" >&2; exit 1; }
done
mkdir -p "$GET"
rm -rf "$WORK" "$SITE"
mkdir -p "$WORK/java" "$WORK/flex" "$WORK/ruffle" "$SITE"/{java,ruffle,app,sdk}

say Downloading
[ -d "$GET/minibuilder" ] || git clone -q "$MINIBUILDER" "$GET/minibuilder"
git -C "$GET/minibuilder" cat-file -e "$MINIBUILDER_COMMIT^{commit}" 2>/dev/null || git -C "$GET/minibuilder" fetch -q origin
git -C "$GET/minibuilder" archive "$MINIBUILDER_COMMIT" AirMiniBuilder JetMBCompiler | tar x -C "$WORK"
download "$JDK" $JDK_SHA
download "$FLEX" $FLEX_SHA
download "$RUFFLE" $RUFFLE_SHA
if [ ! -f "$GET/playerglobal.swc" ] || [ ! -f "$GET/airglobal.swc" ]; then
	python3 tools/fetch-from-zip.py "$ADOBE" "frameworks/libs/player/11.1/playerglobal.swc=$GET/playerglobal.swc" \
		"frameworks/libs/air/airglobal.swc=$GET/airglobal.swc"
fi
check "$GET/playerglobal.swc" $PLAYERGLOBAL_SHA
check "$GET/airglobal.swc" $AIRGLOBAL_SHA

say Unpacking
tar xzf "$GET/${FLEX##*/}" -C "$WORK/flex" --strip-components=1
mkdir -p "$WORK/flex/frameworks/libs/player/11.1"
cp "$GET/playerglobal.swc" "$WORK/flex/frameworks/libs/player/11.1/"
tar xzf "$GET/${RUFFLE##*/}" -C "$WORK/ruffle" --strip-components=1
python3 tools/unconda.py "$GET/${JDK##*/}" "share/openjdk21-wasm/=$WORK/java" "info/licenses/=$SITE/java/licenses"

say "MiniBuilder (ActionScript)"
python3 tools/webify.py "$WORK/AirMiniBuilder/src"
patch -d "$WORK" -s -p1 < patches/minibuilder.patch
python3 tools/fix-aswing.py "$WORK"/AirMiniBuilder/{libs/AsWing.swc,src/templates/libs/AsWing.swc.tpl}
export FLEX_HOME=$WORK/flex PLAYERGLOBAL_HOME=$WORK/flex/frameworks/libs/player
(cd "$WORK/AirMiniBuilder" && java -Xmx1g -Dapplication.home="$FLEX_HOME" -jar "$FLEX_HOME/lib/mxmlc.jar" \
	+flexlib="$FLEX_HOME/frameworks" -target-player=11.1 -swf-version=14 -optimize=true -debug=false -warnings=false \
	-static-link-runtime-shared-libraries=true -library-path+=libs -source-path+=src -source-path+="$ROOT/as3" \
	-output "$SITE/minibuilder.swf" src/AirMiniBuilder.as)
cp "$WORK/AirMiniBuilder/version.xml" "$SITE/"
cp "$WORK/AirMiniBuilder/src/icons/mb-128.png" "$SITE/icon.png"
cp -R "$WORK/AirMiniBuilder/src/templates" "$SITE/app/"
rm -rf "$SITE/app/templates/bin/.svn"

say "Compile server (Java)"
python3 tools/make-sdk.py "$WORK/flex" "$SITE/sdk"
mkdir -p "$SITE/sdk/frameworks/libs/player/10" "$SITE/sdk/frameworks/libs/air" "$WORK/classes"
cp "$GET/playerglobal.swc" "$SITE/sdk/frameworks/libs/player/10/"
cp "$GET/airglobal.swc" "$SITE/sdk/frameworks/libs/air/"
javac --release 8 -nowarn -Xlint:-options -d "$WORK/classes" -cp "$FLEX_HOME/lib/flex-compiler-oem.jar:$FLEX_HOME/lib/mxmlc.jar" \
	"$WORK"/JetMBCompiler/src/ro/minibuilder/{XML,CompileManager}.java java/ro/minibuilder/WebServer.java
python3 - "$WORK/classes" "$SITE/sdk/web.jar" <<'PY'
import pathlib, sys, zipfile
classes = pathlib.Path(sys.argv[1])
with zipfile.ZipFile(sys.argv[2], 'w', zipfile.ZIP_DEFLATED) as jar:
    for file in sorted(classes.rglob('*.class')):
        jar.write(file, file.relative_to(classes).as_posix())
PY

say "Runtime files"
cp "$WORK"/java/openjdk21.{js,wasm} "$SITE/java/"
python3 tools/pack-jre.py "$WORK/java" "$SITE/java"
cp "$WORK"/java/coi-serviceworker.js "$SITE/"
cp "$WORK"/ruffle/{ruffle.js,*.wasm,LICENSE*} "$SITE/ruffle/"
cp web/* LICENSE "$SITE/"
python3 - "$SITE" "${SOURCE_URL:-}" <<'PY'
import html, json, pathlib, sys
for folder in ('app', 'sdk'):
    root = pathlib.Path(sys.argv[1], folder)
    names = sorted(f.relative_to(root).as_posix() for f in root.rglob('*') if f.is_file())
    (root / 'files.json').write_text(json.dumps(names))
if sys.argv[2]:
    page = pathlib.Path(sys.argv[1], 'index.html')
    link = f'<a href="{html.escape(sys.argv[2])}" target="_blank" rel="noopener">Source code</a>'
    page.write_text(page.read_text(encoding='utf-8').replace('<!-- source link -->', link), encoding='utf-8')
PY

rm -rf "$WORK"
say "Done: $(du -sh "$SITE" | cut -f1) in $SITE"
