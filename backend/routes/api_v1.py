import os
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

def validate_api_key(api_key):
    """Validate external developer API key"""
    if not api_key:
        return False, "Missing API Key. Provide via 'X-API-Key' header or 'apiKey' parameter."
    if api_key.startswith('bv_live_') or api_key.startswith('bv_test_'):
        return True, "Valid"
    return False, "Invalid API Key format"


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
        image_hash = None
        # Check multipart upload
        if 'image' in request.files or 'file' in request.files:
            file = request.files.get('image') or request.files.get('file')
            unique_id = uuid.uuid4().hex
            safe_name = secure_filename(file.filename) or "api_verify.png"
            temp_path = os.path.join(Config.UPLOAD_FOLDER, f"api_verify_{unique_id}_{safe_name}")
            file.save(temp_path)
            image_hash = calculate_image_hash(temp_path)
        else:
            data = request.get_json(silent=True) or {}
            image_hash = (data.get('hash') or data.get('image_hash') or data.get('imageHash') or '').strip().lower()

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

        return jsonify({
            'success': True,
            'authentic': not is_revoked,
            'image_hash': image_hash,
            'status': 'REVOKED' if is_revoked else 'VERIFIED_AUTHENTIC',
            'owner': details.get('owner', 'Unknown'),
            'filename': details.get('file_name', 'Unknown'),
            'timestamp': ts,
            'registration_date': datetime.fromtimestamp(ts).isoformat() if ts else '',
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
    """Generate a new enterprise developer API key"""
    try:
        data = request.get_json(silent=True) or {}
        name = (data.get('name') or 'Developer Key').strip()
        owner = (data.get('owner') or '0x0000000000000000000000000000000000000000').strip()
        key_secret = f"bv_live_{secrets.token_hex(20)}"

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
