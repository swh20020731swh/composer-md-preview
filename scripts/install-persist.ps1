#requires -Version 5.1
<#
  composer-md-preview persistent installer / self-repair script.

  Keeps both plugins alive across app restarts and updates:
    1. Antigravity plugin:  %USERPROFILE%\.gemini\config\plugins\composer-md-preview
       + plugins.composer-md-preview.enabled = true in %USERPROFILE%\.gemini\config\config.json
    2. Claude Code mod:     installed_plugins.json / cache / settings.json enabledPlugins
       + known_marketplaces.json entry
    3. Claude Code dev-mods copies for existing sessions (if present)
    4. Startup folder launcher so it runs hidden at every logon

  The script is idempotent. Run it manually any time:
    powershell -NoProfile -ExecutionPolicy Bypass -File scripts\install-persist.ps1
#>
[CmdletBinding()]
param(
  [string]$Repo = '',
  [string]$UserHome = $env:USERPROFILE,
  [string]$ClaudeExe = '',
  [switch]$NoStartup,
  [switch]$NoCli,
  [switch]$ForceSync,
  [switch]$Quiet
)

$ErrorActionPreference = 'Stop'
$script:Changed = $false
$script:Actions = New-Object System.Collections.Generic.List[string]

if (-not $Repo) {
  $scriptDir = $PSScriptRoot
  if (-not $scriptDir -and $MyInvocation.MyCommand.Path) {
    $scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
  }
  $Repo = Split-Path -Parent $scriptDir
}
$PluginName = 'composer-md-preview'
$PluginId = 'composer-md-preview@composer-md-preview'
$Repo = (Resolve-Path -LiteralPath $Repo).Path

function Write-Log {
  param([string]$Message)
  $script:Actions.Add($Message)
  if (-not $Quiet) { Write-Host "[$PluginName] $Message" }
}

function Write-LogFile {
  $logDir = Join-Path $UserHome '.claude'
  try {
    if (-not (Test-Path -LiteralPath $logDir)) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }
    $logFile = Join-Path $logDir "$PluginName-ensure.log"
    $line = '{0} {1}' -f (Get-Date).ToString('yyyy-MM-dd HH:mm:ss'), ($script:Actions -join '; ')
    if ($script:Actions.Count -gt 0) { Add-Content -LiteralPath $logFile -Value $line -Encoding UTF8 }
  } catch {
    # logging must never break the repair
  }
}

function Read-JsonFile {
  param([string]$Path)
  if (-not (Test-Path -LiteralPath $Path)) { return $null }
  try {
    $raw = [System.IO.File]::ReadAllText($Path)
    if ([string]::IsNullOrWhiteSpace($raw)) { return $null }
    return ($raw | ConvertFrom-Json)
  } catch {
    return $null
  }
}

function Write-JsonFile {
  param([string]$Path, $Object)
  $parent = Split-Path -Parent $Path
  if ($parent -and -not (Test-Path -LiteralPath $parent)) {
    New-Item -ItemType Directory -Path $parent -Force | Out-Null
  }
  if (Test-Path -LiteralPath $Path) {
    $bak = "$Path.bak-$PluginName"
    try { Copy-Item -LiteralPath $Path -Destination $bak -Force } catch {}
  }
  $json = $Object | ConvertTo-Json -Depth 32
  $tmp = "$Path.tmp-$PID"
  $utf8 = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText($tmp, $json + [Environment]::NewLine, $utf8)
  Move-Item -LiteralPath $tmp -Destination $Path -Force
}

function Get-Prop {
  param($Object, [string]$Name)
  if ($null -eq $Object) { return $null }
  $p = $Object.PSObject.Properties[$Name]
  if ($null -eq $p) { return $null }
  return $p.Value
}

function Set-Prop {
  param($Object, [string]$Name, $Value)
  $Object | Add-Member -NotePropertyName $Name -NotePropertyValue $Value -Force
}

function Sync-Files {
  param([string]$SourceRoot, [string]$DestinationRoot, [string[]]$Items)
  if (-not (Test-Path -LiteralPath $DestinationRoot)) {
    New-Item -ItemType Directory -Path $DestinationRoot -Force | Out-Null
  }
  $copied = 0
  foreach ($item in $Items) {
    $src = Join-Path $SourceRoot $item
    if (-not (Test-Path -LiteralPath $src)) { continue }
    $dst = Join-Path $DestinationRoot $item
    $entry = Get-Item -LiteralPath $src -Force
    if ($entry.PSIsContainer) {
      if (-not (Test-Path -LiteralPath $dst)) {
        New-Item -ItemType Directory -Path $dst -Force | Out-Null
      }
      $children = Get-ChildItem -LiteralPath $src -Force
      foreach ($child in $children) {
        Copy-Item -LiteralPath $child.FullName -Destination (Join-Path $dst $child.Name) -Recurse -Force
        $copied++
      }
    } else {
      $parent = Split-Path -Parent $dst
      if ($parent -and -not (Test-Path -LiteralPath $parent)) {
        New-Item -ItemType Directory -Path $parent -Force | Out-Null
      }
      Copy-Item -LiteralPath $src -Destination $dst -Force
      $copied++
    }
  }
  return $copied
}

function Resolve-ClaudeExe {
  if ($NoCli) { return $null }
  if ($ClaudeExe -and $ClaudeExe -ne 'none' -and $ClaudeExe -ne 'auto') {
    if (Test-Path -LiteralPath $ClaudeExe) { return $ClaudeExe }
    return $null
  }
  if ($ClaudeExe -eq 'none') { return $null }
  $candidates = @()
  $base = Join-Path $env:LOCALAPPDATA 'Claude-3p\claude-code'
  if (Test-Path -LiteralPath $base) {
    $candidates = @(Get-ChildItem -LiteralPath $base -Recurse -Filter 'claude.exe' -ErrorAction SilentlyContinue |
      Sort-Object LastWriteTime -Descending)
  }
  if ($candidates.Count -gt 0) {
    $path = $candidates[0].FullName
    $dir = Split-Path -Parent $path
    $parent = Split-Path -Parent $dir
    if ((Split-Path -Leaf $parent) -like '*claude-code*') {
      return $path
    }
    return $path
  }
  $cmd = Get-Command 'claude.exe' -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  return $null
}

$repoVersion = '0.0.0'
$ccManifest = Read-JsonFile (Join-Path $Repo '.claude-plugin\plugin.json')
if ($ccManifest -and $ccManifest.version) { $repoVersion = [string]$ccManifest.version }

# ---------------------------------------------------------------------------
# 1. Antigravity plugin: files + config.json enabled entry
# ---------------------------------------------------------------------------
$agyRoot = Join-Path $UserHome '.gemini\config'
$agyPluginsDir = Join-Path $agyRoot 'plugins'
$agyPluginDir = Join-Path $agyPluginsDir $PluginName
$agyConfigPath = Join-Path $agyRoot 'config.json'

$agyItems = @(
  'plugin.json', 'agy-market.json', 'sidecars', 'lib', 'vendor', 'assets',
  'LICENSE', 'NOTICE.md', 'README.md'
)

$agyMissing = (-not (Test-Path -LiteralPath (Join-Path $agyPluginDir 'plugin.json'))) -or
             (-not (Test-Path -LiteralPath (Join-Path $agyPluginDir 'sidecars\preview\server.mjs')))
# Always refresh the installed copy from the repo so code fixes reach the plugin dir
# without needing a manual reinstall (and restore it if it disappeared).
$count = Sync-Files -SourceRoot $Repo -DestinationRoot $agyPluginDir -Items $agyItems
Write-Log ("Antigravity plugin files {0} ({1} entries)" -f ($(if ($agyMissing) { 'installed' } else { 'synced' }), $count))
$script:Changed = $true

$agyCfg = Read-JsonFile $agyConfigPath
if ($null -eq $agyCfg) { $agyCfg = [pscustomobject]@{} }
if ($null -eq (Get-Prop $agyCfg 'plugins')) { Set-Prop $agyCfg 'plugins' ([pscustomobject]@{}) }
$agyPlugins = Get-Prop $agyCfg 'plugins'
$agyEntry = Get-Prop $agyPlugins $PluginName
if ($null -eq $agyEntry) {
  Set-Prop $agyPlugins $PluginName ([pscustomobject]@{ enabled = $true })
  Write-JsonFile $agyConfigPath $agyCfg
  Write-Log 'Antigravity config.json: restored enabled entry'
  $script:Changed = $true
} elseif ($agyMissing -and (Get-Prop $agyEntry 'enabled') -ne $true) {
  Set-Prop $agyEntry 'enabled' $true
  Write-JsonFile $agyConfigPath $agyCfg
  Write-Log 'Antigravity config.json: re-enabled entry after file restore'
  $script:Changed = $true
}

# ---------------------------------------------------------------------------
# 2. Claude Code mod: marketplace, installed_plugins, cache, settings
# ---------------------------------------------------------------------------
$claudeRoot = Join-Path $UserHome '.claude'
$pluginsRoot = Join-Path $claudeRoot 'plugins'
$knownPath = Join-Path $pluginsRoot 'known_marketplaces.json'
$installedPath = Join-Path $pluginsRoot 'installed_plugins.json'
$settingsPath = Join-Path $claudeRoot 'settings.json'
$claudeExePath = Resolve-ClaudeExe

# settings.json: enabledPlugins entry
$settings = Read-JsonFile $settingsPath
if ($null -eq $settings) { $settings = [pscustomobject]@{} }
if ($null -eq (Get-Prop $settings 'enabledPlugins')) { Set-Prop $settings 'enabledPlugins' ([pscustomobject]@{}) }
$enabledPlugins = Get-Prop $settings 'enabledPlugins'
$enabledValue = Get-Prop $enabledPlugins $PluginId
if ($null -eq $enabledValue) {
  Set-Prop $enabledPlugins $PluginId $true
  Write-JsonFile $settingsPath $settings
  Write-Log "Claude Code settings.json: enabled $PluginId"
  $script:Changed = $true
}

# known_marketplaces.json
$known = Read-JsonFile $knownPath
if ($null -eq $known) { $known = [pscustomobject]@{} }
if ($null -eq (Get-Prop $known $PluginName)) {
  $mk = [pscustomobject]@{
    source = [pscustomobject]@{ source = 'directory'; path = $Repo }
    installLocation = $Repo
    lastUpdated = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
  }
  Set-Prop $known $PluginName $mk
  Write-JsonFile $knownPath $known
  Write-Log 'Claude Code known_marketplaces.json: added local marketplace'
  $script:Changed = $true
}

function Get-InstalledEntry {
  param($Installed, [string]$Id)
  if ($null -eq $Installed) { return $null }
  $list = Get-Prop (Get-Prop $Installed 'plugins') $Id
  if ($null -eq $list) { return $null }
  if ($list -is [System.Array]) {
    if ($list.Count -gt 0) { return $list[0] }
    return $null
  }
  return $list
}

$installed = Read-JsonFile $installedPath
$entry = Get-InstalledEntry $installed $PluginId
$needsInstall = $true
if ($null -ne $entry) {
  $entryVersion = [string](Get-Prop $entry 'version')
  $entryPath = [string](Get-Prop $entry 'installPath')
  if ($entryVersion -eq $repoVersion -and $entryPath -and (Test-Path -LiteralPath (Join-Path $entryPath 'hooks\register.tsx'))) {
    $needsInstall = $false
  }
}

if ($needsInstall) {
  $cliOk = $false
  if ($claudeExePath) {
    try {
      $out = & $claudeExePath plugin update $PluginId 2>&1 | Out-String
      Write-Log ("Claude Code plugin update: {0}" -f (($out -replace '\s+', ' ').Trim()))
      $installed = Read-JsonFile $installedPath
      $entry = Get-InstalledEntry $installed $PluginId
      if ($null -ne $entry -and [string](Get-Prop $entry 'version') -eq $repoVersion -and
          (Test-Path -LiteralPath (Join-Path ([string](Get-Prop $entry 'installPath')) 'hooks\register.tsx'))) {
        $cliOk = $true
        $script:Changed = $true
      }
    } catch {
      Write-Log ("Claude Code plugin update failed: {0}" -f $_.Exception.Message)
    }
    if (-not $cliOk) {
      try {
        $out = & $claudeExePath plugin install $PluginId 2>&1 | Out-String
        Write-Log ("Claude Code plugin install: {0}" -f (($out -replace '\s+', ' ').Trim()))
        $installed = Read-JsonFile $installedPath
        $entry = Get-InstalledEntry $installed $PluginId
        if ($null -ne $entry -and (Test-Path -LiteralPath (Join-Path ([string](Get-Prop $entry 'installPath')) 'hooks\register.tsx'))) {
          $cliOk = $true
          $script:Changed = $true
        }
      } catch {
        Write-Log ("Claude Code plugin install failed: {0}" -f $_.Exception.Message)
      }
    }
  }
  if (-not $cliOk) {
    # Direct metadata repair when the CLI is unavailable or failed.
    $cachePath = Join-Path $pluginsRoot ("cache\$PluginName\$PluginName\$repoVersion")
    $now = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
    $newEntry = [pscustomobject]@{
      scope = 'user'
      installPath = $cachePath
      version = $repoVersion
      installedAt = $now
      lastUpdated = $now
      entryDeclarations = [pscustomobject]@{ strict = $true; relativeSource = './' }
    }
    if ($null -eq $installed) { $installed = [pscustomobject]@{ version = 2; plugins = [pscustomobject]@{} } }
    if ($null -eq (Get-Prop $installed 'plugins')) { Set-Prop $installed 'plugins' ([pscustomobject]@{}) }
    Set-Prop (Get-Prop $installed 'plugins') $PluginId @($newEntry)
    Write-JsonFile $installedPath $installed
    $entry = $newEntry
    Write-Log "Claude Code installed_plugins.json: wrote direct entry for $repoVersion"
    $script:Changed = $true
  }
}

$installed = Read-JsonFile $installedPath
$entry = Get-InstalledEntry $installed $PluginId
$cachePath = ''
if ($null -ne $entry) { $cachePath = [string](Get-Prop $entry 'installPath') }
if (-not $cachePath) {
  $cachePath = Join-Path $pluginsRoot ("cache\$PluginName\$PluginName\$repoVersion")
}

$ccItems = @('.claude-plugin', 'hooks', 'lib\agyp-tex.js', 'LICENSE', 'NOTICE.md', 'README.md')
$cacheRegister = Join-Path $cachePath 'hooks\register.tsx'
# Refresh the cache copy from the repo every run so same-version fixes are picked up too.
foreach ($item in $ccItems) {
  if ($item -eq 'lib\agyp-tex.js') {
    $libDst = Join-Path $cachePath 'lib'
    if (-not (Test-Path -LiteralPath $libDst)) { New-Item -ItemType Directory -Path $libDst -Force | Out-Null }
    Copy-Item -LiteralPath (Join-Path $Repo 'lib\agyp-tex.js') -Destination (Join-Path $libDst 'agyp-tex.js') -Force
  } else {
    Sync-Files -SourceRoot $Repo -DestinationRoot $cachePath -Items @($item) | Out-Null
  }
}
if (-not (Test-Path -LiteralPath $cacheRegister)) {
  Write-Log 'Claude Code plugin cache copy failed: hooks/register.tsx missing'
} else {
  Write-Log "Claude Code plugin cache synced ($repoVersion)"
  $script:Changed = $true
}

# ---------------------------------------------------------------------------
# 3. Sync existing per-session dev-mods copies
# ---------------------------------------------------------------------------
$devModsRoot = Join-Path $claudeRoot 'dev-mods'
if (Test-Path -LiteralPath $devModsRoot) {
  $modDirs = @(Get-ChildItem -LiteralPath $devModsRoot -Directory -ErrorAction SilentlyContinue)
  foreach ($sessionDir in $modDirs) {
    $modDir = Join-Path $sessionDir.FullName $PluginName
    if (Test-Path -LiteralPath (Join-Path $modDir 'hooks\hooks.json')) {
      Sync-Files -SourceRoot $Repo -DestinationRoot $modDir -Items @('.claude-plugin\plugin.json', 'hooks') | Out-Null
      $libDst = Join-Path $modDir 'lib'
      if (-not (Test-Path -LiteralPath $libDst)) { New-Item -ItemType Directory -Path $libDst -Force | Out-Null }
      Copy-Item -LiteralPath (Join-Path $Repo 'lib\agyp-tex.js') -Destination (Join-Path $libDst 'agyp-tex.js') -Force
      Write-Log ("dev-mods synced: {0}" -f $sessionDir.Name)
      $script:Changed = $true
    }
  }
}

# ---------------------------------------------------------------------------
# 4. Startup folder launcher (runs hidden at every logon)
# ---------------------------------------------------------------------------
if (-not $NoStartup) {
  try {
    $startupDir = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup'
    if (Test-Path -LiteralPath $startupDir) {
      $vbsPath = Join-Path $startupDir "$PluginName-ensure.vbs"
      $psScript = Join-Path $Repo 'scripts\install-persist.ps1'
      $escaped = $psScript.Replace('"', '""')
      $vbs = @(
        'Set sh = CreateObject("WScript.Shell")',
        ('sh.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""' + $escaped + '"" -Quiet", 0, False')
      ) -join "`r`n"
      $current = ''
      if (Test-Path -LiteralPath $vbsPath) {
        try { $current = [System.IO.File]::ReadAllText($vbsPath) } catch {}
      }
      if ($current -ne $vbs) {
        [System.IO.File]::WriteAllText($vbsPath, $vbs, (New-Object System.Text.UTF8Encoding($false)))
        Write-Log 'Startup launcher installed'
        $script:Changed = $true
      }
    }
  } catch {
    Write-Log ("Startup launcher failed: {0}" -f $_.Exception.Message)
  }
}

if ($script:Actions.Count -eq 0) {
  Write-Log 'All checks passed; nothing to repair'
} else {
  Write-LogFile
}
exit 0
