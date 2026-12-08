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
                cursor.execute('''
                    CREATE TABLE IF NOT EXISTS admin_users (
                        admin_id TEXT PRIMARY KEY,
                        username TEXT UNIQUE NOT NULL,
                        email TEXT UNIQUE,
                        password_hash TEXT NOT NULL,
                        role TEXT NOT NULL,
                        is_active INTEGER DEFAULT 1,
                        mfa_secret TEXT DEFAULT '',
                        mfa_enabled INTEGER DEFAULT 0,
                        wallet_address TEXT DEFAULT '',
                        created_at TEXT NOT NULL,
                        last_login TEXT,
                        created_by TEXT
                    )
                ''')
                # Non-destructive migration for existing admin_users tables
                existing_cols = {r[1] for r in cursor.execute("PRAGMA table_info(admin_users)").fetchall()}
                if 'wallet_address' not in existing_cols:
                    cursor.execute("ALTER TABLE admin_users ADD COLUMN wallet_address TEXT DEFAULT ''")
                cursor.execute('''
                    CREATE TABLE IF NOT EXISTS user_profiles (
                        user_id TEXT PRIMARY KEY,
                        auth_method TEXT DEFAULT 'metamask',
                        guest_id TEXT,
                        status TEXT DEFAULT 'active',
                        admin_notes TEXT DEFAULT '',
                        session_revoked_after INTEGER DEFAULT 0,
                        created_at TEXT NOT NULL,
                        last_active TEXT NOT NULL
                    )
                ''')
                cursor.execute('''
                    CREATE TABLE IF NOT EXISTS activity_events (
                        event_id TEXT PRIMARY KEY,
                        timestamp TEXT NOT NULL,
                        event_type TEXT NOT NULL,
                        actor TEXT,
                        status TEXT NOT NULL,
                        resource_id TEXT,
                        details_json TEXT
                    )
                ''')
                cursor.execute('''
                    CREATE INDEX IF NOT EXISTS idx_activity_ts ON activity_events(timestamp);
                ''')
                cursor.execute('''
                    CREATE INDEX IF NOT EXISTS idx_activity_actor ON activity_events(actor);
                ''')
                cursor.execute('''
                    CREATE TABLE IF NOT EXISTS verification_logs (
                        log_id TEXT PRIMARY KEY,
                        timestamp TEXT NOT NULL,
                        method TEXT NOT NULL,
                        image_hash TEXT,
                        result_status TEXT NOT NULL,
                        similarity_pct REAL DEFAULT 0.0,
                        ela_risk_pct REAL DEFAULT 0.0,
                        actor TEXT
                    )
                ''')
                cursor.execute('''
                    CREATE INDEX IF NOT EXISTS idx_verif_ts ON verification_logs(timestamp);
                ''')
                cursor.execute('''
                    CREATE TABLE IF NOT EXISTS audit_logs (
                        audit_id TEXT PRIMARY KEY,
                        timestamp TEXT NOT NULL,
                        admin_id TEXT NOT NULL,
                        admin_username TEXT NOT NULL,
                        admin_role TEXT NOT NULL,
                        operation TEXT NOT NULL,
                        target TEXT,
                        reason TEXT,
                        result TEXT NOT NULL,
                        prev_value TEXT,
                        new_value TEXT
                    )
                ''')
                cursor.execute('''
                    CREATE TABLE IF NOT EXISTS support_tickets (
                        ticket_id TEXT PRIMARY KEY,
                        user_wallet TEXT,
                        image_hash TEXT,
                        subject TEXT NOT NULL,
                        description TEXT NOT NULL,
                        status TEXT DEFAULT 'open',
                        priority TEXT DEFAULT 'normal',
                        assigned_to TEXT,
                        internal_notes TEXT DEFAULT '',
                        resolution TEXT DEFAULT '',
                        created_at TEXT NOT NULL,
                        updated_at TEXT NOT NULL
                    )
                ''')
                cursor.execute('''
                    CREATE TABLE IF NOT EXISTS platform_settings (
                        setting_key TEXT PRIMARY KEY,
                        setting_value TEXT NOT NULL,
                        updated_by TEXT,
                        updated_at TEXT NOT NULL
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

    def list_api_keys(self):
        """Return masked API keys (never exposing full secret key_id)."""
        try:
            with self._get_connection() as conn:
                cursor = conn.cursor()
                cursor.execute('SELECT key_id, owner, name, created_at, is_active FROM api_keys ORDER BY created_at DESC')
                rows = []
                for r in cursor.fetchall():
                    kid = r['key_id']
                    masked = f"{kid[:11]}...{kid[-4:]}" if len(kid) > 15 else "***"
                    rows.append({
                        'key_id_masked': masked,
                        'key_prefix': kid[:12],
                        'key_hash': __import__('hashlib').sha256(kid.encode()).hexdigest()[:16],
                        'owner': r['owner'],
                        'name': r['name'],
                        'created_at': r['created_at'],
                        'is_active': bool(r['is_active'])
                    })
                return rows
        except Exception as e:
            print(f"[DB API KEY LIST ERROR] {e}")
            return []

    def revoke_api_key_by_prefix(self, key_prefix):
        """Revoke an API key matching a prefix."""
        try:
            with self._get_connection() as conn:
                cursor = conn.cursor()
                cursor.execute('UPDATE api_keys SET is_active = 0 WHERE key_id LIKE ?', (f"{key_prefix}%",))
                conn.commit()
                return cursor.rowcount > 0
        except Exception as e:
            print(f"[DB API KEY REVOKE ERROR] {e}")
            return False

    # ========================================================
    # User Profiles & Activity Intelligence
    # ========================================================
    def upsert_user_profile(self, wallet_address, auth_method='metamask', guest_id=None):
        uid = (wallet_address or '').strip().lower()
        if not uid:
            return False
        now_iso = datetime.now().isoformat()
        try:
            with self._get_connection() as conn:
                cursor = conn.cursor()
                cursor.execute('''
                    INSERT INTO user_profiles (user_id, auth_method, guest_id, status, created_at, last_active)
                    VALUES (?, ?, ?, 'active', ?, ?)
                    ON CONFLICT(user_id) DO UPDATE SET
                        auth_method=COALESCE(excluded.auth_method, user_profiles.auth_method),
                        guest_id=COALESCE(excluded.guest_id, user_profiles.guest_id),
                        last_active=excluded.last_active
                ''', (uid, auth_method or 'metamask', guest_id, now_iso, now_iso))
                conn.commit()
                return True
        except Exception as e:
            print(f"[DB USER UPSERT ERROR] {e}")
            return False

    def get_user_profile(self, wallet_address):
        uid = (wallet_address or '').strip().lower()
        try:
            with self._get_connection() as conn:
                cursor = conn.cursor()
                cursor.execute('SELECT * FROM user_profiles WHERE user_id = ?', (uid,))
                row = cursor.fetchone()
                return dict(row) if row else None
        except Exception:
            return None

    def is_user_suspended(self, wallet_address):
        prof = self.get_user_profile(wallet_address)
        return bool(prof and prof.get('status') == 'suspended')

    def update_user_status(self, wallet_address, status, notes=None, revoke_sessions=False):
        uid = (wallet_address or '').strip().lower()
        now_ts = int(datetime.now().timestamp())
        try:
            with self._get_connection() as conn:
                cursor = conn.cursor()
                if notes is not None and revoke_sessions:
                    cursor.execute('UPDATE user_profiles SET status = ?, admin_notes = ?, session_revoked_after = ? WHERE user_id = ?', (status, notes, now_ts, uid))
                elif notes is not None:
                    cursor.execute('UPDATE user_profiles SET status = ?, admin_notes = ? WHERE user_id = ?', (status, notes, uid))
                elif revoke_sessions:
                    cursor.execute('UPDATE user_profiles SET status = ?, session_revoked_after = ? WHERE user_id = ?', (status, now_ts, uid))
                else:
                    cursor.execute('UPDATE user_profiles SET status = ? WHERE user_id = ?', (status, uid))
                conn.commit()
                return cursor.rowcount > 0
        except Exception as e:
            print(f"[DB USER STATUS ERROR] {e}")
            return False

    def record_activity(self, event_type, actor=None, status='success', resource_id=None, details=None):
        import uuid
        eid = uuid.uuid4().hex
        now_iso = datetime.now().isoformat()
        clean_actor = (actor or 'anonymous').strip().lower()
        try:
            with self._get_connection() as conn:
                cursor = conn.cursor()
                cursor.execute('''
                    INSERT INTO activity_events (event_id, timestamp, event_type, actor, status, resource_id, details_json)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                ''', (eid, now_iso, event_type, clean_actor, status, resource_id or '', json.dumps(details or {})))
                conn.commit()
                return True
        except Exception as e:
            print(f"[DB ACTIVITY ERROR] {e}")
            return False

    def record_verification_log(self, method, image_hash, result_status, similarity_pct=0.0, ela_risk_pct=0.0, actor=None):
        import uuid
        lid = uuid.uuid4().hex
        now_iso = datetime.now().isoformat()
        try:
            with self._get_connection() as conn:
                cursor = conn.cursor()
                cursor.execute('''
                    INSERT INTO verification_logs (log_id, timestamp, method, image_hash, result_status, similarity_pct, ela_risk_pct, actor)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ''', (lid, now_iso, method, (image_hash or '').lower(), result_status, float(similarity_pct or 0.0), float(ela_risk_pct or 0.0), (actor or 'public').lower()))
                conn.commit()
                return True
        except Exception as e:
            print(f"[DB VERIF LOG ERROR] {e}")
            return False

    def record_audit_log(self, admin_id, admin_username, admin_role, operation, target='', reason='', result='success', prev_value='', new_value=''):
        """Append-only audit log entry. Never updated or deleted."""
        import uuid
        aid = uuid.uuid4().hex
        now_iso = datetime.now().isoformat()
        try:
            with self._get_connection() as conn:
                cursor = conn.cursor()
                cursor.execute('''
                    INSERT INTO audit_logs (audit_id, timestamp, admin_id, admin_username, admin_role, operation, target, reason, result, prev_value, new_value)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ''', (aid, now_iso, admin_id, admin_username, admin_role, operation, target, reason, result, str(prev_value or ''), str(new_value or '')))
                conn.commit()
                return True
        except Exception as e:
            print(f"[DB AUDIT ERROR] {e}")
            return False

    # ========================================================
    # Platform Settings (Non-secret operational configuration)
    # ========================================================
    DEFAULT_SETTINGS = {
        'allow_public_registration': 'true',
        'allow_guest_login': 'true',
        'max_upload_mb': '16',
        'allowed_formats': 'png,jpg,jpeg,gif,bmp,webp',
        'api_public_rate_limit': '60',
        'retention_days': '30',
        'require_two_person_for_role_change': 'false'
    }

    def get_all_settings(self):
        settings = dict(self.DEFAULT_SETTINGS)
        try:
            with self._get_connection() as conn:
                cursor = conn.cursor()
                cursor.execute('SELECT setting_key, setting_value FROM platform_settings')
                for r in cursor.fetchall():
                    settings[r['setting_key']] = r['setting_value']
        except Exception:
            pass
        return settings

    def set_setting(self, key, value, updated_by='system'):
        if key not in self.DEFAULT_SETTINGS:
            return False
        now_iso = datetime.now().isoformat()
        try:
            with self._get_connection() as conn:
                cursor = conn.cursor()
                cursor.execute('''
                    INSERT INTO platform_settings (setting_key, setting_value, updated_by, updated_at)
                    VALUES (?, ?, ?, ?)
                    ON CONFLICT(setting_key) DO UPDATE SET
                        setting_value=excluded.setting_value,
                        updated_by=excluded.updated_by,
                        updated_at=excluded.updated_at
                ''', (key, str(value), updated_by, now_iso))
                conn.commit()
                return True
        except Exception:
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
