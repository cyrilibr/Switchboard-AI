# Sets up (first time only) and starts Switchboard AI on this computer. Needs Python 3.12.
#   .\scripts\start.ps1 [-Port 8321] [-NoBrowser]
param([int]$Port = 8321, [switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$py = Join-Path $root '.venv\Scripts\python.exe'
$lock = Join-Path $root 'requirements.txt'
$stamp = Join-Path $root '.venv\installed.txt'

function Stop-WithHelp([string]$Message) { Write-Host ''; Write-Host $Message -ForegroundColor Yellow; exit 1 }
# Runs a program quietly and reports only whether it worked. Windows PowerShell treats any error text as a failure otherwise.
function Test-Run([string]$Program, [string[]]$Arguments) {
    $old = $ErrorActionPreference; $ErrorActionPreference = 'SilentlyContinue'
    try { & $Program @Arguments 2>$null | Out-Null; return $LASTEXITCODE -eq 0 } catch { return $false } finally { $ErrorActionPreference = $old }
}

if (-not (Test-Path (Join-Path $root 'web\dist\index.html'))) { Stop-WithHelp 'The web pages are missing (web\dist). Unzip the whole package again, or build them: npm --prefix web ci, then npm --prefix web run build.' }
if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) { Stop-WithHelp "Port $Port is already in use. Switchboard may be running in another window. Otherwise choose another port: .\scripts\start.ps1 -Port 8322" }

$want = (Get-FileHash $lock).Hash
$mine = Test-Path $stamp  # only an environment this script made may be replaced
$same = (-not $mine) -or ((Get-Content $stamp -Raw).Trim() -eq $want)
$ready = (Test-Path $py) -and $same -and (Test-Run $py @('-c', 'import fastapi, numpy, scipy, uvicorn'))
if (-not $ready -and -not $mine -and (Test-Path (Join-Path $root '.venv'))) { Stop-WithHelp 'The folder .venv exists, was not made by this script and does not work. Repair it or move it away, then run this again.' }
if (-not $ready) {
    $check = 'import sys; sys.exit(sys.version_info[:2] != (3, 12))'
    $base = $null
    foreach ($c in @(@('py', '-3.12'), @('python'), @('python3.12'))) {
        $extra = @($c | Select-Object -Skip 1)
        if ((Get-Command $c[0] -ErrorAction SilentlyContinue) -and (Test-Run $c[0] ($extra + @('-c', $check)))) { $base = $c; break }
    }
    if (-not $base) { Stop-WithHelp 'Python 3.12 was not found. Install it from https://www.python.org/downloads/ and run this again. The offline demo works without Python.' }
    Write-Host 'First start: setting up a private Python environment in this folder. This needs the internet and takes a minute or two.'
    $extra = @($base | Select-Object -Skip 1)
    & $base[0] @extra -m venv --clear (Join-Path $root '.venv')
    if ($LASTEXITCODE -ne 0) { Stop-WithHelp 'Python could not create its environment. Check that you can write to this folder and that the disk has 300 MB free.' }
    Set-Content -Path $stamp -Value 'incomplete' -Encoding ascii
    $ErrorActionPreference = 'Continue'
    & $py -m pip install --disable-pip-version-check --no-input --quiet --only-binary=:all: --require-hashes -r $lock
    $code = $LASTEXITCODE; $ErrorActionPreference = 'Stop'
    if ($code -ne 0) { Stop-WithHelp 'The packages could not be installed. The message above says why. Most often the network is off or a proxy blocks pypi.org. Nothing else on this computer was changed, so you can simply run this again.' }
    Set-Content -Path $stamp -Value $want -Encoding ascii
}

$url = "http://127.0.0.1:$Port"
Write-Host "Switchboard AI is starting at $url"
Write-Host 'Keep this window open. Press Ctrl+C or close it to stop.'
if (-not $NoBrowser) {
    # Opens the page once the server answers, without holding up the server itself.
    Start-Process powershell.exe -WindowStyle Hidden -ArgumentList '-NoProfile', '-Command', "for (`$i = 0; `$i -lt 60; `$i++) { try { Invoke-WebRequest -UseBasicParsing '$url/api/health' | Out-Null; Start-Process '$url'; break } catch { Start-Sleep -Milliseconds 500 } }"
}
Push-Location $root
try { & $py -m switchboard.api.main --port $Port } finally { Pop-Location }
exit $LASTEXITCODE
