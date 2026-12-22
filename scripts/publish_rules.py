import argparse
import base64
import json
from pathlib import Path

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey


ROOT = Path(__file__).resolve().parents[1]
BLOCKER = ROOT / 'src' / 'chrome' / 'browser' / 'rail_content_blocker'
RULES = BLOCKER / 'rules'
VERSION = RULES / 'version.txt'
VERIFIER = BLOCKER / 'rail_rules.cc'
FEED = ROOT / 'feeds' / 'rail_rules.txt'
KEY = Path.home() / '.rail' / 'rules-ed25519.key'
MESSAGE_PREFIX = b'rail-rules\n'


def read_rules():
    return {
        'filters': (RULES / 'rail.txt').read_text(encoding='utf-8'),
        'aliases': (RULES / 'aliases.txt').read_text(encoding='utf-8'),
        'scripts': {
            path.name.replace('_', '-'): path.read_text(encoding='utf-8')
            for path in sorted(RULES.glob('*.js'))
        },
        'replacements': {
            path.name: base64.b64encode(path.read_bytes()).decode('ascii')
            for path in sorted((RULES / 'replacements').iterdir())
        },
    }


def load_key(path):
    key = Ed25519PrivateKey.from_private_bytes(base64.b64decode(path.read_text(encoding='ascii')))
    public_key = base64.b64encode(key.public_key().public_bytes_raw()).decode('ascii')
    if '"{}"'.format(public_key) not in VERIFIER.read_text(encoding='utf-8'):
        raise SystemExit('{} does not match the public key in {}'.format(path, VERIFIER.name))
    return key


def read_published(feed, public_key):
    if not feed.exists():
        return None
    signature, payload = feed.read_bytes().split(b'\n', 1)
    try:
        public_key.verify(base64.b64decode(signature), MESSAGE_PREFIX + payload)
    except InvalidSignature:
        raise SystemExit('{} is not signed with this key'.format(feed))
    return json.loads(payload)


def sign(key, version, rules):
    payload = json.dumps({'version': version, **rules}).encode('ascii')
    signature = base64.b64encode(key.sign(MESSAGE_PREFIX + payload))
    return signature + b'\n' + payload


def main():
    parser = argparse.ArgumentParser(description="Sign Rail's own blocker rules for installed copies")
    parser.add_argument('--key', type=Path, default=KEY)
    parser.add_argument('--output', type=Path, default=FEED)
    args = parser.parse_args()

    key = load_key(args.key)
    rules = read_rules()
    version = int(VERSION.read_text(encoding='ascii'))
    published = read_published(args.output, key.public_key())
    if published:
        if published == {'version': published['version'], **rules}:
            print('version {} is already published'.format(published['version']))
            return
        version = max(version, published['version'] + 1)
        VERSION.write_text('{}\n'.format(version), encoding='ascii', newline='\n')
    args.output.write_bytes(sign(key, version, rules))
    print('signed version {} into {}'.format(version, args.output))


if __name__ == '__main__':
    main()
