# 在测试工作区执行。只构建和测试，不安装、推送或合并。
$ErrorActionPreference = 'Stop'
Push-Location -LiteralPath $PSScriptRoot
try {
    & (Join-Path $PSScriptRoot '打包.ps1')
    $cases = @(Get-ChildItem -LiteralPath 'tests' -Filter '*.cjs' -File | Sort-Object Name | Select-Object -ExpandProperty FullName)
    if (!$cases.Count) { throw '没有找到自动测试。' }
    $report = node --test --test-reporter=tap @cases
    $result = $LASTEXITCODE
    if ($result -ne 0 -or !($report -match '^# tests [1-9]') -or ($report -match '^# (skipped|todo) [1-9]')) {
        $report
        throw '测试未完整通过，请检查以上输出。'
    }
    $report | Select-String '^# (tests|pass|fail|skipped|duration_ms) '
    Write-Output '自动检查完成。合入前还需用隔离的 Zotero 配置复测独立版和依赖版。'
}
finally {
    Pop-Location
}
