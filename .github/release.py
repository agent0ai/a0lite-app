"""Validate the tag and package a complete GitHub release from stable native assets."""
import base64
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tomllib


ROOT = 'https://github.com/agent0ai/a0lite-app/releases/download'
PLATFORMS = {
    'darwin-aarch64': 'A0-Lite-macos-arm64.app.tar.gz',
    'darwin-x86_64': 'A0-Lite-macos-x64.app.tar.gz',
    'linux-x86_64': 'A0-Lite-linux-x64.AppImage',
    'linux-aarch64': 'A0-Lite-linux-arm64.AppImage',
}


def version(tag):
    if not re.fullmatch(r'v(?:0|[1-9][0-9]*)(?:\.(?:0|[1-9][0-9]*)){2}', tag):
        sys.exit('Expected vShell.Features.Patch')
    return tuple(map(int, tag[1:].split('.')))


def plan(tag, previous):
    new = version(tag)
    old = version(previous) if previous else (0, 0, 0)
    if not previous and tag != 'v1.0.0':
        sys.exit('Publish the reviewed v1.0.0 draft first')
    if new <= old:
        sys.exit('Tag must be newer than the latest published release')
    if new[0] == old[0]:
        subprocess.run(['git', 'diff', '--exit-code', '--name-only', previous, 'HEAD',
                        '--', 'src-tauri', ':(exclude)src-tauri/AGENTS.md'], check=True)
        return 'reuse'
    cargo = tomllib.loads(Path('src-tauri/Cargo.toml').read_text())
    if cargo['package']['version'] != tag[1:] or new[1:] != (0, 0):
        sys.exit('A new shell needs a matching Cargo version and vX.0.0 tag')
    return 'build'


def content(tag):
    ui = {p.name: p.read_text() for p in sorted(Path('ui').iterdir())
          if p.suffix in {'.html', '.css', '.js', '.svg'}}
    package = {'version': tag[1:], 'ui': ui}
    for name in ('app.py', 'plugin.json'):
        package[name] = (Path('plugin') / name).read_text()
    return json.dumps(package, ensure_ascii=False).encode()


def key_id(encoded):
    # Tauri wraps a minisign public key or detached signature in base64.
    raw = base64.b64decode(encoded).splitlines()[1]
    return base64.b64decode(raw)[2:10]


def package(tag, folder):
    version(tag)
    key = key_id(Path('src-tauri/updater.pub').read_text())
    platforms = {}
    for platform, name in PLATFORMS.items():
        installer = name.replace('.app.tar.gz', '.dmg')
        for asset in (name, installer):
            if not (folder / asset).stat().st_size:
                sys.exit(f'Empty asset: {asset}')
        signature = (folder / (name + '.sig')).read_text().strip()
        if len(key) != 8 or key_id(signature) != key:
            sys.exit(f'Wrong updater signing key for {name}')
        platforms[platform] = {'url': f'{ROOT}/{tag}/{name}', 'signature': signature}
    data = content(tag)
    if len(data) > 16 * 1024 * 1024:
        sys.exit('Content exceeds the native download limit')
    (folder / 'content.json').write_bytes(data)
    manifest = {'version': tag[1:], 'content_sha256': hashlib.sha256(data).hexdigest(),
                'platforms': platforms}
    (folder / 'latest.json').write_text(json.dumps(manifest, indent=2) + '\n')


if __name__ == '__main__':
    if sys.argv[1] == 'plan':
        print(plan(*sys.argv[2:]))
    else:
        package(sys.argv[1], Path('dist'))
