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
$serverArguments = @('-NoExit', '-Command', '& npm.cmd run dev')
$webArguments = @('-NoExit', '-Command', '& npm.cmd run dev -- --open /debug.html')
Start-Process -FilePath $shell -ArgumentList $serverArguments -WorkingDirectory $server
Start-Process -FilePath $shell -ArgumentList $webArguments -WorkingDirectory $web
Write-Host 'Started server and web in separate windows. The web server will open the four-player debug view.'
