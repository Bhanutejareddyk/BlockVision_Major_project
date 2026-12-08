import os
import re
import io
import uuid
import json
import base64
import subprocess
from datetime import datetime, timedelta, timezone
from flask import Blueprint, request, jsonify, g
from werkzeug.security import generate_password_hash, check_password_hash
from utils.database import get_enterprise_db
from utils.blockchain import get_blockchain
from utils.local_ledger import LocalLedger
from utils.admin_auth import (
    ADMIN_ROLES,
    ROLE_PERMISSIONS,
    require_admin,
    create_admin_jwt,
    ensure_bootstrap_super_admin,
    has_any_super_admin,
    generate_totp_secret,
    verify_totp_code,
    is_rate_limited,
    record_failed_login_attempt,
    clear_login_attempts,
    generate_admin_wallet_nonce,
    get_admin_wallet_message,
    verify_admin_wallet_signature
)
from config import Config

ETH_ADDR_RE = re.compile(r'^0x[a-fA-F0-9]{40}$')

admin_bp = Blueprint('admin', __name__)


def _parse_iso_dt(val):
    if not val:
        return None
    try:
        if isinstance(val, (int, float)):
            return datetime.fromtimestamp(val, tz=timezone.utc)
        s = str(val).strip()
        if s.isdigit():
            return datetime.fromtimestamp(int(s), tz=timezone.utc)
        dt = datetime.fromisoformat(s.replace('Z', '+00:00'))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except Exception:
        return None


def _get_date_bounds(range_param, start_param=None, end_param=None):
    now = datetime.now(timezone.utc)
    if range_param == 'daily':
        return now - timedelta(days=1), now
    if range_param == 'weekly':
        return now - timedelta(days=7), now
    if range_param == 'monthly':
        return now - timedelta(days=30), now
    if range_param == 'custom' and (start_param or end_param):
        s_dt = _parse_iso_dt(start_param) or (now - timedelta(days=3650))
        e_dt = _parse_iso_dt(end_param) or now
        return s_dt, e_dt
    return None, None


# ============================================================
# 1. Admin Authentication & Super Admin Provisioning
# ============================================================
@admin_bp.route('/api/admin/auth/status', methods=['GET'])
def admin_auth_status():
    ensure_bootstrap_super_admin()
    return jsonify({
        'success': True,
        'needs_setup': not has_any_super_admin(),
        'roles': ADMIN_ROLES
    }), 200


@admin_bp.route('/api/admin/auth/setup', methods=['POST'])
def admin_initial_setup():
    """
    Protected one-time Super Admin provisioning.
    Only works when zero super_admin accounts exist.
    On Vercel/cloud, requires ADMIN_SETUP_KEY env var to prevent unauthorized takeover.
    """
    ensure_bootstrap_super_admin()
    if has_any_super_admin():
        return jsonify({'success': False, 'error': 'Super Admin already exists. Public registration is disabled.'}), 403

    setup_key_env = os.getenv('ADMIN_SETUP_KEY', '').strip()
    is_cloud = bool(os.getenv('VERCEL') or os.getenv('VERCEL_ENV'))
    data = request.get_json(silent=True) or {}

    if is_cloud and not setup_key_env:
        return jsonify({
            'success': False,
            'error': 'Server requires ADMIN_BOOTSTRAP_USERNAME/PASSWORD or ADMIN_SETUP_KEY environment variables in production.'
        }), 403

    if setup_key_env and data.get('setup_key', '') != setup_key_env:
        return jsonify({'success': False, 'error': 'Invalid setup key'}), 403

    username = (data.get('username') or '').strip().lower()
    email = (data.get('email') or '').strip().lower()
    password = data.get('password') or ''

    if len(username) < 3 or len(password) < 8:
        return jsonify({'success': False, 'error': 'Username (>=3 chars) and strong password (>=8 chars) required'}), 400

    db = get_enterprise_db()
    admin_id = f"adm_{uuid.uuid4().hex[:12]}"
    now_iso = datetime.now(timezone.utc).isoformat()
    with db._get_connection() as conn:
        cur = conn.cursor()
        cur.execute('''
            INSERT INTO admin_users (admin_id, username, email, password_hash, role, is_active, created_at, created_by)
            VALUES (?, ?, ?, ?, 'super_admin', 1, ?, 'initial_setup')
        ''', (admin_id, username, email or f"{username}@blockvision.local", generate_password_hash(password), now_iso))
        conn.commit()

    db.record_audit_log(admin_id, username, 'super_admin', 'SUPER_ADMIN_PROVISIONED', target=username, reason='Initial setup', result='success')
    return jsonify({'success': True, 'message': 'Super Admin created. Please sign in.'}), 201


@admin_bp.route('/api/admin/auth/login', methods=['POST'])
def admin_login():
    ensure_bootstrap_super_admin()
    data = request.get_json(silent=True) or {}
    username = (data.get('username') or '').strip().lower()
    password = data.get('password') or ''
    mfa_code = (data.get('mfa_code') or '').strip()

    if not username or not password:
        return jsonify({'success': False, 'error': 'Username and password are required'}), 400

    rate_key = f"pwd:{request.remote_addr or 'local'}:{username}"
    if is_rate_limited(rate_key):
        return jsonify({'success': False, 'error': 'Too many failed login attempts. Please wait 5 minutes.'}), 429

    db = get_enterprise_db()
    with db._get_connection() as conn:
        cur = conn.cursor()
        cur.execute("SELECT * FROM admin_users WHERE LOWER(username) = ? OR LOWER(email) = ?", (username, username))
        row = cur.fetchone()

    if not row or not check_password_hash(row['password_hash'], password):
        record_failed_login_attempt(rate_key)
        db.record_activity('admin_login_failed', actor=username, status='failed', resource_id='admin_portal')
        return jsonify({'success': False, 'error': 'Invalid administrator credentials'}), 401

    if not row['is_active']:
        db.record_activity('admin_login_blocked', actor=username, status='blocked', resource_id='admin_portal')
        return jsonify({'success': False, 'error': 'Administrator account is disabled'}), 403

    if row['mfa_enabled']:
        if not mfa_code:
            return jsonify({'success': False, 'mfa_required': True, 'error': '6-digit MFA code required'}), 401
        if not verify_totp_code(row['mfa_secret'], mfa_code):
            record_failed_login_attempt(rate_key)
            db.record_activity('admin_mfa_failed', actor=username, status='failed', resource_id='admin_portal')
            return jsonify({'success': False, 'mfa_required': True, 'error': 'Invalid MFA verification code'}), 401

    clear_login_attempts(rate_key)

    now_iso = datetime.now(timezone.utc).isoformat()
    with db._get_connection() as conn:
        conn.execute("UPDATE admin_users SET last_login = ? WHERE admin_id = ?", (now_iso, row['admin_id']))
        conn.commit()

    token = create_admin_jwt(row)
    db.record_activity('admin_login', actor=row['username'], status='success', resource_id=row['role'])
    db.record_audit_log(row['admin_id'], row['username'], row['role'], 'ADMIN_LOGIN', target='admin_portal', reason='Authenticated session', result='success')

    return jsonify({
        'success': True,
        'token': token,
        'admin': {
            'admin_id': row['admin_id'],
            'username': row['username'],
            'email': row['email'],
            'role': row['role'],
            'wallet_address': row['wallet_address'] if 'wallet_address' in row.keys() else '',
            'mfa_enabled': bool(row['mfa_enabled']),
            'permissions': sorted(ROLE_PERMISSIONS.get(row['role'], set()))
        }
    }), 200


@admin_bp.route('/api/admin/auth/wallet-nonce', methods=['POST'])
def admin_wallet_nonce():
    """Generate a single-use 5-minute nonce for MetaMask Admin Login."""
    ensure_bootstrap_super_admin()
    data = request.get_json(silent=True) or {}
    wallet = (data.get('walletAddress') or data.get('wallet_address') or '').strip()
    if not ETH_ADDR_RE.match(wallet):
        return jsonify({'success': False, 'error': 'Valid Ethereum wallet address (0x...) required'}), 400

    nonce = generate_admin_wallet_nonce(wallet)
    message = get_admin_wallet_message(wallet, nonce)
    return jsonify({'success': True, 'nonce': nonce, 'message': message, 'expiresIn': 300}), 200


@admin_bp.route('/api/admin/auth/wallet-login', methods=['POST'])
def admin_wallet_login():
    """
    Free passwordless/authenticator-free MetaMask login for explicitly authorized admin wallets.
    Normal user wallets are strictly rejected with 403.
    """
    ensure_bootstrap_super_admin()
    data = request.get_json(silent=True) or {}
    wallet = (data.get('walletAddress') or data.get('wallet_address') or '').strip()
    nonce = (data.get('nonce') or '').strip()
    signature = (data.get('signature') or '').strip()

    if not ETH_ADDR_RE.match(wallet) or not nonce or not signature:
        return jsonify({'success': False, 'error': 'walletAddress, nonce, and signature are required'}), 400

    clean_wallet = wallet.lower()
    rate_key = f"wal:{request.remote_addr or 'local'}:{clean_wallet}"
    if is_rate_limited(rate_key):
        return jsonify({'success': False, 'error': 'Too many failed wallet login attempts. Wait 5 minutes.'}), 429

    db = get_enterprise_db()
    if not verify_admin_wallet_signature(wallet, nonce, signature):
        record_failed_login_attempt(rate_key)
        db.record_activity('admin_wallet_login_failed', actor=clean_wallet, status='failed', resource_id='admin_portal')
        return jsonify({'success': False, 'error': 'Invalid signature or expired nonce'}), 401

    # Check explicit admin wallet allowlist (admin_users.wallet_address or ADMIN_SUPER_WALLET env)
    with db._get_connection() as conn:
        row = conn.execute(
            "SELECT * FROM admin_users WHERE LOWER(wallet_address) = ? AND is_active = 1",
            (clean_wallet,)
        ).fetchone()
        if not row:
            env_super_wallet = (os.getenv('ADMIN_SUPER_WALLET') or '').strip().lower()
            if env_super_wallet and env_super_wallet == clean_wallet:
                row = conn.execute(
                    "SELECT * FROM admin_users WHERE role = 'super_admin' AND is_active = 1 ORDER BY created_at ASC LIMIT 1"
                ).fetchone()

    if not row:
        record_failed_login_attempt(rate_key)
        db.record_activity('admin_wallet_unauthorized', actor=clean_wallet, status='blocked', resource_id='admin_portal')
        return jsonify({
            'success': False,
            'error': 'This wallet is not authorized for administrator access. Only allowlisted admin wallets can sign in.'
        }), 403

    clear_login_attempts(rate_key)
    now_iso = datetime.now(timezone.utc).isoformat()
    with db._get_connection() as conn:
        conn.execute("UPDATE admin_users SET last_login = ? WHERE admin_id = ?", (now_iso, row['admin_id']))
        conn.commit()

    token = create_admin_jwt(row)
    db.record_activity('admin_wallet_login', actor=row['username'], status='success', resource_id=clean_wallet)
    db.record_audit_log(row['admin_id'], row['username'], row['role'], 'ADMIN_WALLET_LOGIN', target=clean_wallet, reason='MetaMask personal_sign verified', result='success')

    return jsonify({
        'success': True,
        'token': token,
        'admin': {
            'admin_id': row['admin_id'],
            'username': row['username'],
            'email': row['email'],
            'role': row['role'],
            'wallet_address': clean_wallet,
            'mfa_enabled': bool(row['mfa_enabled']),
            'permissions': sorted(ROLE_PERMISSIONS.get(row['role'], set()))
        }
    }), 200


@admin_bp.route('/api/admin/auth/wallet-bind', methods=['POST'])
@require_admin()
def admin_wallet_bind():
    """Bind an authorized Ethereum wallet address to the currently signed-in admin."""
    data = request.get_json(silent=True) or {}
    wallet = (data.get('walletAddress') or data.get('wallet_address') or '').strip()
    if not ETH_ADDR_RE.match(wallet):
        return jsonify({'success': False, 'error': 'Valid Ethereum wallet address (0x...) required'}), 400

    clean_wallet = wallet.lower()
    db = get_enterprise_db()
    with db._get_connection() as conn:
        conn.execute("UPDATE admin_users SET wallet_address = ? WHERE admin_id = ?", (clean_wallet, g.admin['admin_id']))
        conn.commit()

    db.record_audit_log(g.admin['admin_id'], g.admin['username'], g.admin['role'], 'ADMIN_WALLET_BOUND', target=clean_wallet, reason='Bound MetaMask wallet for free admin login', result='success')
    return jsonify({'success': True, 'wallet_address': clean_wallet}), 200


@admin_bp.route('/api/admin/auth/me', methods=['GET'])
@require_admin()
def admin_me():
    return jsonify({
        'success': True,
        'admin': {**g.admin, 'permissions': g.admin_permissions}
    }), 200


@admin_bp.route('/api/admin/auth/mfa/setup', methods=['POST'])
@require_admin()
def admin_mfa_setup():
    secret = generate_totp_secret()
    db = get_enterprise_db()
    with db._get_connection() as conn:
        conn.execute("UPDATE admin_users SET mfa_secret = ?, mfa_enabled = 0 WHERE admin_id = ?", (secret, g.admin['admin_id']))
        conn.commit()
    issuer = "BlockVision-Admin"
    otpauth_uri = f"otpauth://totp/{issuer}:{g.admin['username']}?secret={secret}&issuer={issuer}"
    qr_data_uri = ""
    try:
        import qrcode
        qr = qrcode.make(otpauth_uri)
        buf = io.BytesIO()
        qr.save(buf, format='PNG')
        qr_data_uri = "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode('utf-8')
    except Exception:
        pass
    return jsonify({'success': True, 'secret': secret, 'otpauth_uri': otpauth_uri, 'qr_data_uri': qr_data_uri}), 200


@admin_bp.route('/api/admin/auth/mfa/disable', methods=['POST'])
@require_admin()
def admin_mfa_disable():
    """Disable optional TOTP MFA after verifying administrator password."""
    data = request.get_json(silent=True) or {}
    password = data.get('password') or ''
    db = get_enterprise_db()
    with db._get_connection() as conn:
        row = conn.execute("SELECT password_hash FROM admin_users WHERE admin_id = ?", (g.admin['admin_id'],)).fetchone()
    if not row or not check_password_hash(row['password_hash'], password):
        return jsonify({'success': False, 'error': 'Valid password required to disable MFA'}), 401
    with db._get_connection() as conn:
        conn.execute("UPDATE admin_users SET mfa_enabled = 0, mfa_secret = '' WHERE admin_id = ?", (g.admin['admin_id'],))
        conn.commit()
    db.record_audit_log(g.admin['admin_id'], g.admin['username'], g.admin['role'], 'MFA_DISABLED', target=g.admin['username'], reason='Admin disabled optional TOTP MFA', result='success')
    return jsonify({'success': True, 'message': 'Optional TOTP MFA disabled'}), 200


@admin_bp.route('/api/admin/auth/mfa/verify', methods=['POST'])
@require_admin()
def admin_mfa_verify():
    data = request.get_json(silent=True) or {}
    code = (data.get('code') or '').strip()
    db = get_enterprise_db()
    with db._get_connection() as conn:
        row = conn.execute("SELECT mfa_secret FROM admin_users WHERE admin_id = ?", (g.admin['admin_id'],)).fetchone()
    if not row or not verify_totp_code(row['mfa_secret'], code):
        return jsonify({'success': False, 'error': 'Invalid 6-digit code'}), 400
    with db._get_connection() as conn:
        conn.execute("UPDATE admin_users SET mfa_enabled = 1 WHERE admin_id = ?", (g.admin['admin_id'],))
        conn.commit()
    db.record_audit_log(g.admin['admin_id'], g.admin['username'], g.admin['role'], 'MFA_ENABLED', target=g.admin['username'], reason='TOTP MFA activated', result='success')
    return jsonify({'success': True, 'message': 'MFA enabled successfully'}), 200


# ============================================================
# 2. Company Overview Dashboard (Real Data Only)
# ============================================================
@admin_bp.route('/api/admin/dashboard', methods=['GET'])
@require_admin('view_overview')
def admin_dashboard():
    range_param = request.args.get('range', 'all').lower()
    s_dt, e_dt = _get_date_bounds(range_param, request.args.get('start'), request.args.get('end'))

    db = get_enterprise_db()
    ledger_blocks = LocalLedger()._load()

    with db._get_connection() as conn:
        users = [dict(r) for r in conn.execute("SELECT * FROM user_profiles").fetchall()]
        events = [dict(r) for r in conn.execute("SELECT * FROM activity_events").fetchall()]
        verifs = [dict(r) for r in conn.execute("SELECT * FROM verification_logs").fetchall()]
        tickets = [dict(r) for r in conn.execute("SELECT * FROM support_tickets").fetchall()]
        api_keys_cnt = conn.execute("SELECT COUNT(*) FROM api_keys WHERE is_active = 1").fetchone()[0]

    def in_range(ts_val):
        if not s_dt:
            return True
        dt = _parse_iso_dt(ts_val)
        return bool(dt and s_dt <= dt <= e_dt)

    filtered_events = [e for e in events if in_range(e.get('timestamp'))]
    filtered_verifs = [v for v in verifs if in_range(v.get('timestamp'))]
    filtered_blocks = [b for b in ledger_blocks if in_range(b.get('timestamp'))]

    # Derive unique owners across ledger + user_profiles
    ledger_owners = {str(b.get('owner', '')).lower() for b in ledger_blocks if b.get('owner')}
    profile_ids = {u['user_id'].lower() for u in users}
    all_users_count = len(ledger_owners | profile_ids)
    suspended_users = sum(1 for u in users if u.get('status') == 'suspended')
    active_users = max(0, all_users_count - suspended_users)
    new_users = sum(1 for u in users if in_range(u.get('created_at')))

    exact_matches = sum(1 for v in filtered_verifs if v.get('result_status') == 'VERIFIED')
    tamper_alerts = sum(1 for v in filtered_verifs if (v.get('ela_risk_pct') or 0) > 35.0 or v.get('result_status') in ('TAMPERED', 'MODIFIED', 'REVOKED'))
    revoked_count = sum(1 for b in filtered_blocks if b.get('isRevoked'))

    metrics = {
        'total_users': all_users_count,
        'new_users': new_users,
        'active_users': active_users,
        'suspended_users': suspended_users,
        'total_registered_images': len(filtered_blocks),
        'total_uploads_recorded': sum(1 for e in filtered_events if e.get('event_type') in ('register', 'upload')) or len(filtered_blocks),
        'verification_requests': len(filtered_verifs),
        'exact_match_results': exact_matches,
        'possible_tampering_detections': tamper_alerts,
        'duplicate_attempts': sum(1 for e in filtered_events if e.get('event_type') == 'duplicate_attempt'),
        'ownership_transfers': sum(1 for e in filtered_events if e.get('event_type') == 'transfer'),
        'revocations': revoked_count,
        'certificates_generated': sum(1 for e in filtered_events if e.get('event_type') == 'certificate_generated'),
        'active_api_keys': api_keys_cnt,
        'api_usage_events': sum(1 for e in filtered_events if e.get('event_type') == 'api_v1_verify'),
        'security_alerts': sum(1 for e in filtered_events if e.get('status') in ('failed', 'blocked')),
        'open_tickets': sum(1 for t in tickets if t.get('status') in ('open', 'in_progress')),
    }

    return jsonify({
        'success': True,
        'range': range_param,
        'metrics': metrics,
        'deployment': {
            'environment': 'vercel-serverless' if os.getenv('VERCEL') else 'local',
            'contract_address': Config.CONTRACT_ADDRESS or 'Local ledger',
            'chain_id': Config.CHAIN_ID,
            'database_mode': 'sqlite_ephemeral_tmp' if os.getenv('VERCEL') else 'sqlite_local'
        },
        'recent_activity': sorted(filtered_events, key=lambda x: x.get('timestamp', ''), reverse=True)[:10]
    }), 200


# ============================================================
# 3. User Management & User 360°
# ============================================================
@admin_bp.route('/api/admin/users', methods=['GET'])
@require_admin('view_users')
def admin_list_users():
    q = (request.args.get('q') or '').strip().lower()
    status_filter = (request.args.get('status') or '').strip().lower()
    page = max(1, int(request.args.get('page', 1)))
    limit = min(100, max(1, int(request.args.get('limit', 25))))

    db = get_enterprise_db()
    blocks = LocalLedger()._load()

    with db._get_connection() as conn:
        profiles = {r['user_id'].lower(): dict(r) for r in conn.execute("SELECT * FROM user_profiles").fetchall()}

    # Merge owners discovered in ledger so seeded/on-chain users are visible too
    owner_counts = {}
    for b in blocks:
        ow = (b.get('owner') or '').lower()
        if ow:
            owner_counts[ow] = owner_counts.get(ow, 0) + 1

    all_ids = sorted(set(profiles.keys()) | set(owner_counts.keys()))
    users_out = []
    for uid in all_ids:
        p = profiles.get(uid, {})
        item = {
            'user_id': uid,
            'auth_method': p.get('auth_method', 'wallet_onchain'),
            'guest_id': p.get('guest_id') or '',
            'status': p.get('status', 'active'),
            'registered_images': owner_counts.get(uid, 0),
            'created_at': p.get('created_at', ''),
            'last_active': p.get('last_active', ''),
            'admin_notes': p.get('admin_notes', '')
        }
        if q and q not in uid and q not in (item['guest_id'] or '').lower():
            continue
        if status_filter and item['status'] != status_filter:
            continue
        users_out.append(item)

    total = len(users_out)
    start = (page - 1) * limit
    return jsonify({
        'success': True,
        'total': total,
        'page': page,
        'limit': limit,
        'users': users_out[start:start + limit]
    }), 200


@admin_bp.route('/api/admin/users/<wallet>', methods=['GET'])
@require_admin('view_users')
def admin_user_360(wallet):
    uid = (wallet or '').strip().lower()
    db = get_enterprise_db()
    blocks = LocalLedger()._load()
    user_images = [b for b in blocks if (b.get('owner') or '').lower() == uid]
    revoked_images = [b for b in user_images if b.get('isRevoked')]

    with db._get_connection() as conn:
        prof_row = conn.execute("SELECT * FROM user_profiles WHERE user_id = ?", (uid,)).fetchone()
        events = [dict(r) for r in conn.execute("SELECT * FROM activity_events WHERE LOWER(actor) = ? ORDER BY timestamp DESC LIMIT 100", (uid,)).fetchall()]
        tickets = [dict(r) for r in conn.execute("SELECT * FROM support_tickets WHERE LOWER(user_wallet) = ? ORDER BY created_at DESC", (uid,)).fetchall()]

    profile = dict(prof_row) if prof_row else {
        'user_id': uid, 'auth_method': 'wallet_onchain', 'guest_id': None,
        'status': 'active', 'admin_notes': '', 'created_at': '', 'last_active': ''
    }

    return jsonify({
        'success': True,
        'profile': profile,
        'registered_images': user_images,
        'revoked_images': revoked_images,
        'activity_timeline': events,
        'support_tickets': tickets
    }), 200


@admin_bp.route('/api/admin/users/<wallet>/status', methods=['POST'])
@require_admin('manage_users')
def admin_update_user_status(wallet):
    uid = (wallet or '').strip().lower()
    data = request.get_json(silent=True) or {}
    new_status = (data.get('status') or '').strip().lower()
    reason = (data.get('reason') or '').strip()
    notes = data.get('admin_notes')
    revoke_sessions = bool(data.get('revoke_sessions', new_status == 'suspended'))

    if new_status not in ('active', 'suspended'):
        return jsonify({'success': False, 'error': "Status must be 'active' or 'suspended'"}), 400
    if not reason:
        return jsonify({'success': False, 'error': 'Administrative reason is required for audit trail'}), 400

    db = get_enterprise_db()
    prev = db.get_user_profile(uid)
    if not prev:
        db.upsert_user_profile(uid, auth_method='wallet_onchain')
        prev_status = 'active'
    else:
        prev_status = prev.get('status', 'active')

    db.update_user_status(uid, new_status, notes=notes, revoke_sessions=revoke_sessions)
    db.record_audit_log(
        g.admin['admin_id'], g.admin['username'], g.admin['role'],
        'USER_STATUS_CHANGE', target=uid, reason=reason, result='success',
        prev_value=prev_status, new_value=new_status
    )
    return jsonify({'success': True, 'user_id': uid, 'status': new_status}), 200


# ============================================================
# 4. Activity Intelligence, Image Registry & Verifications
# ============================================================
@admin_bp.route('/api/admin/activity', methods=['GET'])
@require_admin('view_activity')
def admin_activity_feed():
    event_type = (request.args.get('type') or '').strip().lower()
    status = (request.args.get('status') or '').strip().lower()
    limit = min(200, max(1, int(request.args.get('limit', 50))))

    db = get_enterprise_db()
    with db._get_connection() as conn:
        rows = [dict(r) for r in conn.execute("SELECT * FROM activity_events ORDER BY timestamp DESC LIMIT 500").fetchall()]

    if event_type:
        rows = [r for r in rows if (r.get('event_type') or '').lower() == event_type]
    if status:
        rows = [r for r in rows if (r.get('status') or '').lower() == status]

    return jsonify({'success': True, 'total': len(rows), 'events': rows[:limit]}), 200


@admin_bp.route('/api/admin/images', methods=['GET'])
@require_admin('view_images')
def admin_image_registry():
    q = (request.args.get('q') or '').strip().lower()
    revoked_filter = (request.args.get('revoked') or '').strip().lower()

    blocks = LocalLedger()._load()
    db = get_enterprise_db()
    with db._get_connection() as conn:
        db_assets = {r['image_hash'].lower(): dict(r) for r in conn.execute("SELECT * FROM asset_registry").fetchall()}

    records = []
    for b in reversed(blocks):
        h = (b.get('image_hash') or '').lower()
        dba = db_assets.get(h, {})
        rec = {
            'image_hash': h,
            'dhash_hex': dba.get('dhash_hex', ''),
            'filename': b.get('file_name') or dba.get('filename') or 'asset.png',
            'owner': b.get('owner') or dba.get('owner') or '',
            'previous_owner': b.get('previousOwner') or '',
            'timestamp': b.get('timestamp'),
            'ipfs_cid': b.get('ipfs_cid') or dba.get('ipfs_cid') or '',
            'transaction_hash': b.get('transaction_hash') or '',
            'block_hash': b.get('block_hash') or '',
            'block_number': b.get('index'),
            'is_revoked': bool(b.get('isRevoked', False)),
            'source': 'local_ledger'
        }
        if q and q not in h and q not in rec['filename'].lower() and q not in rec['owner'].lower():
            continue
        if revoked_filter == 'true' and not rec['is_revoked']:
            continue
        if revoked_filter == 'false' and rec['is_revoked']:
            continue
        records.append(rec)

    return jsonify({'success': True, 'total': len(records), 'images': records}), 200


@admin_bp.route('/api/admin/verifications', methods=['GET'])
@require_admin('view_verifications')
def admin_verifications():
    db = get_enterprise_db()
    with db._get_connection() as conn:
        rows = [dict(r) for r in conn.execute("SELECT * FROM verification_logs ORDER BY timestamp DESC LIMIT 200").fetchall()]
    return jsonify({
        'success': True,
        'note': 'ELA risk alerts or hash mismatches indicate compression or pixel variance and do not automatically prove deliberate forgery.',
        'total': len(rows),
        'verifications': rows
    }), 200


# ============================================================
# 5. Infrastructure, Security, Audit Logs & Updates
# ============================================================
@admin_bp.route('/api/admin/system-health', methods=['GET'])
@require_admin('view_infrastructure')
def admin_system_health():
    bc = get_blockchain()
    bc_mode = getattr(bc, 'mode', 'unknown')
    bc_connected = False
    try:
        bc_connected = bool(bc.is_connected()) if hasattr(bc, 'is_connected') else False
    except Exception:
        bc_connected = False

    ledger_count = len(LocalLedger()._load())
    pinata_configured = bool(os.getenv('PINATA_API_KEY') and os.getenv('PINATA_SECRET_API_KEY'))
    postgres_configured = bool(os.getenv('DATABASE_URL'))

    db = get_enterprise_db()
    db_stats = db.get_stats()

    return jsonify({
        'success': True,
        'services': {
            'blockchain_rpc': {
                'mode': bc_mode,
                'connected': bc_connected,
                'contract_address': Config.CONTRACT_ADDRESS or 'Not configured',
                'chain_id': Config.CHAIN_ID
            },
            'local_ledger_fallback': {
                'active': bc_mode == 'local',
                'blocks_count': ledger_count
            },
            'pinata_ipfs': {
                'configured': pinata_configured
            },
            'database': {
                'engine': 'SQLite3 (ephemeral /tmp on Vercel)' if os.getenv('VERCEL') else 'SQLite3 (local disk)',
                'postgres_configured': postgres_configured,
                'indexed_assets': db_stats.get('total_assets', 0)
            },
            'deployment': {
                'platform': 'Vercel Serverless' if os.getenv('VERCEL') else 'Local Flask Server',
                'persistence_advisory': 'Long-term audit/activity logs on Vercel require managed PostgreSQL; SQLite in /tmp resets on cold starts.'
            }
        }
    }), 200


@admin_bp.route('/api/admin/security', methods=['GET'])
@require_admin('view_security')
def admin_security_centre():
    db = get_enterprise_db()
    with db._get_connection() as conn:
        alerts = [dict(r) for r in conn.execute("SELECT * FROM activity_events WHERE status IN ('failed', 'blocked') ORDER BY timestamp DESC LIMIT 100").fetchall()]
        suspended = [dict(r) for r in conn.execute("SELECT user_id, auth_method, status, admin_notes, last_active FROM user_profiles WHERE status = 'suspended'").fetchall()]
    api_keys = db.list_api_keys()
    return jsonify({
        'success': True,
        'failed_and_blocked_events': alerts,
        'suspended_users': suspended,
        'api_keys': api_keys
    }), 200


@admin_bp.route('/api/admin/api-keys/<key_prefix>/revoke', methods=['POST'])
@require_admin('manage_api_keys')
def admin_revoke_api_key(key_prefix):
    data = request.get_json(silent=True) or {}
    reason = (data.get('reason') or 'Revoked by administrator').strip()
    db = get_enterprise_db()
    ok = db.revoke_api_key_by_prefix(key_prefix)
    db.record_audit_log(g.admin['admin_id'], g.admin['username'], g.admin['role'], 'API_KEY_REVOKE', target=key_prefix, reason=reason, result='success' if ok else 'not_found')
    if not ok:
        return jsonify({'success': False, 'error': 'API key prefix not found'}), 404
    return jsonify({'success': True, 'message': 'API key revoked'}), 200


@admin_bp.route('/api/admin/audit-logs', methods=['GET'])
@require_admin('view_audit_logs')
def admin_audit_logs():
    db = get_enterprise_db()
    with db._get_connection() as conn:
        rows = [dict(r) for r in conn.execute("SELECT * FROM audit_logs ORDER BY timestamp DESC LIMIT 200").fetchall()]
    return jsonify({'success': True, 'total': len(rows), 'logs': rows}), 200


@admin_bp.route('/api/admin/updates', methods=['GET'])
@require_admin('view_updates')
def admin_updates():
    root_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
    changes_path = os.path.join(root_dir, 'CHANGES.md')
    changes_md = ''
    if os.path.exists(changes_path):
        try:
            with open(changes_path, 'r', encoding='utf-8') as f:
                changes_md = f.read()
        except Exception:
            pass

    commits = []
    branch = 'main'
    try:
        branch = subprocess.check_output(['git', 'rev-parse', '--abbrev-ref', 'HEAD'], cwd=root_dir, stderr=subprocess.DEVNULL).decode().strip()
        log_out = subprocess.check_output(['git', 'log', '-n', '15', '--format=%h|%ad|%s', '--date=short'], cwd=root_dir, stderr=subprocess.DEVNULL).decode()
        for line in log_out.splitlines():
            parts = line.split('|', 2)
            if len(parts) == 3:
                commits.append({'hash': parts[0], 'date': parts[1], 'message': parts[2]})
    except Exception:
        pass

    return jsonify({
        'success': True,
        'repository': 'https://github.com/Bhanutejareddyk/BlockVision_Major_project',
        'branch': branch,
        'commits': commits,
        'changes_md': changes_md
    }), 200


# ============================================================
# 6. Support Tickets, Admin Role Management & Settings
# ============================================================
@admin_bp.route('/api/support/tickets', methods=['POST'])
def public_create_ticket():
    """Allows normal users to submit support requests."""
    data = request.get_json(silent=True) or {}
    subject = (data.get('subject') or '').strip()[:120]
    description = (data.get('description') or '').strip()[:2000]
    wallet = (data.get('wallet') or '').strip().lower()
    image_hash = (data.get('image_hash') or '').strip().lower()

    if not subject or not description:
        return jsonify({'success': False, 'error': 'Subject and description are required'}), 400

    tid = f"TKT-{uuid.uuid4().hex[:8].upper()}"
    now_iso = datetime.now(timezone.utc).isoformat()
    db = get_enterprise_db()
    with db._get_connection() as conn:
        conn.execute('''
            INSERT INTO support_tickets (ticket_id, user_wallet, image_hash, subject, description, status, priority, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, 'open', 'normal', ?, ?)
        ''', (tid, wallet, image_hash, subject, description, now_iso, now_iso))
        conn.commit()
    db.record_activity('support_ticket_created', actor=wallet or 'public', status='open', resource_id=tid)
    return jsonify({'success': True, 'ticket_id': tid, 'status': 'open'}), 201


@admin_bp.route('/api/admin/tickets', methods=['GET'])
@require_admin('view_tickets')
def admin_list_tickets():
    db = get_enterprise_db()
    with db._get_connection() as conn:
        rows = [dict(r) for r in conn.execute("SELECT * FROM support_tickets ORDER BY updated_at DESC").fetchall()]
    return jsonify({'success': True, 'tickets': rows}), 200


@admin_bp.route('/api/admin/tickets/<ticket_id>', methods=['PATCH'])
@require_admin('manage_tickets')
def admin_update_ticket(ticket_id):
    data = request.get_json(silent=True) or {}
    db = get_enterprise_db()
    with db._get_connection() as conn:
        row = conn.execute("SELECT * FROM support_tickets WHERE ticket_id = ?", (ticket_id,)).fetchone()
        if not row:
            return jsonify({'success': False, 'error': 'Ticket not found'}), 404
        new_status = data.get('status', row['status'])
        new_priority = data.get('priority', row['priority'])
        assigned_to = data.get('assigned_to', row['assigned_to'])
        notes = data.get('internal_notes', row['internal_notes'])
        resolution = data.get('resolution', row['resolution'])
        now_iso = datetime.now(timezone.utc).isoformat()
        conn.execute('''
            UPDATE support_tickets SET status=?, priority=?, assigned_to=?, internal_notes=?, resolution=?, updated_at=?
            WHERE ticket_id=?
        ''', (new_status, new_priority, assigned_to, notes, resolution, now_iso, ticket_id))
        conn.commit()
    db.record_audit_log(g.admin['admin_id'], g.admin['username'], g.admin['role'], 'TICKET_UPDATED', target=ticket_id, reason=f"Status -> {new_status}", result='success', prev_value=row['status'], new_value=new_status)
    return jsonify({'success': True, 'ticket_id': ticket_id, 'status': new_status}), 200


@admin_bp.route('/api/admin/admins', methods=['GET'])
@require_admin('view_admins')
def admin_list_admins():
    db = get_enterprise_db()
    with db._get_connection() as conn:
        rows = [dict(r) for r in conn.execute(
            "SELECT admin_id, username, email, role, wallet_address, is_active, mfa_enabled, created_at, last_login, created_by FROM admin_users ORDER BY created_at ASC"
        ).fetchall()]
    return jsonify({'success': True, 'admins': rows, 'available_roles': ADMIN_ROLES}), 200


@admin_bp.route('/api/admin/admins', methods=['POST'])
@require_admin('manage_admins')
def admin_create_admin():
    data = request.get_json(silent=True) or {}
    username = (data.get('username') or '').strip().lower()
    email = (data.get('email') or '').strip().lower()
    password = data.get('password') or ''
    role = (data.get('role') or 'auditor').strip().lower()

    if role not in ADMIN_ROLES:
        return jsonify({'success': False, 'error': f"Invalid role. Choose from: {', '.join(ADMIN_ROLES)}"}), 400
    if len(username) < 3 or len(password) < 8:
        return jsonify({'success': False, 'error': 'Username (>=3 chars) and password (>=8 chars) required'}), 400

    db = get_enterprise_db()
    admin_id = f"adm_{uuid.uuid4().hex[:12]}"
    now_iso = datetime.now(timezone.utc).isoformat()
    try:
        with db._get_connection() as conn:
            conn.execute('''
                INSERT INTO admin_users (admin_id, username, email, password_hash, role, is_active, created_at, created_by)
                VALUES (?, ?, ?, ?, ?, 1, ?, ?)
            ''', (admin_id, username, email or f"{username}@blockvision.local", generate_password_hash(password), role, now_iso, g.admin['username']))
            conn.commit()
    except Exception:
        return jsonify({'success': False, 'error': 'Username or email already exists'}), 409

    db.record_audit_log(g.admin['admin_id'], g.admin['username'], g.admin['role'], 'ADMIN_CREATED', target=username, reason=f"Assigned role {role}", result='success', new_value=role)
    return jsonify({'success': True, 'admin_id': admin_id, 'username': username, 'role': role}), 201


@admin_bp.route('/api/admin/admins/<admin_id>', methods=['PATCH'])
@require_admin('manage_admins')
def admin_update_admin(admin_id):
    data = request.get_json(silent=True) or {}
    db = get_enterprise_db()
    with db._get_connection() as conn:
        row = conn.execute("SELECT * FROM admin_users WHERE admin_id = ?", (admin_id,)).fetchone()
        if not row:
            return jsonify({'success': False, 'error': 'Admin not found'}), 404
        new_role = data.get('role', row['role'])
        if new_role not in ADMIN_ROLES:
            return jsonify({'success': False, 'error': 'Invalid role'}), 400
        new_active = 1 if data.get('is_active', bool(row['is_active'])) else 0

        if row['admin_id'] == g.admin['admin_id'] and (not new_active or new_role != 'super_admin'):
            return jsonify({'success': False, 'error': 'Super Admin cannot demote or disable their own account'}), 400

        conn.execute("UPDATE admin_users SET role = ?, is_active = ? WHERE admin_id = ?", (new_role, new_active, admin_id))
        conn.commit()

    db.record_audit_log(
        g.admin['admin_id'], g.admin['username'], g.admin['role'],
        'ADMIN_UPDATED', target=row['username'], reason=data.get('reason', 'Role/status updated'),
        result='success', prev_value=f"{row['role']}|active={row['is_active']}", new_value=f"{new_role}|active={new_active}"
    )
    return jsonify({'success': True, 'admin_id': admin_id, 'role': new_role, 'is_active': bool(new_active)}), 200


@admin_bp.route('/api/admin/settings', methods=['GET'])
@require_admin('view_settings')
def admin_get_settings():
    db = get_enterprise_db()
    return jsonify({'success': True, 'settings': db.get_all_settings()}), 200


@admin_bp.route('/api/admin/settings', methods=['PATCH'])
@require_admin('manage_settings')
def admin_update_settings():
    data = request.get_json(silent=True) or {}
    db = get_enterprise_db()
    prev_all = db.get_all_settings()
    updated = []
    for k, v in data.items():
        if k in db.DEFAULT_SETTINGS:
            db.set_setting(k, v, updated_by=g.admin['username'])
            db.record_audit_log(g.admin['admin_id'], g.admin['username'], g.admin['role'], 'SETTING_UPDATED', target=k, reason='Platform governance update', result='success', prev_value=prev_all.get(k), new_value=str(v))
            updated.append(k)
    return jsonify({'success': True, 'updated': updated, 'settings': db.get_all_settings()}), 200
