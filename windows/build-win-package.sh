#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
WIN_SRC_DIR="$ROOT_DIR/windows"
RELEASE_DIR="$ROOT_DIR/release"
PKG_NAME="蓝洞水族馆-Windows"
OUT_DIR="$RELEASE_DIR/$PKG_NAME"
ZIP_PATH="$RELEASE_DIR/$PKG_NAME.zip"

echo "1/4 构建前端生产资源..."
cd "$ROOT_DIR"
npm run build

echo "2/4 生成 Windows 多分辨率图标 (蓝洞水族馆.ico)..."
TMP_DIR="$(mktemp -d /tmp/bluehole-win.XXXXXX)"
trap 'rm -rf "$TMP_DIR"' EXIT
ICONSET_DIR="$TMP_DIR/AppIcon.iconset"
swift "$ROOT_DIR/macos/generate_icon.swift" "$ICONSET_DIR"
python3 "$WIN_SRC_DIR/generate_ico.py" \
  "$TMP_DIR/蓝洞水族馆.ico" \
  "$ICONSET_DIR/icon_16x16.png" \
  "$ICONSET_DIR/icon_32x32.png" \
  "$ICONSET_DIR/icon_32x32@2x.png" \
  "$ICONSET_DIR/icon_128x128.png" \
  "$ICONSET_DIR/icon_256x256.png"

echo "3/4 组装 Windows 独立绿色版目录..."
STAGE_DIR="$TMP_DIR/$PKG_NAME"
mkdir -p "$STAGE_DIR/dist"
cp -R "$ROOT_DIR/dist/." "$STAGE_DIR/dist/"
cp "$TMP_DIR/蓝洞水族馆.ico" "$STAGE_DIR/蓝洞水族馆.ico"
cp "$WIN_SRC_DIR/server.ps1" "$STAGE_DIR/server.ps1"
cp "$WIN_SRC_DIR/Launcher.cs" "$STAGE_DIR/Launcher.cs"
cp "$WIN_SRC_DIR/启动蓝洞水族馆.bat" "$STAGE_DIR/启动蓝洞水族馆.bat"
cp "$WIN_SRC_DIR/启动蓝洞水族馆（无黑框）.vbs" "$STAGE_DIR/启动蓝洞水族馆（无黑框）.vbs"
cp "$WIN_SRC_DIR/创建原生EXE启动器.bat" "$STAGE_DIR/创建原生EXE启动器.bat"
cp "$WIN_SRC_DIR/使用说明-Windows.txt" "$STAGE_DIR/使用说明-Windows.txt"

# Convert .bat / .vbs / .txt to CRLF with UTF-8 BOM where appropriate for clean Windows Notepad/CMD handling
python3 - "$STAGE_DIR" <<'PY'
import sys
from pathlib import Path
root = Path(sys.argv[1])
for name in ['启动蓝洞水族馆.bat', '创建原生EXE启动器.bat', '启动蓝洞水族馆（无黑框）.vbs', '使用说明-Windows.txt', 'server.ps1']:
    p = root / name
    text = p.read_text(encoding='utf-8').replace('\r\n', '\n').replace('\n', '\r\n')
    if name.endswith('.vbs'):
        # VBScript handles UTF-16 LE BOM cleanly for Chinese paths
        p.write_bytes(b'\xff\xfe' + text.encode('utf-16-le'))
    elif name.endswith('.ps1') or name.endswith('.txt'):
        p.write_bytes(b'\xef\xbb\xbf' + text.encode('utf-8'))
    else:
        p.write_bytes(text.encode('utf-8'))
PY

echo "4/4 输出至 release/ 并压缩 UTF-8 兼容 ZIP..."
mkdir -p "$RELEASE_DIR"
rm -rf "$OUT_DIR" "$ZIP_PATH"
ditto --norsrc "$STAGE_DIR" "$OUT_DIR"
python3 - "$STAGE_DIR" "$ZIP_PATH" "$PKG_NAME" <<'PY'
import sys, zipfile
from pathlib import Path

stage_dir = Path(sys.argv[1])
zip_path = Path(sys.argv[2])
pkg_name = sys.argv[3]

with zipfile.ZipFile(zip_path, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
    for path in sorted(stage_dir.rglob('*')):
        if path.is_file():
            rel = path.relative_to(stage_dir).as_posix()
            arcname = f'{pkg_name}/{rel}'
            zf.write(path, arcname)
PY

echo "✅ Windows 独立版构建完成："
echo "   目录：$OUT_DIR"
echo "   压缩包：$ZIP_PATH"
ls -lh "$ZIP_PATH"
