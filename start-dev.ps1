$ErrorActionPreference = 'Stop'

if (-not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) {
    throw 'npm was not found. Install Node.js and npm first.'
}

$server = Join-Path $PSScriptRoot 'server'
$web = Join-Path $PSScriptRoot 'web'
foreach ($directory in @($server, $web)) {
    if (-not (Test-Path (Join-Path $directory 'node_modules') -PathType Container)) {
        throw "Dependencies are missing in $directory. Run npm install in that directory first."
    }
}

$shell = (Get-Process -Id $PID).Path
$arguments = @('-NoExit', '-Command', '& npm.cmd run dev')
Start-Process -FilePath $shell -ArgumentList $arguments -WorkingDirectory $server
Start-Process -FilePath $shell -ArgumentList $arguments -WorkingDirectory $web
Write-Host 'Started server and web in separate windows. Check each window for startup status and the web URL.'
