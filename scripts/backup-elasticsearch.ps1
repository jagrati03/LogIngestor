$ErrorActionPreference = "Stop"

$baseUrl = "http://localhost:9200"
$repositoryName = "local_file_backups"
$snapshotName = "logs-$(Get-Date -Format 'yyyyMMdd-HHmmss')"

Write-Host "Checking Elasticsearch..."
$null = Invoke-RestMethod -Uri "$baseUrl/_cluster/health" -Method Get

Write-Host "Registering snapshot repository..."
$repositoryBody = @{
    type = "fs"
    settings = @{
        location = "/usr/share/elasticsearch/backups"
        compress = $true
    }
} | ConvertTo-Json -Depth 5

Invoke-RestMethod -Uri "$baseUrl/_snapshot/$repositoryName" -Method Put -ContentType "application/json" -Body $repositoryBody | Out-Null

Write-Host "Creating snapshot '$snapshotName'..."
$snapshotBody = @{
    indices = "logs"
    ignore_unavailable = $true
    include_global_state = $false
} | ConvertTo-Json

$result = Invoke-RestMethod -Uri "$baseUrl/_snapshot/$repositoryName/$snapshotName?wait_for_completion=true" -Method Put -ContentType "application/json" -Body $snapshotBody

if ($result.snapshot.state -ne "SUCCESS") {
    throw "Snapshot did not complete successfully. State: $($result.snapshot.state)"
}

Write-Host "Backup completed successfully."
Write-Host "Snapshot: $($result.snapshot.snapshot)"
Write-Host "State: $($result.snapshot.state)"
Write-Host "Local folder: .\backups"
