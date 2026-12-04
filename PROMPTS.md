# Design Decisions & Prompt Notes

This document records the architectural, visual, and platform decisions behind **Screen Assistant Agent**.

## 1. Visual System: Sandal, Warm Grey & Beige Editorial Palette

Instead of high-contrast clinical white/black or generic blue-on-slate AI themes, the UI uses a warm, low-glare editorial palette shared consistently between the web frontend (`web/styles.css`) and the Tkinter/Rich CLI (`cli/screen_ask.py`):

| Role | Light (`[data-theme="light"]`) | Dark (`[data-theme="dark"]`) |
| --- | --- | --- |
| Canvas | `#F5EFE6` | `#1C1B19` |
| Surface | `#FAF7F2` | `#252320` |
| Elevated | `#EBE3D5` | `#302D29` |
| Primary Accent | `#C2A378` | `#D4B895` |
| Accent Hover | `#AD8E63` | `#E2C9A8` |
| Primary Text | `#2C2A29` | `#EFECE6` |
| Secondary Text | `#6B665F` | `#A39E93` |
| Subtle Border | `#DDD4C7` | `#3A3631` |
| Code Background | `#EFE9DF` | `#161513` |

### 3-Way Theme Resolution
- **Web (`web/index.html`, `web/app.js`)**: An inline script in `<head>` reads `localStorage.getItem('theme-preference')` (defaulting to `'system'`) and sets `data-theme` before `styles.css` paints, preventing flash of incorrect theme. A `matchMedia('(prefers-color-scheme: dark)')` listener keeps `system` mode synchronized live.
- **Linux CLI / GUI (`cli/screen_ask.py`)**: `--theme system` inspects `gsettings get org.gnome.desktop.interface color-scheme`, `gsettings get org.gnome.desktop.interface gtk-theme`, and the `GTK_THEME` environment variable before falling back to `'light'`.

## 2. Dual Capture Architecture (Browser vs. Linux Native)

- **Web (`getDisplayMedia`)**: Browser capture via `navigator.mediaDevices.getDisplayMedia()` draws a single frame to an offscreen `<canvas>` and immediately stops the `MediaStream` tracks so the browser does not keep a persistent screen-sharing indicator running. File upload and `Ctrl+V` clipboard paste are included as zero-permission alternatives.
- **Linux CLI (`mss` + fallbacks)**: `mss` provides fast cross-monitor capture on X11. Because Wayland compositors and restricted environments (including some ChromeOS Crostini setups) can reject `mss`, `capture_screenshot()` cascades cleanly to `grim`, `gnome-screenshot`, and `scrot` using temporary PNG files cleaned up in a `finally` block.

## 3. API Key Flexibility & Security

- **`server.py` (`POST /api/analyze`)**: Accepts both server-configured `GEMINI_API_KEY` (via `python-dotenv` loading `.env`) and per-request `X-API-Key` headers.
- **Browser Drawer**: Users can store a personal key in `localStorage` (`gemini-api-key`) or clear it to fall back to the server's `.env` configuration.
- **XSS-Safe Markdown Rendering (`web/app.js`)**: Model responses are HTML-escaped before Markdown formatting is applied, fenced code blocks are extracted into dedicated `<pre><code>` containers with per-block **Copy** buttons, and link URLs are restricted to `http://` / `https://`.

## 4. Multimodal Interaction Choices

- **Quick-Action Chips**: Common workflows (*Explain screen*, *Debug error*, *Extract text*, *Review UI*, *Suggest code*) populate the prompt input without locking the user out of editing before submission.
- **Web Speech API**: Dictation uses `SpeechRecognition` / `webkitSpeechRecognition` with graceful degradation (`Voice unavailable` state) when unsupported by the browser.
- **Lazy GUI Import**: `tkinter` is imported only inside `run_gui()` so headless Linux servers without `python3-tk` can still use CLI mode without import errors.
