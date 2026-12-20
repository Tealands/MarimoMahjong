param(
    [string]$PagesProject = 'shigers-mahjong-web',
    [switch]$ServerOnly,
    [switch]$WebOnly,
    [string]$WorkerUrl
)

$ErrorActionPreference = 'Continue'

function Update-DeployDocument {
    param(
        [string]$WorkerUrl,
        [string]$WebUrl
    )

    $deployDocument = Join-Path $PSScriptRoot 'docs\deploy.md'
    $existingWorkerUrl = ''
    $existingWebUrl = ''

    if (Test-Path $deployDocument -PathType Leaf) {
        $existingDocument = Get-Content $deployDocument -Raw
        $workerMatch = [regex]::Match(
            $existingDocument,
            '(?im)^- Worker(?: \([^)]*\))?:\s*(https://[^\s]+)'
        )
        $webMatch = [regex]::Match(
            $existingDocument,
            '(?im)^- Web(?: \([^)]*\))?:\s*(https://[^\s]+)'
        )
        if ($workerMatch.Success) {
            $existingWorkerUrl = $workerMatch.Groups[1].Value.TrimEnd('/')
        }
        if ($webMatch.Success) {
            $existingWebUrl = $webMatch.Groups[1].Value.TrimEnd('/')
        }
    }

    if (-not $WorkerUrl) {
        $WorkerUrl = $existingWorkerUrl
    }
    if (-not $WebUrl) {
        $WebUrl = $existingWebUrl
    }

    $WorkerUrl = $WorkerUrl.TrimEnd('/')
    $WebUrl = $WebUrl.TrimEnd('/')
    $updatedAt = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
    $workerUrlText = 'Not set'
    if ($WorkerUrl) {
        $workerUrlText = $WorkerUrl
    }
    $webUrlText = 'Not set'
    if ($WebUrl) {
        $webUrlText = $WebUrl
    }

    $lines = @(
        '# Deploy Public URLs',
        '',
        'This file contains only the latest public deployment URLs.',
        '',
        "- Updated at: $updatedAt",
        "- Worker (Cloudflare Workers): $workerUrlText",
        "- Web (Cloudflare Pages): $webUrlText"
    )

    Set-Content -Path $deployDocument -Value ($lines -join "`r`n") -Encoding UTF8
    Write-Host "Updated deploy URLs: $deployDocument" -ForegroundColor Green
}

function Invoke-GitCommitAndPush {
    if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
        throw 'git was not found. Install Git first.'
    }

    Push-Location $PSScriptRoot
    try {
        Write-Host 'Adding, committing, and pushing changes...' -ForegroundColor Cyan
        & git add .
        if ($LASTEXITCODE -ne 0) {
            throw 'git add . failed.'
        }

        & git commit -m "commit name"
        if ($LASTEXITCODE -ne 0) {
            throw 'git commit failed.'
        }

        & git push
        if ($LASTEXITCODE -ne 0) {
            throw 'git push failed.'
        }
    }
    finally {
        Pop-Location
    }
}

if (-not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) {
    throw 'npm was not found. Install Node.js and npm first.'
}

$serverDirectory = Join-Path $PSScriptRoot 'server'
$webDirectory = Join-Path $PSScriptRoot 'web'
if (-not (Test-Path (Join-Path $serverDirectory 'package.json') -PathType Leaf)) {
    throw "server/package.json was not found: $serverDirectory"
}
if (-not (Test-Path (Join-Path $webDirectory 'package.json') -PathType Leaf)) {
    throw "web/package.json was not found: $webDirectory"
}

$wranglerExecutable = Join-Path $serverDirectory 'node_modules\.bin\wrangler.cmd'

$wranglerConfigDirectory = Join-Path $env:TEMP 'wrangler-config'
New-Item -ItemType Directory -Path $wranglerConfigDirectory -Force | Out-Null
$env:XDG_CONFIG_HOME = $wranglerConfigDirectory

Push-Location $serverDirectory
try {
    if (-not (Test-Path (Join-Path $serverDirectory 'node_modules') -PathType Container)) {
        Write-Host 'Installing server dependencies...' -ForegroundColor Cyan
        & npm.cmd install
        if ($LASTEXITCODE -ne 0) {
            throw 'Server dependency installation failed.'
        }
    }

    if (-not (Test-Path $wranglerExecutable -PathType Leaf)) {
        throw "Wrangler was not found. Run npm install in the server directory first."
    }

    Write-Host 'Checking Cloudflare authentication...' -ForegroundColor Cyan
    $whoamiOutput = @(& $wranglerExecutable whoami 2>&1)
    $whoamiExitCode = $LASTEXITCODE
    $whoamiText = ($whoamiOutput | Out-String)

    if ($whoamiExitCode -ne 0 -or $whoamiText -match '(?i)not authenticated|unable to authenticate|login') {
        Write-Host 'Cloudflare login is required.' -ForegroundColor Yellow
        Write-Host 'Opening device authorization. Copy the verification URL and code shown below into your browser.' -ForegroundColor Yellow
        & $wranglerExecutable login --device
        if ($LASTEXITCODE -ne 0) {
            throw 'Cloudflare login failed.'
        }

        $whoamiOutput = @(& $wranglerExecutable whoami 2>&1)
        if ($LASTEXITCODE -ne 0) {
            throw 'Cloudflare authentication could not be verified after login.'
        }
    }

    if (-not $WebOnly) {
        Write-Host 'Deploying shigers-mahjong-server...' -ForegroundColor Cyan
        $deployOutput = @(& npm.cmd run deploy 2>&1)
        $deployExitCode = $LASTEXITCODE

        foreach ($line in $deployOutput) {
            Write-Host $line
        }

        if ($deployExitCode -ne 0) {
            throw "Deployment failed with exit code $deployExitCode."
        }

        $plainOutput = ($deployOutput | Out-String)
        $plainOutput = [regex]::Replace(
            $plainOutput,
            '[\u001B\u009B][[\\]()#;?]*(?:(?:(?:[a-zA-Z\d]*(?:;[-a-zA-Z\d/#&.:=?%@~_]+)*)?\u0007)|(?:(?:\d{1,4}(?:[;:]\d{0,4})*)?[\\dA-PR-TZcf-nq-uy=><~]))',
            ''
        )

        $workerUrlMatch = [regex]::Match(
            $plainOutput,
            'https://[A-Za-z0-9][A-Za-z0-9.-]*\.workers\.dev/?',
            [System.Text.RegularExpressions.RegexOptions]::IgnoreCase
        )

        if ($workerUrlMatch.Success) {
            $workerUrl = $workerUrlMatch.Value.TrimEnd('/')
            Write-Host ''
            Write-Host "Worker URL: $workerUrl" -ForegroundColor Green
        }
        else {
            throw 'Deployment succeeded, but the Worker URL could not be extracted from Wrangler output.'
        }
    }
}
finally {
    Pop-Location
}

if ($ServerOnly) {
    Update-DeployDocument -WorkerUrl $workerUrl
    Invoke-GitCommitAndPush

    exit 0
}

if (-not $workerUrl) {
    $workerUrl = $WorkerUrl
}
if (-not $workerUrl) {
    throw 'Worker URL is required when using -WebOnly. Pass -WorkerUrl "https://..." .'
}

$workerUrl = $workerUrl.TrimEnd('/')
$workerSocketUrl = $workerUrl
if ($workerSocketUrl.StartsWith('https://', [System.StringComparison]::OrdinalIgnoreCase)) {
    $workerSocketUrl = 'wss://' + $workerSocketUrl.Substring(8)
}
elseif ($workerSocketUrl.StartsWith('http://', [System.StringComparison]::OrdinalIgnoreCase)) {
    $workerSocketUrl = 'ws://' + $workerSocketUrl.Substring(7)
}
if (-not $workerSocketUrl.EndsWith('/lobby/ws', [System.StringComparison]::OrdinalIgnoreCase)) {
    $workerSocketUrl += '/lobby/ws'
}

Push-Location $webDirectory
try {
    if (-not (Test-Path (Join-Path $webDirectory 'node_modules') -PathType Container)) {
        Write-Host 'Installing web dependencies...' -ForegroundColor Cyan
        & npm.cmd install
        if ($LASTEXITCODE -ne 0) {
            throw 'Web dependency installation failed.'
        }
    }

    Write-Host 'Building shigers-mahjong-web...' -ForegroundColor Cyan
    $env:VITE_LOBBY_WS_URL = $workerSocketUrl
    & npm.cmd run build
    if ($LASTEXITCODE -ne 0) {
        throw 'Web build failed.'
    }

    Write-Host 'Creating Cloudflare Pages project if needed...' -ForegroundColor Cyan
    $createOutput = @(& $wranglerExecutable pages project create $PagesProject --production-branch main 2>&1)
    $createExitCode = $LASTEXITCODE
    $createText = ($createOutput | Out-String)
    foreach ($line in $createOutput) {
        Write-Host $line
    }
    $projectAlreadyExists = $createText -match '(?i)(already exists|has already been created|8000002)'
    if ($createExitCode -ne 0 -and -not $projectAlreadyExists) {
        throw 'Cloudflare Pages project creation failed.'
    }
    if ($projectAlreadyExists) {
        Write-Host "Cloudflare Pages project '$PagesProject' already exists. Continuing with deployment." -ForegroundColor Yellow
    }

    Write-Host 'Deploying shigers-mahjong-web to Cloudflare Pages...' -ForegroundColor Cyan
    $pagesOutput = @(& $wranglerExecutable pages deploy dist --project-name $PagesProject --branch main 2>&1)
    $pagesExitCode = $LASTEXITCODE
    foreach ($line in $pagesOutput) {
        Write-Host $line
    }
    if ($pagesExitCode -ne 0) {
        throw 'Cloudflare Pages deployment failed.'
    }

    $pagesText = ($pagesOutput | Out-String)
    $pagesUrlMatch = [regex]::Match(
        $pagesText,
        'https://[A-Za-z0-9][A-Za-z0-9.-]*\.pages\.dev/?',
        [System.Text.RegularExpressions.RegexOptions]::IgnoreCase
    )
    if ($pagesUrlMatch.Success) {
        $pagesUrl = $pagesUrlMatch.Value.TrimEnd('/')
        Write-Host ''
        Write-Host "Web URL: $pagesUrl" -ForegroundColor Green
    }
    else {
        $pagesUrl = "https://$PagesProject.pages.dev"
        Write-Host ''
        Write-Host "Pages project deployed: $pagesUrl" -ForegroundColor Green
    }
}
finally {
    Remove-Item Env:VITE_LOBBY_WS_URL -ErrorAction SilentlyContinue
    Pop-Location
}

Update-DeployDocument -WorkerUrl $workerUrl -WebUrl $pagesUrl
Invoke-GitCommitAndPush