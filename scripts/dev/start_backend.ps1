# Starts the FastAPI backend locally. Run from anywhere; secrets come from WILDFIRE_WEB/.env
$root = Resolve-Path "$PSScriptRoot\..\.."
Set-Location $root
if (Test-Path .env) {
    Get-Content .env | Where-Object { $_ -match '^\s*[^#\s][^=]*=' } | ForEach-Object {
        $name, $value = $_ -split '=', 2
        Set-Item -Path "Env:$($name.Trim())" -Value $value.Trim()
    }
}
$env:PYTHONPATH = $root.Path
python -m uvicorn backend.main:app --host 0.0.0.0 --port 8000 --reload
