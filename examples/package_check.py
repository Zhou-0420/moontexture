"""Test a local ZIP or compare a fresh registry consumer to that exact ZIP."""
import argparse
import json
import re
import subprocess
import tempfile
import zipfile
from pathlib import Path, PurePosixPath

ROOT = Path(__file__).resolve().parent.parent


def snippets(path):
    return re.findall(r'\x60{3}moonbit\n([\s\S]*?)\x60{3}', path.read_text('utf-8'))


def extract(archive, library):
    required = {'moon.mod', 'PACKAGE.md', 'LICENSE', 'THIRD_PARTY_NOTICES.md',
                'src/js/bridge.mbt', 'js/worker.mjs', 'docs/en/GUIDE.md',
                'src/residency/motion.mbt', 'js/camera.mjs', 'js/camera.test.mjs'}
    seen = set()
    with zipfile.ZipFile(archive) as z:
        for item in z.infolist():
            name = PurePosixPath(item.filename.replace('\\', '/'))
            if name.is_absolute() or '..' in name.parts or name in seen:
                raise ValueError(str(name))
            if set(name.parts) & {'.git', '.github', '.mooncakes', '_build', 'examples', 'showcase', 'node_modules'}:
                raise ValueError('Unexpected package entry ' + str(name))
            seen.add(name)
            dest = (library / name).resolve()
            if not dest.is_relative_to(library):
                raise ValueError(str(dest))
            if not item.is_dir():
                data = z.read(item)
                assert data == (ROOT / name).read_bytes(), str(name)
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes(data)
    assert not required.difference(map(str, seen))
    assert PurePosixPath('README.md') not in seen
    assert 'readme = "PACKAGE.md"' in (library / 'moon.mod').read_text('utf-8')
    assert 'repository = "https://github.com/Zhou-0420/moontexture"' in (library / 'moon.mod').read_text('utf-8')
    for path in library.rglob('*.md'):
        for ref in re.findall(r'\]\(([^)]+)\)', path.read_text('utf-8')):
            url = ref.split('#', 1)[0]
            if url and not url.startswith(('https://', 'http://')):
                assert (path.parent / url).is_file(), (path.name, url)


def verify_registry(app, lib, version):
    tree = json.loads(subprocess.check_output(['moon', 'tree', '--json'], cwd=app))
    modules = [m for m in tree['modules'] if m['name'] == 'Zhou-0420/moontexture']
    assert len(modules) == 1, modules
    found = modules[0]
    assert found['source']['kind'] == 'registry', found
    assert found['version'] == version, found
    installed = app / '.mooncakes' / 'Zhou-0420' / 'moontexture'
    files = [p.relative_to(lib) for p in lib.rglob('*') if p.is_file()]
    for name in files:
        assert (installed / name).read_bytes() == (lib / name).read_bytes(), str(name)
    print(f'Matched {len(files)} archive files in registry dependency {version}', flush=True)


def exercise(folder, registry):
    app = folder / 'app'
    lib = folder / 'MoonTexture'
    app.mkdir()
    version = re.search(r'^version\s*=\s*"([^"]+)"', (ROOT / 'moon.mod').read_text('utf-8'), re.M)[1]
    extract(ROOT / '_build' / 'publish' / ('Zhou-0420-moontexture-' + version + '.zip'), lib)
    doc = snippets(lib / 'PACKAGE.md')
    assert doc == snippets(lib / 'README.zh-CN.md')
    mod, pkg, main = doc
    parts = snippets(lib / 'docs/en/GUIDE.md')
    assert parts == [snippets(lib / 'docs' / (name + '.md'))[0]
                     for name in ['API', 'NETWORK', 'CACHE', 'RESIDENCY']]
    pkg = pkg.replace('import {', 'import {\n  "Zhou-0420/moontexture/residency",')
    sample = re.search(r'let sample : Bytes = (b".*")', (lib / 'src/cmd/preview/main.mbt').read_text('utf-8'))[1]
    prefix = re.search(r'let rgb : Bytes = (b".*")', (lib / 'src/etc1s_wbtest.mbt').read_text('utf-8'))[1]
    assert 'Zhou-0420/moontexture@' + version + '"' in mod
    if not registry:
        (folder / 'moon.work').write_text('members = ["./app", "./MoonTexture"]\n', encoding='utf-8')
    (app / 'moon.mod').write_text(mod, encoding='utf-8')
    (app / 'moon.pkg').write_text(pkg, encoding='utf-8')
    (app / 'main.mbt').write_text('\n///|\n'.join([main, *parts]), encoding='utf-8')
    (app / 'consumer_wbtest.mbt').write_text('''///|
test "read the preview using the documented public API" {
  let file = ''' + sample + '''
  let plan = choose_texture()
  assert_eq(plan.indices[0], 2)
  assert_eq(plan.bytes, 262144)
  assert_eq(plan.skipped, 0)
  assert_eq(first_read(file), 622)
  let full = preview(file)
  let sliced = fetch_preview(622UL, (o, n) => {
    let off = o.to_int()
    file[off:off+n].to_owned()
  })
  assert_eq(full.width, 32)
  assert_true(full.pixels == sliced.pixels)
  let key : @cache.Asset = { id: "fixture", revision: "v1", size: 622UL }
  let compact = @cache.Cache::new(max_bytes=0, max_encoded_bytes=2048)
  let first = load_original(compact, key, (o, n) => {
    let off = o.to_int()
    file[off:off+n].to_owned()
  })
  let repeat = load_original(compact, key, (_, _) => b"")
  assert_true(first.pixels == repeat.pixels && repeat.pixels == full.pixels)
  assert_eq(compact.stats().encoded_hits, 1)
  compact.resize_encoded(0)
  assert_eq(compact.stats().encoded_bytes, 0)
  let shared = @cache.Cache::new()
  let out = cached_preview(shared, "fixture", "v1", file)
  let hot = load_original(shared, key, (_, _) => b"")
  assert_true(out.pixels == full.pixels && out.pixels == hot.pixels)
  assert_eq(shared.stats().hits, 1)
  assert_eq(shared.stats().decodes, 1)
  assert_true(@mt.decode(file, 5).pixels == b"\\x80\\x82\\xfa\\xff")
}

///|
test "index and load an ETC1S mip from the extracted module" {
  // StainedGlassLamp, Eric Chadwick and Wayfair LLC, CC BY 4.0.
  let prefix = ''' + prefix + '''
  let key : @cache.Asset = { id: "small", revision: "a", size: 17224UL }
  let store = @cache.Cache::new(max_bytes=4)
  let f = store.index(key, prefix[:])
  assert_true(store.pending_bytes() > 0UL)
  assert_eq(store.stats().decodes, 0)
  let level = f.texture.preview(1)
  let mip = b"\\xaf\\xef\\x6a"
  let image = store.load(key, level.index, (off, count) => {
    if off == level.offset && count == mip.length() { mip } else { b"" }
  })
  let eager = @mt.open_prefix(prefix[:], key.size)
  assert_true(image.pixels == eager.decode_level(level.index, mip[:]).pixels)
  assert_eq(store.pending_bytes(), 0UL)
  let warm = store.load(key, level.index, (_, _) => b"")
  assert_true(warm.pixels == image.pixels)
  assert_eq(store.stats().decodes, 1)
  assert_eq(store.stats().hits, 1)
}

///|
test "camera motion keeps an existing sharp image and refines the new one at rest" {
  let item : @residency.Demand = {
    width: 1024, height: 1024, levels: 11,
    pixels: 512, current: -1, priority: 1,
  }
  let moving = @residency.plan_preview(
    [{ ..item, current: 1 }, item], max_bytes=2097152, moving_edge=128,
  )
  assert_true(moving.indices == [1, 3])
  assert_eq(moving.bytes, 1114112)
  let stopped = @residency.plan(
    [{ ..item, current: 1 }, { ..item, current: 3 }],
    max_bytes=2097152, hysteresis=0,
  )
  assert_true(stopped.indices == [1, 1])
  assert_eq(stopped.bytes, 2097152)
}
''', encoding='utf-8')
    for target in ('js', 'wasm', 'wasm-gc', 'native'):
        options = [] if target == 'js' else ['--frozen']
        print('Documentation consumer on ' + target, flush=True)
        command = ['moon', 'test'] + ([] if registry else ['app'])
        subprocess.run([*command, '--target', target, '--deny-warn', *options],
                       cwd=app if registry else folder, check=True)
        if registry and target == 'js':
            verify_registry(app, lib, version)


def verify_adapters(folder):
    # Build in isolation so no compiled JS, local workspace or Git-only
    # example can accidentally satisfy a missing dependency in the package.
    version = re.search(r'^version\s*=\s*"([^"]+)"', (ROOT / 'moon.mod').read_text('utf-8'), re.M)[1]
    extract(ROOT / '_build' / 'publish' / ('Zhou-0420-moontexture-' + version + '.zip'), folder)
    subprocess.run(['moon', 'build', '--target', 'js', '--release', '--deny-warn'], cwd=folder, check=True)
    tests = sorted(str(p.relative_to(folder)) for p in (folder / 'js').glob('*.test.mjs'))
    assert len(tests) >= 4
    subprocess.run(['node', '--test', *tests], cwd=folder, check=True)


if __name__ == '__main__':
    if not __debug__:
        raise RuntimeError('Run without -O to keep assertions enabled')
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--registry', action='store_true',
                        help='Require the exact module from Mooncakes in a new consumer project')
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix='moontexture-') as temp:
        exercise(Path(temp).resolve(), args.registry)
    with tempfile.TemporaryDirectory(prefix='moontexture-js-') as temp:
        verify_adapters(Path(temp).resolve())
