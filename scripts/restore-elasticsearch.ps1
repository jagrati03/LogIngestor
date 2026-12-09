param(
    [Parameter(Mandatory = $true)]
    [ValidatePattern('^[a-zA-Z0-9._-]+$')]
    [string]$SnapshotName
)

$ErrorActionPreference = "Stop"

$baseUrl = "http://localhost:9200"
$repositoryName = "local_file_backups"
$restoredIndex = "restored_logs"

Write-Host "Checking Elasticsearch..."
$null = Invoke-RestMethod -Uri "$baseUrl/_cluster/health" -Method Get

Write-Host "Checking that '$restoredIndex' does not already exist..."
try {
    $null = Invoke-RestMethod -Uri "$baseUrl/$restoredIndex" -Method Get
    throw "Index '$restoredIndex' already exists. Do not overwrite it. Review or remove it deliberately before retrying."
} catch {
    if ($_.Exception.Response -and $_.Exception.Response.StatusCode.value__ -ne 404) {
        throw
    }
    if ($_.Exception.Message -like "*already exists*") {
        throw
    }
}

Write-Host "Restoring snapshot '$SnapshotName' into '$restoredIndex'..."
$restoreBody = @{
    indices = "logs"
    ignore_unavailable = $false
    include_global_state = $false
    rename_pattern = "^logs$"
    rename_replacement = $restoredIndex
} | ConvertTo-Json

$result = Invoke-RestMethod -Uri "$baseUrl/_snapshot/$repositoryName/$SnapshotName/_restore?wait_for_completion=true" -Method Post -ContentType "application/json" -Body $restoreBody

Write-Host "Restore request completed."
$result | ConvertTo-Json -Depth 10
Write-Host "Verify the restored index with:"
Write-Host "Invoke-RestMethod '$baseUrl/$restoredIndex/_count'"
