"""Make an internal research contact sheet from downloaded preview images."""
from __future__ import annotations

import os
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont


def main() -> None:
    out = Path(sys.argv[1])
    items = sys.argv[2:]
    cell_w, cell_h, label_h, cols = 640, 360, 36, int(os.environ.get("SHEET_COLS", "3"))
    rows = (len(items) + cols - 1) // cols
    sheet = Image.new("RGB", (cell_w * cols, (cell_h + label_h) * rows), "#111827")
    draw = ImageDraw.Draw(sheet)
    font = None
    for candidate in (r"C:\Windows\Fonts\msyh.ttc", r"C:\Windows\Fonts\msyh.ttf", r"C:\Windows\Fonts\segoeui.ttf"):
        try:
            font = ImageFont.truetype(candidate, 20)
            break
        except OSError:
            continue
    if font is None:
        font = ImageFont.load_default()
    for index, item in enumerate(items):
        label, filename = item.split("=", 1)
        x, y = (index % cols) * cell_w, (index // cols) * (cell_h + label_h)
        try:
            image = Image.open(filename).convert("RGB")
            image.thumbnail((cell_w, cell_h), Image.Resampling.LANCZOS)
            sheet.paste(image, (x + (cell_w - image.width) // 2, y + (cell_h - image.height) // 2))
        except Exception as error:  # keep the sheet useful if one preview is missing
            draw.text((x + 12, y + 120), f"missing: {error}", fill="#f87171", font=font)
        draw.text((x + 12, y + cell_h + 5), label, fill="#f9fafb", font=font)
    sheet.save(out, quality=90)
    print(out)


if __name__ == "__main__":
    main()
