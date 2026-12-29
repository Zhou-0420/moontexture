# Contributing to MoonTexture

Start with one reproducible case. For an asset report, include the encoder, codec, dimensions, mip, file size, expected outcome, observed result and toolchain. Use a file you may share or a minimal synthetic fixture. See [security reporting](SECURITY.md) for sensitive cases.

## Set up a checkout

The local reference environment used MoonBit compiler `v1.0.0-rc3+59b6157b9`, Moon `0.1.20261218`, Node `24.21.0` and Windows. The CI workflow tracks the latest stable MoonBit toolchain. Python 3.10+ is used for the independent package check. The first build resolves registry dependencies. The layout does not need npm installation.

```sh
export MOON_REGISTRY_API=1
moon check --target js --deny-warn
moon fmt --check
for target in js wasm wasm-gc native
do
  moon test --target "$target" --frozen --deny-warn
  moon run src/cmd/preview --target "$target" --frozen --deny-warn
done
moon build --target js --release --frozen --deny-warn
node --test js/loader.test.mjs js/residency.test.mjs js/prefetch.test.mjs js/camera.test.mjs
node examples/lab/replay.mjs
node examples/moongltf/check.mjs
node docs/results/check.mjs
moon info --frozen
git diff --exit-code -- src
moon package --frozen --list
python3 examples/package_check.py
```

In PowerShell, run `./verify.ps1 -WithJS` then `python examples/package_check.py`. The second command checks documentation links in the archive and builds the English and Chinese MoonBit examples as an external consumer. Keep assertions enabled. The local source archive may warn about an unset repository field before a remote is configured.

## Scope a change

- Add a regression test that demonstrates the original failure. Check the affected targets and run `moon fmt` and `moon info` after changing a public signature. Review generated `.mbti` files with the change.
- For changes to pixel output, use the [optional sample suite](examples/corpus/README.md). Generate reference values independently of the code under test.
- For loading changes, report the asset revision, cache capacities, cold and repeat behavior, cancellation or failure path, and bytes read. Keep throughput measurements separate from pixel validation.
- For performance claims, record hardware, scene, route and limits. Retain failed attempts. A logical texture budget and a process memory sample answer different questions.
- Keep test assets small and link to their source and license in [third-party notices](THIRD_PARTY_NOTICES.md). Do not add caches, full scenes, credentials or generated release binaries.

Describe how you checked the change. Note AI assistance where it materially affected code or evidence. The project's own [history](docs/en/HISTORY.md) describes its development process.
