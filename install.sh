#!/bin/sh
# Install Bridge AI on macOS or Linux with one command:
#
#   curl -fsSL https://raw.githubusercontent.com/boldbridgeai/bridge/main/install.sh | sh
#
# macOS: downloads the app for your Mac (Apple Silicon or Intel), puts it in Applications, opens it.
# Linux: installs the .deb on Debian and Ubuntu (asks for your password), otherwise (or without sudo)
#        unpacks the AppImage into ~/.local with a menu entry. (Windows: see install.ps1.)
# Run it again to update. Options, as environment variables:
#   BRIDGE_VERSION=v1.24.0   a specific release instead of the latest
#   BRIDGE_APP_DIR=~/Apps    macOS: where to put the app (default /Applications, or ~/Applications)
#   BRIDGE_ZIP=./file.zip    macOS: install from a zip you already have
#   BRIDGE_FILE=./file       Linux: install from a .deb or .AppImage you already have
set -eu

REPO="boldbridgeai/bridge"
APP="Bridge AI.app"

say() { printf '%s\n' "$*"; }
fail() { printf 'Bridge AI install: %s\n' "$*" >&2; exit 1; }

# BRIDGE_RELEASES: where releases are (tests point it at a server of their own).
RELEASES="${BRIDGE_RELEASES:-https://github.com/$REPO/releases}"
url_for() {
  if [ -n "${BRIDGE_VERSION:-}" ]; then echo "$RELEASES/download/$BRIDGE_VERSION/$1"
  else echo "$RELEASES/latest/download/$1"
  fi
}
# Downloads only follow redirects to https, and are tried again when GitHub is briefly out (a 503).
get() { curl --proto-redir '=https' --retry 3 --retry-delay 2 -fL "$@"; }

DATA_DIR="${BRIDGE_HOME:-$HOME/.bridge-ai}"

# Escape POSIX ERE metacharacters using pure POSIX sh (no awk/sed required on minimal systems) so
# paths with spaces or punctuation match literally in pgrep/pkill -f.
re_escape() {
  _s="$1"; _out=""
  while [ -n "$_s" ]; do
    _rest="${_s#?}"
    _c="${_s%"$_rest"}"
    case "$_c" in
      '.'|'['|']'|'\'|'*'|'^'|'$'|'+'|'?'|'('|')'|'{'|'}'|'|') _out="${_out}\\${_c}" ;;
      *) _out="${_out}${_c}" ;;
    esac
    _s="$_rest"
  done
  printf '%s\n' "$_out"
}

# Clear settings the built app refuses (desktop/startgate.js): this installer's own and any
# internal BRIDGE_ / ELECTRON_ settings inherited from the server that started it. Pass "linux" on
# Linux to also clear proxy vars that Chromium reads from the environment there.
clean_launch_env() {
  unset ELECTRON_RUN_AS_NODE ELECTRON_ENABLE_LOGGING ELECTRON_LOG_FILE NODE_USE_ENV_PROXY \
    BRIDGE_VERSION BRIDGE_APP_DIR BRIDGE_NO_OPEN BRIDGE_ZIP BRIDGE_FILE BRIDGE_EXE BRIDGE_MACOS BRIDGE_RELEASES \
    BRIDGE_ROOT_LIST BRIDGE_ROOT_LIST_SHA256 BRIDGE_CODE_REQ BRIDGE_ROOT_FD BRIDGE_WINDOW_FD BRIDGE_SCREEN_FD
  if [ "${1:-}" = "linux" ]; then
    unset http_proxy https_proxy all_proxy no_proxy HTTP_PROXY HTTPS_PROXY ALL_PROXY NO_PROXY
  fi
  if command -v awk >/dev/null 2>&1; then
    for _v in $(awk -v lx="${1:-}" 'BEGIN {
      for (k in ENVIRON) {
        if (k ~ /^BRIDGE_[A-Za-z0-9_]*$/ && k != "BRIDGE_HOME" && k != "BRIDGE_PORT" && k != "BRIDGE_TELEMETRY") print k
        else if (lx == "linux" && tolower(k) ~ /^(http|https|all|no)_proxy$/) print k
      }
    }'); do
      unset "$_v" 2>/dev/null || true
    done
  fi
}

# Record an update/relaunch failure in the data folder so Bridge AI reports it clearly on next start.
write_marker() {
  _dir="$DATA_DIR/cache/update"
  mkdir -p "$_dir" 2>/dev/null || return 0
  _at="$(date +%s 2>/dev/null || echo 0)"
  if command -v awk >/dev/null 2>&1; then
    awk 'BEGIN {
      v = ARGV[1]; r = ARGV[2]; at = ARGV[3] + 0
      gsub(/\\/, "\\\\", v); gsub(/"/, "\\\"", v); gsub(/[\r\n\t]/, " ", v)
      gsub(/\\/, "\\\\", r); gsub(/"/, "\\\"", r); gsub(/[\r\n\t]/, " ", r)
      printf "{\"version\":\"%s\",\"at\":%s,\"line\":\"%s\"}\n", v, (at > 0 ? sprintf("%d000", at) : "0"), r
    }' "$2" "$3" "$_at" > "$_dir/$1.tmp" 2>/dev/null && mv "$_dir/$1.tmp" "$_dir/$1" 2>/dev/null || rm -f "$_dir/$1.tmp" 2>/dev/null || true
  else
    _v="$(printf '%s' "$2" | tr -d '\"\\\r\n')"
    _r="$(printf '%s' "$3" | tr -d '\"\\\r\n')"
    printf '{"version":"%s","at":%s000,"line":"%s"}\n' "$_v" "${_at:-0}" "$_r" > "$_dir/$1.tmp" 2>/dev/null && mv "$_dir/$1.tmp" "$_dir/$1" 2>/dev/null || rm -f "$_dir/$1.tmp" 2>/dev/null || true
  fi
}

desktop_log_lines() {
  if [ ! -f "$DATA_DIR/logs/desktop.log" ]; then echo 0; return 0; fi
  if command -v awk >/dev/null 2>&1; then
    awk 'END { print NR + 0 }' "$DATA_DIR/logs/desktop.log" 2>/dev/null || echo 0
  else
    _n=0; while IFS= read -r _; do _n=$((_n + 1)); done < "$DATA_DIR/logs/desktop.log" 2>/dev/null; echo "$_n"
  fi
}

desktop_log_after() {
  [ -f "$DATA_DIR/logs/desktop.log" ] || return 0
  if command -v awk >/dev/null 2>&1; then
    awk -v n="$1" 'NR > n && NF { last = $0 } END { sub(/^[0-9T:.Z-]+[ \t]+/, "", last); print last }' "$DATA_DIR/logs/desktop.log" 2>/dev/null || true
  else
    _n=0; _last=""
    while IFS= read -r _l; do
      _n=$((_n + 1))
      if [ "$_n" -gt "$1" ] && [ -n "$_l" ]; then _last="$_l"; fi
    done < "$DATA_DIR/logs/desktop.log" 2>/dev/null
    printf '%s\n' "${_last#* }"
  fi
}

# macOS: non-blocking alert when an in-app update (no terminal) fails after closing the app.
alert_mac() {
  [ -t 1 ] && return 0
  (osascript -e 'on run argv' -e 'display alert (item 1 of argv) message (item 2 of argv) giving up after 60' -e 'end run' "$1" "$2" || true) </dev/null >/dev/null 2>&1 &
}

# Stop the bundled server named in server.pid if it matches $1 (graceful TERM, then KILL).
stop_server_pid() {
  _pidfile="$DATA_DIR/cache/server.pid"
  [ -f "$_pidfile" ] || return 0
  _pid="$(cat "$_pidfile" 2>/dev/null || true)"
  [ -n "$_pid" ] || return 0
  case "$(ps -o command= -p "$_pid" 2>/dev/null || true)" in
    *"$1"*)
      kill "$_pid" 2>/dev/null || true
      i=0
      while kill -0 "$_pid" 2>/dev/null && [ "$i" -lt 30 ]; do sleep 0.5; i=$((i + 1)); done
      if kill -0 "$_pid" 2>/dev/null; then
        kill -KILL "$_pid" 2>/dev/null || true
        i=0
        while kill -0 "$_pid" 2>/dev/null && [ "$i" -lt 10 ]; do sleep 0.5; i=$((i + 1)); done
      fi
      ;;
  esac
}

# macOS: closes what's running from $1 (pkill -f; -a, our own parents too: when the app updates
# itself, it started this installer) and waits until it has gone, up to 15 seconds, escalating to
# SIGKILL if anything is still holding on so the new copy never collides with a dying one.
close_mac() {
  pkill -TERM -a -f "$1" 2>/dev/null || return 0
  i=0
  while pgrep -a -f "$1" >/dev/null 2>&1 && [ "$i" -lt 30 ]; do sleep 0.5; i=$((i + 1)); done
  if pgrep -a -f "$1" >/dev/null 2>&1; then
    pkill -KILL -a -f "$1" 2>/dev/null || true
    i=0
    while pgrep -a -f "$1" >/dev/null 2>&1 && [ "$i" -lt 10 ]; do sleep 0.5; i=$((i + 1)); done
  fi
}

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# A download must match the checksum its release lists (SHA256SUMS.txt, written when it was built),
# so a damaged or swapped file isn't installed.
check_sum() {
  [ -f "$TMP/SHA256SUMS.txt" ] || get -sS "$(url_for SHA256SUMS.txt)" -o "$TMP/SHA256SUMS.txt" 2>/dev/null || fail "couldn't download the release's checksums (SHA256SUMS.txt); run the installer again"
  WANT="$(awk -v n="$2" '$2 == n { print $1 }' "$TMP/SHA256SUMS.txt")"
  [ -n "$WANT" ] || fail "the release's checksums don't list $2"
  if command -v sha256sum >/dev/null 2>&1; then GOT="$(sha256sum "$1" | awk '{ print $1 }')"; else GOT="$(shasum -a 256 "$1" | awk '{ print $1 }')"; fi
  [ "$GOT" = "$WANT" ] || fail "the download of $2 doesn't match its checksum; run the installer again"
}

# ---------- Linux ----------
install_linux() {
  [ "$(uname -m)" = x86_64 ] || fail "Bridge AI is built for 64-bit Intel/AMD Linux so far; on $(uname -m), run it from source: https://github.com/$REPO#from-source"
  SUDO=""; [ "$(id -u)" = 0 ] || SUDO=sudo
  LINUX_PAT=""
  # The .deb needs root: without sudo (a container, a locked-down machine), the app goes in your own
  # folder instead, as on other distributions.
  if command -v apt-get >/dev/null 2>&1 && command -v dpkg >/dev/null 2>&1 && { [ -z "$SUDO" ] || command -v sudo >/dev/null 2>&1; }; then
    FILE="$TMP/Bridge-AI-linux-amd64.deb"
    if [ -n "${BRIDGE_FILE:-}" ]; then cp "$BRIDGE_FILE" "$FILE"
    else say "Downloading Bridge AI..."; get --progress-bar "$(url_for Bridge-AI-linux-amd64.deb)" -o "$FILE" || fail "couldn't download the .deb"; check_sum "$FILE" Bridge-AI-linux-amd64.deb
    fi
    # (Closed, and gone before the new one opens: one still closing would take the new one's place and
    # leave nothing open, as ubuntu-24.04 found. Up to 15 seconds, then SIGKILL if still holding on.)
    if pkill -TERM -x bridge-ai 2>/dev/null; then
      i=0; while pgrep -x bridge-ai >/dev/null 2>&1 && [ "$i" -lt 30 ]; do sleep 0.5; i=$((i + 1)); done
      if pgrep -x bridge-ai >/dev/null 2>&1; then
        pkill -KILL -x bridge-ai 2>/dev/null || true
        i=0; while pgrep -x bridge-ai >/dev/null 2>&1 && [ "$i" -lt 10 ]; do sleep 0.5; i=$((i + 1)); done
      fi
    fi
    stop_server_pid "bridge-ai"
    if [ -n "$SUDO" ]; then say "Installing (this asks for your password)..."; else say "Installing..."; fi
    # Not from this script's input: run as `curl ... | sh`, that's the rest of the script, which a
    # package's setup questions would read as answers. (sudo asks for the password on the terminal.)
    if ! $SUDO env DEBIAN_FRONTEND=noninteractive apt-get install -y "$FILE" </dev/null; then
      write_marker "install-failed.json" "${BRIDGE_VERSION#v}" "apt couldn't install the package"
      fail "apt couldn't install the package"
    fi
    BIN=bridge-ai
  else
    DIR="$HOME/.local/share/bridge-ai"; BIN="$HOME/.local/bin/bridge-ai"; NEW="$DIR/new"
    rm -rf "$NEW"
    mkdir -p "$NEW" "$HOME/.local/bin" "$HOME/.local/share/applications" "$HOME/.local/share/icons/hicolor/512x512/apps"
    if [ -n "${BRIDGE_FILE:-}" ]; then cp "$BRIDGE_FILE" "$NEW/Bridge-AI.AppImage"
    else say "Downloading Bridge AI..."; get --progress-bar "$(url_for Bridge-AI-linux-x86_64.AppImage)" -o "$NEW/Bridge-AI.AppImage" || fail "couldn't download the AppImage"; check_sum "$NEW/Bridge-AI.AppImage" Bridge-AI-linux-x86_64.AppImage
    fi
    # Unpacked, it runs without FUSE 2, which an AppImage needs and newer distributions leave out, and
    # starts sooner. Unpacked here rather than in the temp folder, which can forbid running programs.
    chmod +x "$NEW/Bridge-AI.AppImage"
    (cd "$NEW" && ./Bridge-AI.AppImage --appimage-extract >/dev/null) && [ -x "$NEW/squashfs-root/bridge-ai" ] || fail "the download looks damaged; run the installer again"
    # Updating: close the running app (up to 3.5.0, the AppImage itself), and put the new one in its place.
    LINUX_PAT="$(re_escape "$DIR")/(app/|Bridge-AI\.AppImage)"
    if pkill -TERM -f "$LINUX_PAT" 2>/dev/null; then
      i=0; while pgrep -f "$LINUX_PAT" >/dev/null 2>&1 && [ "$i" -lt 30 ]; do sleep 0.5; i=$((i + 1)); done
      if pgrep -f "$LINUX_PAT" >/dev/null 2>&1; then
        pkill -KILL -f "$LINUX_PAT" 2>/dev/null || true
        i=0; while pgrep -f "$LINUX_PAT" >/dev/null 2>&1 && [ "$i" -lt 10 ]; do sleep 0.5; i=$((i + 1)); done
      fi
    fi
    stop_server_pid "$DIR"
    PREV=""
    if [ -d "$DIR/app" ]; then
      PREV="$DIR/app.prev.$$"
      rm -rf "$PREV" 2>/dev/null || true
      mv "$DIR/app" "$PREV" 2>/dev/null || { PREV=""; rm -rf "$DIR/app"; }
    fi
    rm -rf "$DIR/Bridge-AI.AppImage"
    if ! mv "$NEW/squashfs-root" "$DIR/app"; then
      if [ -n "$PREV" ] && [ -d "$PREV" ]; then mv "$PREV" "$DIR/app" 2>/dev/null || true; fi
      write_marker "install-failed.json" "${BRIDGE_VERSION#v}" "couldn't move the new Bridge AI into $DIR/app"
      fail "couldn't move the new Bridge AI into $DIR/app"
    fi
    rm -rf "$NEW"
    if [ -n "$PREV" ]; then rm -rf "$PREV" 2>/dev/null || true; fi
    ln -sf "$DIR/app/bridge-ai" "$BIN"
    ICON="$HOME/.local/share/icons/hicolor/512x512/apps/bridge-ai.png"
    cp "$DIR/app/bridge-ai.png" "$ICON" 2>/dev/null || curl -fsSL "https://raw.githubusercontent.com/$REPO/main/public/icon-512.png" -o "$ICON" 2>/dev/null || true
    # The menu entry is named as the one inside the app: its ID (desktopName), which the desktop matches
    # the app's windows to, and which GNOME lets have a keyboard shortcut only when a menu entry has
    # that name. That's dev.bridge-ai.app.desktop, or bridge-ai.desktop for an older version
    # (BRIDGE_VERSION). The other name goes, so an update doesn't leave two entries.
    ENTRY=bridge-ai.desktop
    for f in "$DIR/app"/*.desktop; do if [ -f "$f" ]; then ENTRY="${f##*/}"; break; fi; done
    rm -f "$HOME/.local/share/applications/bridge-ai.desktop" "$HOME/.local/share/applications/dev.bridge-ai.app.desktop"
    # Quoted: a home folder can have a space in its name.
    printf '[Desktop Entry]\nName=Bridge AI\nComment=Run and talk to all your AI coding agents\nExec="%s" %%U\nIcon=bridge-ai\nType=Application\nCategories=Development;\nTerminal=false\nStartupWMClass=%s\n' "$DIR/app/bridge-ai" "${ENTRY%.desktop}" > "$HOME/.local/share/applications/$ENTRY"
    say "Installed to $DIR, with a menu entry and the command $BIN."
  fi
  say "Bridge AI is installed."
  if [ -z "${BRIDGE_NO_OPEN:-}" ] && { [ -n "${DISPLAY:-}" ] || [ -n "${WAYLAND_DISPLAY:-}" ]; }; then
    LOG_BEFORE="$(desktop_log_lines)"
    ( clean_launch_env linux; nohup "$BIN" </dev/null >/dev/null 2>&1 & echo $! > "$TMP/app.pid" )
    APP_PID="$(cat "$TMP/app.pid" 2>/dev/null || true)"
    sleep 2
    if { [ -n "$APP_PID" ] && kill -0 "$APP_PID" 2>/dev/null; } || pgrep -x bridge-ai >/dev/null 2>&1 || { [ -n "$LINUX_PAT" ] && pgrep -f "$LINUX_PAT" >/dev/null 2>&1; }; then
      rm -f "$DATA_DIR/cache/update/relaunch-failed.json" "$DATA_DIR/cache/update/install-failed.json" 2>/dev/null || true
      say "Opening it now. Next time, find it in your applications menu."
    else
      WHY="$(desktop_log_after "$LOG_BEFORE")"
      [ -n "$WHY" ] || WHY="Bridge AI closed right after starting"
      write_marker "relaunch-failed.json" "${BRIDGE_VERSION#v}" "$WHY"
      fail "Bridge AI is installed, but couldn't reopen ($WHY)"
    fi
  fi
}

case "$(uname -s)" in
  Darwin) ;;
  Linux) install_linux; exit 0 ;;
  *) fail "this installer is for macOS and Linux. On Windows, in PowerShell: irm https://raw.githubusercontent.com/$REPO/main/install.ps1 | iex" ;;
esac

# ---------- macOS ----------

# The app needs macOS 14 (Sonoma) or later. 3.7.1 is the last version that opens on macOS 13
# (Ventura): there, it's what's installed, and an update from it to a newer version stops before
# anything changes, saying why. BRIDGE_VERSION, for an older release, skips the rest.
LAST13=v3.7.1
MACOS="$(sw_vers -productVersion 2>/dev/null || echo 0)"
MAJOR="${BRIDGE_MACOS:-${MACOS%%.*}}"
# Whether version $1 (v3.8.0 or 3.8.0) is later than $2.
later() { awk -v a="${1#v}" -v b="${2#v}" 'BEGIN { split(a, x, "."); split(b, y, "."); for (i = 1; i <= 3; i++) if (x[i] + 0 != y[i] + 0) exit !(x[i] + 0 > y[i] + 0); exit 1 }'; }
if [ "$MAJOR" = 13 ] && { [ -z "${BRIDGE_VERSION:-}" ] || later "$BRIDGE_VERSION" "$LAST13"; }; then
  if [ -n "${BRIDGE_VERSION:-}" ]; then WANTED="Bridge AI ${BRIDGE_VERSION#v}"; else WANTED="The newest Bridge AI"; fi
  NEEDS="$WANTED needs macOS 14 (Sonoma) or later, and this Mac has macOS $MACOS."
  say "$NEEDS"
  BRIDGE_VERSION="$LAST13"
fi
if [ -z "${BRIDGE_VERSION:-}" ] && ! [ "$MAJOR" -ge 14 ] 2>/dev/null; then
  fail "Bridge AI needs macOS 14 (Sonoma) or later, and this Mac has macOS $MACOS. Update macOS in System Settings › General › Software Update, then run this again."
fi

case "$(uname -m)" in
  arm64) ARCH=arm64; KIND="Apple Silicon" ;;
  x86_64) ARCH=x64; KIND="Intel" ;;
  *) fail "unsupported Mac: $(uname -m)" ;;
esac
# An Intel shell on an Apple Silicon Mac (Rosetta) still gets the faster native app.
if [ "$ARCH" = x64 ] && [ "$(sysctl -in hw.optional.arm64 2>/dev/null)" = 1 ]; then ARCH=arm64; KIND="Apple Silicon"; fi

# Up to 3.5.0, an app opened straight from the .dmg asked for its update in the read-only copy macOS
# ran it from (App Translocation); that goes where a new install would instead.
case "${BRIDGE_APP_DIR:-}" in */AppTranslocation/*) BRIDGE_APP_DIR="" ;; esac
if [ -n "${BRIDGE_APP_DIR:-}" ]; then DEST="$BRIDGE_APP_DIR"
elif [ -w /Applications ]; then DEST=/Applications
else DEST="$HOME/Applications"
fi
while [ "$DEST" != "/" ] && [ "${DEST%/}" != "$DEST" ]; do DEST="${DEST%/}"; done

# On macOS 13, 3.7.1 in place of a version the Mac can't open. When it's already there (its Update
# ran this, or the installer was run again), nothing changes: said here, and in a window of macOS's
# own when there's no terminal to say it in (the app's Update).
if [ -n "${NEEDS:-}" ]; then
  HAVE="$(defaults read "$DEST/$APP/Contents/Info.plist" CFBundleShortVersionString 2>/dev/null || echo '')"
  if [ -n "$HAVE" ] && ! later "$LAST13" "$HAVE"; then
    STAYS="Bridge AI $HAVE, the last version for macOS 13, stays as it is and keeps working. Newer versions come with macOS 14 or later (System Settings › General › Software Update)."
    say "$STAYS"
    [ -t 1 ] || osascript -e 'on run argv' -e 'display alert (item 1 of argv) message (item 2 of argv)' -e 'end run' "$NEEDS" "$STAYS" >/dev/null 2>&1 || true
    exit 0
  fi
  say "Installing Bridge AI ${LAST13#v}, the last version for macOS 13."
fi
mkdir -p "$DEST" 2>/dev/null || fail "couldn't create $DEST (check folder permissions)"
[ -w "$DEST" ] || fail "can't write to $DEST (check folder permissions, or set BRIDGE_APP_DIR)"

if [ -n "${BRIDGE_ZIP:-}" ]; then
  cp "$BRIDGE_ZIP" "$TMP/bridge.zip"
else
  URL="$(url_for "Bridge-AI-mac-$ARCH.zip")"
  say "Downloading Bridge AI for $KIND Macs..."
  get --progress-bar "$URL" -o "$TMP/bridge.zip" || fail "couldn't download $URL"
  check_sum "$TMP/bridge.zip" "Bridge-AI-mac-$ARCH.zip"
fi

say "Installing to $DEST..."
ditto -x -k "$TMP/bridge.zip" "$TMP/app" || fail "the download looks damaged; run the installer again"
[ -d "$TMP/app/$APP" ] || fail "the download doesn't contain $APP"

# A copy opened straight from the .dmg runs from a temporary place of macOS's (App Translocation),
# and the update from it goes in $DEST: close it, or the new version finds it still open and quits.
close_mac "/AppTranslocation/.*/$(re_escape "$APP")/Contents/"

REAL_DEST="$(cd "$DEST" 2>/dev/null && pwd -P || echo "$DEST")"

# Updating: close the running app and stop its server, so the new version starts fresh. Your
# agents keep running in its terminal host, which shows as "Bridge AI terminal host" rather than
# the app's path, so this leaves it be; the new version picks them up (or, if its host is too
# different, resumes their sessions).
PREV=""
if [ -d "$DEST/$APP" ]; then
  # -a: include our own parents (and the signal must come first on macOS). When the app updates itself, it started this installer, and
  # without -a macOS pkill skips it and its server, leaving the old version running. Contents/, not
  # Contents/MacOS/: from 3.0.1 the server runs on the Helper, in Contents/Frameworks.
  close_mac "$(re_escape "$DEST/$APP/Contents/")"
  if [ "$REAL_DEST" != "$DEST" ]; then
    close_mac "$(re_escape "$REAL_DEST/$APP/Contents/")"
  fi
  # Except a terminal host on the app's own executable (3.0.0 and before): it checked in with macOS
  # as Bridge AI itself, so macOS would take the new version for open already and refuse to open it.
  # Stop that one; the new version resumes its agents. A host on the Helper stays.
  for HPID in $(pgrep -f "Bridge AI terminal host" 2>/dev/null || true); do
    if lsof -a -p "$HPID" -d txt -Fn 2>/dev/null | grep -qxF "n$DEST/$APP/Contents/MacOS/${APP%.app}"; then kill "$HPID" 2>/dev/null || true; sleep 1; fi
  done
  stop_server_pid "$APP"
  PREV="$DEST/.Bridge-AI-prev-$$.app"
  rm -rf "$PREV" 2>/dev/null || true
  if ! mv "$DEST/$APP" "$PREV" 2>/dev/null; then
    PREV=""
    if ! rm -rf "$DEST/$APP"; then
      write_marker "install-failed.json" "${BRIDGE_VERSION#v}" "couldn't replace $DEST/$APP"
      alert_mac "Bridge AI couldn't update" "Couldn't replace $DEST/$APP. Check folder permissions and try again."
      fail "couldn't replace $DEST/$APP"
    fi
  fi
fi

if ! mv "$TMP/app/$APP" "$DEST/$APP"; then
  if [ -n "$PREV" ] && [ -d "$PREV" ]; then mv "$PREV" "$DEST/$APP" 2>/dev/null || true; fi
  write_marker "install-failed.json" "${BRIDGE_VERSION#v}" "couldn't move the new Bridge AI into $DEST"
  alert_mac "Bridge AI couldn't update" "Couldn't move the new version into $DEST. Your previous Bridge AI was kept; open it from $DEST."
  fail "couldn't move $APP into $DEST"
fi
if [ -n "$PREV" ]; then rm -rf "$PREV" 2>/dev/null || true; fi
# Downloaded with curl, so macOS hasn't flagged it; clear the flag anyway in case a zip was copied
# in from a browser download.
xattr -dr com.apple.quarantine "$DEST/$APP" 2>/dev/null || true

VERSION="$(defaults read "$DEST/$APP/Contents/Info.plist" CFBundleShortVersionString 2>/dev/null || echo '')"
say "Bridge AI ${VERSION:+$VERSION }is installed in $DEST."
if [ -z "${BRIDGE_NO_OPEN:-}" ]; then
  # Without this installer's own settings or any internal BRIDGE_ / ELECTRON_ settings inherited
  # from the server: macOS's open forwards its environment, and desktop/startgate.js refuses them.
  LOG_BEFORE="$(desktop_log_lines)"
  MAC_PAT="$(re_escape "$DEST/$APP/Contents/MacOS/")"
  REAL_PAT="$(re_escape "$REAL_DEST/$APP/Contents/MacOS/")"
  mac_running() {
    pgrep -f "$MAC_PAT" >/dev/null 2>&1 || { [ "$REAL_PAT" != "$MAC_PAT" ] && pgrep -f "$REAL_PAT" >/dev/null 2>&1; }
  }
  OPEN_ERR="$TMP/open.err"
  OPENED=0
  for _try in 1 2 3; do
    if [ "$_try" -gt 1 ]; then
      # Refresh LaunchServices registration if open failed or exited right after swapping the bundle.
      LSREG="/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister"
      [ -x "$LSREG" ] && "$LSREG" -f "$DEST/$APP" >/dev/null 2>&1 || true
      sleep 1
    fi
    if ( clean_launch_env; open "$DEST/$APP" ) 2>"$OPEN_ERR"; then
      if ! command -v pgrep >/dev/null 2>&1; then OPENED=1; break; fi
      _seen=0
      _w=0
      while [ "$_w" -lt 16 ]; do
        if mac_running; then _seen=1; break; fi
        sleep 0.5
        _w=$((_w + 1))
      done
      if [ "$_seen" = 1 ]; then
        sleep 2
        if mac_running; then OPENED=1; break; fi
      fi
    fi
  done
  if [ "$OPENED" = 1 ]; then
    rm -f "$DATA_DIR/cache/update/relaunch-failed.json" "$DATA_DIR/cache/update/install-failed.json" 2>/dev/null || true
    say "Opening it now. Next time, find it in Spotlight or Applications, or press Option+Command+A."
  else
    WHY="$(desktop_log_after "$LOG_BEFORE")"
    if [ -z "$WHY" ] && [ -s "$OPEN_ERR" ]; then
      if command -v awk >/dev/null 2>&1; then
        WHY="$(awk 'NF { last = $0 } END { print last }' "$OPEN_ERR" 2>/dev/null || true)"
      else
        while IFS= read -r _l; do [ -n "$_l" ] && WHY="$_l"; done < "$OPEN_ERR" 2>/dev/null || true
      fi
    fi
    [ -n "$WHY" ] || WHY="Bridge AI closed right after starting"
    write_marker "relaunch-failed.json" "${VERSION:-${BRIDGE_VERSION#v}}" "$WHY"
    alert_mac "Bridge AI updated, but couldn't reopen" "Bridge AI ${VERSION:+$VERSION }is installed in $DEST, but didn't reopen by itself ($WHY). Open it from $DEST."
    fail "Bridge AI ${VERSION:+$VERSION }is installed in $DEST, but couldn't reopen ($WHY)"
  fi
fi
