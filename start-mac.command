#!/bin/bash
# 静守 · QuietGuard — macOS 一键离线启动
cd "$(dirname "$0")" || exit 1

pause_and_exit() {
  echo ""
  echo "$1"
  echo ""
  read -r -p "按回车键退出..." _
  exit 1
}

if [ ! -f "dist/index.html" ]; then
  command -v npm >/dev/null 2>&1 || pause_and_exit "未找到构建产物 dist/，且当前系统未安装 Node.js。请先安装 Node.js 后重新双击运行。"
  echo "首次启动：正在安装依赖并构建离线页面..."
  if [ ! -d "node_modules" ]; then
    npm install --no-audit --no-fund || pause_and_exit "依赖安装失败，请检查网络后重试。"
  fi
  npm run build || pause_and_exit "前端构建失败，请查看上方日志。"
fi

if command -v node >/dev/null 2>&1; then
  # Node 服务器会自动选择空闲端口并用默认浏览器打开页面。
  exec node serve.mjs
fi

if command -v python3 >/dev/null 2>&1; then
  PORT=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1]); s.close()')
  URL="http://127.0.0.1:${PORT}/"
  echo "正在启动静守离线课堂服务：${URL}"
  (sleep 1 && open "$URL") &
  exec python3 -m http.server "$PORT" --bind 127.0.0.1 --directory dist
fi

pause_and_exit "未找到 Node.js 或 Python 3，无法启动本地页面服务。"
