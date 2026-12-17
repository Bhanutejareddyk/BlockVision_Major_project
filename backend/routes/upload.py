import os
import re
from datetime import datetime
from flask import Blueprint, request, jsonify, g
from werkzeug.utils import secure_filename

ETH_ADDR_REGEX = re.compile(r'^0x[a-fA-F0-9]{40}$')
HASH_REGEX = re.compile(r'^[a-zA-Z0-9_-]{16,128}$')
CID_REGEX = re.compile(r'^[a-zA-Z0-9_-]{0,128}$')
from utils.hashing import calculate_image_hash, calculate_dhash
from utils.encryption import ImageEncryption
from utils.image_handler import ImageHandler
from utils.steganography import SteganographyHandler
from utils.blockchain import get_blockchain
from utils.ipfs import upload_to_ipfs, get_ipfs_url
from utils.auth import require_auth, create_ledger_proof, verify_ledger_proof
from utils.similarity import scan_stored_images_for_near_duplicates, find_near_duplicates
from config import Config

upload_bp = Blueprint('upload', __name__)


def process_image_upload(file, encrypt_option=False):
    """Core image upload processing logic with dual SHA-256 and perceptual dHash"""
    original_filename = file.filename or "unknown.jpg"
    safe_filename = secure_filename(original_filename) or "image.png"

    # Validate file type
    if not ImageHandler.allowed_file(safe_filename):
        return None, {'error': 'Invalid file type. Allowed: PNG, JPG, JPEG, GIF, BMP, WEBP'}, 400

    # Save uploaded file
    file_path, saved_name = ImageHandler.save_uploaded_file(file, Config.UPLOAD_FOLDER, safe_filename)

    # Validate file size against MAX_FILE_SIZE
    if os.path.getsize(file_path) > Config.MAX_FILE_SIZE:
        ImageHandler.cleanup_file(file_path)
        return None, {'error': 'File too large. Maximum size is 16MB.'}, 413

    # Validate image integrity
    is_valid, error = ImageHandler.validate_image(file_path)
    if not is_valid:
        ImageHandler.cleanup_file(file_path)
        return None, {'error': error}, 400

    # Calculate SHA-256 cryptographic hash and dHash perceptual visual fingerprint
    image_hash = calculate_image_hash(file_path)
    perceptual_hash = calculate_dhash(file_path)

    # Standardize filename to hash
    file_extension = os.path.splitext(saved_name)[1]
    new_filename = f"{image_hash}{file_extension}"
    new_file_path = os.path.join(Config.UPLOAD_FOLDER, new_filename)

    if file_path != new_file_path:
        try:
            if os.path.exists(new_file_path):
                ImageHandler.cleanup_file(new_file_path)
            os.replace(file_path, new_file_path)
        except Exception:
            try:
                import shutil
                shutil.copy2(file_path, new_file_path)
                ImageHandler.cleanup_file(file_path)
            except Exception as e:
                print(f"[UPLOAD FILE MOVE WARNING] {e}")
        file_path = new_file_path
        saved_name = new_filename

    # Get image metadata
    image_info = ImageHandler.get_image_info(file_path)

    # Upload to IPFS via Pinata (never blocks upload if keys missing or fails)
    ipfs_cid = ""
    try:
        ipfs_cid = upload_to_ipfs(file_path)
    except Exception as e:
        print(f"[IPFS] Upload error during image upload: {e}")
        ipfs_cid = ""

    # Optional AES-256 encryption
    encryption_key = None
    if encrypt_option:
        encryptor = ImageEncryption()
        encryptor.generate_key()

        encrypted_filename = f"encrypted_{saved_name}"
        encrypted_path = os.path.join(Config.ENCRYPTED_FOLDER, encrypted_filename)
        encryptor.encrypt_file(file_path, encrypted_path)

        key_filename = f"{image_hash}.key"
        key_path = os.path.join(Config.KEYS_FOLDER, key_filename)
        encryptor.save_key(key_path)
        encryption_key = key_filename

    # Scan for near duplicates (Hamming distance <= 10)
    blockchain = get_blockchain()
    exact_details = blockchain.get_image_details(image_hash)
    if not exact_details.get('exists'):
        try:
            from utils.local_ledger import LocalLedger
            loc_det = LocalLedger().get_image_details(image_hash)
            if loc_det.get('exists'):
                exact_details = loc_det
        except Exception:
            pass

    is_already_registered = False
    existing_record = None
    if exact_details.get('exists') and not exact_details.get('isRevoked', False):
        is_already_registered = True
        existing_record = {
            'image_hash': image_hash,
            'filename': exact_details.get('filename') or exact_details.get('file_name') or original_filename,
            'owner': exact_details.get('owner') or 'Unknown',
            'timestamp': exact_details.get('timestamp') or datetime.now().isoformat(),
            'ipfsCID': exact_details.get('ipfsCID') or exact_details.get('ipfs_cid') or ipfs_cid,
            'transaction_hash': exact_details.get('transaction_hash') or exact_details.get('tx_hash') or '',
            'block_hash': exact_details.get('block_hash') or exact_details.get('blockHash') or '',
            'block_number': exact_details.get('block_number') or 1,
            'isRevoked': False
        }

    near_duplicates = scan_stored_images_for_near_duplicates(
        perceptual_hash,
        exclude_sha256=image_hash,
        blockchain=blockchain
    )

    response_data = {
        'success': True,
        'image_hash': image_hash,
        'perceptual_hash': perceptual_hash,
        'filename': original_filename,
        'saved_filename': saved_name,
        'file_size': image_info.get('file_size', 0),
        'dimensions': f"{image_info.get('width', 0)}x{image_info.get('height', 0)}",
        'format': image_info.get('format', 'Unknown'),
        'ipfsCID': ipfs_cid,
        'ipfsUrl': get_ipfs_url(ipfs_cid) if ipfs_cid else "",
        'timestamp': datetime.now().isoformat(),
        'encrypted': encrypt_option,
        'already_registered': is_already_registered,
        'message': 'This image is already registered on the blockchain.' if is_already_registered else 'Image uploaded successfully. Ready for blockchain registration.'
    }

    if is_already_registered:
        response_data['existing_record'] = existing_record

    if near_duplicates:
        top = near_duplicates[0]
        response_data['warning'] = f"Near-duplicate found: {top['similarity']} visually similar to image {top['similarTo'][:8]}... (Owner: {top['existingOwner'][:6]}...)"
        response_data['near_duplicate'] = top

    if encryption_key:
        response_data['encryption_key'] = encryption_key

    return response_data, None, 200


@upload_bp.route('/api/upload', methods=['POST'])
@require_auth
def upload_image():
    """Handle image upload and hash calculation for authenticated user"""
    try:
        file = None
        for key in ['image', 'images', 'file']:
            if key in request.files:
                file_obj = request.files[key]
                if key == 'images':
                    fl = request.files.getlist('images')
                    if fl:
                        file_obj = fl[0]
                if file_obj and file_obj.filename:
                    file = file_obj
                    break

        if not file or file.filename == '':
            return jsonify({'error': 'No image file provided'}), 400

        encrypt_option = request.form.get('encrypt', 'false').lower() == 'true'
        data, err, status = process_image_upload(file, encrypt_option)

        if err:
            return jsonify(err), status
        data['owner'] = g.wallet_address
        return jsonify(data), 200

    except Exception as e:
        return jsonify({'error': f'Upload failed: {str(e)}'}), 500


@upload_bp.route('/api/batch-upload', methods=['POST'])
@require_auth
def batch_upload():
    """
    Accepts up to 10 files in 'images' field.
    Loops process_image_upload for each.
    Returns {success: True, total: N, uploaded: [...], failed: [...]}
    """
    try:
        files = request.files.getlist('images')
        if not files or len(files) == 0:
            if 'image' in request.files:
                files = [request.files['image']]
            elif 'images' in request.files:
                files = [request.files['images']]
            else:
                return jsonify({'success': False, 'error': 'No image files provided in images field'}), 400

        # Limit to max 10 files
        files = files[:10]
        encrypt_option = request.form.get('encrypt', 'false').lower() == 'true'

        uploaded = []
        failed = []

        for file in files:
            if not file or not file.filename:
                continue
            fname = file.filename
            data, err, status = process_image_upload(file, encrypt_option)
            if err:
                failed.append({'filename': fname, 'error': err.get('error', 'Upload error'), 'status': status})
            else:
                data['owner'] = g.wallet_address
                uploaded.append(data)

        return jsonify({
            'success': True,
            'total': len(files),
            'uploaded': uploaded,
            'failed': failed
        }), 200

    except Exception as e:
        return jsonify({'success': False, 'error': f'Batch upload failed: {str(e)}'}), 500


@upload_bp.route('/api/batch-register', methods=['POST'])
@require_auth
def batch_register():
    """
    Registers an array of images under caller's wallet:
    Body: {images: [{image_hash, filename, ipfsCID}]}
    Loops register_image_for for each, checks duplicate per image but continues others.
    Returns {success: True, registered: [...], skippedDuplicate: [...], failed: [...]}
    """
    try:
        data = request.get_json(silent=True)
        if not data or 'images' not in data:
            return jsonify({'success': False, 'error': 'images array is required in request body'}), 400

        images_list = data.get('images', [])
        if not isinstance(images_list, list) or len(images_list) == 0:
            return jsonify({'success': False, 'error': 'images list is empty'}), 400

        blockchain = get_blockchain()
        user_wallet = g.wallet_address

        registered = []
        skipped_duplicate = []
        failed = []

        for item in images_list:
            if not isinstance(item, dict):
                continue

            image_hash = (item.get('image_hash') or item.get('imageHash') or '').strip().lower()
            raw_fname = str(item.get('filename') or 'unknown.jpg').strip()[:255]
            filename = secure_filename(raw_fname) or 'unknown.jpg'
            ipfs_cid = str(item.get('ipfsCID') or item.get('ipfs_cid') or '').strip()

            if not image_hash or not HASH_REGEX.match(image_hash):
                failed.append({'filename': filename, 'error': 'Valid image_hash is required'})
                continue
            if ipfs_cid and not CID_REGEX.match(ipfs_cid):
                failed.append({'filename': filename, 'error': 'Invalid IPFS CID format'})
                continue

            try:
                # Check for existing registration
                details = blockchain.get_image_details(image_hash)
                if details.get('exists') and not details.get('isRevoked', False):
                    skipped_duplicate.append({
                        'image_hash': image_hash,
                        'filename': filename,
                        'owner': details.get('owner', 'Unknown'),
                        'message': 'Already registered on blockchain'
                    })
                    continue

                # If IPFS CID was not provided, check if file is in uploads and pin
                if not ipfs_cid:
                    for ext in ['.png', '.jpg', '.jpeg', '.gif', '.bmp', '.webp']:
                        target = os.path.join(Config.UPLOAD_FOLDER, f"{image_hash}{ext}")
                        if os.path.exists(target):
                            try:
                                ipfs_cid = upload_to_ipfs(target)
                            except Exception:
                                ipfs_cid = ""
                            break

                reg_result = blockchain.register_image_for(user_wallet, image_hash, filename, ipfs_cid)
                registered.append({
                    'image_hash': image_hash,
                    'filename': filename,
                    'transaction_hash': reg_result.get('transaction_hash', ''),
                    'ipfsCID': ipfs_cid,
                    'ipfsUrl': get_ipfs_url(ipfs_cid) if ipfs_cid else "",
                    'owner': user_wallet,
                    'ledger_proof': create_ledger_proof(image_hash, user_wallet, filename, ipfs_cid)
                })

            except Exception as reg_err:
                failed.append({
                    'image_hash': image_hash,
                    'filename': filename,
                    'error': str(reg_err)
                })

        return jsonify({
            'success': True,
            'total': len(images_list),
            'registered': registered,
            'skippedDuplicate': skipped_duplicate,
            'failed': failed
        }), 200

    except Exception as e:
        return jsonify({'success': False, 'error': f'Batch register failed: {str(e)}'}), 500


@upload_bp.route('/api/register', methods=['POST'])
@require_auth
def register_on_blockchain():
    """Register image hash on blockchain with IPFS CID under user's wallet address"""
    try:
        data = request.get_json(silent=True) or {}
        image_hash = (data.get('image_hash') or data.get('imageHash') or data.get('hash') or '').strip().lower()
        if not image_hash or not HASH_REGEX.match(image_hash):
            return jsonify({'error': 'Valid image hash is required (alphanumeric string).'}), 400

        raw_fname = str(data.get('filename') or 'unknown.jpg').strip()[:255]
        filename = secure_filename(raw_fname) or 'unknown.jpg'
        ipfs_cid = str(data.get('ipfs_cid') or data.get('ipfsCID') or '').strip()
        if ipfs_cid and not CID_REGEX.match(ipfs_cid):
            return jsonify({'error': 'Invalid IPFS CID format.'}), 400

        # If IPFS CID was not passed, check if file is in uploads and upload to Pinata
        if not ipfs_cid:
            for ext in ['.png', '.jpg', '.jpeg', '.gif', '.bmp', '.webp']:
                target = os.path.join(Config.UPLOAD_FOLDER, f"{image_hash}{ext}")
                if os.path.exists(target):
                    try:
                        ipfs_cid = upload_to_ipfs(target)
                    except Exception as err:
                        print(f"[IPFS] Error uploading during register: {err}")
                        ipfs_cid = ""
                    break

        blockchain = get_blockchain()
        details = blockchain.get_image_details(image_hash)
        if not details.get('exists'):
            try:
                from utils.local_ledger import LocalLedger
                local = LocalLedger()
                loc_det = local.get_image_details(image_hash)
                if loc_det.get('exists'):
                    details = loc_det
            except Exception:
                pass

        is_re_register = False

        if details.get('exists'):
            if not details.get('isRevoked', False):
                return jsonify({
                    'error': 'Image already registered',
                    'already_registered': True,
                    'image_hash': image_hash,
                    'filename': details.get('filename') or details.get('file_name') or filename,
                    'owner': details.get('owner'),
                    'timestamp': details.get('timestamp'),
                    'block_hash': details.get('block_hash') or details.get('blockHash') or '',
                    'block_number': details.get('block_number') or 1,
                    'transaction_hash': details.get('transaction_hash') or details.get('tx_hash') or '',
                    'ipfsCID': details.get('ipfsCID') or details.get('ipfs_cid', '')
                }), 409
            else:
                is_re_register = True

        user_wallet = g.wallet_address
        result = blockchain.register_image_for(user_wallet, image_hash, filename, ipfs_cid)

        if result['status'] == 'success':
            tx_hash = result['transaction_hash']

            # Call both: a) LSB watermark for backward compat, b) robust diagonal watermark
            found_target = None
            for ext in ['.png', '.jpg', '.jpeg', '.webp', '.bmp']:
                candidate = os.path.join(Config.UPLOAD_FOLDER, f"{image_hash}{ext}")
                if os.path.exists(candidate):
                    found_target = candidate
                    try:
                        wm_path = os.path.join(Config.UPLOAD_FOLDER, f"{image_hash}_watermarked.png")
                        SteganographyHandler.embed_watermark(candidate, wm_path, f"tx:{tx_hash}")
                    except Exception as wm_err:
                        print(f"[WATERMARK WARNING] LSB watermark failed: {wm_err}")

                    try:
                        short_wallet = f"{user_wallet[:6]}...{user_wallet[-4:]}" if len(user_wallet) > 10 else user_wallet
                        short_hash = image_hash[:8]
                        robust_text = f"BlockVision | {short_wallet} | {short_hash}"
                        robust_path = os.path.join(Config.UPLOAD_FOLDER, f"{image_hash}_robust.png")
                        SteganographyHandler.embed_robust_watermark(candidate, robust_path, robust_text)
                    except Exception as rob_err:
                        print(f"[WATERMARK WARNING] Robust watermark failed: {rob_err}")
                    break

            # Index in Enterprise Vector Database
            try:
                from utils.database import get_enterprise_db
                from utils.hashing import calculate_dhash, calculate_phash, calculate_ahash
                db = get_enterprise_db()
                db.index_asset(
                    image_hash=image_hash,
                    owner=user_wallet,
                    filename=filename,
                    ipfs_cid=ipfs_cid,
                    dhash_hex=calculate_dhash(found_target) if found_target and os.path.exists(found_target) else None,
                    phash_hex=calculate_phash(found_target) if found_target and os.path.exists(found_target) else None,
                    ahash_hex=calculate_ahash(found_target) if found_target and os.path.exists(found_target) else None
                )
                db.upsert_user_profile(user_wallet, auth_method=getattr(g, 'login_type', 'metamask'), guest_id=getattr(g, 'guest_id', None))
                db.record_activity('register', actor=user_wallet, status='success', resource_id=image_hash, details={'filename': filename, 'tx': tx_hash})
            except Exception as dbe:
                print(f"[DB INDEX WARNING] {dbe}")

            msg = 'Image successfully registered on blockchain'
            if is_re_register:
                msg = 'Image re-registered successfully (previous registration was revoked).'

            bhash = result.get('block_hash') or result.get('blockHash') or (tx_hash if tx_hash.startswith('0x') else f"0x{tx_hash}")

            resp = {
                'success': True,
                'message': msg,
                'transaction_hash': tx_hash,
                'block_hash': bhash,
                'blockHash': bhash,
                'block_number': result.get('block_number') or 1,
                'gas_used': result.get('gas_used') or 0,
                'image_hash': image_hash,
                'owner': user_wallet,
                'ipfsCID': ipfs_cid,
                'ipfsUrl': get_ipfs_url(ipfs_cid) if ipfs_cid else "",
                'watermarkedUrl': f"/api/image/{image_hash}_robust.png",
                'watermarkType': "visible + LSB",
                'timestamp': datetime.now().isoformat(),
                'isRevoked': False,
                'ledger_proof': create_ledger_proof(image_hash, user_wallet, filename, ipfs_cid)
            }
            if is_re_register:
                resp['warning'] = 'Previous registration was revoked. Image is now re-registered and active.'

            return jsonify(resp), 200
        else:
            return jsonify({
                'error': 'Blockchain registration failed',
                'details': result
            }), 500

    except Exception as e:
        traceback.print_exc()
        return jsonify({'error': f'Registration failed: {str(e)}'}), 500


@upload_bp.route('/api/upload-and-register', methods=['POST'])
@require_auth
def upload_and_register():
    """Combined endpoint: upload, pin to IPFS, and register in one call under user's wallet"""
    try:
        if 'image' not in request.files:
            return jsonify({'error': 'No image file provided'}), 400

        file = request.files['image']
        if not file or file.filename == '':
            return jsonify({'error': 'No file selected'}), 400

        encrypt_option = request.form.get('encrypt', 'false').lower() == 'true'
        upload_data, err, status = process_image_upload(file, encrypt_option)
        if err:
            return jsonify(err), status

        image_hash = upload_data['image_hash']
        filename = upload_data['filename']
        ipfs_cid = upload_data.get('ipfsCID', '')

        blockchain = get_blockchain()
        details = blockchain.get_image_details(image_hash)
        is_re_register = False

        if details.get('exists'):
            if not details.get('isRevoked', False):
                return jsonify({
                    'error': 'Image already registered',
                    'already_registered': True,
                    'image_hash': image_hash,
                    'filename': details.get('filename') or details.get('file_name') or filename,
                    'owner': details.get('owner'),
                    'timestamp': details.get('timestamp'),
                    'block_hash': details.get('block_hash') or details.get('blockHash') or '',
                    'block_number': details.get('block_number') or 1,
                    'transaction_hash': details.get('transaction_hash') or details.get('tx_hash') or '',
                    'ipfsCID': details.get('ipfsCID') or details.get('ipfs_cid', '')
                }), 409
            else:
                is_re_register = True

        user_wallet = g.wallet_address
        reg_result = blockchain.register_image_for(user_wallet, image_hash, filename, ipfs_cid)
        if reg_result['status'] != 'success':
            return jsonify({
                'error': 'Blockchain registration failed',
                'details': reg_result
            }), 500

        tx_hash = reg_result['transaction_hash']
        
        # Call both: a) LSB watermark for backward compat, b) robust diagonal watermark
        for ext in ['.png', '.jpg', '.jpeg', '.webp', '.bmp']:
            target = os.path.join(Config.UPLOAD_FOLDER, f"{image_hash}{ext}")
            if os.path.exists(target):
                try:
                    wm_path = os.path.join(Config.UPLOAD_FOLDER, f"{image_hash}_watermarked.png")
                    SteganographyHandler.embed_watermark(target, wm_path, f"tx:{tx_hash}")
                except Exception as wm_err:
                    print(f"[WATERMARK WARNING] LSB watermark failed: {wm_err}")

                try:
                    short_wallet = f"{user_wallet[:6]}...{user_wallet[-4:]}" if len(user_wallet) > 10 else user_wallet
                    short_hash = image_hash[:8]
                    robust_text = f"BlockVision | {short_wallet} | {short_hash}"
                    robust_path = os.path.join(Config.UPLOAD_FOLDER, f"{image_hash}_robust.png")
                    SteganographyHandler.embed_robust_watermark(target, robust_path, robust_text)
                except Exception as rob_err:
                    print(f"[WATERMARK WARNING] Robust watermark failed: {rob_err}")
                break

        msg = 'Image uploaded and registered successfully on blockchain.'
        if is_re_register:
            msg = 'Image re-registered successfully (previous registration was revoked).'

        bhash = reg_result.get('block_hash') or reg_result.get('blockHash') or (tx_hash if tx_hash.startswith('0x') else f"0x{tx_hash}")

        combined = {
            **upload_data,
            'owner': user_wallet,
            'transaction_hash': tx_hash,
            'block_hash': bhash,
            'blockHash': bhash,
            'block_number': reg_result.get('block_number') or 1,
            'gas_used': reg_result.get('gas_used') or 0,
            'ipfsCID': ipfs_cid,
            'ipfsUrl': get_ipfs_url(ipfs_cid) if ipfs_cid else "",
            'watermarkedUrl': f"/api/image/{image_hash}_robust.png",
            'watermarkType': "visible + LSB",
            'message': msg,
            'isRevoked': False,
            'ledger_proof': create_ledger_proof(image_hash, user_wallet, filename, ipfs_cid)
        }
        if is_re_register:
            combined['warning'] = 'Previous registration was revoked. Image is now re-registered and active.'

        return jsonify(combined), 200

    except Exception as e:
        traceback.print_exc()
        return jsonify({'error': f'Combined operation failed: {str(e)}'}), 500


def _resolve_or_hydrate_details(blockchain, image_hash, data=None):
    """
    Resolve image details across primary blockchain, LocalLedger, EnterpriseDB,
    and (in local mode) cryptographically signed ledger_proof for serverless consistency.
    Returns (details_dict, target_chain_instance).
    """
    details = blockchain.get_image_details(image_hash)
    if details.get('exists'):
        return details, blockchain

    from utils.local_ledger import LocalLedger
    local = LocalLedger()
    loc_det = local.get_image_details(image_hash)
    if loc_det.get('exists'):
        return loc_det, local

    try:
        from utils.database import get_enterprise_db
        asset = get_enterprise_db().get_asset(image_hash)
        if asset:
            local.hydrate_block(
                image_hash=image_hash,
                owner=asset.get('owner', ''),
                file_name=asset.get('filename', 'image'),
                ipfs_cid=asset.get('ipfs_cid', ''),
                timestamp=asset.get('timestamp'),
                is_revoked=bool(asset.get('is_revoked', False)),
            )
            return local.get_image_details(image_hash), local
    except Exception:
        pass

    if getattr(blockchain, 'mode', 'local') == 'local' and isinstance(data, dict):
        proof_claims = verify_ledger_proof(data.get('ledger_proof'), expected_hash=image_hash)
        if proof_claims:
            return {
                'exists': True,
                'image_hash': image_hash,
                'owner': proof_claims['owner'],
                'file_name': proof_claims.get('file_name', 'image'),
                'ipfsCID': proof_claims.get('ipfs_cid', ''),
                'ipfs_cid': proof_claims.get('ipfs_cid', ''),
                'timestamp': proof_claims.get('timestamp'),
                'isRevoked': bool(proof_claims.get('is_revoked', False)),
                '_needs_hydrate': True,
            }, local

    return {'exists': False, 'isRevoked': False}, blockchain


@upload_bp.route('/api/revoke', methods=['POST'])
@require_auth
def revoke_image_endpoint():
    """Revoke an image registration on blockchain. Only owner can revoke."""
    try:
        data = request.get_json(silent=True) or {}
        image_hash = data.get('imageHash') or data.get('image_hash', '')
        image_hash = image_hash.strip().lower()

        if not image_hash or not HASH_REGEX.match(image_hash):
            return jsonify({'success': False, 'error': 'Valid imageHash is required (alphanumeric string).'}), 400

        blockchain = get_blockchain()
        details, active_chain = _resolve_or_hydrate_details(blockchain, image_hash, data)

        if not details.get('exists'):
            return jsonify({'success': False, 'error': 'Image is not registered on blockchain'}), 404

        owner = details.get('owner', '')
        user_wallet = g.wallet_address
        if owner.lower() != user_wallet.lower():
            return jsonify({'success': False, 'error': 'Only owner can revoke'}), 403

        if details.get('isRevoked', False):
            return jsonify({
                'success': True,
                'message': 'Image is already revoked',
                'imageHash': image_hash,
                'revoked': True,
                'ledger_proof': create_ledger_proof(
                    image_hash, owner, details.get('file_name', 'image'),
                    details.get('ipfsCID') or details.get('ipfs_cid', ''),
                    details.get('timestamp'), True
                )
            }), 200

        if details.get('_needs_hydrate'):
            active_chain.hydrate_block(
                image_hash=image_hash,
                owner=owner,
                file_name=details.get('file_name', 'image'),
                ipfs_cid=details.get('ipfsCID') or details.get('ipfs_cid', ''),
                timestamp=details.get('timestamp'),
                is_revoked=False,
            )

        res = active_chain.revoke_image(image_hash, user_wallet)
        if res.get('status') == 'success' or res.get('isRevoked'):
            try:
                from utils.database import get_enterprise_db
                edb = get_enterprise_db()
                edb.update_revocation(image_hash, True)
                edb.record_activity('revoke', actor=user_wallet, status='success', resource_id=image_hash)
            except Exception:
                pass
            return jsonify({
                'success': True,
                'message': 'Image registration successfully revoked',
                'imageHash': image_hash,
                'revoked': True,
                'transaction_hash': res.get('transaction_hash'),
                'ledger_proof': create_ledger_proof(
                    image_hash, owner, details.get('file_name', 'image'),
                    details.get('ipfsCID') or details.get('ipfs_cid', ''),
                    details.get('timestamp'), True
                )
            }), 200
        else:
            return jsonify({'success': False, 'error': res.get('error', 'Revocation failed')}), 500

    except PermissionError as pe:
        return jsonify({'success': False, 'error': str(pe)}), 403
    except ValueError as ve:
        return jsonify({'success': False, 'error': str(ve)}), 404
    except Exception as e:
        return jsonify({'success': False, 'error': f'Revocation failed: {str(e)}'}), 500


@upload_bp.route('/api/transfer', methods=['POST'])
@require_auth
def transfer_image_endpoint():
    """Transfer ownership of a registered image to a new wallet address"""
    try:
        data = request.get_json(silent=True) or {}
        image_hash = (data.get('imageHash') or data.get('image_hash') or '').strip().lower()
        new_owner = (data.get('newOwner') or data.get('new_owner') or '').strip()

        if not image_hash or not HASH_REGEX.match(image_hash):
            return jsonify({'success': False, 'error': 'Valid imageHash is required (alphanumeric string).'}), 400

        if not new_owner or not ETH_ADDR_REGEX.match(new_owner):
            return jsonify({'success': False, 'error': 'Invalid newOwner address. Must be a valid 42-character Ethereum address (0x followed by 40 hex characters).'}), 400

        user_wallet = g.wallet_address
        blockchain = get_blockchain()

        # Check ownership across chain, local ledger, DB, or signed serverless proof
        details, active_chain = _resolve_or_hydrate_details(blockchain, image_hash, data)
        if not details.get('exists'):
            return jsonify({'success': False, 'error': 'Image not registered'}), 404

        if details.get('isRevoked'):
            return jsonify({'success': False, 'error': 'Cannot transfer revoked image'}), 400

        current_owner = (details.get('owner') or '').strip().lower()
        if current_owner != user_wallet.strip().lower():
            return jsonify({'success': False, 'error': 'Only owner can transfer'}), 403

        if current_owner == new_owner.strip().lower():
            return jsonify({'success': False, 'error': 'New owner must be different from current owner'}), 400

        if details.get('_needs_hydrate'):
            active_chain.hydrate_block(
                image_hash=image_hash,
                owner=details.get('owner', user_wallet),
                file_name=details.get('file_name', 'image'),
                ipfs_cid=details.get('ipfsCID') or details.get('ipfs_cid', ''),
                timestamp=details.get('timestamp'),
                is_revoked=False,
            )

        result = active_chain.transfer_image(image_hash, user_wallet, new_owner)
        try:
            from utils.database import get_enterprise_db
            edb = get_enterprise_db()
            edb.update_ownership(image_hash, new_owner)
            edb.record_activity('transfer', actor=user_wallet, status='success', resource_id=image_hash, details={'new_owner': new_owner})
        except Exception:
            pass

        return jsonify({
            'success': True,
            'message': 'Ownership successfully transferred',
            'image_hash': image_hash,
            'transaction_hash': result.get('transaction_hash', ''),
            'previousOwner': user_wallet,
            'newOwner': new_owner,
            'owner': new_owner,
            'ledger_proof': create_ledger_proof(
                image_hash, new_owner, details.get('file_name', 'image'),
                details.get('ipfsCID') or details.get('ipfs_cid', ''),
                details.get('timestamp'), False
            )
        }), 200

    except PermissionError as pe:
        return jsonify({'success': False, 'error': str(pe)}), 403
    except ValueError as ve:
        return jsonify({'success': False, 'error': str(ve)}), 400
    except Exception as e:
        return jsonify({'success': False, 'error': f'Transfer failed: {str(e)}'}), 500


@upload_bp.route('/api/check-duplicate', methods=['GET'])
def check_duplicate():
    """Check if hash exists, whether revoked, owner, and whether near-duplicates exist"""
    try:
        image_hash = request.args.get('hash', '').strip()
        if not image_hash or not HASH_REGEX.match(image_hash):
            return jsonify({'error': 'Valid hash query parameter is required (alphanumeric string)'}), 400

        blockchain = get_blockchain()
        details = blockchain.get_image_details(image_hash)

        exists = bool(details.get('exists', False))
        is_revoked = bool(details.get('isRevoked', False))
        owner = details.get('owner', None) if exists else None

        # Check for near duplicates in stored files
        is_near_duplicate = False
        near_match = None
        for ext in ['.png', '.jpg', '.jpeg', '.gif', '.bmp', '.webp']:
            target = os.path.join(Config.UPLOAD_FOLDER, f"{image_hash}{ext}")
            if os.path.exists(target):
                dhash = calculate_dhash(target)
                matches = scan_stored_images_for_near_duplicates(dhash, exclude_sha256=image_hash, blockchain=blockchain)
                if matches:
                    is_near_duplicate = True
                    near_match = matches[0]
                break

        return jsonify({
            'success': True,
            'image_hash': image_hash,
            'exists': exists,
            'isRevoked': is_revoked,
            'owner': owner,
            'isNearDuplicate': is_near_duplicate,
            'nearMatch': near_match
        }), 200

    except Exception as e:
        return jsonify({'error': f'Duplicate check failed: {str(e)}'}), 500
