from __future__ import annotations

import math
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter


def generate_alauncher_icons(out_dir: Path) -> tuple[Path, Path]:
    """Generate crisp multi-resolution Windows .ico and .png app icons matching ALauncher's brand mark."""
    out_dir.mkdir(parents=True, exist_ok=True)
    size = 512
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))

    # 1. Rounded obsidian-violet gradient tile
    bg = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    px = bg.load()
    assert px is not None
    c1 = (139, 92, 246)   # #8b5cf6
    c2 = (124, 92, 255)   # #7c5cff
    c3 = (91, 56, 232)    # #5b38e8
    for y in range(size):
        for x in range(size):
            t = (x + y) / (2.0 * (size - 1))
            if t < 0.5:
                u = t * 2.0
                r = int(c1[0] * (1 - u) + c2[0] * u)
                g = int(c1[1] * (1 - u) + c2[1] * u)
                b = int(c1[2] * (1 - u) + c2[2] * u)
            else:
                u = (t - 0.5) * 2.0
                r = int(c2[0] * (1 - u) + c3[0] * u)
                g = int(c2[1] * (1 - u) + c3[1] * u)
                b = int(c2[2] * (1 - u) + c3[2] * u)
            px[x, y] = (r, g, b, 255)

    mask = Image.new("L", (size, size), 0)
    mdraw = ImageDraw.Draw(mask)
    pad = 24
    mdraw.rounded_rectangle([pad, pad, size - pad, size - pad], radius=112, fill=255)
    img.paste(bg, (0, 0), mask)

    # Subtle inner rim highlight
    rim = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    rdraw = ImageDraw.Draw(rim)
    rdraw.rounded_rectangle(
        [pad + 3, pad + 3, size - pad - 3, size - pad - 3],
        radius=109,
        outline=(255, 255, 255, 75),
        width=6,
    )
    img = Image.alpha_composite(img, rim)

    # 2. Outer Hexagon + Stylized "A" (matching IconRail brand mark)
    cx, cy = size / 2.0, size / 2.0
    radius = 166.0
    hex_pts = []
    for k in range(6):
        ang = math.radians(-90 + k * 60)
        hex_pts.append((cx + radius * math.cos(ang), cy + radius * math.sin(ang)))

    # Soft shadow under glyph
    shadow = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    sdraw = ImageDraw.Draw(shadow)
    sdraw.polygon([(x, y + 8) for x, y in hex_pts], outline=(20, 12, 54, 140), width=26)
    shadow = shadow.filter(ImageFilter.GaussianBlur(10))
    img = Image.alpha_composite(img, shadow)

    glyph = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    gdraw = ImageDraw.Draw(glyph)

    # Draw thick smooth hexagon outline using joined segments + rounded vertices
    stroke = 24
    white = (255, 255, 255, 255)
    for i in range(6):
        p1 = hex_pts[i]
        p2 = hex_pts[(i + 1) % 6]
        gdraw.line([p1, p2], fill=white, width=stroke)
        gdraw.ellipse(
            [p1[0] - stroke / 2, p1[1] - stroke / 2, p1[0] + stroke / 2, p1[1] + stroke / 2],
            fill=white,
        )

    # Draw stylized "A" centered inside hexagon
    a_top = (cx, cy - 82)
    a_left = (cx - 72, cy + 72)
    a_right = (cx + 72, cy + 72)
    a_bar_l = (cx - 44, cy + 20)
    a_bar_r = (cx + 44, cy + 20)
    a_w = 28

    for p1, p2 in ((a_left, a_top), (a_top, a_right), (a_bar_l, a_bar_r)):
        gdraw.line([p1, p2], fill=white, width=a_w)
    for pt in (a_top, a_left, a_right, a_bar_l, a_bar_r):
        gdraw.ellipse(
            [pt[0] - a_w / 2, pt[1] - a_w / 2, pt[0] + a_w / 2, pt[1] + a_w / 2],
            fill=white,
        )

    img = Image.alpha_composite(img, glyph)

    png_path = out_dir / "icon.png"
    ico_path = out_dir / "ALauncher.ico"
    img.save(png_path, format="PNG")
    img.save(
        ico_path,
        format="ICO",
        sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
    )
    return ico_path, png_path


if __name__ == "__main__":
    ico, png = generate_alauncher_icons(Path(__file__).resolve().parent)
    print(f"Generated {ico} and {png}")
