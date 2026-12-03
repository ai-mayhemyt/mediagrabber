# =====================================================
# MediaGrabber v2.1 - Windows 10 / 11 Grab Wrapper (PowerShell)
# =====================================================
param(
    [Parameter(Position = 0)]
    [string]$Url = ""
)

$ErrorActionPreference = "Continue"

if (-not $Url) {
    Write-Output "[$(Get-Date -Format 'HH:mm:ss')] No URL provided."
    exit 1
}

$CleanUrl = ($Url -replace '[\r\n\t\s]', '')
$ConfigDir = if ($env:GRAB_STATE_DIR) { $env:GRAB_STATE_DIR } elseif ($env:USERPROFILE) { Join-Path $env:USERPROFILE ".mediagrabber" } else { Join-Path $env:LOCALAPPDATA "MediaGrabber\.mediagrabber" }
$ArchiveFile = if ($env:GRAB_ARCHIVE_FILE) { $env:GRAB_ARCHIVE_FILE } else { Join-Path $ConfigDir "archive.txt" }

$YtDir = if ($env:GRAB_YT_DIR) { $env:GRAB_YT_DIR } else { Join-Path ([Environment]::GetFolderPath("MyVideos")) "MediaGrabber" }
$MusicDir = if ($env:GRAB_MUSIC_DIR) { $env:GRAB_MUSIC_DIR } else { Join-Path ([Environment]::GetFolderPath("MyMusic")) "MediaGrabber" }
$GalleryDir = if ($env:GRAB_GALLERY_DIR) { $env:GRAB_GALLERY_DIR } else { Join-Path ([Environment]::GetFolderPath("MyPictures")) "MediaGrabber" }
$CookiesYoutube = if ($env:GRAB_COOKIES_YOUTUBE) { $env:GRAB_COOKIES_YOUTUBE } else { "" }
$CookiesGallery = if ($env:GRAB_COOKIES_GALLERY) { $env:GRAB_COOKIES_GALLERY } else { "" }
$TempDir = if ($env:GRAB_OUTPUT_DIR) { $env:GRAB_OUTPUT_DIR } else { Join-Path ([System.IO.Path]::GetTempPath()) "mediagrabber\$PID" }

$ArchiveParent = Split-Path -Parent $ArchiveFile
New-Item -ItemType Directory -Force -Path $ConfigDir, $ArchiveParent, $TempDir | Out-Null
if (-not (Test-Path $ArchiveFile)) {
    New-Item -ItemType File -Force -Path $ArchiveFile | Out-Null
}

function Write-GrabLog {
    param([string]$Message)
    Write-Output "[$(Get-Date -Format 'HH:mm:ss')] $Message"
}

function Resolve-GrabTool {
    param([string]$Name)
    $cmd = Get-Command $Name -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    $candidates = New-Object System.Collections.Generic.List[string]
    if ($env:LOCALAPPDATA) {
        $candidates.Add((Join-Path $env:LOCALAPPDATA "Microsoft\WinGet\Links\$Name.exe"))
        Get-ChildItem -Path (Join-Path $env:LOCALAPPDATA "Programs\Python\Python*\Scripts\$Name.exe") -ErrorAction SilentlyContinue | ForEach-Object { $candidates.Add($_.FullName) }
        Get-ChildItem -Path (Join-Path $env:LOCALAPPDATA "Microsoft\WinGet\Packages\Gyan.FFmpeg*\*\bin\$Name.exe") -ErrorAction SilentlyContinue | ForEach-Object { $candidates.Add($_.FullName) }
    }
    if ($env:APPDATA) {
        $candidates.Add((Join-Path $env:APPDATA "Python\Scripts\$Name.exe"))
        Get-ChildItem -Path (Join-Path $env:APPDATA "Python\Python*\Scripts\$Name.exe") -ErrorAction SilentlyContinue | ForEach-Object { $candidates.Add($_.FullName) }
    }
    if ($env:ProgramData) { $candidates.Add((Join-Path $env:ProgramData "chocolatey\bin\$Name.exe")) }
    if ($env:USERPROFILE) { $candidates.Add((Join-Path $env:USERPROFILE "scoop\shims\$Name.exe")) }
    $candidates.Add("C:\ffmpeg\bin\$Name.exe")
    $candidates.Add("C:\Program Files\nodejs\$Name.exe")
    foreach ($c in $candidates) {
        if ($c -and (Test-Path $c)) { return $c }
    }
    return $null
}

$FfmpegBin = if ($env:GRAB_FFMPEG_BIN -and (Test-Path $env:GRAB_FFMPEG_BIN)) { $env:GRAB_FFMPEG_BIN } else { Resolve-GrabTool "ffmpeg" }
$FfprobeBin = if ($env:GRAB_FFPROBE_BIN -and (Test-Path $env:GRAB_FFPROBE_BIN)) { $env:GRAB_FFPROBE_BIN } else { Resolve-GrabTool "ffprobe" }
$FfmpegLoc = ""
if ($FfmpegBin) {
    $FfmpegDir = Split-Path -Parent $FfmpegBin
    if ($FfmpegDir -and ($env:PATH -notlike "*$FfmpegDir*")) {
        $env:PATH = "$FfmpegDir;$env:PATH"
    }
    if ($FfprobeBin -and ((Split-Path -Parent $FfprobeBin) -eq $FfmpegDir)) {
        $FfmpegLoc = $FfmpegDir
    } else {
        $FfmpegLoc = $FfmpegBin
    }
}

$YtDlp = Resolve-GrabTool "yt-dlp"
$SpotDl = Resolve-GrabTool "spotdl"
$GalleryDl = Resolve-GrabTool "gallery-dl"
$DenoBin = Resolve-GrabTool "deno"
$NodeBin = if ($env:GRAB_NODE_BIN -and (Test-Path $env:GRAB_NODE_BIN)) { $env:GRAB_NODE_BIN } else { Resolve-GrabTool "node" }

function Invoke-ExtractorAutoUpdate {
    if ($env:GRAB_AUTO_UPDATE_TOOLS -eq "false") { return }
    $days = 14
    if ($env:GRAB_UPDATE_INTERVAL_DAYS -and ($env:GRAB_UPDATE_INTERVAL_DAYS -match '^\d+$')) {
        $days = [int]$env:GRAB_UPDATE_INTERVAL_DAYS
    }
    if ($days -lt 10) { $days = 10 }
    if ($days -gt 30) { $days = 30 }

    $intervalSec = $days * 86400
    $stampFile = Join-Path $ConfigDir ".extractor-last-update"
    $lockDir = Join-Path $ConfigDir ".extractor-update.lock"
    $nowTs = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()

    $lastTs = 0
    if (Test-Path $stampFile) {
        $raw = (Get-Content -Raw -Path $stampFile -ErrorAction SilentlyContinue)
        if ($raw -and ($raw.Trim() -match '^\d+$')) {
            $lastTs = [long]$raw.Trim()
        }
    }
    if ($lastTs -gt 0 -and ($nowTs - $lastTs) -lt $intervalSec) {
        return
    }

    if (Test-Path $lockDir) {
        $lockItem = Get-Item -Path $lockDir -ErrorAction SilentlyContinue
        if ($lockItem -and ((Get-Date) - $lockItem.LastWriteTime).TotalMinutes -gt 10) {
            Remove-Item -Path $lockDir -Recurse -Force -ErrorAction SilentlyContinue
        } else {
            return
        }
    }

    try {
        [System.IO.Directory]::CreateDirectory($lockDir) | Out-Null
    } catch {
        return
    }

    try {
        Set-Content -Path $stampFile -Value "$nowTs" -Encoding ASCII -ErrorAction SilentlyContinue
        Write-GrabLog "Checking automatic extractor updates (every $days days: yt-dlp, spotdl, gallery-dl)..."
        $updated = New-Object System.Collections.Generic.List[string]
        $pyBin = Resolve-GrabTool "python"
        if (-not $pyBin -or ($pyBin -match '\\Microsoft\\WindowsApps\\')) {
            $pyBin = Resolve-GrabTool "python3"
        }

        if ($pyBin -and ($pyBin -notmatch '\\Microsoft\\WindowsApps\\')) {
            foreach ($pkg in @("yt-dlp", "spotdl", "gallery-dl")) {
                try {
                    & $pyBin -m pip install --upgrade --quiet $pkg *> $null
                    if ($LASTEXITCODE -eq 0) { $updated.Add($pkg) }
                } catch {}
            }
        }
        if ($script:YtDlp -and ($updated -notcontains "yt-dlp")) {
            try {
                & $script:YtDlp -U *> $null
                if ($LASTEXITCODE -eq 0) { $updated.Add("yt-dlp") }
            } catch {}
        }

        $script:YtDlp = Resolve-GrabTool "yt-dlp"
        $script:SpotDl = Resolve-GrabTool "spotdl"
        $script:GalleryDl = Resolve-GrabTool "gallery-dl"
        $isoNow = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
        $summary = if ($updated.Count -gt 0) { "Updated $($updated -join ' ')" } else { "Checked yt-dlp, spotdl, gallery-dl" }
        Write-GrabLog "EXTRACTOR_AUTO_UPDATED: $isoNow ($summary)"
    } finally {
        Remove-Item -Path $lockDir -Recurse -Force -ErrorAction SilentlyContinue
    }
}

Invoke-ExtractorAutoUpdate

$Engine = "YOUTUBE"
if ($CleanUrl -imatch "spotify\.com") {
    $Engine = "SPOTIFY"
} elseif ($CleanUrl -imatch "music\.youtube\.com") {
    $Engine = "YT MUSIC"
} elseif ($CleanUrl -imatch "instagram\.com|tiktok\.com|twitter\.com|x\.com|reddit\.com|pinterest\.com") {
    $Engine = "GALLERY"
}

Write-GrabLog "Engine → $Engine"
Write-GrabLog "URL → $CleanUrl"

$VideoRes = if ($env:GRAB_VIDEO_RES) { $env:GRAB_VIDEO_RES } else { "1080" }
$AudioFormat = if ($env:GRAB_AUDIO_FORMAT) { $env:GRAB_AUDIO_FORMAT } else { "mp3" }
$AudioBitrate = if ($env:GRAB_AUDIO_BITRATE) { $env:GRAB_AUDIO_BITRATE.Trim() } else { "320k" }
if ($AudioBitrate -match '^\d+$') { $AudioBitrate = "${AudioBitrate}k" }
$Container = if ($env:GRAB_CONTAINER) { $env:GRAB_CONTAINER } else { "mp4" }
$GenerateLrc = ($env:GRAB_GENERATE_LRC -eq "true")
$AudioOnly = ($env:GRAB_AUDIO_ONLY -eq "true") -or ($Engine -eq "YT MUSIC")
$EmbedSubs = ($env:GRAB_EMBED_SUBS -eq "true")
$SponsorBlock = ($env:GRAB_SPONSORBLOCK -eq "true")
$AllowPlaylist = ($env:GRAB_PLAYLIST -eq "true")
$FolderStructure = if ($env:GRAB_FOLDER_STRUCTURE) { $env:GRAB_FOLDER_STRUCTURE } else { "default" }
$RateLimit = if ($env:GRAB_RATE_LIMIT -and ($env:GRAB_RATE_LIMIT.Trim() -match '^\d+(?:\.\d+)?[kKmMgG]?$')) { $env:GRAB_RATE_LIMIT.Trim() } else { "" }

function Get-SafeRelTemplate {
    param([string]$Raw, [string]$Fallback)
    if (-not $Raw) { return $Fallback }
    $clean = ($Raw -replace '[\r\n\x00`$;|&><"'']', '') -replace '\.\.', ''
    $clean = $clean.TrimStart('/', '\')
    if (-not $clean) { return $Fallback }
    return $clean
}

$YtTemplate = Get-SafeRelTemplate $env:GRAB_YT_TEMPLATE "%(title).150s.%(ext)s"
$MusicTemplate = (Get-SafeRelTemplate $env:GRAB_MUSIC_TEMPLATE "{artist}/{album}/{title}.{output-ext}") -replace '\{ext\}', '{output-ext}'
$GalleryTemplate = Get-SafeRelTemplate $env:GRAB_GALLERY_TEMPLATE "{category}_{filename}.{extension}"
if ($GalleryTemplate -match '%\(' -or $GalleryTemplate -notmatch '\{') {
    $GalleryTemplate = "{category}_{filename}.{extension}"
}

Write-GrabLog "Video max: ${VideoRes}p, Audio: $AudioFormat ($AudioBitrate), Container: $Container, Audio-Only: $AudioOnly, Subtitles: $EmbedSubs, SponsorBlock: $SponsorBlock, Playlist: $AllowPlaylist$(if ($RateLimit) { ", Limit: $RateLimit" })"

# ---------- SPOTIFY PIPELINE ----------
if ($Engine -eq "SPOTIFY") {
    if (-not $SpotDl) {
        Write-GrabLog "ERROR: spotdl not found in PATH."
        exit 1
    }
    if (-not $FfmpegBin) {
        Write-GrabLog "ERROR: ffmpeg not found in PATH. Install FFmpeg for spotdl."
        exit 1
    }
    New-Item -ItemType Directory -Force -Path $MusicDir | Out-Null
    Push-Location $TempDir
    $RelMusicTmpl = $MusicTemplate
    if ($FolderStructure -eq "flat" -and $RelMusicTmpl -match '/') {
        if ($RelMusicTmpl -eq "{artist}/{album}/{title}.{output-ext}") {
            $RelMusicTmpl = "{artist} - {title}.{output-ext}"
        } else {
            $RelMusicTmpl = Split-Path -Leaf ($RelMusicTmpl -replace '/', '\')
        }
    }
    $StartTime = (Get-Date).AddSeconds(-2)
    $OutTemplate = Join-Path $MusicDir ($RelMusicTmpl -replace '/', '\')
    $ArgsList = @("download", $CleanUrl, "--output", $OutTemplate, "--format", $AudioFormat, "--ffmpeg", $FfmpegBin, "--simple-tui", "--max-retries", "5")
    if ($AudioFormat -ne "flac") { $ArgsList += @("--bitrate", $AudioBitrate) }
    if ($GenerateLrc) { $ArgsList += "--generate-lrc" }
    if ($env:GRAB_EXTRA_SPOTIFY) { $ArgsList += ($env:GRAB_EXTRA_SPOTIFY -split '\s+' | Where-Object { $_ }) }

    Write-GrabLog "Running spotdl (dest: $MusicDir)..."
    $spotdlSkipped = $false
    $spotdlError = $false
    & $SpotDl @ArgsList 2>&1 | ForEach-Object {
        $line = "$_"
        Write-Output $line
        if ($line -match 'Downloading\s+track\s+(\d+)\s+of\s+(\d+)') {
            $d = [int]$Matches[1]; $t = [int]$Matches[2]
            if ($t -gt 0) {
                $pct = [int][Math]::Round(($d * 100) / $t)
                Write-GrabLog "PROGRESS: $d/$t ($pct%)"
            }
        }
        if ($line -match 'Skipping\s+.*\(file\s+already\s+exists\)') {
            $spotdlSkipped = $true
        }
        if ($line -match '(FFmpegError|AudioProviderError|LookupError):') {
            $spotdlError = $true
        }
    }
    $ExitCode = $LASTEXITCODE
    Pop-Location
    if ($ExitCode -eq 0) {
        $Latest = Get-ChildItem -Path $MusicDir -Recurse -File -Include *.mp3,*.flac,*.m4a,*.opus,*.ogg,*.wav,*.aac -ErrorAction SilentlyContinue |
            Where-Object { ($_.CreationTime -ge $StartTime -or $_.LastWriteTime -ge $StartTime) -and $_.Length -gt 0 } |
            Sort-Object LastWriteTime -Descending | Select-Object -First 1
        if ($Latest) {
            Write-GrabLog "FINAL_FILE: $($Latest.FullName)"
        } elseif ($spotdlError) {
            Write-GrabLog "ERROR: spotdl encountered an FFmpeg/conversion error and produced no valid audio file."
            $ExitCode = 1
        } elseif ($spotdlSkipped) {
            Write-GrabLog "Track already exists in $MusicDir."
        } else {
            Write-GrabLog "ERROR: spotdl finished without creating a new audio file in $MusicDir."
            $ExitCode = 1
        }
    }
    exit $ExitCode
}

# ---------- GALLERY PIPELINE ----------
if ($Engine -eq "GALLERY") {
    if (-not $GalleryDl) {
        Write-GrabLog "ERROR: gallery-dl not found in PATH."
        exit 1
    }
    New-Item -ItemType Directory -Force -Path $GalleryDir | Out-Null
    Push-Location $TempDir
    $GallerySubdir = ""
    $GalleryFileTmpl = $GalleryTemplate
    if ($GalleryTemplate -match '[/\\]') {
        $normGal = $GalleryTemplate -replace '\\', '/'
        $idx = $normGal.LastIndexOf('/')
        $GallerySubdir = $normGal.Substring(0, $idx)
        $GalleryFileTmpl = $normGal.Substring($idx + 1)
    }
    if (-not $GalleryFileTmpl -or $GalleryFileTmpl -match '%\(' -or $GalleryFileTmpl -notmatch '\{') {
        $GalleryFileTmpl = "{category}_{filename}.{extension}"
    }
    $ArgsList = @($CleanUrl, "--directory", ".", "--filename", $GalleryFileTmpl)
    if ($RateLimit) { $ArgsList += @("--limit-rate", $RateLimit) }
    if ($CookiesGallery -and (Test-Path $CookiesGallery)) { $ArgsList += @("--cookies", $CookiesGallery) }
    if ($env:GRAB_EXTRA_GALLERY) { $ArgsList += ($env:GRAB_EXTRA_GALLERY -split '\s+' | Where-Object { $_ }) }

    Write-GrabLog "Running gallery-dl (dest: $GalleryDir)..."
    & $GalleryDl @ArgsList 2>&1 | ForEach-Object { Write-Output "$_" }
    $ExitCode = $LASTEXITCODE

    if ($ExitCode -eq 0) {
        $Files = Get-ChildItem -Path $TempDir -Recurse -File -ErrorAction SilentlyContinue |
            Where-Object { -not $_.Name.StartsWith(".") -and $_.Extension -notin @(".part", ".ytdl") }
        if ($Files -and $Files.Count -gt 0) {
            $FinalDir = if ($FolderStructure -eq "flat") {
                $GalleryDir
            } elseif ($GallerySubdir -and ($GallerySubdir -notmatch '\{')) {
                Join-Path $GalleryDir ($GallerySubdir -replace '/', '\')
            } else {
                Join-Path $GalleryDir "Unsorted"
            }
            New-Item -ItemType Directory -Force -Path $FinalDir | Out-Null
            $Primary = $null
            $Fallback = $null
            foreach ($f in $Files) {
                $Dest = Join-Path $FinalDir $f.Name
                if (Test-Path $Dest) {
                    $stem = [System.IO.Path]::GetFileNameWithoutExtension($f.Name)
                    $ext = $f.Extension
                    $Dest = Join-Path $FinalDir "${stem}_$([DateTimeOffset]::UtcNow.ToUnixTimeSeconds())${ext}"
                }
                Move-Item -Force -Path $f.FullName -Destination $Dest
                $extLow = $f.Extension.ToLowerInvariant()
                if (-not $Primary -and $extLow -in @(".mp4", ".mkv", ".webm", ".mov", ".m4v")) {
                    $Primary = $Dest
                } elseif (-not $Fallback) {
                    $Fallback = $Dest
                }
            }
            $Pick = if ($Primary) { $Primary } else { $Fallback }
            if ($Pick) { Write-GrabLog "FINAL_FILE: $Pick" }
        } else {
            Write-GrabLog "ERROR: gallery-dl finished with 0 downloaded files."
            $ExitCode = 1
        }
    }
    Pop-Location
    exit $ExitCode
}

# ---------- YOUTUBE PIPELINE ----------
if (-not $YtDlp) {
    Write-GrabLog "ERROR: yt-dlp not found in PATH."
    exit 1
}

$BaseDestRoot = if ($AudioOnly) { $MusicDir } else { $YtDir }
New-Item -ItemType Directory -Force -Path $BaseDestRoot | Out-Null

Push-Location $TempDir
$YtRelOut = ".\\" + ($YtTemplate -replace '/', '\')
if (-not $FfmpegLoc) {
    Write-GrabLog "ERROR: ffmpeg not found in PATH. Install FFmpeg for video/audio merging and metadata."
    Pop-Location
    exit 1
}
$ArgsList = @(
    "--no-mtime", "--no-part", "--continue", "--no-overwrites", "--newline",
    "--download-archive", $ArchiveFile,
    "--write-info-json", "--write-thumbnail", "--embed-metadata",
    "--ffmpeg-location", $FfmpegLoc,
    "--concurrent-fragments", "4", "--geo-bypass",
    "--retries", "10", "--fragment-retries", "10"
)
if ($RateLimit) { $ArgsList += @("--limit-rate", $RateLimit) }
if ($CookiesYoutube -and (Test-Path $CookiesYoutube)) { $ArgsList += @("--cookies", $CookiesYoutube) }
if ($DenoBin) {
    $ArgsList += @("--js-runtimes", "deno:$DenoBin", "--remote-components", "ejs:github")
} elseif ($NodeBin) {
    $ArgsList += @("--js-runtimes", "node:$NodeBin", "--remote-components", "ejs:github")
}
if ($AllowPlaylist) {
    $ArgsList += @("--yes-playlist", "--ignore-errors")
} else {
    $ArgsList += "--no-playlist"
}
if ($EmbedSubs -and (-not $AudioOnly)) { $ArgsList += @("--write-subs", "--write-auto-subs", "--embed-subs", "--sub-langs", "en.*,en") }
if ($SponsorBlock) { $ArgsList += @("--sponsorblock-remove", "sponsor") }

if ($AudioOnly) {
    $ArgsList += @("--extract-audio", "--audio-format", $AudioFormat, "--audio-quality", "0", "-o", $YtRelOut)
} else {
    $ArgsList += @("-f", "bv*[height<=$VideoRes]+ba/b[height<=$VideoRes]/bv*+ba/b", "--merge-output-format", $Container, "-o", $YtRelOut)
}
if ($env:GRAB_EXTRA_YT) { $ArgsList += ($env:GRAB_EXTRA_YT -split '\s+' | Where-Object { $_ }) }
$ArgsList += $CleanUrl

Write-GrabLog "Running yt-dlp (dest: $BaseDestRoot)..."
& $YtDlp @ArgsList 2>&1 | ForEach-Object { Write-Output "$_" }
$ExitCode = $LASTEXITCODE

if ($ExitCode -eq 0) {
    $MediaExts = if ($AudioOnly) { @(".$($AudioFormat.ToLowerInvariant())", ".mp3", ".flac", ".m4a", ".opus", ".wav", ".aac") } else { @(".$($Container.ToLowerInvariant())", ".mp4", ".mkv", ".webm", ".mov", ".m4v") }
    $MediaFiles = Get-ChildItem -Path $TempDir -Recurse -File -ErrorAction SilentlyContinue |
        Where-Object { ($MediaExts -contains $_.Extension.ToLowerInvariant()) -and ($_.Name -notmatch '\.f\d+\.[^.]+$') -and ($_.Name -notmatch '\.temp\.[^.]+$') } |
        Sort-Object CreationTime

    foreach ($MediaFile in $MediaFiles) {
        $BaseName = [System.IO.Path]::GetFileNameWithoutExtension($MediaFile.Name)
        $MediaParent = $MediaFile.Directory.FullName
        $InfoPath = Join-Path $MediaParent "$BaseName.info.json"
        $Uploader = "Unknown Uploader"
        $Year = (Get-Date -Format "yyyy")
        if (Test-Path $InfoPath) {
            try {
                $InfoObj = Get-Content -Path $InfoPath -Raw | ConvertFrom-Json
                if ($InfoObj.uploader) { $Uploader = [string]$InfoObj.uploader }
                elseif ($InfoObj.channel) { $Uploader = [string]$InfoObj.channel }
                if ($InfoObj.upload_date -and "$($InfoObj.upload_date)".Length -ge 4) {
                    $Year = "$($InfoObj.upload_date)".Substring(0, 4)
                }
            } catch {}
        }
        $UploaderSafe = ($Uploader -replace '[<>:"/\\|?*\x00-\x1f]', '_').Trim(' ', '.')
        if (-not $UploaderSafe) { $UploaderSafe = "Unknown Uploader" }

        $TempFull = (Resolve-Path $TempDir).Path.TrimEnd('\')
        $ParentFull = $MediaParent.TrimEnd('\')
        if ($ParentFull.Length -gt $TempFull.Length) {
            $RelSub = $ParentFull.Substring($TempFull.Length).TrimStart('\')
            $FinalDir = Join-Path $BaseDestRoot $RelSub
        } elseif ($FolderStructure -eq "flat") {
            $FinalDir = $BaseDestRoot
        } else {
            $FinalDir = Join-Path (Join-Path $BaseDestRoot $UploaderSafe) $Year
        }
        New-Item -ItemType Directory -Force -Path $FinalDir | Out-Null

        $DestMedia = Join-Path $FinalDir $MediaFile.Name
        Move-Item -Force -Path $MediaFile.FullName -Destination $DestMedia
        Write-GrabLog "FINAL_FILE: $DestMedia"

        foreach ($ext in @(".webp", ".jpg", ".jpeg", ".png")) {
            $ThumbPath = Join-Path $MediaParent "$BaseName$ext"
            if (Test-Path $ThumbPath) {
                $DestThumb = Join-Path $FinalDir "$BaseName$ext"
                Move-Item -Force -Path $ThumbPath -Destination $DestThumb
                Write-GrabLog "FINAL_THUMB: $DestThumb"
            }
        }
        if (Test-Path $InfoPath) {
            Move-Item -Force -Path $InfoPath -Destination (Join-Path $FinalDir "$BaseName.info.json")
        }
    }
}

Pop-Location
exit $ExitCode
