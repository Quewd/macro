# Install Quewd Desktop (`quewd-desktop`), Quewd's agent daemon, on Windows:
#
#   irm https://quewd.com/download/quewd-desktop/install.ps1 | iex
#
# A running quewd-desktop downloads updates itself and uses them from its next
# launch; run this again to update right away.
#
# The install folder holds quewd-desktop.exe, a launcher that runs the newest
# versions\<tag>\quewd-desktop-core.exe. The folder is added to the user PATH once.
#
#   QUEWD_DESKTOP_VERSION       a release tag to install (v2026.10.18.0); default latest
#   QUEWD_DESKTOP_INSTALL_DIR   the install folder; default %LOCALAPPDATA%\Programs\quewd-desktop
#   QUEWD_DESKTOP_UPDATE_SOURCE a mirror (URL or folder) holding latest.json and the
#                        release archives, instead of quewd.com

# A script block, so `irm | iex` leaves no variables behind in the caller's
# session and a failure does not close it.
& {
    $ErrorActionPreference = 'Stop'
    $ProgressPreference = 'SilentlyContinue'
    # Windows PowerShell 5.1 may still default to TLS 1.0, which quewd.com refuses.
    [Net.ServicePointManager]::SecurityProtocol =
        [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

    $base = 'https://quewd.com/download/quewd-desktop'
    $installDir = if ($env:QUEWD_DESKTOP_INSTALL_DIR) { $env:QUEWD_DESKTOP_INSTALL_DIR }
        else { Join-Path $env:LOCALAPPDATA 'Programs\quewd-desktop' }
    $version = if ($env:QUEWD_DESKTOP_VERSION) { $env:QUEWD_DESKTOP_VERSION } else { 'latest' }
    $source = if ($env:QUEWD_DESKTOP_UPDATE_SOURCE) { $env:QUEWD_DESKTOP_UPDATE_SOURCE.TrimEnd('/', '\') } else { $base }

    if (-not [Environment]::Is64BitOperatingSystem) {
        throw 'quewd-desktop install: 64-bit Windows is required'
    }

    # A URL, or a file in a folder mirror.
    function Get-File($from, $to) {
        if ($from -match '^https?://') {
            Invoke-WebRequest -UseBasicParsing -Uri $from -OutFile $to
        } else {
            Copy-Item -LiteralPath $from -Destination $to
        }
    }

    $work = Join-Path ([IO.Path]::GetTempPath()) ([Guid]::NewGuid())
    New-Item -ItemType Directory -Path $work | Out-Null
    try {
        # The x86_64 build also runs on Windows on Arm, under emulation.
        if ($version -eq 'latest') {
            $manifest = Join-Path $work 'latest.json'
            Get-File "$source/latest.json" $manifest
            $version = (Get-Content $manifest -Raw | ConvertFrom-Json).tag_name
            if (-not $version) { throw "quewd-desktop install: $source/latest.json names no tag_name" }
        }
        $asset = "quewd-desktop-$version-windows-x86_64.zip"
        $url = "$source/$asset"

        Write-Host "Downloading $url"
        $archive = Join-Path $work $asset
        Get-File $url $archive
        Get-File "$url.sha256" "$archive.sha256"

        $expected = ((Get-Content "$archive.sha256" -Raw).Trim() -split '\s+')[0]
        $actual = (Get-FileHash $archive -Algorithm SHA256).Hash
        if ($actual -ne $expected) { throw "quewd-desktop install: checksum mismatch for $asset" }

        Expand-Archive -Path $archive -DestinationPath $work -Force
        $binary = Join-Path $work 'quewd-desktop.exe'
        # The binary names its own release: `quewd-desktop v2026.10.18.0`.
        $tag = ((& $binary --version) -split '\s+')[-1]
        if ($tag -notmatch '^v\d') { throw "quewd-desktop install: unexpected version '$tag'" }

        $versionDir = Join-Path $installDir "versions\$tag"
        New-Item -ItemType Directory -Path $versionDir -Force | Out-Null
        Copy-Item $binary (Join-Path $versionDir 'quewd-desktop-core.exe') -Force

        # The launcher is the same binary. A running launcher cannot be
        # overwritten, but it can be renamed aside; the next install removes it.
        $launcher = Join-Path $installDir 'quewd-desktop.exe'
        Remove-Item "$launcher.old" -Force -ErrorAction SilentlyContinue
        if (Test-Path $launcher) {
            Move-Item $launcher "$launcher.old" -Force
        }
        Copy-Item $binary $launcher

        $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
        $entries = if ($userPath) { $userPath -split ';' | Where-Object { $_ } } else { @() }
        # An earlier install put the daemon, then called macrod, in Programs\macrod.
        # Its folder is left alone; only its PATH entry goes, so `quewd-desktop` is the one that runs.
        $oldDir = Join-Path $env:LOCALAPPDATA 'Programs\macrod'
        if ($entries -contains $oldDir) {
            $entries = @($entries | Where-Object { $_ -ne $oldDir })
            [Environment]::SetEnvironmentVariable('Path', ($entries -join ';'), 'User')
            Write-Host "Removed the old macrod folder $oldDir from your user PATH."
        }
        if ($entries -notcontains $installDir) {
            [Environment]::SetEnvironmentVariable('Path', (@($entries) + $installDir) -join ';', 'User')
            Write-Host "Added $installDir to your user PATH; open a new terminal to use it there."
        } else {
            Write-Host "$installDir is already on your user PATH."
        }
        if (($env:Path -split ';') -notcontains $installDir) {
            $env:Path = "$env:Path;$installDir"
        }
        Write-Host "Installed $(& $launcher --version) to $launcher"
        Write-Host 'Run: quewd-desktop'
    } finally {
        Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
    }
}
