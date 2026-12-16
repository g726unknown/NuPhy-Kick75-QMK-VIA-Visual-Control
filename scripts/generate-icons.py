#!/usr/bin/env python3
"""Generate the project's simple flat K icon (requires Pillow)."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

out = Path(__file__).resolve().parents[1] / "build"
out.mkdir(parents=True, exist_ok=True)
size = 512
image = Image.new("RGBA", (size, size), (0, 0, 0, 0))
draw = ImageDraw.Draw(image)
draw.rounded_rectangle((16, 16, 496, 496), radius=104, fill="#35445f")
try:
    font = ImageFont.truetype("DejaVuSans-Bold.ttf", 330)
except OSError:
    font = ImageFont.load_default(size=330)
bbox = draw.textbbox((0, 0), "K", font=font)
x = (size - (bbox[2] - bbox[0])) / 2 - bbox[0]
y = (size - (bbox[3] - bbox[1])) / 2 - bbox[1] - 8
draw.text((x, y), "K", font=font, fill="#ffffff")
image.save(out / "icon.png")
image.save(out / "icon.ico", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print(out / "icon.png")
print(out / "icon.ico")
