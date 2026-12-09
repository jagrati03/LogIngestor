param(
    [ValidateRange(1, 1000)]
    [int]$Keep = 7,

    [switch]$Delete
)

$ErrorActionPreference = "Stop"

$baseUrl = "http://localhost:9200"
$repositoryName = "local_file_backups"

Write-Host "Checking Elasticsearch..."
$null = Invoke-RestMethod -Uri "$baseUrl/_cluster/health" -Method Get

Write-Host "Reading snapshots from repository '$repositoryName'..."
$snapshotUri = "$baseUrl/_snapshot/$repositoryName/_all"
$response = Invoke-RestMethod -Uri $snapshotUri -Method Get

$snapshots = @($response.snapshots)
if ($snapshots.Count -eq 0) {
    Write-Host "No snapshots found. Nothing to do."
    return
}

$successfulSnapshots = @(
    $snapshots |
        Where-Object { $_.state -eq "SUCCESS" } |
        Sort-Object -Property start_time_in_millis -Descending
)

$otherSnapshots = @($snapshots | Where-Object { $_.state -ne "SUCCESS" })

if ($successfulSnapshots.Count -eq 0) {
    Write-Warning "No successful snapshots were found. No snapshots will be deleted."
    if ($otherSnapshots.Count -gt 0) {
        Write-Host "Non-successful snapshots are left untouched:"
        $otherSnapshots | ForEach-Object {
            Write-Host "  $($_.snapshot) [$($_.state)]"
        }
    }
    return
}

$keepSnapshots = @($successfulSnapshots | Select-Object -First $Keep)
$deleteCandidates = @($successfulSnapshots | Select-Object -Skip $Keep)

Write-Host ""
Write-Host "Retention policy: keep latest $Keep successful snapshot(s)."
Write-Host "Successful snapshots found: $($successfulSnapshots.Count)"
Write-Host "Snapshots to keep: $($keepSnapshots.Count)"
Write-Host "Older successful snapshots eligible for deletion: $($deleteCandidates.Count)"

Write-Host ""
Write-Host "Snapshots that will be kept:"
$keepSnapshots | ForEach-Object {
    Write-Host "  $($_.snapshot) [$($_.state)]"
}

if ($otherSnapshots.Count -gt 0) {
    Write-Host ""
    Write-Host "Non-successful snapshots (left untouched):"
    $otherSnapshots | ForEach-Object {
        Write-Host "  $($_.snapshot) [$($_.state)]"
    }
}

if ($deleteCandidates.Count -eq 0) {
    Write-Host ""
    Write-Host "No snapshots need to be removed."
    return
}

Write-Host ""
Write-Host "Deletion candidates:"
$deleteCandidates | ForEach-Object {
    Write-Host "  $($_.snapshot) [$($_.state)]"
}

if (-not $Delete) {
    Write-Host ""
    Write-Host "PREVIEW ONLY: no snapshots were deleted."
    Write-Host "Review the list, then run with -Delete to remove these candidates."
    return
}

Write-Host ""
Write-Warning "Delete mode enabled. The snapshots listed above will be deleted."
foreach ($snapshot in $deleteCandidates) {
    $escapedName = [uri]::EscapeDataString([string]$snapshot.snapshot)
    $deleteUri = "$baseUrl/_snapshot/$repositoryName/$escapedName"

    Write-Host "Deleting snapshot '$($snapshot.snapshot)'..."
    $null = Invoke-RestMethod -Uri $deleteUri -Method Delete
    Write-Host "Deleted: $($snapshot.snapshot)"
}

Write-Host ""
Write-Host "Retention cleanup completed. Kept $($keepSnapshots.Count) successful snapshot(s)."
