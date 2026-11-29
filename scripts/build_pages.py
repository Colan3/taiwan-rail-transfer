"""Build the static Pages artifact without committing the browser key."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import sys

ROOT = Path(__file__).resolve().parents[1]
MODULE_URL = re.compile(r"""(\./[a-z][\w-]*\.mjs)(?=["'])""")


def add_station_names(data):
    locations_path = data / 'station-locations.json'
    locations = json.loads(locations_path.read_text(encoding='utf-8'))
    manifest = json.loads((data / 'dates.json').read_text(encoding='utf-8'))
    for date in manifest['availableDates']:
        network = data / 'network' / f'{date}.json'
        if not network.is_file():
            continue
        timetable = json.loads(network.read_text(encoding='utf-8'))
        served = {stop[0] for train in timetable['trains']
                  if train[0] != 'TRA' or len(train) < 5 or '專開' not in (train[4] or '')
                  for stop in train[3]}
        for station in served:
            if station in locations:
                locations[station]['name'] = timetable['stations'][station]
    locations_path.write_text(json.dumps(locations, ensure_ascii=False) + '\n', encoding='utf-8')


def version_module_urls(target):
    pages = sorted([*target.glob('*.html'), *target.glob('*.mjs')])
    digest = hashlib.sha256()
    for page in pages:
        digest.update(page.name.encode())
        digest.update(page.read_bytes())
    version = digest.hexdigest()[:16]
    for page in pages:
        content = page.read_text(encoding='utf-8')
        updated = MODULE_URL.sub(rf'\1?v={version}', content)
        if updated != content:
            page.write_text(updated, encoding='utf-8')


def build(target, key):
    if not re.fullmatch(r'AIza[A-Za-z0-9_-]{35}', key):
        raise ValueError('Set GOOGLE_MAPS_BROWSER_KEY to the restricted Google browser API key.')
    target.mkdir(parents=True, exist_ok=False)
    for pattern in ('*.html', '*.mjs'):
        for path in ROOT.glob(pattern):
            shutil.copy2(path, target)
    shutil.copytree(ROOT / 'data', target / 'data')
    add_station_names(target / 'data')
    (target / 'google-maps-config.mjs').write_text(
        f'export const GOOGLE_MAPS_BROWSER_KEY = {json.dumps(key)};\n',
        encoding='utf-8',
    )
    version_module_urls(target)


if __name__ == '__main__':
    try:
        build(Path(sys.argv[1]), os.environ.get('GOOGLE_MAPS_BROWSER_KEY', '').strip())
    except ValueError as error:
        sys.exit(str(error))
