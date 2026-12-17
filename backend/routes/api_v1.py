import os
import re
import uuid
import secrets
from datetime import datetime
from flask import Blueprint, request, jsonify
from werkzeug.utils import secure_filename
from utils.hashing import calculate_image_hash, calculate_dhash
from utils.blockchain import get_blockchain
from utils.ipfs import get_ipfs_url, upload_to_ipfs
from utils.image_handler import ImageHandler
from utils.database import get_enterprise_db
from config import Config

api_v1_bp = Blueprint('api_v1', __name__)


def _safe_iso_timestamp(ts):
    """Safely convert numeric or string timestamps to ISO-8601."""
    if not ts:
        return ''
    try:
        if isinstance(ts, (int, float)):
            return datetime.fromtimestamp(ts).isoformat()
        if isinstance(ts, str):
            if ts.isdigit():
                return datetime.fromtimestamp(int(ts)).isoformat()
            return datetime.fromisoformat(ts.replace('Z', '+00:00')).isoformat()
    except Exception:
        return str(ts)
    return ''


def validate_api_key(api_key):
    """Validate external developer API key format and database status."""
    if not api_key:
        return False, "Missing API Key. Provide via 'X-API-Key' header or 'apiKey' parameter."
    if not (api_key.startswith('bv_live_') or api_key.startswith('bv_test_')):
        return False, "Invalid API Key format"
    # Check DB if key was persisted; allow bv_test_ for sandbox testing
    if api_key.startswith('bv_live_'):
        db = get_enterprise_db()
        if not db.is_valid_api_key(api_key):
            return False, "API Key not found or revoked"
    return True, "Valid"


@api_v1_bp.route('/api/v1/health', methods=['GET'])
def api_v1_health():
    """Enterprise API Gateway Health & Version Status"""
    return jsonify({
        'status': 'healthy',
        'version': '2.0.0-enterprise',
        'gateway': 'BlockVision Global Media Provenance API',
        'supported_chains': [
            {'chainId': 11155111, 'name': 'Ethereum Sepolia'},
            {'chainId': 84532, 'name': 'Base Sepolia (L2)'},
            {'chainId': 80002, 'name': 'Polygon Amoy (L2)'}
        ],
        'rate_limits': {
            'public_tier': '60 requests / minute',
            'enterprise_tier': '10,000 requests / minute'
        },
        'documentation': 'https://blockvision-nu.vercel.app/dashboard'
    }), 200


@api_v1_bp.route('/api/v1/verify', methods=['POST'])
def api_v1_verify():
    """
    Enterprise Verification API.
    Accepts either multipart file upload or JSON payload with 'hash'.
    """
    temp_path = None
    try:
        api_key = request.headers.get('X-API-Key') or request.args.get('apiKey')
        if api_key:
            valid_key, key_msg = validate_api_key(api_key.strip())
            if not valid_key:
                return jsonify({'success': False, 'error': key_msg}), 401

        image_hash = None
        # Check multipart upload
        if 'image' in request.files or 'file' in request.files:
            file = request.files.get('image') or request.files.get('file')
            if not file or not file.filename:
                return jsonify({'success': False, 'error': 'Empty image filename'}), 400
            if not ImageHandler.allowed_file(file.filename):
                return jsonify({'success': False, 'error': 'Unsupported file type. Allowed: png, jpg, jpeg, gif, bmp, webp'}), 400
            os.makedirs(Config.UPLOAD_FOLDER, exist_ok=True)
            unique_id = uuid.uuid4().hex
            safe_name = secure_filename(file.filename) or "api_verify.png"
            temp_path = os.path.join(Config.UPLOAD_FOLDER, f"api_verify_{unique_id}_{safe_name}")
            file.save(temp_path)
            image_hash = calculate_image_hash(temp_path)
        else:
            data = request.get_json(silent=True) or {}
            image_hash = (data.get('hash') or data.get('image_hash') or data.get('imageHash') or '').strip().lower()
            if image_hash and not re.match(r'^[a-f0-9]{64}$', image_hash):
                return jsonify({'success': False, 'error': 'Invalid SHA-256 hash format (must be 64 hex characters)'}), 400

        if not image_hash:
            return jsonify({'success': False, 'error': 'Either an image file or a 64-character SHA-256 hash is required'}), 400

        blockchain = get_blockchain()
        details = blockchain.get_image_details(image_hash)

        # Fallback check
        if not details.get('exists'):
            try:
                from utils.local_ledger import LocalLedger
                loc = LocalLedger()
                loc_det = loc.get_image_details(image_hash)
                if loc_det.get('exists'):
                    details = loc_det
            except Exception:
                pass

        if not details.get('exists'):
            try:
                db = get_enterprise_db()
                db.record_verification_log('api_v1_verify', image_hash, 'UNREGISTERED', actor='api_v1')
                db.record_activity('api_v1_verify', actor='api_v1', status='unregistered', resource_id=image_hash)
            except Exception:
                pass
            return jsonify({
                'success': True,
                'authentic': False,
                'image_hash': image_hash,
                'status': 'UNREGISTERED',
                'message': 'No provenance record found on the blockchain for this asset'
            }), 200

        is_revoked = bool(details.get('isRevoked', False))
        ts = details.get('timestamp', 0)
        cid = details.get('ipfsCID') or details.get('ipfs_cid', '')

        try:
            db = get_enterprise_db()
            db.record_verification_log('api_v1_verify', image_hash, 'REVOKED' if is_revoked else 'VERIFIED_AUTHENTIC', actor='api_v1')
            db.record_activity('api_v1_verify', actor='api_v1', status='revoked' if is_revoked else 'verified', resource_id=image_hash)
        except Exception:
            pass

        return jsonify({
            'success': True,
            'authentic': not is_revoked,
            'image_hash': image_hash,
            'status': 'REVOKED' if is_revoked else 'VERIFIED_AUTHENTIC',
            'owner': details.get('owner', 'Unknown'),
            'filename': details.get('file_name', 'Unknown'),
            'timestamp': ts,
            'registration_date': _safe_iso_timestamp(ts),
            'is_revoked': is_revoked,
            'ipfs': {
                'cid': cid,
                'gateway_url': f"https://gateway.pinata.cloud/ipfs/{cid}" if cid else ''
            },
            'blockchain': {
                'network': 'Ethereum Sepolia',
                'contract_address': Config.CONTRACT_ADDRESS,
                'explorer_url': Config.get_explorer_address_url(details.get('owner', ''))
            },
            'c2pa': {
                'manifest_url': f"/api/c2pa/manifest/{image_hash}"
            },
            'certificate_url': f"/certificate/{image_hash}"
        }), 200

    except Exception as e:
        return jsonify({'success': False, 'error': f'Verification API error: {str(e)}'}), 500
    finally:
        if temp_path:
            ImageHandler.cleanup_file(temp_path)


@api_v1_bp.route('/api/v1/keys', methods=['POST'])
def api_v1_generate_key():
    """Generate and persist a new enterprise developer API key"""
    try:
        data = request.get_json(silent=True) or {}
        name = (data.get('name') or 'Developer Key').strip()[:80]
        owner = (data.get('owner') or '0x0000000000000000000000000000000000000000').strip()
        if not re.match(r'^0x[a-fA-F0-9]{40}$', owner):
            return jsonify({'success': False, 'error': 'Valid 42-character Ethereum owner address is required'}), 400
        key_secret = f"bv_live_{secrets.token_hex(20)}"

        db = get_enterprise_db()
        db.create_api_key(key_secret, owner, name)

        return jsonify({
            'success': True,
            'api_key': key_secret,
            'name': name,
            'tier': 'Enterprise Starter (1,000 requests/day)',
            'created_at': datetime.now().isoformat(),
            'message': 'Store this API Key securely. Pass it as X-API-Key header in API requests.'
        }), 201

    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500
