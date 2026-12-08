import os
import re
import uuid
from flask import Blueprint, request, jsonify, send_file
from werkzeug.utils import secure_filename
from utils.c2pa_manifest import C2PAManifestHandler
from utils.blockchain import get_blockchain
from utils.image_handler import ImageHandler
from config import Config

c2pa_bp = Blueprint('c2pa', __name__)

@c2pa_bp.route('/api/c2pa/manifest/<image_hash>', methods=['GET'])
def get_c2pa_manifest(image_hash):
    """Generate or retrieve C2PA manifest for an on-chain registered image"""
    try:
        clean_hash = (image_hash or '').strip().lower()
        if not re.match(r'^[a-f0-9]{64}$', clean_hash):
            return jsonify({'success': False, 'error': 'Invalid SHA-256 hash format'}), 400
        blockchain = get_blockchain()
        details = blockchain.get_image_details(clean_hash)

        if not details.get('exists'):
            try:
                from utils.local_ledger import LocalLedger
                loc = LocalLedger()
                loc_det = loc.get_image_details(clean_hash)
                if loc_det.get('exists'):
                    details = loc_det
            except Exception:
                pass

        if not details.get('exists'):
            return jsonify({'success': False, 'error': 'Image not registered on blockchain'}), 404

        manifest = C2PAManifestHandler.generate_manifest_dict(
            image_hash=clean_hash,
            owner=details.get('owner', 'Unknown'),
            filename=details.get('file_name', 'asset.png'),
            ipfs_cid=details.get('ipfsCID') or details.get('ipfs_cid'),
            chain_id=Config.CHAIN_ID
        )

        return jsonify({
            'success': True,
            'manifest': manifest
        }), 200

    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500


@c2pa_bp.route('/api/c2pa/extract', methods=['POST'])
def extract_c2pa_endpoint():
    """Extract and inspect embedded C2PA manifest from an uploaded image"""
    temp_path = None
    try:
        file = None
        for key in ['image', 'file']:
            if key in request.files:
                file = request.files[key]
                break

        if not file or not file.filename:
            return jsonify({'success': False, 'error': 'No image file provided'}), 400

        if not ImageHandler.allowed_file(file.filename):
            return jsonify({'success': False, 'error': 'Unsupported file type. Allowed: png, jpg, jpeg, gif, bmp, webp'}), 400

        os.makedirs(Config.UPLOAD_FOLDER, exist_ok=True)
        unique_id = uuid.uuid4().hex
        safe_name = secure_filename(file.filename) or "c2pa_check.png"
        temp_path = os.path.join(Config.UPLOAD_FOLDER, f"temp_c2pa_{unique_id}_{safe_name}")
        file.save(temp_path)

        found, result = C2PAManifestHandler.extract_manifest(temp_path)

        if not found:
            return jsonify({
                'success': True,
                'has_c2pa': False,
                'message': 'No C2PA provenance manifest detected in image metadata'
            }), 200

        return jsonify({
            'success': True,
            'has_c2pa': True,
            'manifest': result
        }), 200

    except Exception as e:
        return jsonify({'success': False, 'error': f'C2PA extraction failed: {str(e)}'}), 500
    finally:
        if temp_path:
            ImageHandler.cleanup_file(temp_path)
