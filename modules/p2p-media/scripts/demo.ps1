#requires -Version 5.1
[CmdletBinding()]
param(
    [switch]$Synthetic,
    [string]$SourceId = '',
    [switch]$NoBrowser,
    [string]$Dist = ''
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$distPath = if ($Dist) { [IO.Path]::GetFullPath($Dist) } else { Join-Path $root 'dist' }
$python = (Get-Command python -ErrorAction Stop).Source
$argsList = @((Join-Path $root 'tests\demo_session.py'), '--dist', $distPath)
if ($Synthetic) { $argsList += '--synthetic' }
if ($SourceId) { $argsList += @('--source-id', $SourceId) }
if ($NoBrowser) { $argsList += '--no-browser' }
& $python -u @argsList
exit $LASTEXITCODE
