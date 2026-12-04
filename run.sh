#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

if [[ -x "$SCRIPT_DIR/.venv/bin/python" ]]; then
  PYTHON_BIN="$SCRIPT_DIR/.venv/bin/python"
else
  PYTHON_BIN="python3"
fi

usage() {
  cat <<'EOF'
Usage:
  ./run.sh --web                     Start the FastAPI web server
  ./run.sh --cli "question"          Capture screen and ask a question in the CLI
  ./run.sh --cli --gui [options]     Launch the Tkinter GUI
  ./run.sh --gui [options]           Shortcut to launch the Tkinter GUI
EOF
}

if [[ $# -eq 0 ]]; then
  usage
  exit 1
fi

case "$1" in
  --web)
    shift
    PORT="${PORT:-8000}"
    exec "$PYTHON_BIN" -m uvicorn server:app --host 127.0.0.1 --port "$PORT" "$@"
    ;;
  --cli)
    shift
    exec "$PYTHON_BIN" "$SCRIPT_DIR/cli/screen_ask.py" "$@"
    ;;
  --gui)
    shift
    exec "$PYTHON_BIN" "$SCRIPT_DIR/cli/screen_ask.py" --gui "$@"
    ;;
  -h|--help)
    usage
    exit 0
    ;;
  *)
    echo "Unknown option: $1" >&2
    usage >&2
    exit 1
    ;;
esac
