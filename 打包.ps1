$ErrorActionPreference="Stop"
python (Join-Path $PSScriptRoot "构建.py")
if ($LASTEXITCODE -ne 0) {throw "打包失败"}
