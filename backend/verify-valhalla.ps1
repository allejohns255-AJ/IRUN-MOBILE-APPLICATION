param(
  [string]$Base = "http://localhost:8002",
  [int]$WaitSec = 300
)

$ErrorActionPreference = "Stop"
$deadline = (Get-Date).AddSeconds($WaitSec)

Write-Host "Waiting for Valhalla at $Base ..."
$ready = $false
while ((Get-Date) -lt $deadline) {
  try {
    $s = Invoke-RestMethod -Uri "$Base/status" -Method Get -TimeoutSec 5
    if ($s.version -or $s.status) { $ready = $true; Write-Host "Valhalla ready: $($s.version)"; break }
  } catch { }
  Start-Sleep -Seconds 5
}
if (-not $ready) { Write-Error "Valhalla did not become ready within ${WaitSec}s"; exit 1 }

$routeBody = '{"locations":[{"lat":-6.7924,"lon":39.2083,"type":"break"},{"lat":-6.7547,"lon":39.2602,"type":"break"}],"costing":"pedestrian","units":"kilometers"}'
try {
  $r = Invoke-RestMethod -Uri "$Base/route" -Method Post -ContentType "application/json" -Body $routeBody -TimeoutSec 60
  $s = $r.trip.summary
  Write-Host ("ROUTE OK: {0:N1} km, {1:N0} s, {2} maneuvers" -f $s.length, $s.time, $r.trip.legs[0].maneuvers.Count)
} catch { Write-Error "ROUTE FAILED: $($_.Exception.Message)"; exit 1 }

$traceBody = '{"shape":[{"lat":-6.7924,"lon":39.2083},{"lat":-6.7915,"lon":39.2092},{"lat":-6.7906,"lon":39.2100},{"lat":-6.7897,"lon":39.2109},{"lat":-6.7888,"lon":39.2118}],"costing":"pedestrian","shape_match":"map_snap","trace_options":{"max_search_radius":50},"units":"kilometers"}'
try {
  $t = Invoke-RestMethod -Uri "$Base/trace_route" -Method Post -ContentType "application/json" -Body $traceBody -TimeoutSec 60
  $pts = 0; $t.trip.legs | ForEach-Object { $pts += $_.shape.Length }
  Write-Host ("TRACE OK: {0} snapped shape pts, {1:N2} km" -f $pts, $t.trip.summary.length)
} catch { Write-Error "TRACE FAILED: $($_.Exception.Message)"; exit 1 }

Write-Host "VALHALLA VERIFICATION PASSED"