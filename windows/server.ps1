# 蓝洞水族馆 · Blue Hole Focus — Windows 独立桌面启动服务
# 无需安装 Node.js / Python，内置本地安全回环服务并通过 Edge/Chrome App 模式打开无地址栏桌面窗口。
param(
  [switch]$NoAppMode
)

$ErrorActionPreference = 'Stop'
$root = Join-Path $PSScriptRoot 'dist'
$indexFile = Join-Path $root 'index.html'

if (-not (Test-Path $indexFile)) {
  [System.Reflection.Assembly]::LoadWithPartialName('System.Windows.Forms') | Out-Null
  [System.Windows.Forms.MessageBox]::Show(
    '未找到 dist\index.html，请确认已完整解压「蓝洞水族馆-Windows.zip」。',
    '蓝洞水族馆',
    'OK',
    'Error'
  ) | Out-Null
  exit 1
}

$mime = @{
  '.html' = 'text/html; charset=utf-8'
  '.js'   = 'application/javascript; charset=utf-8'
  '.mjs'  = 'application/javascript; charset=utf-8'
  '.css'  = 'text/css; charset=utf-8'
  '.json' = 'application/json; charset=utf-8'
  '.svg'  = 'image/svg+xml'
  '.png'  = 'image/png'
  '.jpg'  = 'image/jpeg'
  '.jpeg' = 'image/jpeg'
  '.webp' = 'image/webp'
  '.ico'  = 'image/x-icon'
  '.woff' = 'font/woff'
  '.woff2'= 'font/woff2'
  '.ttf'  = 'font/ttf'
  '.map'  = 'application/json; charset=utf-8'
}

function Find-FreePort {
  param([int]$Start = 4390, [int]$Attempts = 30)
  for ($i = 0; $i -lt $Attempts; $i++) {
    $candidate = $Start + $i
    try {
      $probe = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $candidate)
      $probe.Start()
      $probe.Stop()
      return $candidate
    } catch {
      continue
    }
  }
  throw '没有可用的本地端口（4390-4419 均被占用）。'
}

function Find-AppBrowser {
  $candidates = @(
    "$env:ProgramFiles (x86)\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
    "$env:LocalAppData\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "$env:ProgramFiles (x86)\Google\Chrome\Application\chrome.exe",
    "$env:LocalAppData\Google\Chrome\Application\chrome.exe"
  )
  foreach ($exe in $candidates) {
    if ($exe -and (Test-Path $exe)) { return $exe }
  }
  return $null
}

$port = Find-FreePort
$listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $port)
$listener.Start()
$url = "http://127.0.0.1:$port/"

$profileDir = Join-Path $env:LOCALAPPDATA 'BlueHoleAquarium\WebProfile'
New-Item -ItemType Directory -Force -Path $profileDir | Out-Null

$browserExe = if (-not $NoAppMode) { Find-AppBrowser } else { $null }
$appProc = $null

Write-Host ''
Write-Host '  蓝洞水族馆 · Blue Hole Focus (Windows 版)' -ForegroundColor Cyan
Write-Host "  本地服务地址：$url"
Write-Host '  麦克风可在 127.0.0.1 本地安全上下文中正常授权与采集。'
Write-Host ''

if ($browserExe) {
  $args = @(
    "--app=$url",
    "--user-data-dir=$profileDir",
    '--window-size=1360,840',
    '--disable-features=msEdgeSidebarV2'
  )
  $appProc = Start-Process -FilePath $browserExe -ArgumentList $args -PassThru
} else {
  Start-Process $url
}

$lastActivity = Get-Date

try {
  while ($true) {
    if ($appProc -and $appProc.HasExited) {
      # Wait briefly in case browser handed off to an existing process
      if (((Get-Date) - $lastActivity).TotalSeconds -gt 8) {
        break
      }
    }

    if (-not $listener.Pending()) {
      Start-Sleep -Milliseconds 35
      continue
    }

    $client = $listener.AcceptTcpClient()
    $lastActivity = Get-Date
    try {
      $client.ReceiveTimeout = 4000
      $client.SendTimeout = 8000
      $stream = $client.GetStream()
      $buffer = New-Object byte[] 8192
      $read = $stream.Read($buffer, 0, $buffer.Length)
      if ($read -le 0) { continue }

      $requestText = [System.Text.Encoding]::ASCII.GetString($buffer, 0, $read)
      $firstLine = ($requestText -split "`r`n")[0]
      $parts = $firstLine -split ' '
      if ($parts.Length -lt 2) { continue }
      $rawPath = ($parts[1] -split '\?')[0]
      $relative = [System.Uri]::UnescapeDataString($rawPath).TrimStart('/')
      if ([string]::IsNullOrWhiteSpace($relative)) { $relative = 'index.html' }

      $candidate = Join-Path $root $relative
      $fullRoot = [System.IO.Path]::GetFullPath($root)
      $fullCandidate = [System.IO.Path]::GetFullPath($candidate)

      if (-not $fullCandidate.StartsWith($fullRoot, [System.StringComparison]::OrdinalIgnoreCase)) {
        $status = '403 Forbidden'
        $body = [System.Text.Encoding]::UTF8.GetBytes('403 Forbidden')
        $contentType = 'text/plain; charset=utf-8'
      } elseif (Test-Path $candidate -PathType Leaf) {
        $status = '200 OK'
        $body = [System.IO.File]::ReadAllBytes($candidate)
        $ext = [System.IO.Path]::GetExtension($candidate).ToLowerInvariant()
        $contentType = if ($mime.ContainsKey($ext)) { $mime[$ext] } else { 'application/octet-stream' }
      } elseif ([string]::IsNullOrEmpty([System.IO.Path]::GetExtension($relative))) {
        $status = '200 OK'
        $body = [System.IO.File]::ReadAllBytes($indexFile)
        $contentType = 'text/html; charset=utf-8'
      } else {
        $status = '404 Not Found'
        $body = [System.Text.Encoding]::UTF8.GetBytes('404 Not Found')
        $contentType = 'text/plain; charset=utf-8'
      }

      $header = "HTTP/1.1 $status`r`nContent-Type: $contentType`r`nContent-Length: $($body.Length)`r`nCache-Control: no-store`r`nX-Content-Type-Options: nosniff`r`nConnection: close`r`n`r`n"
      $headerBytes = [System.Text.Encoding]::ASCII.GetBytes($header)
      $stream.Write($headerBytes, 0, $headerBytes.Length)
      if ($parts[0] -ne 'HEAD') {
        $stream.Write($body, 0, $body.Length)
      }
      $stream.Flush()
    } catch {
      # Keep server resilient across cancelled requests.
    } finally {
      try { $client.Close() } catch {}
    }
  }
} finally {
  $listener.Stop()
}
