# Screen Assistant Agent

A lightweight multimodal screen assistant powered by **Gemini 2.5 Flash**, offering both a browser-based workspace (`FastAPI` + vanilla JS) and a Linux-compatible terminal CLI / `tkinter` desktop app styled in a Sandal, Warm Grey & Beige editorial palette.

## Architecture

```text
+-------------------------------------------------------------------------+
|                           User Entrypoints                              |
|                                                                         |
|   Browser UI (web/)                        Linux CLI / GUI (cli/)       |
|   - getDisplayMedia() / Paste / Upload     - mss (X11)                  |
|   - Web Speech API mic input               - grim / gnome-screenshot /  |
|   - 3-way Light | Dark | System theme        scrot fallback             |
|   - Slide-over X-API-Key drawer            - rich terminal / tkinter    |
+--------------------+------------------------------------+---------------+
                     |                                    |
        POST /api/analyze (JSON)              google-genai SDK
        { image, prompt, mime_type }          (GEMINI_API_KEY from .env)
                     |                                    |
                     v                                    |
        +-------------------------+                       |
        |   server.py (FastAPI)   |                       |
        |  - Serves web/ static   |                       |
        |  - Reads X-API-Key or   |                       |
        |    GEMINI_API_KEY (.env)|                       |
        +------------+------------+                       |
                     |                                    |
                     +------------------+-----------------+
                                        |
                                        v
                          +---------------------------+
                          |  Google Gemini API        |
                          |  Model: gemini-3.5-flash-lite  |
                          +---------------------------+
```

## Project Structure

```text
.
├── cli/
│   └── screen_ask.py      # Linux CLI & --gui (tkinter) assistant
├── web/
│   ├── index.html         # Editorial workspace & API key drawer
│   ├── styles.css         # Light/Dark Sandal-Beige CSS variables
│   └── app.js             # Screen capture, Speech API, Markdown renderer
├── server.py              # FastAPI server + POST /api/analyze
├── run.sh                 # Launcher script (--web / --cli / --gui)
├── requirements.txt       # Python dependencies
├── .env.example           # GEMINI_API_KEY template
├── .gitignore
├── README.md
└── PROMPTS.md             # Design decisions & prompt engineering notes
```

## Linux & ChromeOS (Crostini) Setup Guide

### 1. System Packages

Install Python 3, `venv`, `tkinter` (for `--gui`), and optional screenshot fallbacks if running under Wayland or minimal X11:

```bash
sudo apt update
sudo apt install -y python3 python3-venv python3-tk
# Optional fallback capture tools:
#   Wayland (wlroots): sudo apt install -y grim
#   X11 / GNOME:       sudo apt install -y scrot gnome-screenshot
```

> **ChromeOS (Crostini) Note:**
> - In the **Web UI** (`--web`), `navigator.mediaDevices.getDisplayMedia()` runs directly in ChromeOS Chrome and can capture Chrome tabs, ChromeOS windows, or the full ChromeOS desktop—even when Crostini's Linux container cannot see host ChromeOS windows.
> - In the **Linux CLI/GUI** (`--cli`), `mss` captures windows inside the Linux/Sommelier display. Use the Web UI when you want to inspect native ChromeOS tabs or Android/host windows.

### 2. Python Virtual Environment & Dependencies

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

### 3. Configure API Key

```bash
cp .env.example .env
# Edit .env and replace your_api_key_here with your actual Gemini API key:
# GEMINI_API_KEY=AIza...
```

For the Web UI, you can also keep `.env` empty and enter your key in the **API Key** slide-over drawer (stored in browser `localStorage` and sent via the `X-API-Key` header).

## Usage Examples

### Web Workspace (`--web`)

Start the FastAPI server on `http://127.0.0.1:8000`:

```bash
./run.sh --web
```

To use a custom port:

```bash
PORT=8080 ./run.sh --web
```

Inside the web UI:
1. Click **Capture Screen** (or **Upload**, or press `Ctrl+V` to paste a screenshot).
2. Pick a quick-action chip, type a question, or click **Speak** to dictate via the Web Speech API.
3. Click **Analyze Screen** (or press `Enter`) to view rendered Markdown and copyable code blocks.
4. Switch themes anytime with **Light | Dark | System** in the top bar.

### CLI & Desktop GUI (`--cli`)

Ask a question about your current Linux screen directly in the terminal:

```bash
./run.sh --cli "What error is shown in this terminal?"
```

Specify theme, monitor index, or save the captured PNG:

```bash
./run.sh --cli --theme dark --monitor 1 --save debug_shot.png "Explain how to fix this build error"
```

Launch the themed `tkinter` desktop GUI:

```bash
./run.sh --cli --gui
# or
./run.sh --gui --theme system
```
