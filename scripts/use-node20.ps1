# Prepend repo-bundled Node 20 to PATH for this PowerShell session.
# Usage:  . .\scripts\use-node20.ps1
$nodeDir = Join-Path $PSScriptRoot ".." ".tools" "node-v20.18.0-win-x64" | Resolve-Path -ErrorAction SilentlyContinue
if (-not $nodeDir) {
  Write-Error "Bundled Node not found. Run once from repo root: npm run setup:node"
  return
}
$env:Path = "$nodeDir;$env:Path"
Write-Host "Using Node: $(node --version) at $nodeDir" -ForegroundColor Green
