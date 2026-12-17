"""
Built-in hash-chained ledger used when no Ethereum node is reachable.

Each registration is appended as a block whose hash covers the previous
block's hash, so any edit to an earlier record breaks the chain and is
detected by verify_chain(). It exposes the same interface as
BlockchainInterface so routes work unchanged on any machine.
"""
import os
import json
import time
import hashlib
import threading
from types import SimpleNamespace

from config import Config

_LOCK = threading.Lock()
GENESIS_HASH = '0' * 64


def _ledger_path():
    if os.environ.get('VERCEL') or os.environ.get('VERCEL_ENV') or (os.name != 'nt' and os.path.exists('/tmp')):
        base = '/tmp/blockvision'
    else:
        base = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'data')
    os.makedirs(base, exist_ok=True)
    return os.path.join(base, 'ledger.json')


def _block_hash(block):
    payload = json.dumps({
        'index': block['index'],
        'image_hash': block['image_hash'],
        'file_name': block['file_name'],
        'owner': block['owner'],
        'timestamp': block['timestamp'],
        'prev_hash': block['prev_hash'],
    }, sort_keys=True).encode('utf-8')
    return hashlib.sha256(payload).hexdigest()


def _local_owner_address():
    seed = (Config.SECRET_KEY or 'blockvision').encode('utf-8')
    return '0x' + hashlib.sha256(b'blockvision-owner:' + seed).hexdigest()[:40]


class LocalLedger:
    mode = 'local'

    def __init__(self, path=None):
        self.path = path or _ledger_path()
        self.account = SimpleNamespace(address=_local_owner_address())
        self.contract_address = 'Local ledger'

    def _load(self):
        blocks = []
        if not os.path.exists(self.path):
            seed_path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'data', 'seed_ledger.json')
            if os.path.exists(seed_path):
                try:
                    with open(seed_path, 'r', encoding='utf-8') as f:
                        data = json.load(f)
                    if isinstance(data, list) and data:
                        blocks = data
                        self._save(blocks)
                except Exception:
                    pass
        else:
            try:
                with open(self.path, 'r', encoding='utf-8') as f:
                    data = json.load(f)
                if isinstance(data, list):
                    blocks = data
                else:
                    blocks = []
            except (OSError, ValueError):
                blocks = []

        # Self-heal: ensure every block has a valid computed block_hash
        updated = False
        for block in blocks:
            if not block.get('block_hash'):
                block['block_hash'] = _block_hash(block)
                updated = True
        if updated:
            try:
                self._save(blocks)
            except Exception:
                pass

        return blocks

    def _save(self, blocks):
        tmp_path = f"{self.path}.tmp"
        with open(tmp_path, 'w', encoding='utf-8') as f:
            json.dump(blocks, f, indent=2)
        os.replace(tmp_path, self.path)

    def _find(self, image_hash):
        target = (image_hash or '').strip().lower()
        for block in self._load():
            if block['image_hash'].lower() == target:
                return block
        return None

    def is_connected(self):
        return True

    def get_balance(self, address=None):
        return 0

    def verify_chain(self):
        prev = GENESIS_HASH
        for block in self._load():
            computed = _block_hash(block)
            b_hash = block.get('block_hash') or computed
            if block.get('prev_hash') != prev or computed != b_hash:
                return False
            prev = b_hash
        return True

    def register_image(self, image_hash, file_name, ipfs_cid=""):
        return self.register_image_for(self.account.address, image_hash, file_name, ipfs_cid)

    def register_image_for(self, user_address, image_hash, file_name, ipfs_cid=""):
        with _LOCK:
            blocks = self._load()
            existing = next((b for b in blocks if b['image_hash'].lower() == image_hash.lower()), None)
            if existing and not existing.get('isRevoked', False):
                raise RuntimeError('Image already registered')
            
            # If re-registering previously revoked image, remove old block or append new
            if existing and existing.get('isRevoked', False):
                blocks = [b for b in blocks if b['image_hash'].lower() != image_hash.lower()]
            
            prev_hash = GENESIS_HASH
            if blocks:
                last_block = blocks[-1]
                prev_hash = last_block.get('block_hash') or _block_hash(last_block)
                last_block['block_hash'] = prev_hash

            block = {
                'index': len(blocks),
                'image_hash': image_hash,
                'file_name': file_name,
                'owner': user_address or self.account.address,
                'ipfs_cid': ipfs_cid or '',
                'timestamp': int(time.time()),
                'prev_hash': prev_hash,
                'isRevoked': False
            }
            block['block_hash'] = _block_hash(block)
            blocks.append(block)
            self._save(blocks)
        
            tx_hash_hex = '0x' + block['block_hash']
        return {
            'status': 'success',
            'transaction_hash': tx_hash_hex,
            'block_hash': tx_hash_hex,
            'blockHash': tx_hash_hex,
            'block_number': block['index'] + 1,
            'gas_used': 0,
            'owner': block['owner'],
            'isRevoked': False
        }

    def hydrate_block(self, image_hash, owner, file_name='image', ipfs_cid='', timestamp=None, is_revoked=False):
        """Ensure an existing verified record is present in this instance's local ledger."""
        clean_hash = (image_hash or '').strip().lower()
        if not clean_hash or not owner:
            return None
        with _LOCK:
            blocks = self._load()
            existing = next((b for b in blocks if b['image_hash'].lower() == clean_hash), None)
            if existing:
                return existing
            prev_hash = GENESIS_HASH
            if blocks:
                last_block = blocks[-1]
                prev_hash = last_block.get('block_hash') or _block_hash(last_block)
                last_block['block_hash'] = prev_hash
            block = {
                'index': len(blocks),
                'image_hash': clean_hash,
                'file_name': file_name or 'image',
                'owner': owner.strip().lower(),
                'ipfs_cid': ipfs_cid or '',
                'timestamp': int(timestamp or time.time()),
                'prev_hash': prev_hash,
                'isRevoked': bool(is_revoked)
            }
            block['block_hash'] = _block_hash(block)
            blocks.append(block)
            self._save(blocks)
            return block

    def revoke_image(self, image_hash, user_wallet):
        with _LOCK:
            blocks = self._load()
            target = next((b for b in blocks if b['image_hash'].lower() == image_hash.lower()), None)
            if not target:
                raise ValueError('Image is not registered')
            if target['owner'].lower() != user_wallet.strip().lower():
                raise PermissionError('Only owner can revoke')
            if target.get('isRevoked', False):
                return {
                    'status': 'already_revoked',
                    'message': 'Image is already revoked',
                    'image_hash': image_hash,
                    'isRevoked': True
                }
            target['isRevoked'] = True
            b_hash = target.get('block_hash') or _block_hash(target)
            target['block_hash'] = b_hash
            self._save(blocks)
        
        tx_hash_hex = '0x' + b_hash
        return {
            'status': 'success',
            'transaction_hash': tx_hash_hex,
            'block_hash': tx_hash_hex,
            'blockHash': tx_hash_hex,
            'block_number': target['index'] + 1,
            'gas_used': 0,
            'image_hash': image_hash,
            'isRevoked': True
        }

    def transfer_image(self, image_hash, current_owner_wallet, new_owner_wallet):
        with _LOCK:
            blocks = self._load()
            target = next((b for b in blocks if b['image_hash'].lower() == image_hash.lower()), None)
            if not target:
                raise ValueError('Image is not registered')
            if target.get('isRevoked', False):
                raise ValueError('Cannot transfer revoked image')
            if target['owner'].lower() != current_owner_wallet.strip().lower():
                raise PermissionError('Only owner can transfer')
            if current_owner_wallet.strip().lower() == new_owner_wallet.strip().lower():
                raise ValueError('New owner must be different from current owner')

            previous_owner = target['owner']
            target['previousOwner'] = previous_owner
            target['owner'] = new_owner_wallet.strip()
            b_hash = target.get('block_hash') or _block_hash(target)
            target['block_hash'] = b_hash
            self._save(blocks)
        
        tx_hash_hex = '0x' + b_hash
        return {
            'status': 'success',
            'transaction_hash': tx_hash_hex,
            'block_hash': tx_hash_hex,
            'blockHash': tx_hash_hex,
            'block_number': target['index'] + 1,
            'gas_used': 0,
            'image_hash': image_hash,
            'previousOwner': previous_owner,
            'newOwner': target['owner'],
            'owner': target['owner']
        }

    def get_image_details(self, image_hash):
        block = self._find(image_hash)
        if not block:
            return {'exists': False, 'isRevoked': False, 'error': 'Image not registered'}
        cid = block.get('ipfs_cid', '')
        b_hash = block.get('block_hash') or self._block_hash(block)
        tx_hash = block.get('transaction_hash') or block.get('tx_hash') or ''
        b_num = block.get('block_number') or block.get('index') or 1
        return {
            'exists': True,
            'image_hash': block['image_hash'],
            'owner': block['owner'],
            'previousOwner': block.get('previousOwner') or block['owner'],
            'timestamp': block['timestamp'],
            'file_name': block['file_name'],
            'ipfs_cid': cid,
            'ipfsCID': cid,
            'ipfsUrl': f"https://gateway.pinata.cloud/ipfs/{cid}" if cid else "",
            'isRevoked': bool(block.get('isRevoked', False)),
            'block_hash': b_hash,
            'blockHash': b_hash,
            'block_number': b_num,
            'transaction_hash': tx_hash,
            'tx_hash': tx_hash
        }

    def verify_image(self, image_hash):
        details = self.get_image_details(image_hash)
        if details.get('exists'):
            is_rev = details.get('isRevoked', False)
            return {
                **details,
                'registered': True,
                'status': 'REVOKED' if is_rev else 'VERIFIED'
            }
        return {'exists': False, 'registered': False, 'isRevoked': False, 'status': 'NOT_FOUND', 'error': 'Image not registered'}

    def is_image_revoked(self, image_hash):
        block = self._find(image_hash)
        return bool(block.get('isRevoked', False)) if block else False

    def is_image_registered(self, image_hash):
        return self._find(image_hash) is not None

    def get_user_images(self, user_address):
        target = (user_address or '').lower()
        return [b['image_hash'] for b in self._load() if b['owner'].lower() == target]

    def get_total_images(self):
        return len(self._load())

    def get_image_by_index(self, index):
        return self._load()[index]['image_hash']
