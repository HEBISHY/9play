# 9PLAY visual test on a Windows runner (agreed 2026-12-31).
# Installs the built installer silently, then checks:
#   1. --hidden launch: process alive, no visible window (tray residence)
#   2. start-with-Windows registration carries --hidden
#   3. visual mode: full-screen lossless PNG of every section, the tray
#      menu and the notification card (app writes them, see visual-test.ts)
# Screenshots are never compressed or cropped; display is raised to
# 1920x1080 when the runner allows it.
param(
    [Parameter(Mandatory = $true)][string]$Installer,
    [Parameter(Mandatory = $true)][string]$OutDir
)
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$report = [ordered]@{}

# Raise resolution for high-quality full-screen shots (best effort).
try {
    Add-Type -TypeDefinition @"
using System;using System.Runtime.InteropServices;
public class Disp{[DllImport("user32.dll")]public static extern int ChangeDisplaySettings(ref DEVMODE d,int f);
[StructLayout(LayoutKind.Sequential,CharSet=CharSet.Ansi)]public struct DEVMODE{[MarshalAs(UnmanagedType.ByValTStr,SizeConst=32)]public string n;public short v,s,sz,dr,DE;public int f,o,po,ps,sc,dup,dm,cl,fo,lf,pf,cm,pw,ph,df,fr,IC,IL,IT,IT2,IT3,IT4,IT5,IT6,IT7,IT8,IT9,IT10,IT11,IT12;}}
"@
    $dm = New-Object Disp+DEVMODE; $dm.sz = [Runtime.InteropServices.Marshal]::SizeOf($dm)
    $dm.pw = 1920; $dm.ph = 1080; $dm.f = 0x80000 -bor 0x100000
    $report.displayChange = [Disp]::ChangeDisplaySettings([ref]$dm, 0)
} catch { $report.displayChange = "failed: $_" }
Add-Type -AssemblyName System.Windows.Forms
$report.screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds.ToString()

# Silent install (NSIS per-user), then locate the exe.
Start-Process -FilePath $Installer -ArgumentList '/S' -Wait
$exe = @(
    "$env:LOCALAPPDATA\Programs\9PLAY\9PLAY.exe",
    "$env:ProgramFiles\9PLAY\9PLAY.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $exe) { throw 'installed 9PLAY.exe not found' }
$report.exe = $exe

# 1+2: hidden launch + startup registration.
$hidden = Start-Process -FilePath $exe -ArgumentList '--hidden' -PassThru
Start-Sleep -Seconds 20
$proc = Get-Process -Id $hidden.Id -ErrorAction SilentlyContinue
$report.hiddenAlive = [bool]$proc
$report.hiddenWindowHandle = if ($proc) { $proc.MainWindowHandle.ToInt64() } else { -1 }
$runKey = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -ErrorAction SilentlyContinue
$report.startupRegistration = ($runKey.PSObject.Properties |
    Where-Object { $_.Value -match '9PLAY' } |
    ForEach-Object { "$($_.Name)=$($_.Value)" }) -join '; '
if ($proc) { Stop-Process -Id $hidden.Id -Force }
Start-Sleep -Seconds 3

# 3: visual mode photographs everything and quits by itself.
$env:NINEPLAY_VISUAL_TEST_DIR = (Resolve-Path $OutDir).Path
$visual = Start-Process -FilePath $exe -PassThru
if (-not $visual.WaitForExit(180000)) {
    Stop-Process -Id $visual.Id -Force
    throw 'visual mode did not finish in 180s'
}
Remove-Item Env:NINEPLAY_VISUAL_TEST_DIR

$shots = Get-ChildItem $OutDir -Filter *.png
$report.shots = @($shots | ForEach-Object { "$($_.Name) $($_.Length)" })
$report | ConvertTo-Json | Set-Content (Join-Path $OutDir 'checks.json')
$report | ConvertTo-Json

if (-not $report.hiddenAlive) { throw 'hidden launch died' }
if ($report.hiddenWindowHandle -ne 0) { throw 'hidden launch showed a window' }
if ($report.startupRegistration -notmatch '--hidden') { throw 'startup registration missing --hidden' }
foreach ($required in 'section-home.png','section-matches.png','section-settings.png','tray-menu.png','notification-card.png') {
    $f = Join-Path $OutDir $required
    if (-not (Test-Path $f) -or (Get-Item $f).Length -lt 10000) { throw "missing/small screenshot: $required" }
}
Write-Host 'VISUAL TEST OK'
