#!/usr/bin/env python3
"""
Render `mneme demo` into a terminal-style animated GIF.

Deliberately generates nothing by hand: it runs the real command, keeps the real
ANSI colours, and types the real output a line at a time. A screenshot that was
arranged for the camera is an advert; this is a recording.

Usage:  python docs/make-demo-gif.py [--out docs/demo.gif] [--cols 92]
Requires Pillow and a monospace font (Consolas on Windows, DejaVu elsewhere).
"""

import argparse
import os
import re
import shutil
import subprocess
import sys

from PIL import Image, ImageDraw, ImageFont

ANSI = re.compile(r"\x1b\[([0-9;]*)m")

FG = {
    30: (60, 60, 60),
    31: (224, 108, 117),
    32: (152, 195, 121),
    33: (229, 192, 123),
    34: (97, 175, 239),
    35: (198, 120, 221),
    36: (86, 182, 194),
    37: (220, 223, 228),
    90: (110, 115, 125),
    91: (224, 108, 117),
    92: (152, 195, 121),
    93: (229, 192, 123),
    94: (97, 175, 239),
    95: (198, 120, 221),
    96: (86, 182, 194),
    97: (255, 255, 255),
}

BG = (30, 33, 39)
BAR = (44, 48, 57)
DEFAULT_FG = (220, 223, 228)


def find_font(size, bold=False):
    names = (
        ("C:/Windows/Fonts/consolab.ttf", "C:/Windows/Fonts/consola.ttf")
        if bold
        else ("C:/Windows/Fonts/consola.ttf",)
    )
    for path in names + (
        "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf" if bold else
        "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",
        "/System/Library/Fonts/Menlo.ttc",
    ):
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    sys.exit("no monospace font found")


def dim(colour):
    return tuple(int(c * 0.62) for c in colour)


def parse_ansi(line):
    """Turn one line into [(text, colour, bold)] runs."""
    runs, pos, fg, bold, faint = [], 0, DEFAULT_FG, False, False
    for m in ANSI.finditer(line):
        if m.start() > pos:
            runs.append((line[pos:m.start()], dim(fg) if faint else fg, bold))
        codes = [int(c) for c in m.group(1).split(";") if c.isdigit()] or [0]
        for code in codes:
            if code == 0:
                fg, bold, faint = DEFAULT_FG, False, False
            elif code == 1:
                bold = True
            elif code == 2:
                faint = True
            elif code == 22:
                bold = False
                faint = False
            elif code in FG:
                fg = FG[code]
        pos = m.end()
    if pos < len(line):
        runs.append((line[pos:], dim(fg) if faint else fg, bold))
    return runs or [("", DEFAULT_FG, bold)]


def capture():
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    cmd = [shutil.which("node") or "node", os.path.join(root, "bin", "mneme.mjs"), "demo"]
    # FORCE_COLOR keeps the real ANSI colours even though stdout is a pipe here.
    env = {**os.environ, "FORCE_COLOR": "1"}
    res = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", cwd=root, env=env)
    if res.returncode != 0:
        sys.exit(f"mneme demo failed ({res.returncode}):\n{res.stderr}")
    return res.stdout.replace("\r\n", "\n").rstrip("\n").split("\n")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "demo.gif"))
    ap.add_argument("--cols", type=int, default=96)
    ap.add_argument("--font-size", type=int, default=15)
    ap.add_argument("--frame-ms", type=int, default=110)
    ap.add_argument("--hold-ms", type=int, default=3200)
    args = ap.parse_args()

    lines = capture()
    font = find_font(args.font_size)
    bold = find_font(args.font_size, bold=True)
    char_w = font.getlength("M")
    line_h = args.font_size + 7

    pad, bar_h = 18, 30
    width = int(char_w * args.cols) + pad * 2
    height = line_h * len(lines) + pad * 2 + bar_h

    visible = []          # lines shown so far, as parsed runs
    frames, durations = [], []

    for line in lines:
        visible.append(parse_ansi(line))
        img = Image.new("RGB", (width, height), BG)
        draw = ImageDraw.Draw(img)

        draw.rectangle([0, 0, width, bar_h], fill=BAR)
        for i, colour in enumerate(((237, 106, 94), (245, 191, 79), (98, 197, 84))):
            cx = 16 + i * 18
            draw.ellipse([cx, bar_h // 2 - 5, cx + 10, bar_h // 2 + 5], fill=colour)
        draw.text((width // 2 - 40, bar_h // 2 - 8), "mneme demo", font=font, fill=(150, 156, 168))

        y = bar_h + pad
        for runs in visible:
            x = pad
            for text, fg, is_bold in runs:
                draw.text((x, y), text, font=bold if is_bold else font, fill=fg)
                x += char_w * len(text)
            y += line_h

        frames.append(img)
        durations.append(args.frame_ms)

    durations[-1] = args.hold_ms

    # One palette for every frame keeps the file small and the colours stable.
    frames = [f.convert("P", palette=Image.ADAPTIVE, colors=64) for f in frames]
    frames[0].save(
        args.out,
        save_all=True,
        append_images=frames[1:],
        duration=durations,
        loop=0,
        optimize=True,
        disposal=2,
    )

    size_kb = os.path.getsize(args.out) / 1024
    print(f"{args.out}  {len(frames)} frames  {width}x{height}  {size_kb:.0f} kB")


if __name__ == "__main__":
    main()
