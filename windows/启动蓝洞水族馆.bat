@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
echo 正在启动 蓝洞水族馆 (Windows 版)...
powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0server.ps1"
