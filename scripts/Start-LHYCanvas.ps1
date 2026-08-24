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

function Get-FileSha256([string]$path) {
  $algorithm = [System.Security.Cryptography.SHA256]::Create()
  $stream = $null
  try {
    $resolvedPath = (Resolve-Path -LiteralPath $path -ErrorAction Stop).Path
    $stream = [System.IO.File]::OpenRead($resolvedPath)
    return ([System.BitConverter]::ToString($algorithm.ComputeHash($stream))).Replace("-", "")
  }
  finally {
    if ($null -ne $stream) { $stream.Dispose() }
    $algorithm.Dispose()
  }
}

function Get-SourceFingerprint {
  $targets = @(
    (Join-Path $projectRoot "src"),
    (Join-Path $projectRoot "public"),
    (Join-Path $projectRoot "scripts"),
    (Join-Path $projectRoot "package.json"),
    (Join-Path $projectRoot "pnpm-lock.yaml"),
    (Join-Path $projectRoot "pnpm-workspace.yaml"),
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

function Resolve-PnpmRunner {
  $direct = Get-Command "pnpm.cmd" -ErrorAction SilentlyContinue
  if ($direct) {
    return [pscustomobject]@{ Executable = $direct.Source; Prefix = @(); Label = "pnpm" }
  }

  $corepack = Get-Command "corepack.cmd" -ErrorAction SilentlyContinue
  if ($corepack) {
    $env:COREPACK_ENABLE_DOWNLOAD_PROMPT = "0"
    return [pscustomobject]@{ Executable = $corepack.Source; Prefix = @("pnpm"); Label = "corepack pnpm" }
  }

  throw "找不到 pnpm，也找不到 corepack。请先安装 pnpm 后重新启动：npm install -g pnpm"
}

function Invoke-Pnpm([string[]]$Arguments) {
  & $script:pnpmRunner.Executable @($script:pnpmRunner.Prefix + $Arguments)
}

function Test-LhyCanvasEndpoint([string]$nodePath) {
  $healthScript = Join-Path $projectRoot "scripts\lhy-canvas-health.mjs"
  & $nodePath $healthScript "--url" $url "--quiet"
  return $LASTEXITCODE -eq 0
}

function Test-LhyCanvasOwnedProcess([int]$processId) {
  try {
    $process = Get-CimInstance Win32_Process -Filter "ProcessId = $processId" -ErrorAction Stop
    $commandLine = [string]$process.CommandLine
    return $commandLine.IndexOf($projectRoot, [StringComparison]::OrdinalIgnoreCase) -ge 0 -and
      ($commandLine -match "(?i)next|npm|pnpm")
  }
  catch {
    return $false
  }
}

function Stop-StaleLhyCanvasService([int]$processId) {
  if (-not (Test-LhyCanvasOwnedProcess $processId)) {
    throw "Port $port is occupied by a process that is not owned by this LHY Canvas workspace."
  }

  Write-LhyStatus "Stopping the outdated local service..."
  Stop-Process -Id $processId -Force -ErrorAction Stop
  for ($attempt = 0; $attempt -lt 40; $attempt++) {
    $listener = Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue |
      Select-Object -First 1
    if (-not $listener) { return }
    Start-Sleep -Milliseconds 250
  }
  throw "The outdated service did not release port $port."
}

function Open-LhyCanvasWhenReady([string]$nodePath) {
  if ($NoBrowser) { return }

  $healthScript = (Join-Path $projectRoot "scripts\lhy-canvas-health.mjs").Replace("'", "''")
  $safeNodePath = $nodePath.Replace("'", "''")
  $browserCommand = @"
`$targetUrl = '$url'
for (`$attempt = 0; `$attempt -lt 90; `$attempt++) {
  & '$safeNodePath' '$healthScript' '--url' `$targetUrl '--quiet'
  if (`$LASTEXITCODE -eq 0) {
    Start-Process `$targetUrl
    exit 0
  }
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

  $nodeCommand = Get-Command "node.exe" -ErrorAction Stop
  $script:pnpmRunner = Resolve-PnpmRunner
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
  Write-LhyStatus "Using Node.js $nodeVersion via $($script:pnpmRunner.Label)"

  if (-not (Test-Path -LiteralPath ".env.local")) {
    Copy-Item -LiteralPath ".env.example" -Destination ".env.local"
    Write-LhyStatus "Created the safe local environment configuration."
  }

  New-Item -ItemType Directory -Path $stateDirectory -Force | Out-Null
  $lockHash = Get-FileSha256 "pnpm-lock.yaml"
  $sourceHash = Get-SourceFingerprint
  $previousState = $null
  if (Test-Path -LiteralPath $statePath) {
    try { $previousState = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json } catch {}
  }

  $dependenciesMissing = -not (Test-Path -LiteralPath "node_modules\.bin\next.cmd")
  $lockChanged = -not $previousState -or $previousState.lockHash -ne $lockHash
  $buildMissing = -not (Test-Path -LiteralPath ".next\BUILD_ID")
  $sourceChanged = -not $previousState -or $previousState.sourceHash -ne $sourceHash

  $listener = Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue |
    Select-Object -First 1
  if ($listener) {
    $serviceHealthy = Test-LhyCanvasEndpoint $nodeCommand.Source
    $serviceCurrent = -not $dependenciesMissing -and -not $lockChanged -and -not $buildMissing -and -not $sourceChanged
    if ($serviceHealthy -and $serviceCurrent) {
      Write-LhyStatus "The current service is ready. Opening $url"
      if (-not $NoBrowser) { Start-Process $url }
      exit 0
    }

    $restartReason = if (-not $serviceHealthy) { "its browser files are incomplete" } else { "the project source has changed" }
    Write-LhyStatus "Refreshing the local service because $restartReason."
    Stop-StaleLhyCanvasService $listener.OwningProcess
  }

  if ($dependenciesMissing -or $lockChanged) {
    Write-LhyStatus "Installing locked dependencies..."
    Invoke-Pnpm @("install", "--frozen-lockfile")
    if ($LASTEXITCODE -ne 0) { throw "Dependency installation failed with exit code $LASTEXITCODE." }
  }

  if ($buildMissing -or $sourceChanged -or $lockChanged) {
    Write-LhyStatus "Creating the production build..."
    Invoke-Pnpm @("run", "build")
    if ($LASTEXITCODE -ne 0) { throw "Production build failed with exit code $LASTEXITCODE." }
  }

  [pscustomobject]@{
    lockHash = $lockHash
    sourceHash = $sourceHash
    builtAt = [DateTime]::UtcNow.ToString("o")
  } | ConvertTo-Json | Set-Content -LiteralPath $statePath -Encoding UTF8

  Open-LhyCanvasWhenReady $nodeCommand.Source
  Write-LhyStatus "Starting the production service at $url"
  Write-LhyStatus "Close this window or press Ctrl+C to stop the service."
  Invoke-Pnpm @("run", "start", "--hostname", "127.0.0.1", "--port", $port)
  exit $LASTEXITCODE
}
catch {
  Write-Host "[LHY Canvas] Startup failed: $($_.Exception.Message)" -ForegroundColor Red
  exit 1
}
