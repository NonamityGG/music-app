$ErrorActionPreference = 'Stop'
$helper = (Resolve-Path 'desktop/host/bin/RezonansHost.exe').Path
$geometry = Start-Process -FilePath $helper -ArgumentList '--selftest-work-area' -WindowStyle Hidden -Wait -PassThru
if ($geometry.ExitCode -ne 0) { throw 'Work-area geometry checks failed' }
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class RezonansWorkAreaTest {
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct MonitorInfo { public int Size; public Rect Full, Work; public uint Flags; }
  [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr window, int flags);
  [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr monitor, ref MonitorInfo info);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out Rect rect);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr window, int attr, out Rect rect, int size);
  public static MonitorInfo Monitor(IntPtr w) {
    var m = new MonitorInfo { Size = Marshal.SizeOf(typeof(MonitorInfo)) };
    if (!GetMonitorInfo(MonitorFromWindow(w, 2), ref m)) throw new InvalidOperationException("No monitor");
    return m;
  }
  public static Rect Frame(IntPtr w) {
    Rect r;
    if (DwmGetWindowAttribute(w, 9, out r, Marshal.SizeOf(typeof(Rect))) != 0 && !GetWindowRect(w, out r))
      throw new InvalidOperationException("No window bounds");
    return r;
  }
}
'@
[void][RezonansWorkAreaTest]::SetThreadDpiAwarenessContext([IntPtr](-4))

$fixture = Join-Path $env:RUNNER_TEMP 'rezonans-open-window-fixture.ps1'
@'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type 'using System; using System.Runtime.InteropServices; public static class FixtureNative { [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr window, int command); }'
$form = [System.Windows.Forms.Form]::new()
$form.Text = 'Rezonans work area fixture'
$form.StartPosition = 'Manual'
$screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$form.Bounds = [System.Drawing.Rectangle]::new($screen.Left + 70, $screen.Top + 2, [Math]::Min(660, $screen.Width - 120), $screen.Height - 4)
$form.Show()
[void][FixtureNative]::ShowWindow($form.Handle, 5)
[System.Windows.Forms.Application]::Run($form)
'@ | Set-Content -LiteralPath $fixture

$profile = Join-Path $env:APPDATA 'RezonansAesthetic'
New-Item -ItemType Directory -Force $profile | Out-Null
$settingsPath = Join-Path $profile 'settings.json'
$previousSettings = if (Test-Path -LiteralPath $settingsPath) { Get-Content -Raw -LiteralPath $settingsPath }
$cfg = @{ appearance='aesthetic'; wallpaper=$false; bar=$true; taskbar=$true; island=$false; shellKeys=$false; shellAltTab=$false; shellOsd=$false; winCursors=$false; winFont=$false; winAccent=$false; autostart=$false; firstRun=$false }
$cfg | ConvertTo-Json | Set-Content -LiteralPath $settingsPath -Encoding utf8NoBOM

$win = $null
$app = $null
try {
    $win = Start-Process -FilePath 'powershell.exe' -ArgumentList "-NoProfile -STA -File `"$fixture`"" -WindowStyle Hidden -PassThru
    $h = [IntPtr]::Zero
    for ($i = 0; $i -lt 50; $i++) {
        $win.Refresh()
        $h = $win.MainWindowHandle
        if ($h -ne [IntPtr]::Zero) { break }
        Start-Sleep -Milliseconds 200
    }
    if ($h -eq [IntPtr]::Zero) { throw 'Fixture did not open before the app' }
    $before = [RezonansWorkAreaTest]::Frame($h)
    Remove-Item Env:REZONANS_SELFTEST -ErrorAction SilentlyContinue
    $exe = (Resolve-Path 'desktop/release/win-unpacked/Rezonans.exe').Path
    $app = Start-Process -FilePath $exe -WindowStyle Hidden -PassThru
    for ($i = 0; $i -lt 100; $i++) {
        if ($app.HasExited) { throw 'Rezonans exited before registering both bars' }
        $m = [RezonansWorkAreaTest]::Monitor($h)
        $now = [RezonansWorkAreaTest]::Frame($h)
        $hasBars = $m.Work.Top -gt ($m.Full.Top + 10) -and $m.Work.Bottom -lt ($m.Full.Bottom - 10)
        $wasOutside = $before.Top -lt ($m.Work.Top - 5) -or $before.Bottom -gt ($m.Work.Bottom + 5)
        $fits = $now.Top -ge ($m.Work.Top - 3) -and $now.Bottom -le ($m.Work.Bottom + 3)
        if ($hasBars -and $wasOutside -and $fits) {
            "Existing window fits between the bars: before $($before.Top)..$($before.Bottom); after $($now.Top)..$($now.Bottom); work area $($m.Work.Top)..$($m.Work.Bottom)."
            return
        }
        Start-Sleep -Milliseconds 200
    }
    throw "Existing window did not reflow. Before: $($before.Top)..$($before.Bottom), after: $($now.Top)..$($now.Bottom), work area: $($m.Work.Top)..$($m.Work.Bottom), monitor: $($m.Full.Top)..$($m.Full.Bottom)"
} finally {
    if ($app -and !$app.HasExited) { $app.Kill(); $app.WaitForExit() }
    if ($win -and !$win.HasExited) { $win.Kill(); $win.WaitForExit() }
    if ($null -ne $previousSettings) { Set-Content -LiteralPath $settingsPath -Value $previousSettings -Encoding utf8NoBOM }
}
