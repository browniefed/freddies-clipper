#!/bin/sh
# Store your Fred Meyer password in the macOS Keychain (used only for automatic re-login).
set -e
cd "$(dirname "$0")/.."
EMAIL=$(grep -E '^FM_EMAIL=' .env 2>/dev/null | cut -d= -f2-)
[ -z "$EMAIL" ] && { echo "Set FM_EMAIL in clipper/.env first."; exit 1; }
# -w with no value makes `security` prompt for the password (it never touches shell history).
security add-generic-password -U -s fredmeyer-clipper -a "$EMAIL" -w
echo "Saved to Keychain for $EMAIL."
