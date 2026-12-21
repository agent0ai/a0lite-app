#!/bin/sh
# Always run in the permanent runtime directory (uv environments cannot move).
set -eu
umask 077
requirement="a0lite>=0.19.0"
export UV_PYTHON_INSTALL_DIR="$PWD/python" UV_NO_CONFIG=1 UV_NO_CACHE=1 UV_MANAGED_PYTHON=1
# Keep dry-run JSON on stdout. Otherwise reserve it for numbered setup stages.
if [ "$1" != check ]; then
  exec 3>&1 1>&2
fi
case "$1" in
  install)
    echo 1 >&3
    case "$(uname -s)-$(uname -m)" in
      Linux-x86_64) target=x86_64-unknown-linux-gnu; hash=7102a7a85acbd33cd847451ead0b1e955ce28029e17ddb6bcc2bbc35f8fa2595 ;;
      Linux-aarch64) target=aarch64-unknown-linux-gnu; hash=491d65a789c851fd4c05d7bcd053086bcfd0c949f4bacf80dff267da2d2b16bc ;;
      Darwin-arm64) target=aarch64-apple-darwin; hash=698daab0890891db80485b6f400c1952b322c651f0a2a0213ce933da91e6a368 ;;
      Darwin-x86_64) target=x86_64-apple-darwin; hash=6d070845aa31c6733cc1e6e1900ffbbbfbaad6069a5a52a6ce5f745f179c9c3b ;;
      *) echo 'Unsupported operating system or processor.' >&2; exit 1 ;;
    esac
    curl -fsSL --retry 2 -o uv.tar.gz "https://github.com/astral-sh/uv/releases/download/0.13.14/uv-$target.tar.gz"
    if command -v sha256sum >/dev/null; then
      echo "$hash  uv.tar.gz" | sha256sum -c -
    else
      echo "$hash  uv.tar.gz" | shasum -a 256 -c -
    fi
    tar -xzf uv.tar.gz --strip-components=1 "uv-$target/uv"
    rm uv.tar.gz
    echo 2 >&3
    ./uv venv --python 3.13 env
    echo 3 >&3
    ./uv pip install --python env/bin/python "$requirement"
    ;;
  check)
    current=$(env/bin/python -c 'from importlib.metadata import version; print(version("a0lite"))')
    exec ./uv pip install --python env/bin/python --dry-run --output-format json \
      --upgrade-package a0lite "a0lite>=$current"
    ;;
  plugin|update)
    # The environment is small. Restore it if installation or verification fails.
    echo 2 >&3
    backup=$(mktemp -d .rollback.XXXXXX)
    cp -a env "$backup/env" || { rm -rf "$backup"; exit 1; }
    trap 'rm -rf env; mv "$backup/env" env; rmdir "$backup"' EXIT
    echo 3 >&3
    if [ "$1" = update ]; then requirement="a0lite==$2"; fi
    ./uv pip install --python env/bin/python "$requirement"
    ;;
  *) exit 2 ;;
esac
echo 4 >&3
plugin=env/lib/python3.13/site-packages/a0lite/plugins/a0lite/app
mkdir -p "$plugin/extensions"
cp app.py "$plugin/extensions/app.py"
cp plugin.json "$plugin/"
export A0LITE_HOME="$PWD/check"
env/bin/a0lite pipe --check | grep -Fx 'a0lite pipe 1'
echo '{}' | env/bin/a0lite app-state >/dev/null
rm -rf "$PWD/check"
if [ "$1" != install ]; then
  trap - EXIT
  rm -rf "$backup"
fi
