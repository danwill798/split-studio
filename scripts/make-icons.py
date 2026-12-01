import os
import sys
from PIL import Image, ImageDraw

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PACKAGER_ROOT = os.path.dirname(SCRIPT_DIR)
BUILD_DIR = os.path.join(PACKAGER_ROOT, "build")

def make_rounded_mask(size: int, radius_ratio: float = 0.22, scale: int = 4) -> Image.Image:
    big = size * scale
    mask = Image.new("L", (big, big), 0)
    draw = ImageDraw.Draw(mask)
    radius = int(big * radius_ratio)
    draw.rounded_rectangle([(0, 0), (big - 1, big - 1)], radius=radius, fill=255)
    return mask.resize((size, size), Image.Resampling.LANCZOS)

ALLOWED_PILLOW_FORMATS = ["PNG", "JPEG", "WEBP", "BMP", "TIFF"]

def process_icon(src_path: str, out_prefix: str, generate_platform_icons: bool = False):
    img = Image.open(src_path, formats=ALLOWED_PILLOW_FORMATS).convert("RGBA")
    w, h = img.size
    side = min(w, h)
    left = (w - side) // 2
    top = (h - side) // 2
    img = img.crop((left, top, left + side, top + side))
    img = img.resize((1024, 1024), Image.Resampling.LANCZOS)

    mask = make_rounded_mask(1024, radius_ratio=0.22)
    out = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
    out.paste(img, (0, 0), mask)

    os.makedirs(os.path.dirname(out_prefix), exist_ok=True)
    png_path = f"{out_prefix}.png"
    out.save(png_path, format="PNG")
    print(f"Saved PNG: {png_path} ({os.path.getsize(png_path)} bytes)")

    if generate_platform_icons:
        ico_path = f"{out_prefix}.ico"
        ico_sizes = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
        out.save(ico_path, format="ICO", sizes=ico_sizes)
        print(f"Saved ICO: {ico_path} ({os.path.getsize(ico_path)} bytes)")

        icns_path = f"{out_prefix}.icns"
        out.save(icns_path, format="ICNS")
        with open(icns_path, "rb") as f:
            magic = f.read(4)
        assert magic == b"icns", f"Invalid ICNS header: {magic!r}"
        print(f"Saved ICNS: {icns_path} ({os.path.getsize(icns_path)} bytes, header={magic!r})")

if __name__ == "__main__":
    if len(sys.argv) < 3:
        print("Usage: python make-icons.py <src_a> <src_b> [artifact_dir]")
        sys.exit(1)
    src_a = sys.argv[1]
    src_b = sys.argv[2]
    artifact_dir = sys.argv[3] if len(sys.argv) > 3 else None

    process_icon(src_a, os.path.join(BUILD_DIR, "icon"), generate_platform_icons=True)

    if artifact_dir:
        os.makedirs(artifact_dir, exist_ok=True)
        process_icon(src_a, os.path.join(artifact_dir, "split-studio-icon-preview-A"), generate_platform_icons=False)
        process_icon(src_b, os.path.join(artifact_dir, "split-studio-icon-preview-B"), generate_platform_icons=False)
