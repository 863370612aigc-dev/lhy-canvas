param(
  [switch]$NoBrowser
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new()

$projectRoot = Split-Path -Parent $PSScriptRoot
$port = 3001
$url = "http://localhost:$port/"
$stateDirectory = Join-Path $projectRoot ".lhy-canvas"
$statePath = Join-Path $stateDirectory "build-state.json"

function Write-LhyStatus([string]$message) {
  Write-Host "[LHY Canvas] $message"
}

function Get-StringHash([string]$value) {
  $algorithm = [System.Security.Cryptography.SHA256]::Create()
  try {
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($value)
    return ([System.BitConverter]::ToString($algorithm.ComputeHash($bytes))).Replace("-", "")
  }
  finally {
    $algorithm.Dispose()
  }
}

function Get-SourceFingerprint {
  $targets = @(
    (Join-Path $projectRoot "src"),
    (Join-Path $projectRoot "public"),
    (Join-Path $projectRoot "package.json"),
    (Join-Path $projectRoot "package-lock.json"),
    (Join-Path $projectRoot "next.config.ts"),
    (Join-Path $projectRoot "tsconfig.json"),
    (Join-Path $projectRoot "postcss.config.mjs")
  )
  $entries = foreach ($target in $targets) {
    if (Test-Path -LiteralPath $target -PathType Container) {
      Get-ChildItem -LiteralPath $target -File -Recurse |
        Where-Object { $_.FullName -notlike "*\public\canvas-assets\*" } |
        ForEach-Object {
          $relative = $_.FullName.Substring($projectRoot.Length).Replace("\", "/")
          "$relative|$($_.Length)|$($_.LastWriteTimeUtc.Ticks)"
        }
    }
    elseif (Test-Path -LiteralPath $target -PathType Leaf) {
      $item = Get-Item -LiteralPath $target
      $relative = $item.FullName.Substring($projectRoot.Length).Replace("\", "/")
      "$relative|$($item.Length)|$($item.LastWriteTimeUtc.Ticks)"
    }
  }
  return Get-StringHash (($entries | Sort-Object) -join "`n")
}

function Test-LhyCanvasEndpoint {
  try {
    $response = Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 2
    return $response.StatusCode -eq 200 -and $response.Content -match "LHY Canvas"
  }
  catch {
    return $false
  }
}

function Open-LhyCanvasWhenReady {
  if ($NoBrowser) { return }

  $browserCommand = @"
`$targetUrl = '$url'
for (`$attempt = 0; `$attempt -lt 90; `$attempt++) {
  try {
    `$response = Invoke-WebRequest -UseBasicParsing -Uri `$targetUrl -TimeoutSec 1
    if (`$response.StatusCode -eq 200) {
      Start-Process `$targetUrl
      exit 0
    }
  } catch {}
  Start-Sleep -Seconds 1
}
"@
  $encodedCommand = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($browserCommand))
  Start-Process -FilePath "powershell.exe" -ArgumentList @(
    "-NoProfile",
    "-ExecutionPolicy", "Bypass",
    "-EncodedCommand", $encodedCommand
  ) -WindowStyle Hidden | Out-Null
}

try {
  Set-Location -LiteralPath $projectRoot

  $listener = Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue |
    Select-Object -First 1
  if ($listener) {
    if (Test-LhyCanvasEndpoint) {
      Write-LhyStatus "The service is already running. Opening $url"
      if (-not $NoBrowser) { Start-Process $url }
      exit 0
    }

    $processName = "an unknown process"
    try {
      $processName = (Get-Process -Id $listener.OwningProcess -ErrorAction Stop).ProcessName
    }
    catch {}
    throw "Port $port is already used by $processName. The launcher will not switch ports because canvas data is bound to the browser origin."
  }

  $nodeCommand = Get-Command "node.exe" -ErrorAction Stop
  $npmCommand = Get-Command "npm.cmd" -ErrorAction Stop
  $rawNodeVersion = (& $nodeCommand.Source --version).Trim()
  $versionGate = Join-Path $projectRoot "scripts\node-version-support.mjs"
  $gateOutput = & $nodeCommand.Source $versionGate "--check" $rawNodeVersion
  if ($LASTEXITCODE -ne 0) {
    $gateMessage = ($gateOutput | Out-String).Trim()
    if (-not $gateMessage) {
      $gateMessage = "需要 Node.js ^20.19.0 || >=22.12.0。当前版本：$rawNodeVersion。请安装 Node.js 22.12 LTS 或更高版本后重新启动：https://nodejs.org/"
    }
    throw $gateMessage
  }
  $nodeVersion = ($gateOutput | Out-String).Trim()
  Write-LhyStatus "Using Node.js $nodeVersion"

  if (-not (Test-Path -LiteralPath ".env.local")) {
    Copy-Item -LiteralPath ".env.example" -Destination ".env.local"
    Write-LhyStatus "Created the safe local environment configuration."
  }

  New-Item -ItemType Directory -Path $stateDirectory -Force | Out-Null
  $lockHash = (Get-FileHash -Algorithm SHA256 -LiteralPath "package-lock.json").Hash
  $sourceHash = Get-SourceFingerprint
  $previousState = $null
  if (Test-Path -LiteralPath $statePath) {
    try { $previousState = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json } catch {}
  }

  $dependenciesMissing = -not (Test-Path -LiteralPath "node_modules\.bin\next.cmd")
  $lockChanged = -not $previousState -or $previousState.lockHash -ne $lockHash
  if ($dependenciesMissing -or $lockChanged) {
    Write-LhyStatus "Installing locked dependencies..."
    & $npmCommand.Source ci --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw "Dependency installation failed with exit code $LASTEXITCODE." }
  }

  $buildMissing = -not (Test-Path -LiteralPath ".next\BUILD_ID")
  $sourceChanged = -not $previousState -or $previousState.sourceHash -ne $sourceHash
  if ($buildMissing -or $sourceChanged -or $lockChanged) {
    Write-LhyStatus "Creating the production build..."
    & $npmCommand.Source run build
    if ($LASTEXITCODE -ne 0) { throw "Production build failed with exit code $LASTEXITCODE." }
  }

  [pscustomobject]@{
    lockHash = $lockHash
    sourceHash = $sourceHash
    builtAt = [DateTime]::UtcNow.ToString("o")
  } | ConvertTo-Json | Set-Content -LiteralPath $statePath -Encoding UTF8

  Open-LhyCanvasWhenReady
  Write-LhyStatus "Starting the production service at $url"
  Write-LhyStatus "Close this window or press Ctrl+C to stop the service."
  & $npmCommand.Source run start -- --hostname 127.0.0.1 --port $port
  exit $LASTEXITCODE
}
catch {
  Write-Host "[LHY Canvas] Startup failed: $($_.Exception.Message)" -ForegroundColor Red
  exit 1
}
