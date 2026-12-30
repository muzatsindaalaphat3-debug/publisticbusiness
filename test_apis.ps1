# API Test Script for Publistic Business
Write-Host "=== Testing Publistic Business APIs ===" -ForegroundColor Cyan

# Health check
Write-Host "Testing GET /api/health ..." -NoNewline
try {
    $wc = New-Object System.Net.WebClient
    $result = $wc.DownloadString('http://localhost:3000/api/health')
    Write-Host " PASS" -ForegroundColor Green
    Write-Host "Response: $result" -ForegroundColor Gray
} catch {
    Write-Host " FAIL" -ForegroundColor Red
    Write-Host "Error: $_" -ForegroundColor Gray
}

# Register test
Write-Host "Testing POST /api/auth/register ..." -NoNewline
try {
    $wc = New-Object System.Net.WebClient
    $wc.Headers["Content-Type"] = "application/json"
    $body = "{`"email`":`"demo@publistic.rw`",`"password`":`"demo123`",`"name`":`"Demo User`"}"
    $result = $wc.UploadString('http://localhost:3000/api/auth/register', 'POST', $body)
    Write-Host " PASS" -ForegroundColor Green
    Write-Host "Response: $result" -ForegroundColor Gray
} catch {
    Write-Host " FAIL" -ForegroundColor Red
    Write-Host "Error: $_" -ForegroundColor Gray
}

# Login test
Write-Host "Testing POST /api/auth/login ..." -NoNewline
try {
    $wc = New-Object System.Net.WebClient
    $wc.Headers["Content-Type"] = "application/json"
    $body = "{`"email`":`"demo@publistic.rw`",`"password`":`"demo123`"}"
    $result = $wc.UploadString('http://localhost:3000/api/auth/login', 'POST', $body)
    Write-Host " PASS" -ForegroundColor Green
    Write-Host "Response: $result" -ForegroundColor Gray
} catch {
    Write-Host " FAIL" -ForegroundColor Red
    Write-Host "Error: $_" -ForegroundColor Gray
}

Write-Host "`n=== API Tests Complete ===" -ForegroundColor Cyan