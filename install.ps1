# Windows PowerShell 5.1 or PowerShell 7. Run without administrator privileges.
param([switch]$DownloadOnly)

& {
    $ErrorActionPreference = 'Stop'
    if ($env:OS -ne 'Windows_NT' -or ![Environment]::Is64BitOperatingSystem) {
        throw 'Natively Community requires Windows 10 or 11 x64.'
    }
    $url = 'https://github.com/CodesNiAyban/Natively/releases/download/v2.0.7/Natively-Windows-x64.exe'
    $expected = '37B980775719C15B91F67844F1D75C8CA7D7E5017DA5BE96F8F2ABF5B7AAA0D6'
    $file = Join-Path ([IO.Path]::GetTempPath()) ("Natively-" + [guid]::NewGuid() + ".exe")
    Write-Host 'Downloading Natively Community 2.0.7 for Windows x64...'
    $curl = Join-Path $env:SystemRoot 'System32\curl.exe'
    if (Test-Path -LiteralPath $curl) {
        & $curl --disable --fail --location --proto '=https' --retry 3 --progress-bar --output $file $url
        if ($LASTEXITCODE -ne 0) { throw "Download failed with curl exit code $LASTEXITCODE." }
    } else {
        Invoke-WebRequest -Uri $url -OutFile $file -UseBasicParsing
    }
    if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $expected) {
        throw 'Installer checksum mismatch. The installer was not started.'
    }
    if ($DownloadOnly) { return $file }
    Write-Host 'Checksum verified. Installing for the current user...'
    $process = Start-Process -FilePath $file -PassThru
    $process.WaitForExit()
    if ($process.ExitCode -ne 0) { throw "The installer exited with code $($process.ExitCode)." }
    Remove-Item -LiteralPath $file -ErrorAction SilentlyContinue
    Write-Host 'Natively Community is installed. Open Settings to configure your AI provider.'
}
