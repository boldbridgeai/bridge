// The Mac app's main executable (Contents/MacOS/Bridge AI), in place of Electron's own: it opens
// Bridge AI and runs nothing else. macOS gives what you allowed Bridge AI to whatever runs as this
// file, and any program can start it, through launchd or `open`, with any arguments and environment.
// Electron's own then runs a script of theirs as Node.js (ELECTRON_RUN_AS_NODE), a program of theirs
// (--type=relauncher) or code from a cache of theirs (NODE_COMPILE_CACHE), before the first line of
// the app's, startgate.js included.
//
// Why this: Electron's fuse against running as Node is in its framework, which the app and its Helper
// share, and the Helper has to run as Node (the server, the terminals' host, the agents' `node`). With
// only this file changed, no second entry comes in macOS's lists and nothing is asked again.
//
// What it closes, and what it doesn't: macOS goes by a program's own identifier for Accessibility and
// Input Monitoring, and only this file has Bridge AI's. For Screen Recording, the microphone, the
// camera, Calendars, Reminders and your folders it counts anything inside the app's bundle as the app,
// whatever its identifier or place there (seen in tccd's log, macOS 27.2), so the Helper started as
// Node by another program still has those. A second executable inside the app would too: that part
// takes a Node.js outside the bundle, with the fuse off (SECURITY.md).
//
// Otherwise it's Electron's own main() (shell/app/electron_main_mac.cc). Before Electron reads anything:
//   - Electron's way into Node isn't linked (desktop/launcher.js checks that in every build).
//   - Asked to run something as Node, it says it doesn't, and stops. With nothing to run, the app
//     opens: the setting was another Electron app's, passed on by macOS's `open`.
//   - A --type argument stops it: Chromium's own processes run on the Helpers.
//   - Every NODE_ and ELECTRON_ setting is dropped but NODE_EXTRA_CA_CERTS (your network's
//     certificates) and the three startgate.js refuses by name. It starts itself once more without
//     them, so what reads the environment it was started with (bridgekeys) doesn't find them either.
// Built by desktop/launcher.js as the app is packaged, for its chip and against its own framework.
#include <crt_externs.h>
#include <errno.h>
#include <mach-o/dyld.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

extern int ElectronMain(int argc, char *argv[]);

static bool starts(const char *s, const char *with) { return strncmp(s, with, strlen(with)) == 0; }

// One of Node's or Electron's settings that isn't kept.
static bool dropped(const char *e) {
  static const char *const KEPT[] = {"NODE_EXTRA_CA_CERTS=", "NODE_USE_ENV_PROXY=", "ELECTRON_ENABLE_LOGGING=", "ELECTRON_LOG_FILE="};
  if (!starts(e, "NODE_") && !starts(e, "ELECTRON_")) return false;
  for (size_t i = 0; i < sizeof KEPT / sizeof *KEPT; i++) if (starts(e, KEPT[i])) return false;
  return true;
}
// What macOS adds itself, as in startgate.js.
static bool fromMacOS(const char *a) { return starts(a, "-psn_") || starts(a, "-NS") || starts(a, "-Apple"); }
// --type or -type, as Chromium reads a switch.
static bool isType(const char *a) {
  while (*a == ' ' || *a == '\t' || *a == '\n' || *a == '\r') a++;
  if (*a != '-') return false;
  while (*a == '-') a++;
  return starts(a, "type") && (a[4] == 0 || a[4] == '=');
}
// Electron's FixStdioStreams (shell/app/uv_stdio_fix.cc): one that's closed is opened on /dev/null, so
// no other file takes its number.
static void fixStdio(void) {
  struct stat st;
  if (fstat(STDIN_FILENO, &st) < 0 && errno == EBADF) (void)!freopen("/dev/null", "r", stdin);
  if (fstat(STDOUT_FILENO, &st) < 0 && errno == EBADF) (void)!freopen("/dev/null", "w", stdout);
  if (fstat(STDERR_FILENO, &st) < 0 && errno == EBADF) (void)!freopen("/dev/null", "w", stderr);
}

int main(int argc, char *argv[]) {
  fixStdio();
  bool given = false;
  for (int i = 1; i < argc; i++) {
    if (isType(argv[i])) {
      fprintf(stderr, "Bridge AI doesn't start with --type: only its own Helpers run that way.\n");
      return 1;
    }
    if (!fromMacOS(argv[i])) given = true;
  }
  char **env = *_NSGetEnviron();
  bool asNode = false;
  int kept = 0, all = 0;
  for (; env[all]; all++) {
    if (starts(env[all], "ELECTRON_RUN_AS_NODE=") && env[all][21]) asNode = true;
    if (!dropped(env[all])) env[kept++] = env[all];
  }
  env[kept] = NULL;
  if (asNode && given) {
    fprintf(stderr, "Bridge AI doesn't run as Node.js (ELECTRON_RUN_AS_NODE), so nothing was run.\n");
    return 1;
  }
  if (kept < all) {
    char path[4096];
    uint32_t size = sizeof path;
    if (_NSGetExecutablePath(path, &size) == 0) execve(path, argv, env);
    // (Couldn't: it goes on here, the settings dropped all the same.)
  }
  return ElectronMain(argc, argv);
}
