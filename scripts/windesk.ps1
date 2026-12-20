# What Windows shows, for Fresh install's run of the Windows installer as a person runs it
# (.github/workflows/fresh-install.yml): the screen's size and scaling set as a laptop's are, the
# whole desktop as a picture, where every window is against every screen's work area (the screen less
# the taskbar), and the app's buttons pressed through UI Automation, as a person clicks them.
#   . scripts/windesk.ps1
#   Set-Screen 1366 768 125      # the screen's size, and its scaling in percent (whether it could)
#   Set-SmallestScreen 150       # the smallest size Windows offers that scaling at, made so
#   Get-Desk | ConvertTo-Json -Depth 5
#   Save-Shot out\step.png
#   Press-Button 'Bridge AI' 'Continue'
#   Start-AsPerson $exe          # started as the person it's installed for (PERSON), or this account
#   Open-FromStartMenu           # Bridge AI opened from their Start menu
# In pixels throughout, whatever the scaling (each call is made aware of every screen's own).
# Windows PowerShell 5.1 (shell: powershell), for System.Drawing and UI Automation.
$ErrorActionPreference = 'Stop'

Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Text;

public static class WinDesk {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct MONITORINFOEX { public int cbSize; public RECT rcMonitor; public RECT rcWork; public uint dwFlags; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string szDevice; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct DEVMODE {
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmDeviceName;
    public short dmSpecVersion, dmDriverVersion, dmSize, dmDriverExtra; public int dmFields;
    public int dmPositionX, dmPositionY, dmDisplayOrientation, dmDisplayFixedOutput;
    public short dmColor, dmDuplex, dmYResolution, dmTTOption, dmCollate;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmFormName;
    public short dmLogPixels; public int dmBitsPerPel, dmPelsWidth, dmPelsHeight, dmDisplayFlags, dmDisplayFrequency;
    public int dmICMMethod, dmICMIntent, dmMediaType, dmDitherType, dmReserved1, dmReserved2, dmPanningWidth, dmPanningHeight;
  }
  [StructLayout(LayoutKind.Sequential)] public struct LUID { public uint Low; public int High; }
  [StructLayout(LayoutKind.Sequential)] public struct PATH_SOURCE { public LUID adapterId; public uint id, modeInfoIdx, statusFlags; }
  [StructLayout(LayoutKind.Sequential)] public struct PATH_TARGET { public LUID adapterId; public uint id, modeInfoIdx, outputTechnology, rotation, scaling, refreshNum, refreshDen, scanLineOrdering; public int targetAvailable; public uint statusFlags; }
  [StructLayout(LayoutKind.Sequential)] public struct PATH_INFO { public PATH_SOURCE source; public PATH_TARGET target; public uint flags; }
  [StructLayout(LayoutKind.Sequential)] public struct MODE_INFO { public uint infoType, id; public LUID adapterId; public ulong m0, m1, m2, m3, m4, m5; }
  [StructLayout(LayoutKind.Sequential)] public struct INFO_HEADER { public int type; public uint size; public LUID adapterId; public uint id; }
  [StructLayout(LayoutKind.Sequential)] public struct DPI_GET { public INFO_HEADER header; public int minRel, curRel, maxRel; }
  [StructLayout(LayoutKind.Sequential)] public struct DPI_SET { public INFO_HEADER header; public int rel; }

  delegate bool WindowProc(IntPtr h, IntPtr l);
  delegate bool MonitorProc(IntPtr m, IntPtr dc, ref RECT r, IntPtr l);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr ctx);
  [DllImport("user32.dll")] static extern bool EnumWindows(WindowProc f, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr h);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT r, int n);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int n);
  [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr clip, MonitorProc f, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool GetMonitorInfo(IntPtr m, ref MONITORINFOEX mi);
  [DllImport("shcore.dll")] static extern int GetDpiForMonitor(IntPtr m, int type, out uint x, out uint y);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool EnumDisplaySettings(string dev, int mode, ref DEVMODE dm);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int ChangeDisplaySettingsEx(string dev, ref DEVMODE dm, IntPtr w, int flags, IntPtr p);
  [DllImport("user32.dll")] static extern int GetDisplayConfigBufferSizes(uint flags, out uint paths, out uint modes);
  [DllImport("user32.dll")] static extern int QueryDisplayConfig(uint flags, ref uint np, [Out] PATH_INFO[] paths, ref uint nm, [Out] MODE_INFO[] modes, IntPtr topology);
  [DllImport("user32.dll")] static extern int DisplayConfigGetDeviceInfo(ref DPI_GET req);
  [DllImport("user32.dll")] static extern int DisplayConfigSetDeviceInfo(ref DPI_SET req);
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  // Closed as its close button closes it.
  public static void Close(long h) { PostMessage(new IntPtr(h), 0x10, IntPtr.Zero, IntPtr.Zero); }

  // Every call in pixels, aware of each screen's own scaling (per monitor, v2).
  public static void Aware() { SetThreadDpiAwarenessContext(new IntPtr(-4)); }
  static string R(RECT r) { return r.Left + "," + r.Top + "," + (r.Right - r.Left) + "," + (r.Bottom - r.Top); }

  public static string Modes() {
    var seen = new List<string>();
    var dm = new DEVMODE(); dm.dmSize = (short)Marshal.SizeOf(typeof(DEVMODE));
    for (int i = 0; EnumDisplaySettings(null, i, ref dm); i++) { string s = dm.dmPelsWidth + "x" + dm.dmPelsHeight; if (!seen.Contains(s)) seen.Add(s); }
    return string.Join(" ", seen.ToArray());
  }
  // The main screen's size: 0 when it took, else Windows' code for why not.
  public static int SetSize(int w, int h) {
    var dm = new DEVMODE(); dm.dmSize = (short)Marshal.SizeOf(typeof(DEVMODE));
    if (!EnumDisplaySettings(null, -1, ref dm)) return -100;
    dm.dmPelsWidth = w; dm.dmPelsHeight = h; dm.dmFields = 0x80000 | 0x100000;
    return ChangeDisplaySettingsEx(null, ref dm, IntPtr.Zero, 0x01, IntPtr.Zero);
  }
  // Display scaling as Settings sets it (the same call it makes, which Windows doesn't document):
  // each screen's scale is a step from the one Windows recommends for it. want 0: only say what it is.
  static readonly int[] SCALES = { 100, 125, 150, 175, 200, 225, 250, 300, 350, 400, 450, 500 };
  public static string Scale(int want) {
    uint np, nm;
    if (GetDisplayConfigBufferSizes(2, out np, out nm) != 0) return "no display paths";
    var paths = new PATH_INFO[np]; var modes = new MODE_INFO[nm];
    if (QueryDisplayConfig(2, ref np, paths, ref nm, modes, IntPtr.Zero) != 0) return "no display config";
    var sb = new StringBuilder();
    for (int i = 0; i < np; i++) {
      var g = new DPI_GET(); g.header.type = -3; g.header.size = (uint)Marshal.SizeOf(typeof(DPI_GET)); g.header.adapterId = paths[i].source.adapterId; g.header.id = paths[i].source.id;
      if (DisplayConfigGetDeviceInfo(ref g) != 0) { sb.Append("screen " + i + ": scaling unknown\n"); continue; }
      int rec = Math.Abs(g.minRel), cur = rec + g.curRel, max = Math.Min(rec + g.maxRel, SCALES.Length - 1);
      sb.Append("screen " + i + ": " + SCALES[Math.Min(cur, SCALES.Length - 1)] + "% (recommended " + SCALES[Math.Min(rec, SCALES.Length - 1)] + "%, up to " + SCALES[max] + "%)\n");
      if (want <= 0) continue;
      int to = Array.IndexOf(SCALES, want);
      if (to < 0 || to > max) { sb.Append("screen " + i + ": " + want + "% isn't offered at this size\n"); continue; }
      var s = new DPI_SET(); s.header.type = -4; s.header.size = (uint)Marshal.SizeOf(typeof(DPI_SET)); s.header.adapterId = paths[i].source.adapterId; s.header.id = paths[i].source.id; s.rel = to - rec;
      int r = DisplayConfigSetDeviceInfo(ref s);
      sb.Append("screen " + i + ": set to " + want + "%" + (r == 0 ? "" : " failed (" + r + ")") + "\n");
    }
    return sb.ToString();
  }

  // Every screen: "device|x,y,w,h|work x,y,w,h|dpi|primary".
  public static string[] Monitors() {
    Aware();
    var list = new List<string>();
    EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, delegate (IntPtr m, IntPtr dc, ref RECT r, IntPtr l) {
      var mi = new MONITORINFOEX(); mi.cbSize = Marshal.SizeOf(typeof(MONITORINFOEX));
      GetMonitorInfo(m, ref mi);
      uint dx, dy; GetDpiForMonitor(m, 0, out dx, out dy);
      list.Add(mi.szDevice + "|" + R(mi.rcMonitor) + "|" + R(mi.rcWork) + "|" + dx + "|" + ((mi.dwFlags & 1) != 0));
      return true;
    }, IntPtr.Zero);
    return list.ToArray();
  }
  // Every top-level window shown: "pid|title|class|frame x,y,w,h|rect x,y,w,h|dpi|state|handle",
  // frame being what you see of it (DWM's, without the invisible resize border) and state
  // shown, minimized, maximized or cloaked (on another desktop, or not drawn yet).
  public static string[] Windows() {
    Aware();
    var list = new List<string>();
    EnumWindows(delegate (IntPtr h, IntPtr l) {
      if (!IsWindowVisible(h)) return true;
      uint pid; GetWindowThreadProcessId(h, out pid);
      var t = new StringBuilder(256); GetWindowText(h, t, 256);
      var c = new StringBuilder(256); GetClassName(h, c, 256);
      RECT rect; GetWindowRect(h, out rect);
      RECT frame; if (DwmGetWindowAttribute(h, 9, out frame, Marshal.SizeOf(typeof(RECT))) != 0) frame = rect;
      int cloaked; if (DwmGetWindowAttribute(h, 14, out cloaked, 4) != 0) cloaked = 0;
      string state = cloaked != 0 ? "cloaked" : IsIconic(h) ? "minimized" : IsZoomed(h) ? "maximized" : "shown";
      list.Add(pid + "|" + t.ToString().Replace("|", "/") + "|" + c + "|" + R(frame) + "|" + R(rect) + "|" + GetDpiForWindow(h) + "|" + state + "|" + h.ToInt64());
      return true;
    }, IntPtr.Zero);
    return list.ToArray();
  }
  // The whole desktop, every screen, as a PNG.
  public static string Shot(string file) {
    Aware();
    int x = GetSystemMetrics(76), y = GetSystemMetrics(77), w = GetSystemMetrics(78), h = GetSystemMetrics(79);
    using (var bmp = new Bitmap(w, h)) {
      using (var g = Graphics.FromImage(bmp)) g.CopyFromScreen(x, y, 0, 0, new Size(w, h));
      bmp.Save(file, ImageFormat.Png);
    }
    return w + "x" + h;
  }
}
'@

# The main screen made this size (0: as it is) and scaled this much. Whether it could be.
function Set-Screen([int]$Width, [int]$Height, [int]$Scale) {
  $modes = [WinDesk]::Modes()
  Write-Host "Sizes offered: $modes"
  if ($Width -gt 0) {
    if (" $modes " -notmatch " ${Width}x${Height} ") { Write-Host "${Width}x${Height} isn't offered"; return $false }
    $r = [WinDesk]::SetSize($Width, $Height)
    if ($r -ne 0) { Write-Host "The screen couldn't be made ${Width}x${Height} (Windows said $r)"; return $false }
    Start-Sleep 2
  }
  $said = [WinDesk]::Scale($Scale)
  Write-Host $said.TrimEnd()
  if ($said -match "isn't offered|failed|unknown|no display") { return $false }
  Start-Sleep 3
  [WinDesk]::Scale(0).TrimEnd() | Write-Host
  return $true
}

# The smallest of the sizes the main screen offers (by area, from 800x600 up) at which Windows offers
# this scaling, made that size and scaled so, as a small laptop's screen set to it. Whether it could.
function Set-SmallestScreen([int]$Scale) {
  $sizes = [WinDesk]::Modes().Split(' ') | ForEach-Object { $a = $_.Split('x') | ForEach-Object { [int]$_ }; [pscustomobject]@{ w = $a[0]; h = $a[1] } } | Where-Object { $_.w -ge 800 -and $_.h -ge 600 } | Sort-Object { $_.w * $_.h }
  foreach ($s in $sizes) {
    if ([WinDesk]::SetSize($s.w, $s.h) -ne 0) { continue }
    Start-Sleep 2
    $up = [regex]::Match([WinDesk]::Scale(0), 'up to (\d+)%').Groups[1].Value
    Write-Host "$($s.w)x$($s.h): Windows offers up to $up%"
    if ($up -and [int]$up -ge $Scale) { return (Set-Screen $s.w $s.h $Scale) }
  }
  Write-Host "No size this screen offers is scaled to $Scale%"
  return $false
}

function Get-Desk {
  $rect = { param($s) $a = $s.Split(',') | ForEach-Object { [int]$_ }; [pscustomobject]@{ x = $a[0]; y = $a[1]; width = $a[2]; height = $a[3] } }
  $names = @{}; Get-Process | ForEach-Object { $names[$_.Id] = $_.ProcessName }
  [pscustomobject]@{
    monitors = @([WinDesk]::Monitors() | ForEach-Object { $p = $_.Split('|'); [pscustomobject]@{ device = $p[0]; bounds = & $rect $p[1]; work = & $rect $p[2]; dpi = [int]$p[3]; scale = [int]([int]$p[3] * 100 / 96); primary = $p[4] -eq 'True' } })
    windows = @([WinDesk]::Windows() | ForEach-Object { $p = $_.Split('|'); [pscustomobject]@{ pid = [int]$p[0]; process = $names[[int]$p[0]]; title = $p[1]; class = $p[2]; frame = & $rect $p[3]; rect = & $rect $p[4]; dpi = [int]$p[5]; state = $p[6]; handle = [long]$p[7] } })
  }
}

# The windows of these processes that are on the screen, each with where it is against the work area
# of the screen it's on: whole (fully inside it), or what's off it.
function Test-Placed($Desk, [string[]]$Processes) {
  foreach ($w in $Desk.windows | Where-Object { $_.process -in $Processes -and $_.state -ne 'cloaked' -and $_.state -ne 'minimized' -and $_.frame.width -gt 1 -and $_.frame.height -gt 1 }) {
    $f = $w.frame
    # The screen it's on: the one it overlaps most (none: off every screen).
    $best = $null; $most = 0
    foreach ($m in $Desk.monitors) {
      $ox = [Math]::Max(0, [Math]::Min($f.x + $f.width, $m.bounds.x + $m.bounds.width) - [Math]::Max($f.x, $m.bounds.x))
      $oy = [Math]::Max(0, [Math]::Min($f.y + $f.height, $m.bounds.y + $m.bounds.height) - [Math]::Max($f.y, $m.bounds.y))
      if ($ox * $oy -gt $most) { $most = $ox * $oy; $best = $m }
    }
    $off = @()
    if (-not $best) { $off += 'off every screen' } else {
      $a = $best.work
      # (A pixel of slack: DWM's frame can round a pixel past the work area.)
      if ($f.x -lt $a.x - 1) { $off += "$($a.x - $f.x) px past the left" }
      if ($f.y -lt $a.y - 1) { $off += "$($a.y - $f.y) px past the top" }
      if ($f.x + $f.width -gt $a.x + $a.width + 1) { $off += "$($f.x + $f.width - $a.x - $a.width) px past the right" }
      if ($f.y + $f.height -gt $a.y + $a.height + 1) { $off += "$($f.y + $f.height - $a.y - $a.height) px past the bottom (or under the taskbar)" }
    }
    [pscustomobject]@{ process = $w.process; title = $w.title; frame = "$($f.x),$($f.y) $($f.width)x$($f.height)"; screen = if ($best) { "$($best.device) work area $($best.work.x),$($best.work.y) $($best.work.width)x$($best.work.height) at $($best.scale)%" } else { '' }; whole = $off.Count -eq 0; off = ($off -join ', ') }
  }
}

function Save-Shot([string]$File) { [void][WinDesk]::Shot($File) }

# A button in a process's window, by its name, pressed as a click would (UI Automation, which
# Chromium answers once something asks it for its tree: a few tries while it builds it). Within: only
# inside the element of that name (a dialog's label). Whether there was one.
function Press-Button([string]$Process, [string[]]$Names, [string]$Within = '', [int]$Tries = 10) {
  Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
  $A = [Windows.Automation.AutomationElement]
  $root = $A::RootElement
  $kinds = New-Object Windows.Automation.OrCondition((New-Object Windows.Automation.PropertyCondition($A::ControlTypeProperty, [Windows.Automation.ControlType]::Button)), (New-Object Windows.Automation.PropertyCondition($A::ControlTypeProperty, [Windows.Automation.ControlType]::Hyperlink)))
  for ($i = 0; $i -lt $Tries; $i++) {
    foreach ($id in @(Get-Process -Name $Process -ErrorAction SilentlyContinue | ForEach-Object Id)) {
      foreach ($win in $root.FindAll([Windows.Automation.TreeScope]::Children, (New-Object Windows.Automation.PropertyCondition($A::ProcessIdProperty, $id)))) {
        $in = $win
        if ($Within) { $in = $win.FindFirst([Windows.Automation.TreeScope]::Descendants, (New-Object Windows.Automation.PropertyCondition($A::NameProperty, $Within))); if (-not $in) { continue } }
        $buttons = @($in.FindAll([Windows.Automation.TreeScope]::Descendants, $kinds))
        foreach ($name in $Names) {
          $b = $buttons | Where-Object { $_.Current.Name -like $name -and $_.Current.IsEnabled } | Select-Object -First 1
          if (-not $b) { continue }
          Write-Host "Pressing '$($b.Current.Name)'"
          $b.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
          return $true
        }
      }
    }
    Start-Sleep 2
  }
  return $false
}

# Where the job keeps what it saw (OUT): a picture of the desktop, every window as JSON, and a line in
# windows.txt for each of these processes' windows on the screen, whole or not. Its findings.
function Note-Desk([string]$Label, [string[]]$Processes = @('Bridge AI', 'Bridge-AI-win-x64'), [switch]$NoShot) {
  $d = Get-Desk
  $d | ConvertTo-Json -Depth 5 | Set-Content -Encoding utf8 (Join-Path $env:OUT "$Label.json")
  if (-not $NoShot) { Save-Shot (Join-Path $env:OUT "$Label.png") }
  $placed = @(Test-Placed $d $Processes)
  $screens = ($d.monitors | ForEach-Object { "$($_.device) $($_.bounds.width)x$($_.bounds.height) at $($_.scale)%, work area $($_.work.x),$($_.work.y) $($_.work.width)x$($_.work.height)" }) -join '; '
  $lines = @("[$((Get-Date).ToString('HH:mm:ss'))] $Label ($screens)") + @($placed | ForEach-Object { "  $($_.process) '$($_.title)' at $($_.frame): $(if ($_.whole) { 'whole on the screen' } else { "NOT whole: $($_.off)" })" })
  if (-not $placed.Count) { $lines += '  (none of its windows on the screen)' }
  $lines | ForEach-Object { Write-Host $_ }
  Add-Content -Encoding utf8 -Path (Join-Path $env:OUT 'windows.txt') -Value $lines
  foreach ($x in $placed | Where-Object { -not $_.whole }) { Add-Finding "${Label}: $($x.process) '$($x.title)' at $($x.frame) isn't whole on the screen ($($x.screen)): $($x.off)" }
  return ,$placed
}

# Something wrong, said in the run and kept for its last step, which fails the job (so every step
# still runs and keeps what it saw).
function Add-Finding([string]$Line) {
  Write-Host "::error::$Line"
  Add-Content -Encoding utf8 -Path (Join-Path $env:OUT 'findings.txt') -Value $Line
}

# A program started as the person Bridge AI is installed for: the standard account made for the job
# (PERSON, PERSON_PASSWORD), with their profile and their own environment, or else this account. Its
# process.
function Start-AsPerson([string]$File, [string[]]$Arguments = @(), [switch]$Wait) {
  $o = @{ FilePath = $File; PassThru = $true }
  if ($Arguments.Count) { $o.ArgumentList = $Arguments }
  if ($Wait) { $o.Wait = $true }
  if ($env:PERSON) {
    $o.Credential = New-Object Management.Automation.PSCredential ("$env:COMPUTERNAME\$env:PERSON", (ConvertTo-SecureString $env:PERSON_PASSWORD -AsPlainText -Force))
    $o.LoadUserProfile = $true
    $o.WorkingDirectory = $env:PERSON_HOME
  }
  Start-Process @o
}

# Where a shortcut points, read as the person (a link into their own folders read by another account
# points into that account's).
function Get-LinkTarget([string]$Lnk) {
  if (-not $env:PERSON) { return (New-Object -ComObject WScript.Shell).CreateShortcut($Lnk).TargetPath }
  $out = Join-Path $env:PERSON_HOME 'link-target.txt'
  $said = "[IO.File]::WriteAllText('$out', (New-Object -ComObject WScript.Shell).CreateShortcut('$Lnk').TargetPath)"
  Start-AsPerson "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" @('-NoProfile', '-EncodedCommand', [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($said))) -Wait | Out-Null
  $to = [IO.File]::ReadAllText($out)
  Remove-Item $out
  return $to
}

# Bridge AI opened from the person's Start menu, as they open it: its shortcut, opened by Windows'
# shell (for the person, as them, through cmd's start). Where it points is said, and a finding if
# that isn't there.
function Open-FromStartMenu {
  $lnk = Join-Path $env:PROGRAMS 'Bridge AI.lnk'
  $to = Get-LinkTarget $lnk
  Write-Host "The Start menu's Bridge AI opens $to"
  if (-not (Test-Path -LiteralPath $to)) { Add-Finding "The Start menu's Bridge AI ($lnk) opens $to, which isn't there" }
  if (-not $env:PERSON) { return Start-Process $lnk -PassThru }
  return Start-AsPerson "$env:SystemRoot\System32\cmd.exe" @('/c', 'start', '""', "`"$lnk`"")
}

# The app's windows on the screen (not minimized nor cloaked, bigger than a sliver), waited for.
function Wait-AppWindow([int]$Seconds = 60) {
  for ($i = 0; $i -lt $Seconds; $i++) {
    $w = @((Get-Desk).windows | Where-Object { $_.process -eq 'Bridge AI' -and $_.state -in 'shown', 'maximized' -and $_.frame.width -gt 100 -and $_.frame.height -gt 100 })
    if ($w.Count) { return ,$w }
    Start-Sleep 1
  }
  return ,@()
}
