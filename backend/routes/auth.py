import os
import re
import time
import secrets
from flask import Blueprint, request, jsonify, g
from eth_account import Account

ETH_ADDR_REGEX = re.compile(r'^0x[a-fA-F0-9]{40}$')
GUEST_ID_REGEX = re.compile(r'^GUEST-[A-Z0-9]{6}$')
from utils.auth import (
    generate_nonce,
    get_expected_message,
    verify_signature,
    create_session_token,
    require_auth
)
from utils.guest_wallets import create_guest_wallet, get_guest_wallet
from utils.database import get_enterprise_db

auth_bp = Blueprint('auth', __name__)


@auth_bp.route('/api/auth/guest', methods=['POST'])
def guest_create():
    """
    Create a new reusable Guest ID (e.g. GUEST-A7K9P2) with a persistent custodial wallet.
    User can save this Guest ID and log in again later with their uploads preserved.
    """
    try:
        db = get_enterprise_db()
        settings = db.get_all_settings()
        if str(settings.get('allow_guest_login', 'true')).lower() != 'true':
            return jsonify({'success': False, 'error': 'Guest login is currently disabled by administrator.'}), 403

        guest_id, wallet_addr = create_guest_wallet()
        db.upsert_user_profile(wallet_addr, auth_method='guest', guest_id=guest_id)
        db.record_activity('guest_register', actor=wallet_addr, status='success', resource_id=guest_id)
        token = create_session_token(wallet_addr, login_type="guest", guest_id=guest_id)

        return jsonify({
            'success': True,
            'guestId': guest_id,
            'guest_id': guest_id,
            'wallet': wallet_addr,
            'wallet_address': wallet_addr,
            'loginType': 'guest',
            'token': token,
            'message': 'Save this Guest ID to login again',
            'expiresIn': 86400
        }), 200

    except Exception as e:
        print(f"[GUEST CREATE ERROR] {e}")
        return jsonify({'success': False, 'error': str(e)}), 500


@auth_bp.route('/api/auth/guest-login', methods=['POST'])
def guest_login():
    """
    Log in using an existing Guest ID. Restores the user's permanent custodial wallet and upload history.
    """
    try:
        data = request.get_json(silent=True) or {}
        guest_id = (data.get('guestId') or data.get('guest_id') or '').strip().upper()

        if not guest_id:
            return jsonify({
                'success': False,
                'error': 'Guest ID is required.'
            }), 400

        if not GUEST_ID_REGEX.match(guest_id):
            return jsonify({
                'success': False,
                'error': 'Invalid Guest ID format. Expected format: GUEST-XXXXXX (e.g. GUEST-7MNY4P).'
            }), 400

        wallet_addr = get_guest_wallet(guest_id)
        db = get_enterprise_db()
        if not wallet_addr:
            db.record_activity('auth_failed', actor=guest_id, status='failed', resource_id='guest_login', details={'reason': 'guest_not_found'})
            return jsonify({
                'success': False,
                'error': 'Guest ID not found. Check spelling or create a new Guest ID.'
            }), 404

        if db.is_user_suspended(wallet_addr):
            db.record_activity('auth_blocked', actor=wallet_addr, status='blocked', resource_id=guest_id, details={'reason': 'account_suspended'})
            return jsonify({'success': False, 'error': 'Account suspended by administrator.'}), 403

        db.upsert_user_profile(wallet_addr, auth_method='guest', guest_id=guest_id)
        db.record_activity('login_guest', actor=wallet_addr, status='success', resource_id=guest_id)
        token = create_session_token(wallet_addr, login_type="guest", guest_id=guest_id)

        return jsonify({
            'success': True,
            'guestId': guest_id,
            'wallet': wallet_addr,
            'wallet_address': wallet_addr,
            'loginType': 'guest',
            'token': token,
            'expiresIn': 86400
        }), 200

    except Exception as e:
        print(f"[GUEST LOGIN ERROR] {e}")
        return jsonify({'success': False, 'error': str(e)}), 500


@auth_bp.route('/api/auth/demo-login', methods=['POST'])
def demo_login():
    """Fallback demo login compatible with legacy endpoint"""
    return guest_create()


@auth_bp.route('/api/auth/nonce', methods=['POST'])
def auth_nonce_endpoint():
    """Generate authentication challenge nonce for MetaMask personal_sign"""
    try:
        data = request.get_json(silent=True) or {}
        wallet_address = data.get('walletAddress', '').strip()
        if not wallet_address or not ETH_ADDR_REGEX.match(wallet_address):
            return jsonify({'success': False, 'error': 'Valid 42-character Ethereum address (0x followed by 40 hex characters) is required'}), 400

        nonce = generate_nonce(wallet_address)
        message = get_expected_message(wallet_address, nonce)

        return jsonify({
            'success': True,
            'nonce': nonce,
            'message': message,
            'expiresIn': 300
        }), 200
    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500


@auth_bp.route('/api/auth/wallet-login', methods=['POST'])
def wallet_login_endpoint():
    """Direct wallet login endpoint returning JWT session token for an Ethereum address"""
    try:
        data = request.get_json(silent=True) or {}
        wallet_address = (data.get('wallet_address') or data.get('walletAddress') or '').strip()

        if not wallet_address or not ETH_ADDR_REGEX.match(wallet_address):
            return jsonify({'success': False, 'error': 'Valid 42-character Ethereum address (0x followed by 40 hex characters) is required'}), 400

        db = get_enterprise_db()
        if db.is_user_suspended(wallet_address):
            db.record_activity('auth_blocked', actor=wallet_address, status='blocked', resource_id='wallet_login')
            return jsonify({'success': False, 'error': 'Account suspended by administrator.'}), 403

        db.upsert_user_profile(wallet_address, auth_method='metamask')
        db.record_activity('login_wallet', actor=wallet_address, status='success', resource_id='wallet_login')
        token = create_session_token(wallet_address, login_type="metamask")
        return jsonify({
            'success': True,
            'token': token,
            'wallet': wallet_address.lower(),
            'wallet_address': wallet_address.lower(),
            'loginType': 'metamask',
            'expiresIn': 86400
        }), 200
    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500


@auth_bp.route('/api/auth/login', methods=['POST'])
def auth_login_endpoint():
    """Verify MetaMask personal_sign signature and return JWT session token"""
    try:
        data = request.get_json(silent=True) or {}
        wallet_address = data.get('walletAddress', '').strip()
        nonce = data.get('nonce', '').strip()
        signature = data.get('signature', '').strip()

        if not wallet_address or not nonce or not signature:
            return jsonify({'success': False, 'error': 'walletAddress, nonce, and signature are required'}), 400

        if not ETH_ADDR_REGEX.match(wallet_address):
            return jsonify({'success': False, 'error': 'Valid 42-character Ethereum address (0x...) is required'}), 400

        if not re.match(r'^[a-fA-F0-9]{16,128}$', nonce):
            return jsonify({'success': False, 'error': 'Invalid nonce format'}), 400

        if not re.match(r'^(0x)?[a-fA-F0-9]{128,140}$', signature):
            return jsonify({'success': False, 'error': 'Invalid signature format'}), 400

        db = get_enterprise_db()
        if not verify_signature(wallet_address, nonce, signature):
            db.record_activity('auth_failed', actor=wallet_address, status='failed', resource_id='metamask_sign')
            return jsonify({'success': False, 'error': 'Invalid signature or expired nonce. Please try again.'}), 401

        if db.is_user_suspended(wallet_address):
            db.record_activity('auth_blocked', actor=wallet_address, status='blocked', resource_id='metamask_sign')
            return jsonify({'success': False, 'error': 'Account suspended by administrator.'}), 403

        db.upsert_user_profile(wallet_address, auth_method='metamask')
        db.record_activity('login_metamask', actor=wallet_address, status='success', resource_id='metamask_sign')
        token = create_session_token(wallet_address, login_type="metamask")
        return jsonify({
            'success': True,
            'token': token,
            'wallet': wallet_address.lower(),
            'wallet_address': wallet_address.lower(),
            'loginType': 'metamask',
            'expiresIn': 86400
        }), 200
    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500


@auth_bp.route('/api/auth/me', methods=['GET'])
@require_auth
def auth_me_endpoint():
    """Return currently authenticated wallet session"""
    return jsonify({
        'success': True,
        'wallet': g.wallet_address,
        'wallet_address': g.wallet_address,
        'loginType': getattr(g, 'login_type', 'metamask'),
        'guestId': getattr(g, 'guest_id', None)
    }), 200
