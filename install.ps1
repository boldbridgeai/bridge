# Install Bridge AI on Windows with one command (in PowerShell):
#
#   irm https://raw.githubusercontent.com/boldbridgeai/bridge/main/install.ps1 | iex
#
# Downloads the installer, installs Bridge AI for your user (no admin needed) and opens it. Run it
# again to update. Options, as environment variables:
#   $env:BRIDGE_VERSION = 'v1.24.0'   a specific release instead of the latest
#   $env:BRIDGE_EXE = 'C:\path\to\Bridge-AI-win-x64.exe'   install from a file you already have
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'  # the progress bar makes downloads many times slower

$repo = 'boldbridgeai/bridge'
$file = 'Bridge-AI-win-x64.exe'   # also runs on Windows on Arm, through emulation
$dataDir = if ($env:BRIDGE_HOME) { $env:BRIDGE_HOME } else { Join-Path $HOME '.bridge-ai' }
$noOpen = [bool]$env:BRIDGE_NO_OPEN
$targetVer = if ($env:BRIDGE_VERSION) { $env:BRIDGE_VERSION -replace '^v', '' } else { '' }
$stopped = $false
$tmp = Join-Path ([IO.Path]::GetTempPath()) ("bridge-ai-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $tmp | Out-Null
$exe = Join-Path $tmp $file

function Write-UpdateMarker([string]$name, [string]$ver, [string]$reason) {
  try {
    $dir = Join-Path $dataDir 'cache\update'
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    $at = [long][Math]::Floor(([DateTime]::UtcNow - [DateTime]'1970-01-01').TotalMilliseconds)
    $json = (@{ version = $ver; at = $at; line = $reason } | ConvertTo-Json -Compress)
    [IO.File]::WriteAllText((Join-Path $dir $name), $json, (New-Object Text.UTF8Encoding $false))
  } catch {}
}

# Clear settings the built app refuses (desktop/startgate.js): this installer's own and any
# internal BRIDGE_ / ELECTRON_ settings inherited from the server that started it.
function Clear-LaunchEnv {
  $keep = @('BRIDGE_HOME', 'BRIDGE_PORT', 'BRIDGE_TELEMETRY')
  $drop = @('ELECTRON_RUN_AS_NODE', 'ELECTRON_ENABLE_LOGGING', 'ELECTRON_LOG_FILE', 'NODE_USE_ENV_PROXY')
  Get-ChildItem Env: | Where-Object {
    ($_.Name -like 'BRIDGE_*' -and $_.Name -notin $keep) -or ($_.Name -in $drop)
  } | ForEach-Object { Remove-Item "Env:$($_.Name)" -ErrorAction SilentlyContinue }
}

try {
  if ($env:BRIDGE_EXE) {
    Copy-Item $env:BRIDGE_EXE $exe
  } else {
    $base = if ($env:BRIDGE_VERSION) { "https://github.com/$repo/releases/download/$($env:BRIDGE_VERSION)" } else { "https://github.com/$repo/releases/latest/download" }
    Write-Host "Downloading Bridge AI..."
    Invoke-WebRequest -Uri "$base/$file" -OutFile $exe -UseBasicParsing
    # It must match the checksum its release lists (SHA256SUMS.txt, written when it was built), so a
    # damaged or swapped file isn't installed.
    $sums = (Invoke-WebRequest -Uri "$base/SHA256SUMS.txt" -UseBasicParsing).Content
    if ($sums -is [byte[]]) { $sums = [Text.Encoding]::UTF8.GetString($sums) }
    $want = ($sums -split "`n" | Where-Object { ($_ -split '\s+')[1] -eq $file } | ForEach-Object { ($_ -split '\s+')[0] }) | Select-Object -First 1
    if (-not $want) { throw "the release's checksums don't list $file" }
    $got = (Get-FileHash -Algorithm SHA256 -Path $exe).Hash.ToLower()
    if ($got -ne $want.ToLower()) { throw "the download of $file doesn't match its checksum; run the installer again" }
  }

  # Updating: close the app, its server, its terminal host and any helper binaries running from the
  # install folder, and wait until they're gone so files aren't locked and the new copy never collides
  # with a dying one. Agents stop here and resume their sessions when the new version starts.
  $programsDir = Join-Path $env:LOCALAPPDATA 'Programs'
  $existing = Get-ChildItem -Path $programsDir -Filter 'Bridge AI.exe' -Recurse -Depth 1 -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty DirectoryName
  $procs = @(Get-Process -Name 'Bridge AI' -ErrorAction SilentlyContinue)
  if ($existing) {
    $procs += @(Get-Process -ErrorAction SilentlyContinue | Where-Object { try { $_.Path -and $_.Path.StartsWith($existing, [StringComparison]::OrdinalIgnoreCase) } catch { $false } })
  }
  $procs = @($procs | Sort-Object Id -Unique)
  if ($procs.Count -gt 0) {
    $stopped = $true
    $procs | Stop-Process -Force -ErrorAction SilentlyContinue
    for ($i = 0; $i -lt 30; $i++) {
      $alive = @(Get-Process -Name 'Bridge AI' -ErrorAction SilentlyContinue)
      if ($existing) {
        $alive += @(Get-Process -ErrorAction SilentlyContinue | Where-Object { try { $_.Path -and $_.Path.StartsWith($existing, [StringComparison]::OrdinalIgnoreCase) } catch { $false } })
      }
      if ($alive.Count -eq 0) { break }
      Start-Sleep -Milliseconds 500
    }
  }

  # Clean the environment before running NSIS and before opening the app, so nothing launched sees
  # installer or server-internal BRIDGE_ / ELECTRON_ settings.
  Clear-LaunchEnv

  Write-Host "Installing..."
  # /S: silent. Installs for this user in %LOCALAPPDATA%\Programs\Bridge AI, with Start menu and
  # desktop shortcuts.
  $inst = Start-Process -FilePath $exe -ArgumentList '/S' -Wait -PassThru
  if ($inst.ExitCode -ne 0) { throw "the installer stopped with exit code $($inst.ExitCode)" }

  $app = Get-ChildItem -Path $programsDir -Filter 'Bridge AI.exe' -Recurse -Depth 1 -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName
  if (-not $app) { throw "the installer finished but Bridge AI isn't in $programsDir" }
  $installedVer = if ($targetVer) { $targetVer } else { try { (Get-Item $app).VersionInfo.ProductVersion } catch { '' } }

  if (-not $noOpen) {
    $dlog = Join-Path $dataDir 'logs\desktop.log'
    $logBefore = if (Test-Path $dlog) { @(Get-Content $dlog -ErrorAction SilentlyContinue).Count } else { 0 }
    $opened = $false
    $lastErr = ''
    for ($try = 1; $try -le 3; $try++) {
      if ($try -gt 1) { Start-Sleep -Seconds 1 }
      try {
        $p = Start-Process -FilePath $app -PassThru
        Start-Sleep -Seconds 2
        if (-not $p.HasExited -or (Get-Process -Name 'Bridge AI' -ErrorAction SilentlyContinue)) {
          $opened = $true
          break
        }
        $lastErr = "Bridge AI exited with code $($p.ExitCode)"
      } catch {
        $lastErr = $_.Exception.Message
      }
    }
    if ($opened) {
      Remove-Item (Join-Path $dataDir 'cache\update\relaunch-failed.json'), (Join-Path $dataDir 'cache\update\install-failed.json') -Force -ErrorAction SilentlyContinue
      Write-Host "Bridge AI is installed. Opening it now; next time, find it in the Start menu."
    } else {
      $why = ''
      if (Test-Path $dlog) {
        $newLines = @(Get-Content $dlog -ErrorAction SilentlyContinue | Select-Object -Skip $logBefore | Where-Object { $_.Trim() })
        if ($newLines.Count -gt 0) { $why = ($newLines[-1] -replace '^[0-9T:.Z-]+\s+', '').Trim() }
      }
      if (-not $why) { $why = if ($lastErr) { $lastErr } else { 'Bridge AI closed right after starting' } }
      Write-UpdateMarker 'relaunch-failed.json' $installedVer $why
      throw "Bridge AI is installed, but couldn't reopen ($why)"
    }
  } else {
    Write-Host "Bridge AI is installed."
  }
} catch {
  $msg = $_.Exception.Message
  if ($stopped -and -not (Test-Path (Join-Path $dataDir 'cache\update\relaunch-failed.json'))) {
    Write-UpdateMarker 'install-failed.json' $targetVer $msg
  }
  # Not `exit`: run through `irm | iex`, that would close your PowerShell window.
  Write-Host "Bridge AI install: $msg" -ForegroundColor Red
  return
} finally {
  Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}
