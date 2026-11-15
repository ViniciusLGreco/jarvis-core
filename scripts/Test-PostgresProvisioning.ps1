# Apenas Windows + Docker Desktop Linux. Sem -AuthorizeExecution, nao cria
# arquivos, nao consulta Docker e nao inicia processos. Nunca remove recursos.
# Futuramente executar somente apos autorizacao da validacao real (3.10.5).
[CmdletBinding()]
param(
    [switch]$AuthorizeExecution,
    [ValidateRange(1024, 65535)][int]$Port = 55432,
    [ValidateRange(30, 600)][int]$TimeoutSeconds = 120
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if (-not $AuthorizeExecution) {
    Write-Output 'NAO_EXECUTADO: use -AuthorizeExecution somente com autorizacao para criar a instancia descartavel.'
    return
}

$runId = [Guid]::NewGuid().ToString('N')
$project = "jarvis-provision-validation-$runId"
$runDirectory = $null
$containerId = $null
$volumeName = "${project}_provision_data"
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$composeFile = Join-Path $root 'compose.provision.yaml'
$nativeEnvironment = @{}
$stage = 'pre_condicoes'
$validationFailed = $false
$results = [ordered]@{}
foreach ($name in @('pre_condicoes', 'configuracao', 'inicializacao', 'identidade', 'validacao_inicial', 'reinicio', 'validacao_persistencia')) {
    $results[$name] = 'NAO_EXECUTADO'
}

function Assert-Condition([bool]$Condition) {
    if (-not $Condition) { throw 'Inconsistencia de isolamento ou contrato.' }
}

function Quote-NativeArgument([string]$Value) {
    # Quoting do argv Windows: nunca monta codigo shell e nao usa cmd /c.
    $escaped = [regex]::Replace($Value, '(\\*)"', '$1$1\"')
    $escaped = [regex]::Replace($escaped, '(\\+)$', '$1$1')
    return '"' + $escaped + '"'
}

function Invoke-Native([string]$Executable, [string[]]$Arguments, [switch]$AllowFailure) {
    $info = New-Object System.Diagnostics.ProcessStartInfo
    $info.FileName = $Executable
    $info.Arguments = (($Arguments | ForEach-Object { Quote-NativeArgument $_ }) -join ' ')
    $info.WorkingDirectory = $root
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    $info.StandardOutputEncoding = New-Object Text.UTF8Encoding($false)
    $info.StandardErrorEncoding = New-Object Text.UTF8Encoding($false)
    # Ambiente isolado por processo: nenhuma variavel do chamador e modificada,
    # inclusive em falhas. Nao carregar config Docker, Compose ou libpq principal.
    foreach ($key in @($info.EnvironmentVariables.Keys)) {
        if ($key -match '^(DOCKER_|COMPOSE_|JARVIS_PROVISION_|PG)' -or $key -in @('NODE_OPTIONS', 'NODE_PATH')) { $info.EnvironmentVariables.Remove($key) }
    }
    foreach ($key in $nativeEnvironment.Keys) { $info.EnvironmentVariables[$key] = $nativeEnvironment[$key] }
    $process = New-Object System.Diagnostics.Process
    $process.StartInfo = $info
    try {
        [void]$process.Start()
        $outTask = $process.StandardOutput.ReadToEndAsync()
        $errTask = $process.StandardError.ReadToEndAsync()
        if (-not $process.WaitForExit(($TimeoutSeconds + 60) * 1000)) {
            $process.Kill()
            throw 'Processo excedeu o prazo; recursos preservados.'
        }
        $result = [pscustomobject]@{ Code = $process.ExitCode; Out = $outTask.Result; Err = $errTask.Result }
        if (-not $AllowFailure -and $result.Code -ne 0) { throw 'Processo nativo falhou; saida suprimida.' }
        return $result
    } finally { $process.Dispose() }
}

function Convert-DockerPath([string]$Value) {
    return (($Value -replace '\\', '/') -replace '^/(?:run/desktop/mnt/host|host_mnt)/([a-z])/', '$1:/').TrimEnd('/').ToLowerInvariant()
}

function Write-PrivateText([string]$Path, [string]$Text) {
    Assert-Condition (-not (Test-Path -LiteralPath $Path))
    [IO.File]::WriteAllText($Path, $Text, (New-Object Text.UTF8Encoding($false)))
}

function New-Password {
    $bytes = New-Object byte[] 48
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    return [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
}

try {
    Assert-Condition ($env:OS -eq 'Windows_NT')
    Assert-Condition ($project -ne 'jarvis-core' -and $project -match '^jarvis-provision-validation-[a-f0-9]{32}$')
    Assert-Condition ($Port -ne 5432)
    $listener = New-Object Net.Sockets.TcpListener([Net.IPAddress]::Parse('127.0.0.1'), $Port)
    try { $listener.Start() } finally { $listener.Stop() }
    $docker = (Get-Command docker.exe -ErrorAction Stop).Source
    # Binario independente evita depender da descoberta de plugins no config.json
    # do usuario. Se ausente, falhar; nao instalar nem abrir configuracao principal.
    $compose = (Get-Command docker-compose.exe -ErrorAction Stop).Source
    $node = (Get-Command node.exe -ErrorAction Stop).Source
    Assert-Condition (Test-Path -LiteralPath $composeFile -PathType Leaf)
    Assert-Condition (Test-Path -LiteralPath (Join-Path $root 'server/dist/database/migration-options.js') -PathType Leaf)

    $runDirectory = Join-Path ([IO.Path]::GetTempPath()) $project
    Assert-Condition (-not (Test-Path -LiteralPath $runDirectory))
    [void][IO.Directory]::CreateDirectory($runDirectory)
    # Aplicar ACL ANTES de escrever credenciais. Sem heranca, apenas usuario e
    # SYSTEM (necessario ao Docker Desktop); administradores podem tomar posse.
    $acl = New-Object Security.AccessControl.DirectorySecurity
    $acl.SetAccessRuleProtection($true, $false)
    $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $acl.SetOwner($sid)
    foreach ($identity in @($sid, (New-Object Security.Principal.SecurityIdentifier('S-1-5-18')))) {
        $rule = New-Object Security.AccessControl.FileSystemAccessRule($identity, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
        [void]$acl.AddAccessRule($rule)
    }
    Set-Acl -LiteralPath $runDirectory -AclObject $acl
    $actualAcl = Get-Acl -LiteralPath $runDirectory
    Assert-Condition $actualAcl.AreAccessRulesProtected
    foreach ($rule in $actualAcl.Access) {
        $ruleSid = $rule.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value
        Assert-Condition ($ruleSid -in @($sid.Value, 'S-1-5-18') -and $rule.AccessControlType -eq 'Allow')
    }
    $dockerConfig = Join-Path $runDirectory 'docker'
    [void][IO.Directory]::CreateDirectory($dockerConfig)
    $nativeEnvironment = @{
        DOCKER_CONFIG = $dockerConfig
        DOCKER_HOST = 'npipe:////./pipe/dockerDesktopLinuxEngine'
        # -p determina o projeto EFETIVO. O alias interno abaixo e exigido pelo
        # wrapper ja aprovado, que aceita somente jarvis-(new|validation)-*.
        JARVIS_PROVISION_PROJECT = "jarvis-validation-$runId"
        JARVIS_PROVISION_PORT = [string]$Port
    }
    $credentialFiles = @{}
    $passwords = @()
    foreach ($role in @('admin', 'migrator', 'app')) {
        $password = New-Password
        Assert-Condition ($password -notin $passwords)
        $passwords += $password
        $credentialFiles[$role] = Join-Path $runDirectory "$role.secret"
        Write-PrivateText $credentialFiles[$role] $password
        $nativeEnvironment["JARVIS_PROVISION_$($role.ToUpperInvariant())_FILE"] = $credentialFiles[$role]
    }
    $password = $null
    $passwords = $null
    $emptyEnv = Join-Path $runDirectory 'empty.env'
    Write-PrivateText $emptyEnv ''
    $composeArgs = @('--env-file', $emptyEnv, '-p', $project, '-f', $composeFile)
    $engineType = (Invoke-Native $docker @('info', '--format', '{{.OSType}}')).Out.Trim()
    Assert-Condition ($engineType -eq 'linux')
    Assert-Condition ([string]::IsNullOrWhiteSpace((Invoke-Native $docker @('ps', '-aq', '--no-trunc', '--filter', "label=com.docker.compose.project=$project")).Out))
    Assert-Condition ([string]::IsNullOrWhiteSpace((Invoke-Native $docker @('volume', 'ls', '-q', '--filter', "name=^${volumeName}$")).Out))
    Assert-Condition ([string]::IsNullOrWhiteSpace((Invoke-Native $docker @('network', 'ls', '-q', '--filter', "name=^${project}_default$")).Out))
    $results[$stage] = 'APROVADO'

    $stage = 'configuracao'
    $model = (Invoke-Native $compose ($composeArgs + @('config', '--format', 'json'))).Out | ConvertFrom-Json
    Assert-Condition ($model.name -eq $project)
    Assert-Condition (@($model.services.PSObject.Properties).Count -eq 1)
    $service = $model.services.postgres
    Assert-Condition ($service.image -eq 'pgvector/pgvector:0.8.7-pg17-bookworm')
    Assert-Condition ($null -eq $service.PSObject.Properties['container_name'])
    Assert-Condition ($service.environment.POSTGRES_DB -eq 'jarvis_core' -and $service.environment.POSTGRES_USER -eq 'jarvis_admin')
    Assert-Condition ($service.environment.POSTGRES_PASSWORD_FILE -eq '/run/jarvis-secrets/admin')
    Assert-Condition ($null -eq $service.environment.PSObject.Properties['POSTGRES_PASSWORD'])
    Assert-Condition ($service.environment.POSTGRES_HOST_AUTH_METHOD -eq 'scram-sha-256')
    Assert-Condition ($service.environment.POSTGRES_INITDB_ARGS -eq '--encoding=UTF8 --auth-local=trust --auth-host=scram-sha-256')
    Assert-Condition ($service.environment.PGDATA -eq '/var/lib/postgresql/data/pgdata')
    Assert-Condition (($service.entrypoint -join '|') -eq '/bin/bash|/docker-entrypoint-initdb.d/10-provision.sh|--entrypoint')
    Assert-Condition (($service.command -join '|') -eq 'postgres|-c|password_encryption=scram-sha-256')
    Assert-Condition (@($service.tmpfs).Count -eq 1 -and $service.tmpfs[0] -eq '/run/jarvis-secrets:rw,noexec,nosuid,nodev,size=64k,mode=0700')
    Assert-Condition ($service.environment.JARVIS_PROVISION_PROJECT -eq "jarvis-validation-$runId")
    Assert-Condition (@($service.ports).Count -eq 1)
    Assert-Condition ($service.ports[0].host_ip -eq '127.0.0.1' -and [int]$service.ports[0].published -eq $Port -and [int]$service.ports[0].target -eq 5432)
    Assert-Condition (@($model.volumes.PSObject.Properties).Count -eq 1)
    Assert-Condition ($model.volumes.provision_data.name -eq $volumeName)
    Assert-Condition ($null -eq $model.volumes.provision_data.PSObject.Properties['external'])
    Assert-Condition (@($model.networks.PSObject.Properties).Count -eq 1 -and $model.networks.default.name -eq "${project}_default")
    Assert-Condition ($null -eq $model.networks.default.PSObject.Properties['external'])
    $binds = @(
        @{ source = (Join-Path $root 'infra/postgres/init/10-provision.sh'); target = '/docker-entrypoint-initdb.d/10-provision.sh' },
        @{ source = (Join-Path $root 'infra/postgres/sql'); target = '/opt/jarvis-provision/sql' }
    )
    foreach ($role in @('admin', 'migrator', 'app')) {
        $secretName = "provision_$role"
        Assert-Condition ((Convert-DockerPath $model.secrets.$secretName.file) -eq (Convert-DockerPath $credentialFiles[$role]))
        $binds += @{ source = $credentialFiles[$role]; target = "/run/secrets/$secretName" }
    }
    Assert-Condition (@($model.secrets.PSObject.Properties).Count -eq 3 -and @($service.secrets).Count -eq 3)
    $configuredBinds = @($service.volumes | Where-Object { $_.type -eq 'bind' })
    Assert-Condition ($configuredBinds.Count -eq 2)
    foreach ($bind in $binds[0..1]) {
        $found = @($configuredBinds | Where-Object { $_.target -eq $bind.target -and $_.read_only -eq $true -and (Convert-DockerPath $_.source) -eq (Convert-DockerPath $bind.source) })
        Assert-Condition ($found.Count -eq 1)
    }
    $configuredVolumes = @($service.volumes | Where-Object { $_.type -eq 'volume' })
    Assert-Condition ($configuredVolumes.Count -eq 1 -and $configuredVolumes[0].source -eq 'provision_data' -and $configuredVolumes[0].target -eq '/var/lib/postgresql/data')
    $hashes = @{}
    foreach ($file in @('compose.provision.yaml', 'infra/postgres/init/10-provision.sh', 'infra/postgres/sql/provision.sql', 'infra/postgres/sql/verify.sql')) {
        $hashes[$file] = (Get-FileHash -LiteralPath (Join-Path $root $file) -Algorithm SHA256).Hash.ToLowerInvariant()
    }
    $results[$stage] = 'APROVADO'

    function Get-InstanceIdentity {
        $data = (Invoke-Native $docker @('inspect', $containerId)).Out | ConvertFrom-Json
        Assert-Condition (@($data).Count -eq 1)
        $c = @($data)[0]
        Assert-Condition ($c.Id -eq $containerId -and $c.State.Running -eq $true)
        Assert-Condition ($c.Config.Labels.'com.docker.compose.project' -eq $project -and $c.Config.Labels.'com.docker.compose.service' -eq 'postgres')
        Assert-Condition ($c.Config.Image -eq $service.image)
        $published = @($c.NetworkSettings.Ports.'5432/tcp')
        Assert-Condition ($published.Count -eq 1 -and $published[0].HostIp -eq '127.0.0.1' -and [int]$published[0].HostPort -eq $Port)
        Assert-Condition (@($c.NetworkSettings.Ports.PSObject.Properties).Count -eq 1)
        $mounts = @($c.Mounts | Where-Object { $_.Type -eq 'volume' })
        Assert-Condition ($mounts.Count -eq 1 -and $mounts[0].Name -eq $volumeName -and $mounts[0].Destination -eq '/var/lib/postgresql/data')
        $v = @((Invoke-Native $docker @('volume', 'inspect', $volumeName)).Out | ConvertFrom-Json)[0]
        Assert-Condition ($v.Labels.'com.docker.compose.project' -eq $project -and $v.Labels.'com.docker.compose.volume' -eq 'provision_data')
        Assert-Condition ($v.Driver -eq 'local' -and ($null -eq $v.Options -or @($v.Options.PSObject.Properties).Count -eq 0))
        $networks = @($c.NetworkSettings.Networks.PSObject.Properties)
        Assert-Condition ($networks.Count -eq 1)
        $networkId = $networks[0].Value.NetworkID
        $n = @((Invoke-Native $docker @('network', 'inspect', $networkId)).Out | ConvertFrom-Json)[0]
        Assert-Condition ($n.Labels.'com.docker.compose.project' -eq $project -and $n.Name -eq "${project}_default")
        $actualBinds = @($c.Mounts | Where-Object { $_.Type -eq 'bind' })
        Assert-Condition ($actualBinds.Count -eq $binds.Count)
        foreach ($bind in $binds) {
            $found = @($actualBinds | Where-Object { $_.Destination -eq $bind.target -and $_.RW -eq $false -and (Convert-DockerPath $_.Source) -eq (Convert-DockerPath $bind.source) })
            Assert-Condition ($found.Count -eq 1)
        }
        $ids = (Invoke-Native $docker @('ps', '-aq', '--no-trunc', '--filter', "label=com.docker.compose.project=$project")).Out.Trim()
        Assert-Condition ($ids -eq $containerId)
        return @{ containerId = $c.Id; networkId = $networkId; imageId = $c.Image }
    }

    function Wait-Ready {
        $deadline = [DateTime]::UtcNow.AddSeconds($TimeoutSeconds)
        do {
            [void](Get-InstanceIdentity)
            $ready = Invoke-Native $docker @('exec', $containerId, 'pg_isready', '-h', '127.0.0.1', '-p', '5432', '-U', 'jarvis_admin', '-d', 'jarvis_core') -AllowFailure
            if ($ready.Code -eq 0) { return }
            Assert-Condition ($ready.Code -in @(1, 2))
            Start-Sleep -Milliseconds 500
        } while ([DateTime]::UtcNow -lt $deadline)
        throw 'Timeout de disponibilidade.'
    }

    $stage = 'inicializacao'
    [void](Invoke-Native $compose ($composeArgs + @('up', '-d', 'postgres')))
    $containerId = (Invoke-Native $compose ($composeArgs + @('ps', '-q', 'postgres'))).Out.Trim()
    Assert-Condition ($containerId -match '^[a-f0-9]{64}$')
    Wait-Ready
    $results[$stage] = 'APROVADO'
    $stage = 'identidade'
    $identity = Get-InstanceIdentity
    $identifier = (Invoke-Native $docker @('exec', '--user', 'postgres', $containerId, 'psql', '-X', '-qAt', '--no-password', '-h', '/var/run/postgresql', '-U', 'jarvis_admin', '-d', 'jarvis_core', '-c', 'SELECT system_identifier::text FROM pg_catalog.pg_control_system()')).Out.Trim()
    Assert-Condition ($identifier -match '^\d+$')
    $evidence = @{ runId = $runId; project = $project; directory = $runDirectory; port = $Port;
        containerId = $containerId; networkId = $identity.networkId; imageId = $identity.imageId;
        volume = $volumeName; image = $service.image; systemIdentifier = $identifier;
        probeId = [Guid]::NewGuid().ToString(); binds = $binds; hashes = $hashes }
    $evidenceFile = Join-Path $runDirectory 'evidence.json'
    $stateFile = Join-Path $runDirectory 'state.json'
    Write-PrivateText $evidenceFile ($evidence | ConvertTo-Json -Depth 10)
    $results[$stage] = 'APROVADO'
    $nodeArgs = @((Join-Path $root 'server/scripts/validate-postgres-provisioning.mjs'), '--authorize', '--host', '127.0.0.1', '--port', [string]$Port, '--database', 'jarvis_core', '--evidence', $evidenceFile,
        '--admin-file', $credentialFiles.admin, '--migrator-file', $credentialFiles.migrator, '--app-file', $credentialFiles.app, '--state-file', $stateFile)

    function Invoke-Validator([string]$Phase) {
        Write-Output "Fase: $Phase"
        $validation = Invoke-Native $node ($nodeArgs + @('--phase', $Phase)) -AllowFailure
        # Reimprimir SOMENTE linhas de status predefinidas, nunca erros brutos.
        foreach ($line in ($validation.Out -split '\r?\n')) {
            if ($line -match '^(APROVADO|REPROVADO|NAO_EXECUTADO): [a-z0-9_]+$') { Write-Output $line }
        }
        Assert-Condition ($validation.Code -eq 0)
    }
    $stage = 'validacao_inicial'
    Invoke-Validator 'initial'
    $results[$stage] = 'APROVADO'
    $stage = 'reinicio'
    [void](Get-InstanceIdentity)
    [void](Invoke-Native $compose ($composeArgs + @('restart', 'postgres')))
    Wait-Ready
    $after = Get-InstanceIdentity
    Assert-Condition ($after.containerId -eq $identity.containerId -and $after.networkId -eq $identity.networkId -and $after.imageId -eq $identity.imageId)
    $results[$stage] = 'APROVADO'
    $stage = 'validacao_persistencia'
    Invoke-Validator 'resume'
    $results[$stage] = 'APROVADO'
} catch {
    $results[$stage] = 'REPROVADO'
    [Console]::Error.WriteLine('Validacao interrompida; erro sanitizado. Nao houve limpeza automatica.')
    $validationFailed = $true
} finally {
    foreach ($entry in $results.GetEnumerator()) { Write-Output "$($entry.Value): $($entry.Key)" }
    Write-Output "Projeto preservado: $project"
    Write-Output "Volume esperado: $volumeName"
    if ($containerId) { Write-Output "Container preservado: $containerId" }
    if ($runDirectory) { Write-Output "Diretorio privado preservado: $runDirectory" }
    # Nenhuma variavel global foi alterada; overrides vivem so nos filhos.
}
if ($validationFailed) { exit 1 }
