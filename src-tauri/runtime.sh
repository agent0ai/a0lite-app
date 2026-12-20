#!/bin/sh
# Always run in the permanent runtime directory (uv environments cannot move).
set -eu
umask 077
export UV_PYTHON_INSTALL_DIR="$PWD/python" UV_NO_CONFIG=1 UV_NO_CACHE=1 UV_MANAGED_PYTHON=1
case "$1" in
  install)
    case $(uname -m) in
      x86_64) hash=7102a7a85acbd33cd847451ead0b1e955ce28029e17ddb6bcc2bbc35f8fa2595 ;;
      *) echo 'This Linux preview requires x86_64.' >&2; exit 1 ;;
    esac
    curl -fsSL --retry 2 -o uv.tar.gz https://github.com/astral-sh/uv/releases/download/0.13.14/uv-x86_64-unknown-linux-gnu.tar.gz
    echo "$hash  uv.tar.gz" | sha256sum -c -
    tar -xzf uv.tar.gz --strip-components=1 uv-x86_64-unknown-linux-gnu/uv
    rm uv.tar.gz
    ./uv venv --python 3.13 env
    ./uv pip install --python env/bin/python "a0lite>=0.16.1"
    ;;
  check)
    current=$(env/bin/python -c 'from importlib.metadata import version; print(version("a0lite"))')
    exec ./uv pip install --python env/bin/python --dry-run --output-format json \
      --upgrade-package a0lite "a0lite>=$current"
    ;;
  update)
    # The environment is small. Restore it if installation or verification fails.
    backup=$(mktemp -d .rollback.XXXXXX)
    cp -a --reflink=auto env "$backup/env" || { rm -rf "$backup"; exit 1; }
    trap 'rm -rf env; mv "$backup/env" env; rmdir "$backup"' EXIT
    ./uv pip install --python env/bin/python "a0lite==$2"
    ;;
  plugin) ;;
  *) exit 2 ;;
esac
plugin=env/lib/python3.13/site-packages/a0lite/plugins/a0lite/app
mkdir -p "$plugin/extensions"
cp app.py "$plugin/extensions/app.py"
cp plugin.json "$plugin/"
export A0LITE_HOME="$PWD/check"
env/bin/a0lite pipe --check | grep -Fx 'a0lite pipe 1'
echo '{}' | env/bin/a0lite app-state >/dev/null
rm -rf "$PWD/check"
if [ "$1" = update ]; then
  trap - EXIT
  rm -rf "$backup"
fi
