<#
.SYNOPSIS
  Runs the browser suite (frontend/e2e) against a throw-away instance of the app.

.DESCRIPTION
  1. Builds the UI and publishes the backend into a temp folder outside the repository
     (the backend sources are copied first, so a parallel build in the repository cannot interfere).
  2. Starts the fake Plex server (fixtures/fake-plex.mjs) on a free port of 127.0.0.1 and the app on
     127.0.0.1:<Port> with a fresh, empty config folder. Nothing listens on a public interface.
  3. Runs `playwright test` in the official Playwright image (same version as @playwright/test), which reaches
     both through host.docker.internal.
  4. Stops the two processes it started and removes the config folder.

  Requirements: Node, the .NET SDK, Docker. `npm ci` must have been run in frontend/.

.PARAMETER Port
  Port of the app instance (default 5282).

.PARAMETER SkipBuild
  Reuse the UI and backend builds of the previous run (same temp folder).

.PARAMETER SkipBackendBuild
  Rebuild the UI but reuse the published backend of the previous run.

.PARAMETER Clean
  Also delete the build folder at the end.

.PARAMETER PlaywrightArgs
  Everything else goes to `playwright test`, e.g. `e2e/auth.spec.ts` or `--grep "live validation"`.

.EXAMPLE
  ./frontend/e2e/run.ps1
  ./frontend/e2e/run.ps1 -SkipBuild e2e/layout.spec.ts
#>
[CmdletBinding(PositionalBinding = $false)]
param(
    [int]$Port = 5282,
    [switch]$SkipBuild,
    [switch]$SkipBackendBuild,
    [switch]$Clean,
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$PlaywrightArgs = @()
)

$ErrorActionPreference = 'Stop'

$Frontend = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$Repo = (Resolve-Path (Join-Path $Frontend '..')).Path
$PlaywrightVersion = (Get-Content (Join-Path $Frontend 'package.json') -Raw | ConvertFrom-Json).devDependencies.'@playwright/test'
$Image = "mcr.microsoft.com/playwright:v$PlaywrightVersion-noble"

$Work = Join-Path ([IO.Path]::GetTempPath()) 'plex-auto-remover-e2e'
$Build = Join-Path $Work 'build'
$App = Join-Path $Build 'app'
$Config = Join-Path $Work ("config-" + [guid]::NewGuid().ToString('N').Substring(0, 8))
$Logs = Join-Path $Work 'logs'
New-Item -ItemType Directory -Force -Path $Work, $Logs | Out-Null

function Test-PortFree([int]$p) {
    $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, $p)
    try { $listener.Start(); return $true } catch { return $false } finally { $listener.Stop() }
}

function Stop-Tree([System.Diagnostics.Process]$proc) {
    if ($null -ne $proc -and -not $proc.HasExited) {
        & taskkill /PID $proc.Id /T /F | Out-Null
    }
}

if (-not (Test-PortFree $Port)) {
    throw "Port $Port is already in use. Choose another one with -Port; this script only stops processes it started itself."
}

# ---------------------------------------------------------------- build
$haveApp = Test-Path (Join-Path $App 'PlexAutoRemover.dll')
if (-not $SkipBuild -or -not $haveApp) {
    Write-Host '== Building the UI'
    Push-Location $Frontend
    try {
        & npx tsc -b
        if ($LASTEXITCODE -ne 0) { throw 'tsc failed' }
        & npx vite build --outDir (Join-Path $Build 'ui') --emptyOutDir
        if ($LASTEXITCODE -ne 0) { throw 'vite build failed' }
    } finally { Pop-Location }

    if (-not $SkipBackendBuild -or -not $haveApp) {
        Write-Host '== Publishing the backend'
        $Src = Join-Path $Build 'backend-src'
        if (Test-Path $Src) { Remove-Item $Src -Recurse -Force }
        & robocopy (Join-Path $Repo 'backend') $Src /E /XD bin obj /NFL /NDL /NJH /NJS /NP | Out-Null
        if ($LASTEXITCODE -ge 8) { throw 'robocopy failed' }
        if (Test-Path $App) { Remove-Item $App -Recurse -Force }
        & dotnet publish (Join-Path $Src 'PlexAutoRemover.csproj') -c Release -o $App --nologo -v quiet
        if ($LASTEXITCODE -ne 0) { throw 'dotnet publish failed' }
    }

    $wwwroot = Join-Path $App 'wwwroot'
    if (Test-Path $wwwroot) { Remove-Item $wwwroot -Recurse -Force }
    Copy-Item (Join-Path $Build 'ui') $wwwroot -Recurse
    $manuals = Join-Path $App 'docs/handbuch'
    New-Item -ItemType Directory -Force -Path $manuals | Out-Null
    Copy-Item (Join-Path $Repo 'docs/handbuch/*.pdf') $manuals -ErrorAction SilentlyContinue
    Copy-Item (Join-Path $Repo 'version.txt') $App -ErrorAction SilentlyContinue
}

$plex = $null
$backend = $null
$exit = 1
try {
    # ------------------------------------------------------------ fake Plex
    Write-Host '== Starting the fake Plex server'
    $plexOut = Join-Path $Logs 'fake-plex.out.log'
    $plexErr = Join-Path $Logs 'fake-plex.err.log'
    Remove-Item $plexOut, $plexErr -ErrorAction SilentlyContinue
    $plex = Start-Process -FilePath 'node' -ArgumentList @((Join-Path $PSScriptRoot 'fixtures/fake-plex.mjs'), '0') `
        -RedirectStandardOutput $plexOut -RedirectStandardError $plexErr -WindowStyle Hidden -PassThru
    $plexPort = 0
    for ($i = 0; $i -lt 50 -and $plexPort -eq 0; $i++) {
        Start-Sleep -Milliseconds 200
        if (Test-Path $plexOut) {
            $m = [regex]::Match((Get-Content $plexOut -Raw), 'listening (\d+)')
            if ($m.Success) { $plexPort = [int]$m.Groups[1].Value }
        }
    }
    if ($plexPort -eq 0) { throw "The fake Plex server did not start. See $plexErr" }

    # ------------------------------------------------------------ app
    Write-Host "== Starting the app on 127.0.0.1:$Port (fresh config folder)"
    New-Item -ItemType Directory -Force -Path $Config | Out-Null
    $appOut = Join-Path $Logs 'app.out.log'
    $appErr = Join-Path $Logs 'app.err.log'
    $saved = @{ CONFIG_DIR = $env:CONFIG_DIR; ALLOWED_HOSTS = $env:ALLOWED_HOSTS; ASPNETCORE_ENVIRONMENT = $env:ASPNETCORE_ENVIRONMENT }
    $env:CONFIG_DIR = $Config
    $env:ALLOWED_HOSTS = 'localhost,127.0.0.1,host.docker.internal'
    $env:ASPNETCORE_ENVIRONMENT = 'Production'
    try {
        $backend = Start-Process -FilePath 'dotnet' -ArgumentList @('PlexAutoRemover.dll', '--urls', "http://127.0.0.1:$Port") `
            -WorkingDirectory $App -RedirectStandardOutput $appOut -RedirectStandardError $appErr -WindowStyle Hidden -PassThru
    } finally {
        foreach ($k in $saved.Keys) { [Environment]::SetEnvironmentVariable($k, $saved[$k]) }
    }

    $ready = $false
    for ($i = 0; $i -lt 120 -and -not $ready; $i++) {
        Start-Sleep -Milliseconds 500
        if ($backend.HasExited) { throw "The app exited early. See $appErr" }
        try {
            $r = Invoke-WebRequest -Uri "http://127.0.0.1:$Port/api/health" -UseBasicParsing -TimeoutSec 2
            $ready = ($r.StatusCode -eq 200)
        } catch { $ready = $false }
    }
    if (-not $ready) { throw "The app did not become healthy. See $appErr" }

    $codeFile = Join-Path $Config 'setup-code.txt'
    for ($i = 0; $i -lt 40 -and -not (Test-Path $codeFile); $i++) { Start-Sleep -Milliseconds 250 }
    if (-not (Test-Path $codeFile)) { throw "No setup-code.txt appeared in the config folder." }
    $setupCode = (Get-Content $codeFile -Raw).Trim()

    # ------------------------------------------------------------ tests
    Write-Host "== Running Playwright in $Image"
    $dockerArgs = @(
        'run', '--rm', '--ipc=host',
        '-v', "${Frontend}:/work", '-w', '/work',
        '-e', "E2E_BASE_URL=http://host.docker.internal:$Port",
        '-e', "E2E_SETUP_CODE=$setupCode",
        '-e', "E2E_PLEX_URL=http://127.0.0.1:$plexPort",
        '-e', "E2E_FAKE_PLEX_CONTROL=http://host.docker.internal:$plexPort",
        '-e', 'CI=1',
        $Image,
        'node', 'node_modules/@playwright/test/cli.js', 'test', '-c', 'e2e/playwright.config.ts'
    ) + $PlaywrightArgs
    & docker @dockerArgs
    $exit = $LASTEXITCODE
} finally {
    Write-Host '== Cleaning up'
    Stop-Tree $backend
    Stop-Tree $plex
    if (Test-Path $Config) { Remove-Item $Config -Recurse -Force -ErrorAction SilentlyContinue }
    if ($Clean -and (Test-Path $Work)) { Remove-Item $Work -Recurse -Force -ErrorAction SilentlyContinue }
}
exit $exit
