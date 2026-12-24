"""Package only the runtime files produced by a clean AgMail build."""
import json
import re
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

dist = Path('dist')
manifest = json.loads((dist / 'manifest.json').read_text())
version = manifest['version']
assert version == json.loads(Path('package.json').read_text())['version']
assert manifest['name'] == 'AgMail'
members = {p.relative_to(dist).as_posix(): p.read_bytes() for pattern in
           ['*.js', '*.css', 'manifest.json', 'icons/*.png', 'icons/*.svg', 'src/*/index.html']
           for p in dist.glob(pattern)}
for name in [manifest['background']['service_worker'], manifest['options_page'],
             manifest['side_panel']['default_path'], *manifest['icons'].values(),
             *(js for script in manifest['content_scripts'] for js in script['js'])]:
    assert members[name], name
assert b'https://www.agmail.app/api/mail' in members['sidepanel.js']
assert b'provider_quota' in members['sidepanel.js']
assert b'http://127.0.0.1:11435/api' in members['sidepanel.js']
assert b'On device' in members['sidepanel.js']
for forbidden in [b'API Key Required', b'Sample inbox', b'Maya Chen', b'Use samples']:
    assert forbidden not in members['sidepanel.js']
for name, data in members.items():
    if re.search(rb'sk-[0-9A-Za-z_-]{22,}|-----BEGIN [A-Z ]*PRIVATE KEY-----', data):
        raise ValueError(f'Possible private credential in {name}')

notices = []
for package in ['react', 'react-dom', 'scheduler', '@anthropic-ai/sdk', 'lucide-react', 'date-fns']:
    package_dir = Path('node_modules') / package
    metadata = json.loads((package_dir / 'package.json').read_text())
    license_file = next(package_dir.glob('LICENSE*'))
    notices.append(f"{package} {metadata['version']}\n\n{license_file.read_text()}")
members['THIRD_PARTY_NOTICES.txt'] = '\n\n'.join(notices).encode()
members['LICENSE'] = Path('LICENSE').read_bytes()

Path('build').mkdir(exist_ok=True)
archive = Path(f'build/AgMail-{version}.zip')
with ZipFile(archive, 'w') as output:
    for name, data in sorted(members.items()):
        info = ZipInfo(name)
        info.external_attr = 0o100644 << 16
        output.writestr(info, data, compress_type=ZIP_DEFLATED, compresslevel=9)
with ZipFile(archive) as output:
    assert output.testzip() is None
print(archive, archive.stat().st_size, 'bytes')
