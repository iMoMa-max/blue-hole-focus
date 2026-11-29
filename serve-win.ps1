# 静守 · QuietGuard — Windows PowerShell fallback static server.
# Uses a raw TcpListener, so it works without Node.js, Python, or admin rights.
$ErrorActionPreference = 'Stop'
$root = Join-Path $PSScriptRoot 'dist'
$indexFile = Join-Path $root 'index.html'

if (-not (Test-Path $indexFile)) {
  Write-Host '未找到 dist/index.html。请先安装 Node.js 并运行 npm install && npm run build。' -ForegroundColor Red
  Read-Host '按回车键退出'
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
  param([int]$Start = 4390, [int]$Attempts = 20)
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
  throw '没有可用的本地端口。'
}

$port = Find-FreePort
$listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $port)
$listener.Start()
$url = "http://127.0.0.1:$port/"

Write-Host ''
Write-Host '  静守 · QuietGuard 已启动' -ForegroundColor Cyan
Write-Host "  $url"
Write-Host '  麦克风可在 localhost 安全上下文中正常使用。'
Write-Host '  关闭此窗口即可结束课堂服务。'
Write-Host ''
Start-Process $url

try {
  while ($true) {
    $client = $listener.AcceptTcpClient()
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
      # A single broken request must not stop the classroom server.
    } finally {
      try { $client.Close() } catch {}
    }
  }
} finally {
  $listener.Stop()
}
