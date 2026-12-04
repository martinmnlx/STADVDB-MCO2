<#
.SYNOPSIS
Reset and seed local MySQL 8.0 instances (ports 3306, 3307, 3308) on Windows.
#>
param(
  [ValidateSet('1', '2', '3', 'all')]
  [string]$Node = 'all',
  [string]$DbHost = '127.0.0.1',
  [string]$User = $env:DB_USER,
  [string]$Password = $env:DB_PASSWORD,
  [string]$MysqlBin = 'mysql'
)

$ErrorActionPreference = 'Stop'

if ([string]::IsNullOrWhiteSpace($User)) {
  throw 'Provide -User or set $env:DB_USER before running reset_seed_local.ps1.'
}

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$ExtractPath = Join-Path $RepoRoot 'extract.csv'
$SchemaSql = Join-Path $PSScriptRoot 'schema.sql'
$ReplicationSql = Join-Path $PSScriptRoot 'replication_tables.sql'
$LoadSql = Join-Path $PSScriptRoot 'load_extract.sql'

if (-not (Test-Path $ExtractPath)) {
  throw "Missing $ExtractPath. Run: python scripts/make_extract.py services-2026-07.csv.gz extract.csv"
}

$NodeConfigs = @{
  '1' = @{ Port = 3306; Expected = 21000; PruneSql = $null }
  '2' = @{ Port = 3307; Expected = 9700;  PruneSql = (Join-Path $PSScriptRoot 'prune_node2.sql') }
  '3' = @{ Port = 3308; Expected = 11300; PruneSql = (Join-Path $PSScriptRoot 'prune_node3.sql') }
}

$TargetNodes = if ($Node -eq 'all') { @('1', '2', '3') } else { @($Node) }

function Invoke-MysqlFile {
  param(
    [int]$Port,
    [string]$SqlFile,
    [switch]$LocalInfile
  )
  $args = @("-h", $DbHost, "-P", "$Port", "-u", $User)
  if ($LocalInfile) { $args += "--local-infile=1" }
  $out = Get-Content -Raw $SqlFile | & $MysqlBin @args 2>&1
  if ($LASTEXITCODE -ne 0) {
    throw "mysql failed on port $Port for ${SqlFile}:`n$out"
  }
  return ($out | Out-String)
}

function Invoke-MysqlQuery {
  param(
    [int]$Port,
    [string]$Query
  )
  $out = & $MysqlBin "-h" $DbHost "-P" "$Port" "-u" $User "-N" "-B" "-e" $Query 2>&1
  if ($LASTEXITCODE -ne 0) {
    throw "mysql query failed on port $Port`:`n$out"
  }
  return ($out | Out-String).Trim()
}

$PreviousPwd = $env:MYSQL_PWD
Push-Location $RepoRoot
try {
  if ($null -ne $Password -and $Password -ne '') {
    $env:MYSQL_PWD = $Password
  }

  foreach ($n in $TargetNodes) {
    $cfg = $NodeConfigs[$n]
    $port = $cfg.Port
    Write-Host "Seeding Node $n on ${DbHost}:$port ..."

    try {
      Invoke-MysqlQuery -Port $port -Query 'SET GLOBAL local_infile = 1;' | Out-Null
    } catch {
      Write-Warning "Node $n (port $port): could not SET GLOBAL local_infile = 1 (continuing if already enabled)."
    }

    Invoke-MysqlFile -Port $port -SqlFile $SchemaSql | Out-Null
    Invoke-MysqlFile -Port $port -SqlFile $ReplicationSql | Out-Null

    $loadOut = Invoke-MysqlFile -Port $port -SqlFile $LoadSql -LocalInfile
    if ($loadOut -match '(?m)^(Warning|Error|Note)\s') {
      throw "LOAD DATA produced warnings on Node $n (port $port):`n$loadOut"
    }

    if ($null -ne $cfg.PruneSql) {
      Invoke-MysqlFile -Port $port -SqlFile $cfg.PruneSql | Out-Null
    }

    $actual = [int](Invoke-MysqlQuery -Port $port -Query 'SELECT COUNT(*) FROM stadvdb_mco2.services;')
    if ($actual -ne $cfg.Expected) {
      throw "Row count mismatch on Node $n (port $port): got $actual, expected $($cfg.Expected)."
    }
    Write-Host "OK: Node $n (port $port) seeded with $actual rows."
  }
} finally {
  Pop-Location
  if ($null -eq $PreviousPwd) {
    Remove-Item Env:MYSQL_PWD -ErrorAction SilentlyContinue
  } else {
    $env:MYSQL_PWD = $PreviousPwd
  }
}
