$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
  New-Item -ItemType Directory -Force .local | Out-Null
  & g++ -std=c++20 -O2 -Wall -Wextra -static -static-libgcc -static-libstdc++ src/native.cpp -o .local/surface.exe -lgdi32 -luser32 -ldxgi -ld3d11 -lpsapi
  if ($LASTEXITCODE -ne 0) { throw 'Native build failed' }
} finally { Pop-Location }
