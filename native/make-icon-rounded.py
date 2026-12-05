from PIL import Image, ImageDraw
import struct, io, sys, math
src, out = sys.argv[1], sys.argv[2]
im = Image.open(src).convert("RGB")
# Crop symbol to its non-background bounding box (owner sketch, unchanged content).
pix = im.load(); w, h = im.size
xs, ys = [], []
for y in range(h):
    for x in range(w):
        r, g, b = pix[x, y]
        if r + g + b < 3 * 245:
            xs.append(x); ys.append(y)
box = (min(xs), min(ys), max(xs) + 1, max(ys) + 1)
symbol = im.crop(box).convert("RGBA")
def rounded_mask(S):
    R = round(S * 0.20)
    mask = Image.new("L", (S, S), 0)
    d = ImageDraw.Draw(mask)
    d.rounded_rectangle((0, 0, S - 1, S - 1), radius=R, fill=255)
    return mask, R
sizes = [16, 24, 32, 48, 64, 128, 256]
images = []
for S in sizes:
    mask, R = rounded_mask(S)
    base = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    white = Image.new("RGBA", (S, S), (255, 255, 255, 255))
    base.paste(white, (0, 0), mask)
    inset = round(S * 0.12)
    safe = S - 2 * inset
    sw, sh = symbol.size
    scale = min(safe / sw, safe / sh)
    nw, nh = max(1, round(sw * scale)), max(1, round(sh * scale))
    sym = symbol.resize((nw, nh), Image.LANCZOS)
    ox, oy = (S - nw) // 2, (S - nh) // 2
    base.paste(sym, (ox, oy), sym)
    images.append((S, base))
# Manual multi-image ICO container (PNG-compressed entries).
entries = []
blobs = []
for S, img in images:
    buf = io.BytesIO(); img.save(buf, format="PNG"); data = buf.getvalue()
    blobs.append(data)
    entries.append((S, len(data)))
header = struct.pack("<HHH", 0, 1, len(images))
offset = 6 + 16 * len(images)
dir_bytes = b""
for (S, length), S2 in zip(entries, [s for s, _ in images]):
    dir_bytes += struct.pack("<BBBBHHII", S if S < 256 else 0, S if S < 256 else 0, 0, 0, 1, 32, length, offset)
    offset += length
with open(out, "wb") as f:
    f.write(header + dir_bytes + b"".join(blobs))
print("ico", out, "sizes", sizes, "radii", [round(S*0.2) for S in sizes])
