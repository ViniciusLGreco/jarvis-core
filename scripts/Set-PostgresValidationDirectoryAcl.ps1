# Fixed Windows adapter. No secrets are read; no execution policy is changed.
[CmdletBinding()]
param(
    [Parameter(Mandatory=$true)][ValidatePattern('^[a-f0-9]{32}$')][string]$RunId,
    [Parameter(Mandatory=$true)][string]$Path,
    [Parameter(Mandatory=$true)][ValidateSet('Protect','Verify')][string]$Operation
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
try {
    $target = [IO.Path]::GetFullPath($Path).TrimEnd('\')
    $temporary = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\')
    $repository = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
    $allowed = @((Join-Path $temporary "jarvis-e2e-$RunId"),
        (Join-Path $temporary 'jarvis-e2e-locks'),
        (Join-Path $repository "server\.cache\jarvis-e2e\$RunId"))
    if ($target -notin $allowed -or -not [IO.Path]::IsPathRooted($Path)) { throw 'Path rejected' }
    $current = $target
    while ($current) {
        $item = Get-Item -LiteralPath $current -Force
        if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw 'Reparse point' }
        $parent = [IO.Directory]::GetParent($current)
        if ($null -eq $parent) { break }
        $current = $parent.FullName
    }
    $items = New-Object 'System.Collections.Generic.List[System.IO.FileSystemInfo]'
    $pending = New-Object 'System.Collections.Generic.Stack[string]'
    $pending.Push($target)
    $items.Add((Get-Item -LiteralPath $target -Force))
    while ($pending.Count -gt 0) {
        foreach ($item in @(Get-ChildItem -LiteralPath $pending.Pop() -Force)) {
            if ($items.Count -ge 10000 -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw 'Reparse point or limit' }
            $items.Add($item)
            if ($item.PSIsContainer) { $pending.Push($item.FullName) }
        }
    }
    $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $system = New-Object Security.Principal.SecurityIdentifier('S-1-5-18')
    if ($Operation -eq 'Protect') {
        # Caller creates an empty directory before this operation. Never change
        # permissions recursively on preexisting files or another execution.
        if (@(Get-ChildItem -LiteralPath $target -Force).Count -ne 0) { throw 'Not empty' }
        $acl = New-Object Security.AccessControl.DirectorySecurity
        $acl.SetAccessRuleProtection($true,$false)
        $acl.SetOwner($sid)
        foreach ($identity in @($sid,$system)) {
            $rule = New-Object Security.AccessControl.FileSystemAccessRule($identity,'FullControl','ContainerInherit,ObjectInherit','None','Allow')
            [void]$acl.AddAccessRule($rule)
        }
        Set-Acl -LiteralPath $target -AclObject $acl
    }
    foreach ($item in $items) {
        $acl = Get-Acl -LiteralPath $item.FullName
        if ($item.FullName -eq $target -and -not $acl.AreAccessRulesProtected) { throw 'Inheritance' }
        if ($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -ne $sid.Value) { throw 'Owner' }
        $seen = @{}
        foreach ($rule in $acl.Access) {
            $identity = $rule.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value
            if ($identity -notin @($sid.Value,$system.Value) -or $rule.AccessControlType -ne 'Allow') { throw 'ACL rejected' }
            if (($rule.FileSystemRights -band [Security.AccessControl.FileSystemRights]::FullControl) -eq [Security.AccessControl.FileSystemRights]::FullControl) { $seen[$identity] = $true }
        }
        if (-not $seen.ContainsKey($sid.Value) -or -not $seen.ContainsKey($system.Value)) { throw 'ACL incomplete' }
    }
    Write-Output 'ACL_VERIFIED'
} catch {
    [Console]::Error.WriteLine('ACL_FAILED')
    exit 1
}
