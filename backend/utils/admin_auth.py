import os
import hmac
import time
import uuid
import base64
import struct
import hashlib
import datetime
import secrets
from functools import wraps
import jwt
from eth_account import Account
from eth_account.messages import encode_defunct
from flask import request, jsonify, g
from werkzeug.security import generate_password_hash, check_password_hash
from utils.database import get_enterprise_db

ADMIN_TOKEN_EXPIRY_HOURS = 12
ADMIN_NONCE_EXPIRY_SECONDS = 300
_admin_nonces = {}
_login_attempts = {}  # {key: [timestamps]}
RATE_LIMIT_MAX_ATTEMPTS = 7
RATE_LIMIT_WINDOW_SECONDS = 300

ADMIN_ROLES = [
    'super_admin',
    'platform_admin',
    'security_admin',
    'technical_admin',
    'support_admin',
    'auditor'
]

# Granular Role-Based Access Control (RBAC) Matrix
ROLE_PERMISSIONS = {
    'super_admin': {
        'view_overview', 'view_users', 'manage_users', 'view_activity',
        'view_images', 'view_verifications', 'view_forensics',
        'view_infrastructure', 'view_api', 'manage_api_keys',
        'view_updates', 'view_security', 'view_audit_logs',
        'view_tickets', 'manage_tickets', 'view_settings', 'manage_settings',
        'view_admins', 'manage_admins', 'manage_mfa'
    },
    'platform_admin': {
        'view_overview', 'view_users', 'manage_users', 'view_activity',
        'view_images', 'view_verifications', 'view_forensics',
        'view_updates', 'view_tickets', 'manage_tickets',
        'view_settings', 'manage_settings', 'view_audit_logs'
    },
    'security_admin': {
        'view_overview', 'view_users', 'manage_users', 'view_activity',
        'view_images', 'view_verifications', 'view_forensics',
        'view_security', 'view_audit_logs', 'view_api', 'manage_api_keys'
    },
    'technical_admin': {
        'view_overview', 'view_activity', 'view_images', 'view_verifications',
        'view_forensics', 'view_infrastructure', 'view_api', 'manage_api_keys',
        'view_updates', 'view_settings'
    },
    'support_admin': {
        'view_overview', 'view_users', 'view_activity', 'view_images',
        'view_verifications', 'view_tickets', 'manage_tickets'
    },
    'auditor': {
        'view_overview', 'view_users', 'view_activity', 'view_images',
        'view_verifications', 'view_forensics', 'view_infrastructure',
        'view_api', 'view_updates', 'view_security', 'view_audit_logs',
        'view_tickets', 'view_settings', 'view_admins'
    }
}


def _get_admin_jwt_secret():
    base = os.getenv("ADMIN_JWT_SECRET") or os.getenv("SECRET_KEY", "dev-secret-key-blockvision-2.0")
    return f"{base}::blockvision-admin-realm-v1"


def generate_totp_secret():
    return base64.b32encode(secrets.token_bytes(20)).decode('utf-8').rstrip('=')


def verify_totp_code(secret_b32: str, code: str, window: int = 1) -> bool:
    """Pure-Python RFC 6238 TOTP verification (6-digit, 30s step)."""
    if not secret_b32 or not code:
        return False
    clean_code = str(code).strip().replace(' ', '')
    if not clean_code.isdigit() or len(clean_code) != 6:
        return False
    try:
        padded = secret_b32.upper() + '=' * ((8 - len(secret_b32) % 8) % 8)
        key = base64.b32decode(padded, casefold=True)
        counter = int(time.time() // 30)
        for offset in range(-window, window + 1):
            msg = struct.pack('>Q', counter + offset)
            digest = hmac.new(key, msg, hashlib.sha1).digest()
            pos = digest[-1] & 0x0F
            truncated = struct.unpack('>I', digest[pos:pos + 4])[0] & 0x7FFFFFFF
            otp = f"{truncated % 1000000:06d}"
            if hmac.compare_digest(otp, clean_code):
                return True
    except Exception:
        return False
    return False


def ensure_bootstrap_super_admin():
    """
    If ADMIN_BOOTSTRAP_USERNAME and ADMIN_BOOTSTRAP_PASSWORD are set in env
    and no super_admin exists yet, provision the initial Super Admin securely.
    Optionally binds ADMIN_SUPER_WALLET if provided.
    Never stores plaintext passwords.
    """
    username = (os.getenv("ADMIN_BOOTSTRAP_USERNAME") or "").strip().lower()
    password = os.getenv("ADMIN_BOOTSTRAP_PASSWORD") or ""
    email = (os.getenv("ADMIN_BOOTSTRAP_EMAIL") or f"{username}@blockvision.local").strip().lower() if username else ""
    super_wallet = (os.getenv("ADMIN_SUPER_WALLET") or "").strip().lower()
    if not username or not password or len(password) < 8:
        return False

    db = get_enterprise_db()
    with db._get_connection() as conn:
        cur = conn.cursor()
        cur.execute("SELECT COUNT(*) FROM admin_users WHERE role = 'super_admin' AND is_active = 1")
        if cur.fetchone()[0] > 0:
            if super_wallet:
                cur.execute(
                    "UPDATE admin_users SET wallet_address = ? WHERE LOWER(username) = ? AND (wallet_address IS NULL OR wallet_address = '')",
                    (super_wallet, username)
                )
                conn.commit()
            return False
        admin_id = f"adm_{uuid.uuid4().hex[:12]}"
        now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
        cur.execute('''
            INSERT INTO admin_users (admin_id, username, email, password_hash, role, is_active, wallet_address, created_at, created_by)
            VALUES (?, ?, ?, ?, 'super_admin', 1, ?, ?, 'env_bootstrap')
        ''', (admin_id, username, email, generate_password_hash(password), super_wallet, now_iso))
        conn.commit()
        return True


def is_rate_limited(key: str) -> bool:
    now = time.time()
    recent = [t for t in _login_attempts.get(key, []) if now - t < RATE_LIMIT_WINDOW_SECONDS]
    _login_attempts[key] = recent
    return len(recent) >= RATE_LIMIT_MAX_ATTEMPTS


def record_failed_login_attempt(key: str):
    now = time.time()
    recent = [t for t in _login_attempts.get(key, []) if now - t < RATE_LIMIT_WINDOW_SECONDS]
    recent.append(now)
    _login_attempts[key] = recent


def clear_login_attempts(key: str):
    _login_attempts.pop(key, None)


def generate_admin_wallet_nonce(wallet_address: str) -> str:
    clean_addr = (wallet_address or '').strip().lower()
    nonce = secrets.token_hex(16)
    _admin_nonces[clean_addr] = {'nonce': nonce, 'expires_at': time.time() + ADMIN_NONCE_EXPIRY_SECONDS}
    return nonce


def get_admin_wallet_message(wallet_address: str, nonce: str) -> str:
    return f"Login to BlockVision-2.0 Control Centre\nNonce: {nonce}\nWallet: {wallet_address.strip()}"


def verify_admin_wallet_signature(wallet_address: str, nonce: str, signature: str) -> bool:
    clean_addr = (wallet_address or '').strip().lower()
    rec = _admin_nonces.get(clean_addr)
    if not rec or time.time() > rec['expires_at'] or rec['nonce'] != nonce:
        _admin_nonces.pop(clean_addr, None)
        return False
    try:
        msg = get_admin_wallet_message(wallet_address, nonce)
        recovered = Account.recover_message(encode_defunct(text=msg), signature=signature)
        if recovered.lower() == clean_addr:
            _admin_nonces.pop(clean_addr, None)
            return True
    except Exception:
        return False
    return False


def has_any_super_admin() -> bool:
    db = get_enterprise_db()
    with db._get_connection() as conn:
        cur = conn.cursor()
        cur.execute("SELECT COUNT(*) FROM admin_users WHERE role = 'super_admin' AND is_active = 1")
        return cur.fetchone()[0] > 0


def create_admin_jwt(admin_row) -> str:
    now = datetime.datetime.now(datetime.timezone.utc)
    payload = {
        "token_type": "admin",
        "admin_id": admin_row["admin_id"],
        "username": admin_row["username"],
        "role": admin_row["role"],
        "iat": now,
        "exp": now + datetime.timedelta(hours=ADMIN_TOKEN_EXPIRY_HOURS)
    }
    tok = jwt.encode(payload, _get_admin_jwt_secret(), algorithm="HS256")
    return tok.decode("utf-8") if isinstance(tok, bytes) else tok


def decode_admin_jwt(token: str):
    if not token:
        return None
    try:
        payload = jwt.decode(token, _get_admin_jwt_secret(), algorithms=["HS256"])
        if payload.get("token_type") != "admin":
            return None
        return payload
    except (jwt.ExpiredSignatureError, jwt.InvalidTokenError):
        return None


def require_admin(permission=None):
    """
    Decorator for Admin API routes.
    Note: Admin login is currently bypassed by default (ADMIN_REQUIRE_LOGIN=false)
    per user request so /admin opens directly without a login screen.
    Set ADMIN_REQUIRE_LOGIN=true in environment variables to re-enable strict JWT enforcement.
    """
    def decorator(f):
        @wraps(f)
        def wrapper(*args, **kwargs):
            require_login = os.getenv("ADMIN_REQUIRE_LOGIN", "false").strip().lower() == "true"
            auth_header = request.headers.get("Authorization", "")
            if not auth_header.startswith("Bearer "):
                if not require_login:
                    g.admin = {
                        "admin_id": "adm_direct",
                        "username": "superadmin",
                        "email": "superadmin@blockvision.local",
                        "role": "super_admin",
                        "is_active": 1,
                        "mfa_enabled": 0
                    }
                    g.admin_permissions = sorted(ROLE_PERMISSIONS["super_admin"])
                    return f(*args, **kwargs)
                return jsonify({"success": False, "error": "Admin authentication required"}), 401

            token = auth_header.split(" ", 1)[1].strip()
            payload = decode_admin_jwt(token)
            if not payload:
                return jsonify({"success": False, "error": "Invalid, expired, or non-admin token"}), 403

            db = get_enterprise_db()
            with db._get_connection() as conn:
                cur = conn.cursor()
                cur.execute(
                    "SELECT admin_id, username, email, role, is_active, mfa_enabled FROM admin_users WHERE admin_id = ?",
                    (payload["admin_id"],)
                )
                row = cur.fetchone()

            if not row or not row["is_active"]:
                return jsonify({"success": False, "error": "Admin account disabled or not found"}), 403

            role = row["role"]
            perms = ROLE_PERMISSIONS.get(role, set())
            if permission and permission not in perms:
                return jsonify({
                    "success": False,
                    "error": f"Insufficient permissions. Role '{role}' lacks '{permission}'."
                }), 403

            g.admin = dict(row)
            g.admin_permissions = sorted(perms)
            return f(*args, **kwargs)
        return wrapper
    return decorator
