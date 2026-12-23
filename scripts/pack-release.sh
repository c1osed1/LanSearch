#!/usr/bin/env bash
# Pack the current tree into LanSearch-<version>.zip for a GitHub Release.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
version="$(python3 -c 'import json; print(json.load(open("'"$root"'/manifest.json"))["version"])')"
out="$root/LanSearch-${version}.zip"
rm -f "$out"
cd "$root"
python3 - "$out" <<'PY'
import os, sys, zipfile
out = sys.argv[1]
skip = {'.git'}
with zipfile.ZipFile(out, 'w', compression=zipfile.ZIP_DEFLATED) as zf:
    for dirpath, dirnames, filenames in os.walk('.'):
        dirnames[:] = [d for d in dirnames if d not in skip and d != '__pycache__']
        for name in filenames:
            if name.endswith('.zip') or name == '.DS_Store':
                continue
            path = os.path.join(dirpath, name)
            arc = path[2:] if path.startswith('./') else path
            zf.write(path, arc)
print(out)
PY
