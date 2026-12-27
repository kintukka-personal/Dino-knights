#!/usr/bin/env python3
"""Cut a sheet of painted units into game sprites.

Usage: python3 tools/sprites/sheet.py <sheet.png> <columns> <rows> <unit_realm> [<unit_realm> ...]
The sheet is a grid of square cells, each one unit on a flat magenta or pink background. Cells may have slightly
different backgrounds, so each is keyed against the color of its own border.
Writes assets/sprites/final/<name>_v1.png and public/sprites/<name>_v1.png (256x256, feet on the bottom edge).
"""
import sys
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SIZE = 256


def key(img):
    a = np.asarray(img.convert("RGB")).astype(np.float32)
    edge = np.concatenate([a[:8].reshape(-1, 3), a[-8:].reshape(-1, 3), a[:, :8].reshape(-1, 3), a[:, -8:].reshape(-1, 3)])
    bg = np.median(edge, axis=0)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    # How magenta each pixel is, next to the background: 1 on the background, about 0 on the unit.
    pink = (np.minimum(r, b) - g) / max(1.0, min(bg[0], bg[2]) - bg[1])
    alpha = 1.0 - np.clip((pink - 0.14) / 0.4, 0.0, 1.0)
    # Take the background's share back out of the soft edge.
    soft = np.clip(alpha, 0.05, 1.0)[..., None]
    rgb = np.where(alpha[..., None] < 1.0, (a - bg * (1.0 - soft)) / soft, a)
    left = np.clip(np.minimum(rgb[..., 0], rgb[..., 2]) - rgb[..., 1], 0, None)
    rgb[..., 0] -= left * 0.8
    rgb[..., 2] -= left * 0.8
    alpha[alpha < 0.08] = 0.0
    return Image.fromarray(np.dstack([rgb.clip(0, 255), alpha * 255.0]).astype(np.uint8), "RGBA")


def fit(img):
    solid = np.asarray(img.getchannel("A")) > 90
    rows, cols = solid.sum(1) > 3, solid.sum(0) > 3
    ys, xs = np.where(rows)[0], np.where(cols)[0]
    img = img.crop((xs[0], ys[0], xs[-1] + 1, ys[-1] + 1))
    img.thumbnail((SIZE, SIZE), Image.LANCZOS)
    out = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    out.paste(img, ((SIZE - img.width) // 2, SIZE - img.height))
    return out


def main():
    sheet = Image.open(sys.argv[1])
    cols, rows = int(sys.argv[2]), int(sys.argv[3])
    for i, name in enumerate(sys.argv[4:]):
        w = sheet.width // cols
        x, y = (i % cols) * w, (i // cols) * w
        # A few pixels in, so a neighbor's background never bleeds over the seam.
        out = fit(key(sheet.crop((x + 4, y + 4, x + w - 4, y + w - 4))))
        for folder in ("assets/sprites/final", "public/sprites"):
            out.save(ROOT / folder / f"{name}_v1.png", optimize=True)


main()
