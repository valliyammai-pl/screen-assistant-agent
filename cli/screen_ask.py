"""Linux-compatible CLI and Tkinter GUI for Screen Assistant Agent."""

from __future__ import annotations

import argparse
import io
import os
import shutil
import subprocess
import sys
import tempfile
import threading
from pathlib import Path
from typing import Literal

from dotenv import load_dotenv
from google import genai
from google.genai import types
from PIL import Image
from rich.console import Console
from rich.markdown import Markdown
from rich.panel import Panel
from rich.prompt import Prompt

load_dotenv()

MODEL_NAME = "gemini-3.5-flash-lite"
ThemeChoice = Literal["light", "dark", "system"]
ResolvedTheme = Literal["light", "dark"]

THEMES: dict[ResolvedTheme, dict[str, str]] = {
    "light": {
        "bg": "#F5EFE6",
        "fg": "#2C2A29",
        "accent": "#C2A378",
        "surface": "#ECE3D5",
        "border": "#D6C8B4",
        "button_fg": "#2C2A29",
    },
    "dark": {
        "bg": "#1C1B19",
        "fg": "#EFECE6",
        "accent": "#D4B895",
        "surface": "#272522",
        "border": "#3A3631",
        "button_fg": "#1C1B19",
    },
}


def detect_linux_theme() -> ResolvedTheme:
    """Detect light/dark preference on Linux via gsettings and GTK_THEME."""
    gsettings_queries = (
        ["gsettings", "get", "org.gnome.desktop.interface", "color-scheme"],
        ["gsettings", "get", "org.gnome.desktop.interface", "gtk-theme"],
    )
    if shutil.which("gsettings"):
        for cmd in gsettings_queries:
            try:
                result = subprocess.run(
                    cmd,
                    capture_output=True,
                    text=True,
                    timeout=1.5,
                    check=False,
                )
                value = result.stdout.strip().strip("'\"").lower()
                if "dark" in value:
                    return "dark"
                if "light" in value:
                    return "light"
            except (OSError, subprocess.SubprocessError):
                pass

    gtk_theme = os.getenv("GTK_THEME", "").lower()
    if "dark" in gtk_theme:
        return "dark"

    return "light"


def resolve_theme(theme: ThemeChoice) -> ResolvedTheme:
    """Resolve explicit or system theme into 'light' or 'dark'."""
    if theme == "system":
        return detect_linux_theme()
    return theme


def _capture_with_mss(monitor_index: int) -> Image.Image:
    """Capture screen using mss."""
    import mss

    with mss.mss() as sct:
        monitors = sct.monitors
        if not monitors:
            raise RuntimeError("No monitors reported by mss.")
        idx = monitor_index if 0 <= monitor_index < len(monitors) else (1 if len(monitors) > 1 else 0)
        shot = sct.grab(monitors[idx])
        return Image.frombytes("RGB", shot.size, shot.bgra, "raw", "BGRX")


def _capture_with_cli_tool(tool_name: str, args_builder: list[str], output_path: Path) -> Image.Image:
    """Run an external Linux screenshot utility and load the resulting PNG."""
    if not shutil.which(tool_name):
        raise FileNotFoundError(f"{tool_name} is not installed.")
    subprocess.run(args_builder, check=True, capture_output=True, text=True, timeout=10)
    with Image.open(output_path) as img:
        return img.convert("RGB")


def capture_screenshot(monitor_index: int = 1) -> Image.Image:
    """Capture the current screen using mss, falling back to grim/gnome-screenshot/scrot."""
    errors: list[str] = []

    try:
        return _capture_with_mss(monitor_index)
    except Exception as exc:
        errors.append(f"mss: {exc}")

    with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as tmp:
        tmp_path = Path(tmp.name)

    try:
        fallbacks: list[tuple[str, list[str]]] = [
            ("grim", ["grim", str(tmp_path)]),
            ("gnome-screenshot", ["gnome-screenshot", "-f", str(tmp_path)]),
            ("scrot", ["scrot", "-o", str(tmp_path)]),
        ]
        for tool_name, cmd in fallbacks:
            try:
                return _capture_with_cli_tool(tool_name, cmd, tmp_path)
            except Exception as exc:
                errors.append(f"{tool_name}: {exc}")
    finally:
        tmp_path.unlink(missing_ok=True)

    joined = "; ".join(errors)
    raise RuntimeError(f"Unable to capture screenshot with any backend ({joined}).")


def image_to_png_bytes(image: Image.Image) -> bytes:
    """Encode a PIL Image as PNG bytes."""
    buf = io.BytesIO()
    image.save(buf, format="PNG")
    return buf.getvalue()


def ask_gemini(image_bytes: bytes, prompt: str, model: str = MODEL_NAME) -> str:
    """Send screenshot bytes and prompt to Gemini and return the response text."""
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key or api_key == "your_api_key_here":
        raise RuntimeError(
            "GEMINI_API_KEY is not configured. Copy .env.example to .env and set your key."
        )

    client = genai.Client(api_key=api_key)
    response = client.models.generate_content(
        model=model,
        contents=[
            types.Part.from_bytes(data=image_bytes, mime_type="image/png"),
            prompt,
        ],
    )
    return (response.text or "").strip() or "No response text returned by the model."


def run_cli(
    prompt_text: str | None,
    theme: ResolvedTheme,
    monitor_index: int,
    save_path: str | None,
    model: str,
) -> int:
    """Run the terminal CLI flow."""
    palette = THEMES[theme]
    console = Console()

    question = (prompt_text or "").strip()
    if not question:
        question = Prompt.ask(
            f"[bold {palette['accent']}]Ask about your screen[/bold {palette['accent']}]",
            default="Explain what is on my screen and help with any visible issue.",
        )

    with console.status("Capturing screen...", spinner="dots"):
        image = capture_screenshot(monitor_index=monitor_index)
        if save_path:
            image.save(save_path)
        png_bytes = image_to_png_bytes(image)

    with console.status(f"Analyzing with {model}...", spinner="dots"):
        answer = ask_gemini(png_bytes, question, model=model)

    console.print(
        Panel(
            Markdown(answer),
            title=f"Screen Assistant ({theme} theme)",
            border_style=palette["accent"],
        )
    )
    return 0


def run_gui(initial_prompt: str | None, initial_theme: ResolvedTheme, monitor_index: int, model: str) -> int:
    """Launch the themed Tkinter GUI."""
    import tkinter as tk
    from tkinter import scrolledtext

    root = tk.Tk()
    root.title("Screen Assistant Agent")
    root.geometry("760x560")
    root.minsize(560, 420)

    state: dict[str, ResolvedTheme] = {"theme": initial_theme}

    main_frame = tk.Frame(root, padx=16, pady=16)
    main_frame.pack(fill=tk.BOTH, expand=True)

    header = tk.Frame(main_frame)
    header.pack(fill=tk.X, pady=(0, 12))

    title_label = tk.Label(
        header,
        text="Screen Assistant Agent",
        font=("Sans", 15, "bold"),
        anchor="w",
    )
    title_label.pack(side=tk.LEFT)

    theme_button = tk.Button(header, text="", relief=tk.FLAT, padx=10, pady=4, cursor="hand2")
    theme_button.pack(side=tk.RIGHT)

    prompt_label = tk.Label(main_frame, text="Prompt:", font=("Sans", 10, "bold"), anchor="w")
    prompt_label.pack(fill=tk.X)

    prompt_row = tk.Frame(main_frame)
    prompt_row.pack(fill=tk.X, pady=(4, 12))

    prompt_var = tk.StringVar(
        value=initial_prompt or "Describe what is on my screen and help with any visible task."
    )
    prompt_entry = tk.Entry(prompt_row, textvariable=prompt_var, font=("Sans", 11), relief=tk.FLAT)
    prompt_entry.pack(side=tk.LEFT, fill=tk.X, expand=True, ipady=7, padx=(0, 8))

    ask_button = tk.Button(
        prompt_row,
        text="Capture & Ask",
        font=("Sans", 10, "bold"),
        relief=tk.FLAT,
        padx=14,
        pady=7,
        cursor="hand2",
    )
    ask_button.pack(side=tk.RIGHT)

    output_box = scrolledtext.ScrolledText(
        main_frame,
        wrap=tk.WORD,
        font=("Sans", 10),
        relief=tk.FLAT,
        padx=10,
        pady=10,
    )
    output_box.pack(fill=tk.BOTH, expand=True)
    output_box.configure(state=tk.DISABLED)

    status_var = tk.StringVar(value=f"Ready ({initial_theme} mode)")
    status_label = tk.Label(main_frame, textvariable=status_var, anchor="w", font=("Sans", 9))
    status_label.pack(fill=tk.X, pady=(8, 0))

    def apply_palette() -> None:
        p = THEMES[state["theme"]]
        root.configure(bg=p["bg"])
        main_frame.configure(bg=p["bg"])
        header.configure(bg=p["bg"])
        prompt_row.configure(bg=p["bg"])

        title_label.configure(bg=p["bg"], fg=p["fg"])
        prompt_label.configure(bg=p["bg"], fg=p["fg"])
        status_label.configure(bg=p["bg"], fg=p["accent"])

        prompt_entry.configure(
            bg=p["surface"],
            fg=p["fg"],
            insertbackground=p["fg"],
            highlightthickness=1,
            highlightbackground=p["border"],
            highlightcolor=p["accent"],
        )
        output_box.configure(
            bg=p["surface"],
            fg=p["fg"],
            insertbackground=p["fg"],
            highlightthickness=1,
            highlightbackground=p["border"],
            highlightcolor=p["accent"],
        )
        ask_button.configure(
            bg=p["accent"],
            fg=p["button_fg"],
            activebackground=p["accent"],
            activeforeground=p["button_fg"],
        )
        next_label = "Dark Mode" if state["theme"] == "light" else "Light Mode"
        theme_button.configure(
            text=f"Switch to {next_label}",
            bg=p["surface"],
            fg=p["fg"],
            activebackground=p["border"],
            activeforeground=p["fg"],
        )

    def toggle_theme() -> None:
        state["theme"] = "dark" if state["theme"] == "light" else "light"
        apply_palette()
        status_var.set(f"Switched to {state['theme']} mode")

    def set_output(text: str) -> None:
        output_box.configure(state=tk.NORMAL)
        output_box.delete("1.0", tk.END)
        output_box.insert(tk.END, text)
        output_box.configure(state=tk.DISABLED)

    def on_capture_and_ask() -> None:
        question = prompt_var.get().strip()
        if not question:
            status_var.set("Please enter a prompt.")
            return

        ask_button.configure(state=tk.DISABLED)
        status_var.set("Capturing screen...")

        def worker() -> None:
            try:
                image = capture_screenshot(monitor_index=monitor_index)
                png_bytes = image_to_png_bytes(image)
                root.after(0, lambda: status_var.set(f"Analyzing with {model}..."))
                answer = ask_gemini(png_bytes, question, model=model)
                root.after(0, lambda: set_output(answer))
                root.after(0, lambda: status_var.set("Done"))
            except Exception as exc:
                err_msg = f"Error: {exc}"
                root.after(0, lambda: set_output(err_msg))
                root.after(0, lambda: status_var.set("Failed"))
            finally:
                root.after(0, lambda: ask_button.configure(state=tk.NORMAL))

        threading.Thread(target=worker, daemon=True).start()

    theme_button.configure(command=toggle_theme)
    ask_button.configure(command=on_capture_and_ask)
    prompt_entry.bind("<Return>", lambda _event: on_capture_and_ask())

    apply_palette()
    root.mainloop()
    return 0


def build_parser() -> argparse.ArgumentParser:
    """Build CLI argument parser."""
    parser = argparse.ArgumentParser(
        prog="screen_ask",
        description="Capture your Linux screen and ask Gemini 2.5 Flash about it.",
    )
    parser.add_argument(
        "prompt",
        nargs="?",
        default=None,
        help="Question or instruction about the current screen.",
    )
    parser.add_argument(
        "--gui",
        action="store_true",
        help="Launch the Tkinter desktop GUI instead of running in the terminal.",
    )
    parser.add_argument(
        "--theme",
        choices=["light", "dark", "system"],
        default="system",
        help="Color theme for CLI output and Tkinter GUI (default: system).",
    )
    parser.add_argument(
        "--monitor",
        type=int,
        default=1,
        help="Monitor index for mss capture (default: 1).",
    )
    parser.add_argument(
        "--save",
        default=None,
        help="Optional file path to save the captured screenshot (CLI mode).",
    )
    parser.add_argument(
        "--model",
        default=MODEL_NAME,
        help=f"Gemini model to use (default: {MODEL_NAME}).",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    """Entry point for CLI and GUI modes."""
    args = build_parser().parse_args(argv)
    resolved = resolve_theme(args.theme)

    try:
        if args.gui:
            return run_gui(
                initial_prompt=args.prompt,
                initial_theme=resolved,
                monitor_index=args.monitor,
                model=args.model,
            )
        return run_cli(
            prompt_text=args.prompt,
            theme=resolved,
            monitor_index=args.monitor,
            save_path=args.save,
            model=args.model,
        )
    except KeyboardInterrupt:
        print("\nCancelled.", file=sys.stderr)
        return 130
    except Exception as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
