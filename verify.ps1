param([switch]$WithJS)
$ErrorActionPreference='Stop'
Push-Location -LiteralPath $PSScriptRoot
try {
  if (!$env:MOON_REGISTRY_API){$env:MOON_REGISTRY_API='1'}
  & moon check --target js --deny-warn
  if ($LASTEXITCODE){throw 'Dependency check failed'}
  & moon fmt --check
  if ($LASTEXITCODE){throw 'Formatting check failed'}
  foreach ($t in 'js','wasm','wasm-gc','native'){
    & moon test --target $t --frozen --deny-warn
    if ($LASTEXITCODE){throw "Failed on $t"}
    & moon run src/cmd/preview --target $t --frozen --deny-warn
    if ($LASTEXITCODE){throw "Preview failed on $t"}
  }
  & moon build --target js --release --frozen --deny-warn
  if ($LASTEXITCODE){throw 'JS build failed'}
  if ($WithJS) {
    & node --test js/loader.test.mjs js/residency.test.mjs js/prefetch.test.mjs js/camera.test.mjs
    if ($LASTEXITCODE){throw 'Async loader tests failed'}
    & node docs/results/check.mjs
    if ($LASTEXITCODE){throw 'Measurement check failed'}
    if (Test-Path -LiteralPath 'examples/budget/replay.mjs') {
      & node examples/budget/replay.mjs
      if ($LASTEXITCODE){throw 'Texture budget replay failed'}
      & node examples/budget/motion.mjs
      if ($LASTEXITCODE){throw 'Motion replay failed'}
    }
    if (Test-Path -LiteralPath 'examples/lab/replay.mjs') {
      & node examples/lab/replay.mjs
      if ($LASTEXITCODE){throw 'Pixel comparison failed'}
    }
    if (Test-Path -LiteralPath 'examples/moongltf/check.mjs') {
      & node examples/moongltf/check.mjs
      if ($LASTEXITCODE){throw 'Downstream glTF check failed'}
    }
    if (Test-Path -LiteralPath 'examples/moongltf03/check.mjs') {
      & node examples/moongltf03/check.mjs --all
      if ($LASTEXITCODE){throw 'Material bridge check failed'}
    }
  }
  & moon info --frozen
  if ($LASTEXITCODE){throw 'Could not generate interface'}
  & moon package --frozen --list
  if ($LASTEXITCODE){throw 'Source package failed'}
} finally { Pop-Location }
