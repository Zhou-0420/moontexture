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
node examples/budget/replay.mjs
node examples/budget/motion.mjs
node examples/lab/replay.mjs
node examples/moongltf/check.mjs
node examples/moongltf03/check.mjs --all
node docs/results/check.mjs
moon info --frozen
git diff --exit-code -- src
moon package --frozen --list
python3 examples/package_check.py
```

In PowerShell, run `./verify.ps1 -WithJS` then `python examples/package_check.py`. The second command checks documentation links, compiles the English and Chinese examples as an external consumer on four targets, then rebuilds the isolated archive for the JS tests. Keep assertions enabled.

After a version is available on Mooncakes, repeat with `python examples/package_check.py --registry` in a checkout of that version. The consumer has no local workspace override. It checks the selected source and version with `moon tree --json` and compares every packaged file with the installed copy. The test creates an empty project and can reuse MoonBit's system cache. A successful archive check does not establish registry availability.

## Scope a change

- Add a regression test that demonstrates the original failure. Check the affected targets and run `moon fmt` and `moon info` after changing a public signature. Review generated `.mbti` files with the change.
- For changes to pixel output, use the [optional sample suite](examples/corpus/README.md). Generate reference values independently of the code under test.
- For loading changes, report the asset revision, cache capacities, cold and repeat behavior, cancellation or failure path, and bytes read. Keep throughput measurements separate from pixel validation.
- For performance claims, record hardware, scene, route and limits. Retain failed attempts. A logical texture budget and a process memory sample answer different questions.
- Keep test assets small and link to their source and license in [third-party notices](THIRD_PARTY_NOTICES.md). Do not add caches, full scenes, credentials or generated release binaries.

Describe how you checked the change. Note AI assistance where it materially affected code or evidence. The project's own [history](docs/en/HISTORY.md) describes its development process.
