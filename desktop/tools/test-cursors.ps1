$ErrorActionPreference = 'Stop'
$helper = (Resolve-Path 'desktop/host/bin/RezonansHost.exe').Path
$smoke = (New-Item -ItemType Directory -Force 'smoke').FullName
$backup = 'HKCU:\Software\Rezonans\CursorsBackup'

function CursorSnapshot {
    $key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Control Panel\Cursors')
    if (!$key) { throw 'Windows cursor registry key unavailable' }
    try {
        $names = @('', 'Scheme Source', 'Arrow', 'Hand', 'IBeam', 'Wait', 'SizeWE')
        $all = $key.GetValueNames()
        return (@(foreach ($name in $names) {
            if ($all -contains $name) {
                [ordered]@{
                    name = $name
                    kind = $key.GetValueKind($name).ToString()
                    value = $key.GetValue($name, $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
                }
            } else {
                [ordered]@{ name = $name; kind = 'absent' }
            }
        }) | ConvertTo-Json -Compress)
    } finally { $key.Dispose() }
}

function RunHelper([string]$argsText) {
    $p = Start-Process -FilePath $helper -ArgumentList $argsText -WindowStyle Hidden -Wait -PassThru
    if ($p.ExitCode -ne 0) { throw "Cursor helper exited with $($p.ExitCode)" }
}

if (Test-Path $backup) { RunHelper '--restore-cursors' }
$before = CursorSnapshot
foreach ($style in @('original','authentic')) {
    $folder = (New-Item -ItemType Directory -Force (Join-Path $smoke "cursors-$style")).FullName
    $out = Join-Path $folder 'preview.png'
    RunHelper "--cursor-sheet `"$out`" #7C4DFF #C3A6FF #FF6FD8 $style"
    if (!(Test-Path $out)) { throw "Missing $style cursor preview" }
}
$a = (Get-FileHash (Join-Path $smoke 'cursors-original/arrow.cur')).Hash
$b = (Get-FileHash (Join-Path $smoke 'cursors-authentic/arrow.cur')).Hash
if ($a -eq $b) { throw 'The two custom arrows are identical' }

function StartCursorHelper {
    $psi = [System.Diagnostics.ProcessStartInfo]::new($helper)
    $psi.UseShellExecute = $false
    $psi.RedirectStandardInput = $true
    $psi.RedirectStandardOutput = $true
    $p = [System.Diagnostics.Process]::Start($psi)
    $p.StandardInput.AutoFlush = $true
    $p.StandardInput.WriteLine('{"cmd":"cursorsSet","style":"authentic","c1":"#7670a8","c2":"#e3e3f2","c3":"#b6a9dc"}')
    return $p
}

function WaitForCursorScheme {
    for ($i = 0; $i -lt 60; $i++) {
        if ((Test-Path $backup) -and (CursorSnapshot) -ne $before) { return }
        Start-Sleep -Milliseconds 100
    }
    throw 'The custom cursor scheme did not apply'
}

try {
    $p = StartCursorHelper
    WaitForCursorScheme
    $p.StandardInput.WriteLine('{"cmd":"quit"}')
    if (!$p.WaitForExit(10000)) { throw 'The cursor helper did not exit' }
    if ((CursorSnapshot) -ne $before -or (Test-Path $backup)) { throw 'Normal exit did not restore the original cursor settings' }

    $p = StartCursorHelper
    WaitForCursorScheme
    # Simulate the app being killed before the uninstaller runs.
    $p.Kill()
    $p.WaitForExit()
    RunHelper '--restore-cursors'
    if ((CursorSnapshot) -ne $before -or (Test-Path $backup)) { throw 'Uninstall recovery did not restore the original cursor settings' }
    'Both cursor styles generated; normal exit and uninstall recovery restored the Windows scheme.'
} finally {
    if ($p -and !$p.HasExited) { $p.Kill(); $p.WaitForExit() }
    if (Test-Path $backup) { RunHelper '--restore-cursors' }
}
