#!/usr/bin/env bash
# Compare the actual signed APKs. No Android device or signing key is required.
set -euo pipefail

if [[ $# != 3 ]]; then
  printf 'Usage: %s OLD_APK NEW_APK BUILD_TOOLS_DIR\n' "$0" >&2
  exit 2
fi
old=$1
candidate=$2
tools=$3
export LC_ALL=C

signer_digest() {
  local verified digest
  verified=$("$tools/apksigner" verify --verbose --print-certs "$1")
  digest=$(sed -nE 's/^Signer #[0-9]+ certificate SHA-256 digest: ([[:xdigit:]]{64})$/\1/p' <<< "$verified")
  [[ "$digest" =~ ^[[:xdigit:]]{64}$ ]] || {
    echo "Expected exactly one verified signer certificate" >&2
    return 1
  }
  printf '%s\n' "$digest"
}

old_badging=$("$tools/aapt" dump badging "$old")
new_badging=$("$tools/aapt" dump badging "$candidate")
old_package=$(sed -n '/^package: /p' <<< "$old_badging")
new_package=$(sed -n '/^package: /p' <<< "$new_badging")

[[ $old_package == "package: name='io.hdsinterlude.android' versionCode='42' versionName='0.1.0-preview.9.7.6'"* ]]
[[ $new_package == "package: name='io.hdsinterlude.android' versionCode='43' versionName='10.0.0'"* ]]
grep -Eq "^native-code: 'arm64-v8a'[[:blank:]]*$" <<< "$new_badging"
old_cert=$(signer_digest "$old")
new_cert=$(signer_digest "$candidate")
[[ $old_cert == "$new_cert" ]] || {
  echo "9.7.6 and 10.0.0 signer certificate digests differ" >&2
  exit 1
}

printf '%s\n' 'Published APK: io.hdsinterlude.android / 0.1.0-preview.9.7.6 / versionCode 42' \
  'Test APK: io.hdsinterlude.android / 10.0.0 / versionCode 43 / arm64-v8a' \
  "Both APK signatures verified; matching signer SHA-256: $new_cert" \
  'Package, signer, and increasing versionCode meet overwrite-upgrade requirements. Physical device test pending.'
