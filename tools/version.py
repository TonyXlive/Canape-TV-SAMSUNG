#!/usr/bin/env python3
"""Écrit le numéro de version de l'appli (app/js/build.js et app/version.json).
À lancer avant chaque publication : la TV compare ce numéro à celui sur GitHub pour se mettre à jour toute seule."""
import json, os, time
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FILES = ['build', 'util', 'tizen', 'avplay', 'sources', 'skip', 'extras', 'ui', 'screens', 'guide', 'grid',
         'viewers', 'bilan', 'ia', 'player', 'main']
build = int(time.strftime('%Y%m%d%H%M', time.gmtime()))
for f in FILES:
    assert os.path.exists(os.path.join(ROOT, 'app', 'js', f + '.js')) or f == 'build', f
with open(os.path.join(ROOT, 'app', 'js', 'build.js'), 'w') as fh:
    fh.write('window.CANAPE_BUILD = %d; // numéro de version, écrit par tools/version.py\n' % build)
    fh.write('window.CANAPE_FILES = %s;\n' % json.dumps(FILES[1:]))
with open(os.path.join(ROOT, 'app', 'version.json'), 'w') as fh:
    json.dump({'build': build, 'date': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), 'files': FILES}, fh)
print('version', build)
