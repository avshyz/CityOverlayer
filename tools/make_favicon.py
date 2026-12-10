"""Draw the PNG versions of favicon.svg (stdlib only): favicon.png 32x32 and apple-touch-icon.png 180x180.
Usage: python3 tools/make_favicon.py"""
import os, struct, zlib

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
BLUE, TINT, ORANGE = (37, 99, 235), (223, 233, 255), (234, 88, 12)


def in_round_rect(u, v, x0, y0, x1, y1, r):
    if not (x0 <= u <= x1 and y0 <= v <= y1):
        return False
    cx = min(max(u, x0 + r), x1 - r)
    cy = min(max(v, y0 + r), y1 - r)
    return (u - cx) ** 2 + (v - cy) ** 2 <= r * r


def colour_at(u, v):
    """Colour of the glyph at a point in its 32-unit square, or None outside it."""
    if in_round_rect(u, v, 7, 13, 19, 25, 3):
        return ORANGE
    if in_round_rect(u, v, 4, 4, 28, 28, 5.5):
        return TINT
    if in_round_rect(u, v, 1, 1, 31, 31, 8.5):
        return BLUE
    return None


def render(size, background=None, inset=0.0, ss=4):
    rows = []
    for y in range(size):
        row = bytearray([0])  # filter type 0
        for x in range(size):
            acc, hits = [0, 0, 0], 0
            for sy in range(ss):
                for sx in range(ss):
                    u = ((x + (sx + 0.5) / ss) / size - inset) / (1 - 2 * inset) * 32
                    v = ((y + (sy + 0.5) / ss) / size - inset) / (1 - 2 * inset) * 32
                    c = colour_at(u, v)
                    if c:
                        hits += 1
                        for i in range(3): acc[i] += c[i]
            n = ss * ss
            if background:
                px = [round((acc[i] + background[i] * (n - hits)) / n) for i in range(3)] + [255]
            else:
                px = [round(acc[i] / hits) if hits else 0 for i in range(3)] + [round(255 * hits / n)]
            row.extend(px)
        rows.append(bytes(row))
    return b"".join(rows)


def write_png(path, size, raw):
    chunk = lambda tag, data: struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")
    open(path, "wb").write(png)
    print(os.path.basename(path), size, "px", len(png), "bytes")


write_png(os.path.join(ROOT, "favicon.png"), 32, render(32))
write_png(os.path.join(ROOT, "apple-touch-icon.png"), 180, render(180, background=(255, 255, 255), inset=0.14))
