@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

set "CSC=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if not exist "%CSC%" set "CSC=%WINDIR%\Microsoft.NET\Framework\v4.0.30319\csc.exe"

if not exist "%CSC%" (
  echo 未检测到系统 .NET Framework 编译器，请直接使用「启动蓝洞水族馆（无黑框）.vbs」。
  pause
  exit /b 1
)

echo 正在使用 Windows 内置编译器生成原生 蓝洞水族馆.exe ...
"%CSC%" /nologo /target:winexe /optimize+ /win32icon:"蓝洞水族馆.ico" /out:"蓝洞水族馆.exe" "Launcher.cs"
if errorlevel 1 (
  echo 编译失败，请检查上方错误信息。
  pause
  exit /b 1
)

echo.
echo 成功生成：蓝洞水族馆.exe！可直接双击运行或固定到桌面/任务栏。
echo.
pause
