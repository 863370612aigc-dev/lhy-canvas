$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot
$desktopDirectory = [Environment]::GetFolderPath("Desktop")
if (-not $desktopDirectory) {
  throw "Could not resolve the current Windows desktop directory."
}

$launcherPath = Join-Path $projectRoot "Start LHY Canvas.bat"
$iconPath = Join-Path $projectRoot "public\brand\lhy-canvas.ico"
$shortcutPath = Join-Path $desktopDirectory "LHY Canvas.lnk"

if (-not (Test-Path -LiteralPath $launcherPath)) {
  throw "Launcher not found: $launcherPath"
}
if (-not (Test-Path -LiteralPath $iconPath)) {
  throw "Shortcut icon not found: $iconPath"
}

$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = $launcherPath
$shortcut.WorkingDirectory = $projectRoot
$shortcut.IconLocation = "$iconPath,0"
$shortcut.Description = "Start the local LHY Canvas image workspace"
$shortcut.WindowStyle = 1
$shortcut.Save()

Write-Output $shortcutPath
