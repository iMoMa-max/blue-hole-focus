#!/usr/bin/env python3
"""Pack multi-resolution PNGs (16, 32, 64, 128, 256) into a valid Windows .ico file."""
import struct
import sys
from pathlib import Path

def build_ico(png_paths: list[Path], out_path: Path) -> None:
    images: list[tuple[int, int, bytes]] = []
    for p in png_paths:
        data = p.read_bytes()
        # Parse width/height from PNG IHDR chunk (bytes 16..24)
        if data[:8] != b'\x89PNG\r\n\x1a\n':
            raise ValueError(f'Not a PNG: {p}')
        width, height = struct.unpack('>II', data[16:24])
        if width > 256 or height > 256:
            continue
        images.append((width, height, data))

    if not images:
        raise ValueError('No valid <=256px PNGs supplied')

    header = struct.pack('<HHH', 0, 1, len(images))
    entries = bytearray()
    offset = 6 + 16 * len(images)
    payload = bytearray()

    for width, height, data in images:
        w_byte = 0 if width == 256 else width
        h_byte = 0 if height == 256 else height
        entries += struct.pack(
            '<BBBBHHII',
            w_byte,
            h_byte,
            0,      # color palette
            0,      # reserved
            1,      # color planes
            32,     # bits per pixel
            len(data),
            offset,
        )
        payload += data
        offset += len(data)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_bytes(header + entries + payload)

if __name__ == '__main__':
    if len(sys.argv) < 3:
        print('Usage: generate_ico.py <output.ico> <png1> [png2 ...]', file=sys.stderr)
        sys.exit(1)
    out = Path(sys.argv[1])
    pngs = [Path(p) for p in sys.argv[2:]]
    build_ico(pngs, out)
    print(f'Generated {out} ({out.stat().st_size} bytes, {len(pngs)} sizes)')
