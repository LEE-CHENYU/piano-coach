#!/bin/sh
# Keep the existing named local services available after login or a process exit.
set -eu
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
ensure_service() {
    name=$1
    command=$2
    if ! tmux has-session -t "=$name" 2>/dev/null; then
        tmux new-session -d -s "$name" -c "$PWD" "$command"
    fi
}
ensure_service piano-camera '.venv/bin/python coach.py >>/tmp/piano-camera-start.log 2>&1'
ensure_service piano-camo-feed '.venv/bin/python camo_feed.py >>/tmp/piano-camo-feed.log 2>&1'
ensure_service passacaglia-coach '.venv/bin/python passacaglia.py'
