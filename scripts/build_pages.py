"""Build the static Pages artifact without committing the browser key."""
import json
import os
from pathlib import Path
import re
import shutil
import sys

ROOT = Path(__file__).resolve().parents[1]


def build(target, key):
    if not re.fullmatch(r'AIza[A-Za-z0-9_-]{35}', key):
        raise ValueError('Set GOOGLE_MAPS_BROWSER_KEY to the restricted Google browser API key.')
    target.mkdir(parents=True, exist_ok=False)
    for pattern in ('*.html', '*.mjs'):
        for path in ROOT.glob(pattern):
            shutil.copy2(path, target)
    shutil.copytree(ROOT / 'data', target / 'data')
    (target / 'google-maps-config.mjs').write_text(
        f'export const GOOGLE_MAPS_BROWSER_KEY = {json.dumps(key)};\n',
        encoding='utf-8',
    )


if __name__ == '__main__':
    try:
        build(Path(sys.argv[1]), os.environ.get('GOOGLE_MAPS_BROWSER_KEY', '').strip())
    except ValueError as error:
        sys.exit(str(error))
