$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

npm run tauri build -- --bundles nsis
if ($LASTEXITCODE -ne 0) { throw 'Tauri Windows build failed.' }

$outputDirectory = Join-Path $root 'outputs'
New-Item -ItemType Directory -Force -Path $outputDirectory | Out-Null
$installerDirectory = Join-Path $root 'src-tauri/target/release/bundle/nsis'
$installer = Get-ChildItem -LiteralPath $installerDirectory -Filter '*.exe' | Select-Object -First 1
if (-not $installer) { throw 'The NSIS installer was not generated.' }
Copy-Item -LiteralPath $installer.FullName -Destination (Join-Path $outputDirectory 'NetScope-Setup-x64.exe') -Force
Copy-Item -LiteralPath (Join-Path $root 'src-tauri/target/release/netscope.exe') -Destination (Join-Path $outputDirectory 'NetScope-Portable.exe') -Force
Copy-Item -LiteralPath (Join-Path $root 'src-tauri/icons/icon.ico') -Destination (Join-Path $outputDirectory 'NetScope.ico') -Force
Write-Output "Release files copied to $outputDirectory"
