#!/usr/bin/env bash
# One-time setup: creates an Android signing key and stores it as the four GitHub secrets the APK workflow reads.
# Needs: keytool (any JDK) and the GitHub CLI (`gh auth login`). Keep the keystore file somewhere safe: losing it means a reinstall.
set -euo pipefail
REPO="${1:-harvey656/Sharedharv}"
OUT="${2:-$HOME/dungeonstudio-release.jks}"
PASS="$(head -c 18 /dev/urandom | base64 | tr -d '/+=')"
[ -e "$OUT" ] && { echo "$OUT already exists; refusing to overwrite it."; exit 1; }
keytool -genkeypair -keystore "$OUT" -storetype PKCS12 -alias dungeonstudio -keyalg RSA -keysize 2048 -validity 36500 \
  -storepass "$PASS" -keypass "$PASS" -dname "CN=Dungeon Studio Pro"
base64 -w0 "$OUT" 2>/dev/null | gh secret set ANDROID_KEYSTORE_BASE64 -R "$REPO" || base64 "$OUT" | tr -d '\n' | gh secret set ANDROID_KEYSTORE_BASE64 -R "$REPO"
printf %s "$PASS" | gh secret set ANDROID_KEYSTORE_PASSWORD -R "$REPO"
printf %s "$PASS" | gh secret set ANDROID_KEY_PASSWORD -R "$REPO"
printf %s dungeonstudio | gh secret set ANDROID_KEY_ALIAS -R "$REPO"
echo "Done. Back up $OUT and this password: $PASS"
