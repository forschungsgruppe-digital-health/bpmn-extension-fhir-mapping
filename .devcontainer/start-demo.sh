#!/bin/sh
# Start the demo modeler (Vite dev server) in the background, unless it is
# already answering. Run from the repo root by `postAttachCommand` in
# devcontainer.json, i.e. on every attach, so it must be idempotent.
#
# - Guard: probe the port over HTTP. Do not match process names: the lifecycle
#   command runs as `/bin/sh -c "<cmd>"`, so a `pgrep -f vite` guard matches
#   its own parent shell and always skips the start.
# - Bind loopback only. `forwardPorts` (Dev Containers and Codespaces) tunnels
#   to the container's loopback, so `--host` (0.0.0.0) is not needed and would
#   expose the dev server to everything that can reach the container network.
#   If network binding is ever required, set `server.host` and
#   `server.allowedHosts` explicitly in demo/vite.config.js and document why.
# - `--strictPort`: if the port is taken, fail (see the log) instead of
#   silently moving to 5174, which is not forwarded.
# - Detach: the attach command may run under a terminal that hangs up as soon
#   as this script exits. `trap '' HUP` is inherited by the forked child from
#   the start (`nohup` only takes effect once it has been exec'd, too late
#   when the hangup arrives right away), and `setsid` then moves the server
#   into its own session, because Node resets SIGHUP to its default action.
set -eu

HOST=127.0.0.1
PORT=5173 # keep in sync with forwardPorts / portsAttributes in devcontainer.json
LOG=/tmp/vite-demo.log

if curl -fsS -o /dev/null --max-time 2 "http://$HOST:$PORT/" 2>/dev/null; then
  echo "demo: already running at http://$HOST:$PORT/"
  exit 0
fi

trap '' HUP
set -- npm --prefix demo run dev -- --host "$HOST" --port "$PORT" --strictPort
if command -v setsid >/dev/null 2>&1; then
  set -- setsid "$@"
fi

echo "--- $(date -u '+%Y-%m-%dT%H:%M:%SZ') starting demo dev server" >>"$LOG"
"$@" </dev/null >>"$LOG" 2>&1 &

echo "demo: starting at http://$HOST:$PORT/ (log: $LOG)"
