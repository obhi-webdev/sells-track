# MOAS Sales Track — one-click update
# Downloads-এ থাকা সবচেয়ে নতুন moas-sales-track-vNN.zip নিয়ে কোড বসায়, GitHub-এ push করে।
# Render-এ Auto-Deploy চালু থাকলে push হওয়ার সাথে সাথে সাইট নিজে আপডেট হয়ে যাবে।
$ErrorActionPreference = 'Stop'
$proj = $PSScriptRoot
Set-Location $proj
$zip = Get-ChildItem "$HOME\Downloads" -Filter 'moas-sales-track-v*.zip' -ErrorAction SilentlyContinue |
  Sort-Object { [int](($_.BaseName -replace '\D', '')) } -Descending | Select-Object -First 1
if (-not $zip) { Write-Host "Downloads-এ কোনো moas-sales-track-vNN.zip পাওয়া যায়নি" -ForegroundColor Red; Read-Host 'Enter চাপুন'; exit 1 }
$ver = $zip.BaseName -replace '.*-(v\d+)$', '$1'
$done = Join-Path $proj '.last-deployed'
if ((Test-Path $done) -and ((Get-Content $done) -eq $zip.Name)) {
  Write-Host "$ver আগেই বসানো হয়েছে। নতুন zip নামালে আবার চালান।" -ForegroundColor Yellow; Read-Host 'Enter চাপুন'; exit 0
}
Write-Host "আপডেট হচ্ছে: $($zip.Name)" -ForegroundColor Cyan
git pull --quiet
$tmp = Join-Path $env:TEMP "mst-$ver"
if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
Expand-Archive $zip.FullName $tmp -Force
Copy-Item "$tmp\moas-sales-track\*" $proj -Recurse -Force
$zip.Name | Set-Content $done
git add -A
git commit -m "$ver update" --quiet
git push --quiet
Write-Host "✓ $ver GitHub-এ চলে গেছে। ১–২ মিনিটের মধ্যে sells-track.onrender.com আপডেট হয়ে যাবে।" -ForegroundColor Green
Read-Host 'Enter চাপুন'
