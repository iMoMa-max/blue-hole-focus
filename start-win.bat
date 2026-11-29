@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

if not exist "dist\index.html" (
  where npm >nul 2>nul
  if errorlevel 1 (
    echo.
    echo 未找到构建产物 dist\，且当前系统未安装 Node.js。
    echo 请先安装 Node.js 后重新双击运行。
    echo.
    pause
    exit /b 1
  )
  echo 首次启动：正在安装依赖并构建离线页面...
  if not exist "node_modules" (
    call npm install --no-audit --no-fund
    if errorlevel 1 (
      echo 依赖安装失败，请检查网络后重试。
      pause
      exit /b 1
    )
  )
  call npm run build
  if errorlevel 1 (
    echo 前端构建失败，请查看上方日志。
    pause
    exit /b 1
  )
)

where node >nul 2>nul
if not errorlevel 1 (
  node serve.mjs
  goto :eof
)

if exist "serve-win.ps1" (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve-win.ps1"
  goto :eof
)

where py >nul 2>nul
if not errorlevel 1 (
  py -c "import http.server, socketserver, functools, webbrowser, threading; port=4390; handler=functools.partial(http.server.SimpleHTTPRequestHandler, directory='dist'); webbrowser.open('http://127.0.0.1:%d/' % port); socketserver.TCPServer(('127.0.0.1', port), handler).serve_forever()"
  goto :eof
)

where python >nul 2>nul
if not errorlevel 1 (
  python -c "import http.server, socketserver, functools, webbrowser; port=4390; handler=functools.partial(http.server.SimpleHTTPRequestHandler, directory='dist'); webbrowser.open('http://127.0.0.1:%d/' % port); socketserver.TCPServer(('127.0.0.1', port), handler).serve_forever()"
  goto :eof
)

echo.
echo 未找到 Node.js、PowerShell 或 Python，无法启动本地页面服务。
echo.
pause
exit /b 1
