# Run from a clean, reviewed Git clone, as an ordinary Windows user.
[CmdletBinding()]
param([switch]$BuildOnly)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if ($env:OS -ne 'Windows_NT' -or [Environment]::GetEnvironmentVariable('PROCESSOR_ARCHITECTURE') -ne 'AMD64') {
    throw 'Windows x64 and a 64-bit PowerShell are required.'
}
$root = Split-Path -Parent $PSScriptRoot
$work = Join-Path ([IO.Path]::GetTempPath()) ('agent-pub-' + [guid]::NewGuid().ToString('N'))
$target = Join-Path $env:LOCALAPPDATA 'Programs\Agent Pub'
if (!$BuildOnly -and (Test-Path -LiteralPath $target)) { throw "Already installed at $target. No changes made." }
$oldOptions = $env:NODE_OPTIONS
$oldPath = $env:NODE_PATH
Push-Location -LiteralPath $root
try {
    $changes = & git status --porcelain
    if ($LASTEXITCODE -ne 0 -or $changes) { throw 'Use a clean Git clone.' }
    New-Item -ItemType Directory -Path $work | Out-Null
    $zip = Join-Path $work 'node.zip'
    $name = 'node-v24.24.0-win-x64'
    $curl = Join-Path $env:SystemRoot 'System32\curl.exe'
    & $curl -q --fail --location --proto '=https' --proto-redir '=https' --max-time 300 --retry 2 -o $zip "https://nodejs.org/dist/v24.24.0/$name.zip"
    if ($LASTEXITCODE -ne 0 -or (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ne '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc') { throw 'Node checksum failed.' }
    $tar = Join-Path $env:SystemRoot 'System32\tar.exe'
    & $tar -xf $zip -C $work "$name/node.exe"
    if ($LASTEXITCODE -ne 0) { throw 'Node extraction failed.' }
    $node = Join-Path $work "$name\node.exe"
    if ((Get-AuthenticodeSignature -LiteralPath $node).Status -ne 'Valid') { throw 'Invalid Node signature.' }
    $env:NODE_OPTIONS = $null
    $env:NODE_PATH = $null
    & $node windows/build.mjs $zip
    if ($LASTEXITCODE -ne 0) { throw 'Packaging failed.' }
    $out = Join-Path $root 'dist\Agent Pub-win-x64'
    if (!$BuildOnly) {
        $parent = Split-Path -Parent $target
        [IO.Directory]::CreateDirectory($parent) | Out-Null
        $stage = Join-Path $parent ('AgentPub-' + [guid]::NewGuid().ToString('N'))
        try {
            Copy-Item -LiteralPath $out -Destination $stage -Recurse
            [IO.Directory]::Move($stage,$target)
        } finally {
            if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
        }
        $out = $target
    }
    Write-Host "Ready: $out\Agent Pub.exe"
} finally {
    $env:NODE_OPTIONS = $oldOptions
    $env:NODE_PATH = $oldPath
    Pop-Location
    if (Test-Path -LiteralPath $work) { Remove-Item -LiteralPath $work -Recurse -Force }
}
