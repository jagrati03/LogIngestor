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

# Use braces around the variable so PowerShell does not treat the question mark
# as part of the variable name. Without braces, the query string can be malformed
# and Elasticsearch may create a snapshot named '=true' without waiting.
$snapshotUri = "$baseUrl/_snapshot/$repositoryName/${snapshotName}?wait_for_completion=true"
$result = Invoke-RestMethod -Uri $snapshotUri -Method Put -ContentType "application/json" -Body $snapshotBody

if (-not $result.snapshot) {
    throw "Elasticsearch did not return a completed snapshot response. Response: $($result | ConvertTo-Json -Depth 10 -Compress)"
}

if ($result.snapshot.state -ne "SUCCESS") {
    throw "Snapshot did not complete successfully. State: $($result.snapshot.state). Details: $($result.snapshot | ConvertTo-Json -Depth 10 -Compress)"
}

Write-Host "Backup completed successfully."
Write-Host "Snapshot: $($result.snapshot.snapshot)"
Write-Host "State: $($result.snapshot.state)"
Write-Host "Successful shards: $($result.snapshot.shards.successful)"
Write-Host "Failed shards: $($result.snapshot.shards.failed)"
Write-Host "Local folder: .\backups"
