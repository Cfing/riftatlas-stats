# Publishes this folder to an EMPTY GitHub repository you created (no README / licence / .gitignore).
#   .\dev\publish.ps1 -Repo owner/riftatlas-stats
# Uses your normal git credentials (Git Credential Manager). Stores the project URL in the manifest so the
# "Report on GitHub" button in the capture-problem banner knows where to point.
param([Parameter(Mandatory = $true)][string]$Repo)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
$url = "https://github.com/$Repo"

$m = Get-Content manifest.json -Raw | ConvertFrom-Json
$m | Add-Member -NotePropertyName homepage_url -NotePropertyValue $url -Force
[IO.File]::WriteAllText("$PWD\manifest.json", ($m | ConvertTo-Json -Depth 20), (New-Object System.Text.UTF8Encoding($false)))
$p = Get-Content package.json -Raw | ConvertFrom-Json
$p | Add-Member -NotePropertyName repository -NotePropertyValue @{ type = 'git'; url = "git+$url.git" } -Force
$p | Add-Member -NotePropertyName homepage -NotePropertyValue $url -Force
[IO.File]::WriteAllText("$PWD\package.json", ($p | ConvertTo-Json -Depth 20), (New-Object System.Text.UTF8Encoding($false)))

npm test
if ($LASTEXITCODE -ne 0) { throw 'tests failed' }
npm run pack
git add -A
git commit -m "Set project URL"
git branch -M main
if (-not (git remote)) { git remote add origin "$url.git" }
git push -u origin main
$tag = "v$($m.version)"
git tag $tag
git push origin $tag
Write-Host "Published: $url  (attach dist\riftatlas-stats-$($m.version).zip to a release for downloads)"
