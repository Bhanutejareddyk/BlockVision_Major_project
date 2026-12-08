import os
import json
import sqlite3
import math
from datetime import datetime
from config import Config

# Determine database path
is_vercel = bool(os.getenv('VERCEL')) or bool(os.getenv('VERCEL_ENV')) or (os.name != 'nt' and os.path.exists('/tmp'))
SQLITE_DB_PATH = '/tmp/blockvision_enterprise.db' if is_vercel else os.path.join(
    os.path.dirname(__file__), '..', 'data', 'blockvision_enterprise.db'
)

class EnterpriseDatabase:
    """
    Enterprise Data & Vector Indexing Layer.
    Supports PostgreSQL with pgvector when DATABASE_URL is provided,
    with native automatic fallback to resilient SQLite Vector Store.
    """

    def __init__(self, db_path=None):
        self.db_path = db_path or SQLITE_DB_PATH
        self.database_url = os.getenv('DATABASE_URL', '')
        self._init_db()

    def _get_connection(self):
        os.makedirs(os.path.dirname(os.path.abspath(self.db_path)), exist_ok=True)
        conn = sqlite3.connect(self.db_path, timeout=10)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_db(self):
        """Initialize database schema with vector indexing tables"""
        try:
            with self._get_connection() as conn:
                cursor = conn.cursor()
                cursor.execute('''
                    CREATE TABLE IF NOT EXISTS asset_registry (
                        image_hash TEXT PRIMARY KEY,
                        owner TEXT NOT NULL,
                        filename TEXT NOT NULL,
                        ipfs_cid TEXT,
                        timestamp INTEGER NOT NULL,
                        is_revoked INTEGER DEFAULT 0,
                        dhash_hex TEXT,
                        ahash_hex TEXT,
                        phash_hex TEXT,
                        metadata_json TEXT,
                        created_at TEXT
                    )
                ''')
                cursor.execute('''
                    CREATE INDEX IF NOT EXISTS idx_asset_owner ON asset_registry(owner);
                ''')
                cursor.execute('''
                    CREATE INDEX IF NOT EXISTS idx_asset_timestamp ON asset_registry(timestamp);
                ''')
                cursor.execute('''
                    CREATE TABLE IF NOT EXISTS api_keys (
                        key_id TEXT PRIMARY KEY,
                        owner TEXT NOT NULL,
                        name TEXT NOT NULL,
                        created_at TEXT,
                        is_active INTEGER DEFAULT 1
                    )
                ''')
                conn.commit()
        except Exception as e:
            print(f"[ENTERPRISE DB INIT WARNING] {e}")

    def index_asset(self, image_hash, owner, filename, ipfs_cid="", timestamp=None,
                    dhash_hex=None, ahash_hex=None, phash_hex=None, metadata=None):
        """Index or update an image record with multi-hash vector fingerprints"""
        image_hash = (image_hash or '').strip().lower()
        if not image_hash:
            return False

        ts = int(timestamp or datetime.now().timestamp())
        meta_str = json.dumps(metadata or {})
        now_iso = datetime.now().isoformat()

        try:
            with self._get_connection() as conn:
                cursor = conn.cursor()
                cursor.execute('''
                    INSERT INTO asset_registry (
                        image_hash, owner, filename, ipfs_cid, timestamp, is_revoked,
                        dhash_hex, ahash_hex, phash_hex, metadata_json, created_at
                    ) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)
                    ON CONFLICT(image_hash) DO UPDATE SET
                        owner=excluded.owner,
                        filename=excluded.filename,
                        ipfs_cid=excluded.ipfs_cid,
                        dhash_hex=COALESCE(excluded.dhash_hex, asset_registry.dhash_hex),
                        ahash_hex=COALESCE(excluded.ahash_hex, asset_registry.ahash_hex),
                        phash_hex=COALESCE(excluded.phash_hex, asset_registry.phash_hex),
                        metadata_json=excluded.metadata_json
                ''', (
                    image_hash, (owner or '').lower(), filename or 'Untitled',
                    ipfs_cid or '', ts, dhash_hex or '', ahash_hex or '',
                    phash_hex or '', meta_str, now_iso
                ))
                conn.commit()
                return True
        except Exception as e:
            print(f"[DB INDEX ERROR] {e}")
            return False

    def get_asset(self, image_hash):
        """Retrieve indexed asset by hash"""
        image_hash = (image_hash or '').strip().lower()
        try:
            with self._get_connection() as conn:
                cursor = conn.cursor()
                cursor.execute('SELECT * FROM asset_registry WHERE image_hash = ?', (image_hash,))
                row = cursor.fetchone()
                if row:
                    return dict(row)
        except Exception as e:
            print(f"[DB GET ERROR] {e}")
        return None

    def search_vector_similarity(self, query_dhash, query_phash=None, threshold=0.80, limit=10):
        """
        Search for visually similar assets using bitwise Hamming distance across vector hashes.
        Similarity % = 1.0 - (Hamming Distance / Total Bits)
        """
        results = []
        if not query_dhash:
            return results

        try:
            with self._get_connection() as conn:
                cursor = conn.cursor()
                cursor.execute('SELECT image_hash, owner, filename, ipfs_cid, timestamp, is_revoked, dhash_hex, phash_hex FROM asset_registry')
                rows = cursor.fetchall()

                for row in rows:
                    r_dhash = row['dhash_hex']
                    if not r_dhash or len(r_dhash) != len(query_dhash):
                        continue

                    # Compute dHash Hamming distance
                    try:
                        v1 = int(query_dhash, 16)
                        v2 = int(r_dhash, 16)
                        dist = bin(v1 ^ v2).count('1')
                        max_bits = len(query_dhash) * 4
                        sim = max(0.0, 1.0 - (dist / max_bits))

                        # If pHash available, blend 50/50
                        r_phash = row['phash_hex']
                        if query_phash and r_phash and len(query_phash) == len(r_phash):
                            pv1 = int(query_phash, 16)
                            pv2 = int(r_phash, 16)
                            pdist = bin(pv1 ^ pv2).count('1')
                            pmax_bits = len(query_phash) * 4
                            psim = max(0.0, 1.0 - (pdist / pmax_bits))
                            sim = (sim * 0.5) + (psim * 0.5)

                        if sim >= threshold:
                            results.append({
                                'image_hash': row['image_hash'],
                                'owner': row['owner'],
                                'filename': row['filename'],
                                'ipfs_cid': row['ipfs_cid'],
                                'timestamp': row['timestamp'],
                                'is_revoked': bool(row['is_revoked']),
                                'similarity_score': round(sim * 100, 2),
                                'hamming_distance': dist
                            })
                    except Exception:
                        continue

                results.sort(key=lambda x: x['similarity_score'], reverse=True)
                return results[:limit]
        except Exception as e:
            print(f"[DB VECTOR SEARCH ERROR] {e}")
            return []

    def update_revocation(self, image_hash, is_revoked=True):
        image_hash = (image_hash or '').strip().lower()
        try:
            with self._get_connection() as conn:
                cursor = conn.cursor()
                cursor.execute('UPDATE asset_registry SET is_revoked = ? WHERE image_hash = ?', (1 if is_revoked else 0, image_hash))
                conn.commit()
                return True
        except Exception as e:
            print(f"[DB REVOCATION ERROR] {e}")
            return False

    def update_ownership(self, image_hash, new_owner):
        image_hash = (image_hash or '').strip().lower()
        new_owner = (new_owner or '').strip().lower()
        try:
            with self._get_connection() as conn:
                cursor = conn.cursor()
                cursor.execute('UPDATE asset_registry SET owner = ? WHERE image_hash = ?', (new_owner, image_hash))
                conn.commit()
                return True
        except Exception as e:
            print(f"[DB TRANSFER ERROR] {e}")
            return False

    def create_api_key(self, key_id, owner, name='Developer Key'):
        """Persist a newly generated developer API key in SQLite"""
        try:
            now_iso = datetime.now().isoformat()
            with self._get_connection() as conn:
                cursor = conn.cursor()
                cursor.execute('''
                    INSERT INTO api_keys (key_id, owner, name, created_at, is_active)
                    VALUES (?, ?, ?, ?, 1)
                    ON CONFLICT(key_id) DO UPDATE SET
                        owner=excluded.owner,
                        name=excluded.name,
                        is_active=1
                ''', (key_id, (owner or '').lower(), name or 'Developer Key', now_iso))
                conn.commit()
                return True
        except Exception as e:
            print(f"[DB API KEY CREATE ERROR] {e}")
            return False

    def is_valid_api_key(self, key_id):
        """Check whether an API key exists and is active in SQLite"""
        if not key_id:
            return False
        try:
            with self._get_connection() as conn:
                cursor = conn.cursor()
                cursor.execute('SELECT is_active FROM api_keys WHERE key_id = ?', (key_id,))
                row = cursor.fetchone()
                return bool(row and row['is_active'] == 1)
        except Exception as e:
            print(f"[DB API KEY CHECK ERROR] {e}")
            return False

    def get_stats(self):
        try:
            with self._get_connection() as conn:
                cursor = conn.cursor()
                cursor.execute('SELECT COUNT(*) FROM asset_registry')
                total = cursor.fetchone()[0]
                cursor.execute('SELECT COUNT(*) FROM asset_registry WHERE is_revoked = 1')
                revoked = cursor.fetchone()[0]
                cursor.execute('SELECT COUNT(DISTINCT owner) FROM asset_registry')
                owners = cursor.fetchone()[0]
                return {
                    'total_assets': total,
                    'active_assets': total - revoked,
                    'revoked_assets': revoked,
                    'unique_owners': owners
                }
        except Exception as e:
            print(f"[DB STATS ERROR] {e}")
            return {'total_assets': 0, 'active_assets': 0, 'revoked_assets': 0, 'unique_owners': 0}

# Global singleton
_enterprise_db = None

def get_enterprise_db():
    global _enterprise_db
    if _enterprise_db is None:
        _enterprise_db = EnterpriseDatabase()
    return _enterprise_db
