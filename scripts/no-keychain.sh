#!/bin/sh
# Fails when a Mac program can reach the login Keychain.
#
# Builds are signed ad hoc, so every update is a new program to macOS, and a
# Keychain item of the old one makes the system ask for the login password. No
# Mar app may ever show that window, so none may call the Keychain, not even
# from a library.
#
#   no-keychain.sh <program or .app>...   check these files
#   no-keychain.sh --tauri <binary name>  check the binary `tauri build` just
#                                         made (beforeBundleCommand)
#
# Certificate checks (SecTrust, SecCertificate, SecPolicy) are fine: they never
# ask for anything. Reads files only, runs nothing and never touches the Keychain.
set -eu
export LC_ALL=C

CALLS='^_(SecItem(Add|CopyMatching|Update|Delete|Import|Export)|SecKeychain[A-Za-z]*|SecAccess[A-Z][A-Za-z]*|SecPKCS12Import|SecIdentity[A-Za-z]*|SecCertificateAddToKeychain|SecTrustSettingsSet[A-Za-z]*)$'
# The same through dlsym or the command line tool. Rust keeps its texts
# without separators, so a name may stand in the middle of a line.
TEXTS='SecItem(Add|CopyMatching|Update|Delete)|SecKeychain(Find|Add|Open|Item|Copy|Unlock)|/usr/bin/security'

fail() {
  echo "no-keychain: $*" >&2
  exit 1
}

check_file() {
  # All architectures of a universal file, not only this Mac's.
  symbols=$(nm -arch all -um "$1" 2>/dev/null) || fail "cannot read the symbols of $1"
  # A library may import nothing; a program always does.
  if [ -z "$symbols" ]; then
    case $(file -b "$1") in *executable*) fail "no symbols in $1, nothing can be said about it" ;; esac
  fi
  names=$(printf '%s\n' "$symbols" | sed -n -E 's/.*external ([^ ]+).*/\1/p')
  calls=$(printf '%s\n' "$names" | grep -E "$CALLS" | sort -u || true)
  strings -a -arch all "$1" >"$scratch" 2>/dev/null || fail "cannot read the texts of $1"
  texts=$(grep -oE "$TEXTS" "$scratch" | sort -u || true)
  [ -z "$calls$texts" ] || fail "$1 can reach the Keychain:
$calls
$texts"
  checked=$((checked + 1))
}

scratch=$(mktemp)
list=$(mktemp)
trap 'rm -f "$scratch" "$list"' EXIT
checked=0
if [ "${1:-}" = --tauri ]; then
  name=${2:?binary name}
  profile=release
  [ "${TAURI_ENV_DEBUG:-false}" = true ] && profile=debug
  target=$(cargo metadata --no-deps --format-version 1 | sed -E 's/.*"target_directory":"([^"]*)".*/\1/')
  # With --target the binary is one folder deeper. Which of the two was asked
  # for is not told, so both have to be clean; delete a stale one.
  for binary in "$target/$profile/$name" "$target/${TAURI_ENV_TARGET_TRIPLE:-none}/$profile/$name"; do
    [ ! -f "$binary" ] || check_file "$binary"
  done
  [ "$checked" -gt 0 ] || fail "no $name in $target"
else
  [ $# -gt 0 ] || fail "nothing to check"
  for path in "$@"; do
    [ -e "$path" ] || fail "$path does not exist"
    # Only what can be loaded or run; the rest is data.
    find "$path" -type f \( -perm +111 -o -name '*.dylib' -o -name '*.so' -o -name '*.node' \) >"$list"
    while IFS= read -r file; do
      case $(file -b "$file") in *Mach-O*) check_file "$file" ;; esac
    done <"$list"
  done
  [ "$checked" -gt 0 ] || fail "no programs in: $*"
fi
echo "no-keychain: $checked checked, none can reach the Keychain"
