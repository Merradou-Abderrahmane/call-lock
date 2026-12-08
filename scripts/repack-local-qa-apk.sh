#!/usr/bin/env bash
# QA only: puts a localnet JavaScript bundle into an already verified Call Lock APK without
# rebuilding native code, checks the result and signs it with a throwaway QA key.
# Usage: repack-local-qa-apk.sh <verified-apk> <mobile-dir> <output-apk>
set -euo pipefail

source_apk=$(realpath "$1")
mobile=$(realpath "$2")
output=$(realpath -m "$3")
work=$(mktemp -d)
build_tools=$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 -type d | sort -V | tail -1)

# Bundle exactly as the Gradle release task does (export:embed, no minify, then hermesc -O).
mkdir -p "$work/res"
(
  cd "$mobile"
  EXPO_PUBLIC_CALL_LOCK_CLUSTER=localnet \
  EXPO_PUBLIC_CALL_LOCK_LOCAL_RPC=http://127.0.0.1:8899 \
  EXPO_PUBLIC_API_URL=http://127.0.0.1:8787 \
  NODE_ENV=production \
    npx expo export:embed --platform android --dev false --reset-cache --entry-file index.js \
      --bundle-output "$work/index.android.bundle" --assets-dest "$work/res" --minify false
  hermesc="$(dirname "$(node -p "require.resolve('hermes-compiler/package.json', { paths: [require.resolve('react-native/package.json')] })")")/hermesc/linux64-bin/hermesc"
  "$hermesc" -w -emit-binary -max-diagnostic-width=80 -out "$work/index.android.bundle.hbc" "$work/index.android.bundle" -O
)
grep -Fq 'LOCAL QA' "$work/index.android.bundle"
# The unminified bundle keeps the unused devnet constant as dead code, so check the binding the app
# uses instead: the cluster condition must be compiled to the localnet branch.
if ! grep -Pzq "var network = \\{\\s*chain: 'solana:localnet'" "$work/index.android.bundle"; then
  echo "The local bundle does not select the localnet network." >&2
  exit 1
fi

python3 - "$source_apk" "$work/index.android.bundle.hbc" "$work/unsigned.apk" "$work/res" "$build_tools/aapt2" <<'PY'
import os, struct, subprocess, sys, zipfile

source, bundle, target, res_dir, aapt2 = sys.argv[1:]
name = "assets/index.android.bundle"
new_bytes = open(bundle, "rb").read()

def hermes_version(data):
    # Hermes bytecode: 8-byte magic, then a little-endian uint32 version.
    if data[:8] != bytes.fromhex("c61fbc03c103191f"):
        raise SystemExit("Not a Hermes bytecode bundle.")
    return struct.unpack("<I", data[8:12])[0]

with zipfile.ZipFile(source) as apk:
    old = apk.read(name)
    if hermes_version(old) != hermes_version(new_bytes):
        raise SystemExit(f"Hermes bytecode version differs: {hermes_version(old)} vs {hermes_version(new_bytes)}")
    print("Hermes bytecode version", hermes_version(new_bytes), "matches the verified APK.")

    table = subprocess.run([aapt2, "dump", "resources", source], capture_output=True, text=True, check=True).stdout
    missing = []
    for folder, _, files in os.walk(res_dir):
        kind = os.path.basename(folder).split("-")[0]
        for file in files:
            resource = f"{kind}/{os.path.splitext(file)[0]}"
            if f" {resource} " not in table and f" {resource}\n" not in table:
                missing.append(resource)
    if missing:
        raise SystemExit("The verified APK lacks bundle assets: " + ", ".join(sorted(missing)))
    print("All", sum(len(f) for _, _, f in os.walk(res_dir)), "bundle assets exist in the verified APK.")

    with zipfile.ZipFile(target, "w") as out:
        for info in apk.infolist():
            if info.filename.startswith("META-INF/") and info.filename.endswith((".SF", ".RSA", ".EC", ".DSA", "MANIFEST.MF")):
                continue
            data = new_bytes if info.filename == name else apk.read(info.filename)
            out.writestr(info, data, compress_type=info.compress_type)

with zipfile.ZipFile(source) as a, zipfile.ZipFile(target) as b:
    before = {i.filename: i.CRC for i in a.infolist()}
    after = {i.filename: i.CRC for i in b.infolist()}
    changed = sorted(n for n in after if before.get(n) != after[n])
    if changed != [name]:
        raise SystemExit(f"Unexpected entries changed: {changed}")
    print("Only", name, "differs from the verified APK.")
PY

"$build_tools/zipalign" -f -P 16 4 "$work/unsigned.apk" "$work/aligned.apk"
keytool -genkeypair -noprompt -alias local-qa -keyalg RSA -keysize 2048 -validity 7 \
  -dname 'CN=Call Lock local QA only' -keystore "$work/local-qa.p12" -storepass local-qa
"$build_tools/apksigner" sign --ks "$work/local-qa.p12" --ks-pass pass:local-qa --out "$output" "$work/aligned.apk"
"$build_tools/apksigner" verify --print-certs "$output"
"$build_tools/aapt2" dump badging "$output" | grep -E "^package: name='com.merradou.calllock'|^native-code: 'x86_64'"
rm -rf "$work"
