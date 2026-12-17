from datetime import datetime
from flask import Blueprint, request, jsonify, g
from web3 import Web3
from utils.blockchain import get_blockchain
from utils.auth import require_auth, create_ledger_proof
from config import Config

history_bp = Blueprint('history', __name__)


def _safe_iso_timestamp(ts):
    """Safely convert numeric or string timestamps to ISO-8601."""
    if not ts:
        return datetime.now().isoformat()
    try:
        if isinstance(ts, (int, float)):
            return datetime.fromtimestamp(ts).isoformat()
        if isinstance(ts, str):
            if ts.isdigit():
                return datetime.fromtimestamp(int(ts)).isoformat()
            return datetime.fromisoformat(ts.replace('Z', '+00:00')).isoformat()
    except Exception:
        pass
    return str(ts)


@history_bp.route('/api/my-images', methods=['GET'])
@require_auth
def get_my_images():
    """Get all registered images belonging to the authenticated user's wallet or guest ID"""
    try:
        user_address = getattr(g, 'wallet_address', '')
        user_guest_id = getattr(g, 'guest_id', None)
        login_type = getattr(g, 'login_type', 'metamask')

        # Fallback resolution by guest ID
        if (not user_address or not user_address.startswith('0x')) and user_guest_id:
            from utils.guest_wallets import get_guest_wallet
            user_address = get_guest_wallet(user_guest_id)

        user_address = (user_address or '').lower()

        blockchain = get_blockchain()
        image_hashes = []

        # 1. Primary blockchain query
        try:
            image_hashes = blockchain.get_user_images(user_address)
        except Exception as be:
            print(f"[HISTORY] Blockchain lookup note: {be}")

        # 2. Local ledger query (merge so local/serverless images are always retained)
        try:
            from utils.local_ledger import LocalLedger
            local_ledger = LocalLedger()
            local_hashes = local_ledger.get_user_images(user_address)
            for h in local_hashes:
                if h not in image_hashes:
                    image_hashes.append(h)
        except Exception as le:
            print(f"[HISTORY] Local ledger query note: {le}")

        # 3. Enterprise Database query (persistent across serverless requests)
        try:
            from utils.database import get_enterprise_db
            db = get_enterprise_db()
            with db._get_connection() as conn:
                cursor = conn.cursor()
                cursor.execute('SELECT image_hash FROM asset_registry WHERE LOWER(owner) = ?', (user_address,))
                for r in cursor.fetchall():
                    h = r[0]
                    if h and h not in image_hashes:
                        image_hashes.append(h)
        except Exception as dbe:
            print(f"[HISTORY] Enterprise DB query note: {dbe}")

        images = []
        for image_hash in image_hashes:
            details = None
            try:
                details = blockchain.get_image_details(image_hash)
            except Exception:
                pass

            if not details or not details.get('exists'):
                try:
                    from utils.local_ledger import LocalLedger
                    details = LocalLedger().get_image_details(image_hash)
                except Exception:
                    pass

            if details and details.get('exists'):
                cid = details.get('ipfsCID') or details.get('ipfs_cid') or ''
                is_rev = bool(details.get('isRevoked', False))
                fname = details.get('file_name') or details.get('filename') or 'image'
                images.append({
                    'image_hash': image_hash,
                    'owner': details['owner'],
                    'timestamp': details['timestamp'],
                    'registration_date': _safe_iso_timestamp(details.get('timestamp')),
                    'filename': fname,
                    'ipfsCID': cid,
                    'ipfsUrl': details.get('ipfsUrl', ''),
                    'isRevoked': is_rev,
                    'status': 'Revoked' if is_rev else 'Active',
                    'ledger_proof': create_ledger_proof(
                        image_hash, details['owner'], fname, cid,
                        details.get('timestamp') if isinstance(details.get('timestamp'), int) else None,
                        is_rev
                    )
                })

        # Sort newest first
        images.sort(key=lambda x: x.get('timestamp', 0), reverse=True)

        # Optional search query filter
        q = (request.args.get('q') or request.args.get('search') or '').strip().lower()
        if q:
            images = [
                img for img in images
                if q in img.get('image_hash', '').lower()
                or q in img.get('filename', '').lower()
                or q in img.get('owner', '').lower()
                or q in img.get('ipfsCID', '').lower()
                or q in img.get('status', '').lower()
                or q in img.get('registration_date', '').lower()
            ]

        return jsonify({
            'success': True,
            'wallet': user_address,
            'wallet_address': user_address,
            'guestId': user_guest_id,
            'loginType': login_type,
            'total_images': len(images),
            'count': len(images),
            'images': images
        }), 200

    except Exception as e:
        return jsonify({'error': f'Failed to fetch user images: {str(e)}'}), 500


@history_bp.route('/api/history/<address>', methods=['GET'])
def get_user_history(address):
    """Get registration history for a specific user address"""
    try:
        # Validate Ethereum address
        if not Web3.is_address(address):
            return jsonify({'error': f"Invalid Ethereum address: '{address}'"}), 400

        blockchain = get_blockchain()
        image_hashes = []
        try:
            image_hashes = blockchain.get_user_images(address)
        except Exception:
            pass

        try:
            from utils.local_ledger import LocalLedger
            local_hashes = LocalLedger().get_user_images(address)
            for h in local_hashes:
                if h not in image_hashes:
                    image_hashes.append(h)
        except Exception:
            pass

        images = []
        for image_hash in image_hashes:
            details = None
            try:
                details = blockchain.get_image_details(image_hash)
            except Exception:
                pass
            if not details or not details.get('exists'):
                try:
                    from utils.local_ledger import LocalLedger
                    details = LocalLedger().get_image_details(image_hash)
                except Exception:
                    pass

            if details and details.get('exists'):
                cid = details.get('ipfsCID') or details.get('ipfs_cid') or ''
                is_rev = bool(details.get('isRevoked', False))
                fname = details.get('file_name') or details.get('filename') or 'image'
                images.append({
                    'image_hash': image_hash,
                    'owner': details['owner'],
                    'timestamp': details['timestamp'],
                    'registration_date': _safe_iso_timestamp(details.get('timestamp')),
                    'filename': fname,
                    'ipfsCID': cid,
                    'ipfsUrl': details.get('ipfsUrl', ''),
                    'isRevoked': is_rev,
                    'status': 'Revoked' if is_rev else 'Active',
                    'ledger_proof': create_ledger_proof(
                        image_hash, details['owner'], fname, cid,
                        details.get('timestamp') if isinstance(details.get('timestamp'), int) else None,
                        is_rev
                    )
                })

        # Optional search query filter
        q = (request.args.get('q') or request.args.get('search') or '').strip().lower()
        if q:
            images = [
                img for img in images
                if q in img.get('image_hash', '').lower()
                or q in img.get('filename', '').lower()
                or q in img.get('owner', '').lower()
                or q in img.get('ipfsCID', '').lower()
                or q in img.get('status', '').lower()
                or q in img.get('registration_date', '').lower()
            ]

        return jsonify({
            'success': True,
            'address': Web3.to_checksum_address(address),
            'total_images': len(images),
            'images': images
        }), 200

    except Exception as e:
        return jsonify({'error': f'Failed to fetch history: {str(e)}'}), 500


@history_bp.route('/api/stats', methods=['GET'])
def get_stats():
    """Get public blockchain and system statistics for dashboard and viva"""
    try:
        blockchain = get_blockchain()
        total_images = 0
        try:
            total_images = blockchain.get_total_images()
        except Exception as e:
            print(f"[STATS] Error fetching total images: {e}")

        total_verified = 0
        total_revoked = 0
        total_active = 0
        owners = set()
        all_loaded_images = []

        # If local ledger, scan all blocks instantly
        if blockchain.mode == 'local':
            for idx in range(total_images):
                try:
                    img_hash = blockchain.get_image_by_index(idx)
                    det = blockchain.get_image_details(img_hash)
                    if det.get('exists'):
                        owner = det.get('owner', '')
                        if owner:
                            owners.add(owner.lower())
                        is_rev = bool(det.get('isRevoked', False))
                        if is_rev:
                            total_revoked += 1
                        else:
                            total_active += 1
                            total_verified += 1
                        cid = det.get('ipfsCID') or det.get('ipfs_cid') or ''
                        all_loaded_images.append({
                            'image_hash': img_hash,
                            'owner': owner,
                            'timestamp': det.get('timestamp', 0),
                            'registration_date': datetime.fromtimestamp(det.get('timestamp', 0)).isoformat() if det.get('timestamp') else '',
                            'filename': det.get('file_name', 'Unknown'),
                            'ipfsCID': cid,
                            'ipfsUrl': det.get('ipfsUrl') or (f"https://gateway.pinata.cloud/ipfs/{cid}" if cid else ""),
                            'isRevoked': is_rev,
                            'status': 'Revoked' if is_rev else 'Active'
                        })
                except Exception as item_err:
                    print(f"[STATS] Error inspecting image at index {idx}: {item_err}")
                    continue
        else:
            # Remote Ethereum: Bound queries to latest records to keep stats instant (<100ms)
            scan_limit = min(total_images, 25)
            for idx in range(total_images - 1, total_images - 1 - scan_limit, -1):
                if idx < 0:
                    break
                try:
                    img_hash = blockchain.get_image_by_index(idx)
                    det = blockchain.get_image_details(img_hash)
                    if det.get('exists'):
                        owner = det.get('owner', '')
                        if owner:
                            owners.add(owner.lower())
                        is_rev = bool(det.get('isRevoked', False))
                        if is_rev:
                            total_revoked += 1
                        else:
                            total_active += 1
                            total_verified += 1
                        cid = det.get('ipfsCID') or det.get('ipfs_cid') or ''
                        all_loaded_images.append({
                            'image_hash': img_hash,
                            'owner': owner,
                            'timestamp': det.get('timestamp', 0),
                            'registration_date': datetime.fromtimestamp(det.get('timestamp', 0)).isoformat() if det.get('timestamp') else '',
                            'filename': det.get('file_name', 'Unknown'),
                            'ipfsCID': cid,
                            'ipfsUrl': det.get('ipfsUrl') or (f"https://gateway.pinata.cloud/ipfs/{cid}" if cid else ""),
                            'isRevoked': is_rev,
                            'status': 'Revoked' if is_rev else 'Active'
                        })
                except Exception as item_err:
                    print(f"[STATS] Error inspecting image at index {idx}: {item_err}")
                    continue
            # For remote blockchain, totalActive / totalVerified reflect total unrevoked
            if total_images > scan_limit:
                total_active = max(0, total_images - total_revoked)
                total_verified = total_active

        # Merge any Enterprise DB records into stats
        try:
            from utils.database import get_enterprise_db
            db = get_enterprise_db()
            with db._get_connection() as conn:
                cursor = conn.cursor()
                cursor.execute('SELECT image_hash, owner, filename, ipfs_cid, timestamp, is_revoked FROM asset_registry ORDER BY timestamp DESC LIMIT 20')
                existing_hashes = {img['image_hash'].lower() for img in all_loaded_images}
                for row in cursor.fetchall():
                    h = (row['image_hash'] or '').lower()
                    if h and h not in existing_hashes:
                        ts = row['timestamp'] or 0
                        cid = row['ipfs_cid'] or ''
                        is_rev = bool(row['is_revoked'])
                        all_loaded_images.append({
                            'image_hash': row['image_hash'],
                            'owner': row['owner'] or 'Unknown',
                            'timestamp': ts,
                            'registration_date': datetime.fromtimestamp(ts).isoformat() if ts else '',
                            'filename': row['filename'] or 'Unknown',
                            'ipfsCID': cid,
                            'ipfsUrl': f"https://gateway.pinata.cloud/ipfs/{cid}" if cid else '',
                            'isRevoked': is_rev,
                            'status': 'Revoked' if is_rev else 'Active'
                        })
                        existing_hashes.add(h)
                        if row['owner']:
                            owners.add(row['owner'].lower())
        except Exception:
            pass

        # Sort by timestamp descending for recent images (last 5)
        all_loaded_images.sort(key=lambda x: x.get('timestamp', 0), reverse=True)
        recent_images = all_loaded_images[:5]
        total_images = max(total_images, len(all_loaded_images))

        is_connected = False
        try:
            is_connected = blockchain.is_connected()
        except Exception:
            pass

        stats = {
            'success': True,
            'totalImages': total_images,
            'totalVerified': total_verified,
            'totalRevoked': total_revoked,
            'totalActive': total_active,
            'totalOwners': len(owners),
            'recentImages': recent_images,
            # Backward compatibility fields
            'connected': is_connected,
            'total_images_registered': total_images,
            'mode': blockchain.mode,
            'contract_address': blockchain.contract_address,
            'network_id': Config.NETWORK_ID,
            'timestamp': datetime.now().isoformat()
        }

        if blockchain.account:
            try:
                balance = blockchain.get_balance()
                stats['account_address'] = blockchain.account.address
                stats['account_balance'] = f"{balance} ETH"
            except Exception:
                pass

        return jsonify(stats), 200

    except Exception as e:
        print(f"[STATS ERROR] {e}")
        return jsonify({
            'success': False,
            'totalImages': 0,
            'totalVerified': 0,
            'totalRevoked': 0,
            'totalActive': 0,
            'totalOwners': 0,
            'recentImages': [],
            'error': str(e)
        }), 200


@history_bp.route('/api/dashboard', methods=['GET'])
@require_auth
def get_dashboard_stats():
    """Get personal dashboard statistics for authenticated user's wallet"""
    try:
        user_wallet = g.wallet_address.strip().lower()
        blockchain = get_blockchain()
        
        my_total = 0
        my_active = 0
        my_revoked = 0
        my_transferred = 0

        # Scan all images to calculate user-specific counts
        total = 0
        try:
            total = blockchain.get_total_images()
        except Exception:
            pass

        for idx in range(total):
            try:
                img_hash = blockchain.get_image_by_index(idx)
                det = blockchain.get_image_details(img_hash)
                if not det.get('exists'):
                    continue
                curr_owner = (det.get('owner') or '').lower()
                prev_owner = (det.get('previousOwner') or '').lower()
                is_rev = bool(det.get('isRevoked', False))

                if curr_owner == user_wallet:
                    my_total += 1
                    if is_rev:
                        my_revoked += 1
                    else:
                        my_active += 1
                elif prev_owner == user_wallet and curr_owner != user_wallet:
                    my_transferred += 1
            except Exception:
                continue

        return jsonify({
            'success': True,
            'wallet': g.wallet_address,
            'myTotal': my_total,
            'myActive': my_active,
            'myRevoked': my_revoked,
            'myTransferred': my_transferred
        }), 200

    except Exception as e:
        print(f"[DASHBOARD ERROR] {e}")
        return jsonify({
            'success': False,
            'wallet': getattr(g, 'wallet_address', ''),
            'myTotal': 0,
            'myActive': 0,
            'myRevoked': 0,
            'myTransferred': 0,
            'error': str(e)
        }), 200


@history_bp.route('/api/all-images', methods=['GET'])
def get_all_images():
    """Get all registered images with newest-first ordering and pagination"""
    try:
        page = request.args.get('page', 1, type=int)
        per_page = request.args.get('per_page', 20, type=int)

        if page < 1:
            page = 1
        if per_page < 1:
            per_page = 20

        blockchain = get_blockchain()
        total = blockchain.get_total_images()

        start_idx = (page - 1) * per_page
        end_idx = min(start_idx + per_page, total)

        images = []
        # Query newest records first (index total - 1 down towards 0)
        for idx in range(total - 1 - start_idx, max(-1, total - 1 - end_idx), -1):
            if idx < 0 or idx >= total:
                continue
            try:
                image_hash = blockchain.get_image_by_index(idx)
                details = blockchain.get_image_details(image_hash)

                if not details.get('exists'):
                    try:
                        from utils.local_ledger import LocalLedger
                        details = LocalLedger().get_image_details(image_hash)
                    except Exception:
                        pass

                if details.get('exists'):
                    cid = details.get('ipfsCID') or details.get('ipfs_cid') or ''
                    is_rev = bool(details.get('isRevoked', False))
                    ts = details.get('timestamp', 0)
                    images.append({
                        'image_hash': image_hash,
                        'owner': details.get('owner', 'Unknown'),
                        'timestamp': ts,
                        'registration_date': datetime.fromtimestamp(ts).isoformat() if ts else '',
                        'filename': details.get('file_name', 'Unknown'),
                        'ipfsCID': cid,
                        'ipfsUrl': details.get('ipfsUrl', ''),
                        'isRevoked': is_rev,
                        'status': 'Revoked' if is_rev else 'Active'
                    })
            except Exception as item_err:
                print(f"Error fetching image at index {idx}: {item_err}")
                continue

        # If on-chain mode, also merge any local ledger records so images are never lost
        if blockchain.mode != 'local':
            try:
                from utils.local_ledger import LocalLedger
                local_blocks = LocalLedger()._load()
                existing_hashes = {img['image_hash'].lower() for img in images}
                for b in reversed(local_blocks):
                    h = b['image_hash'].lower()
                    if h not in existing_hashes:
                        ts = b.get('timestamp', 0)
                        cid = b.get('ipfs_cid', '')
                        is_rev = bool(b.get('isRevoked', False))
                        images.append({
                            'image_hash': b['image_hash'],
                            'owner': b.get('owner', 'Unknown'),
                            'timestamp': ts,
                            'registration_date': datetime.fromtimestamp(ts).isoformat() if ts else '',
                            'filename': b.get('file_name', 'Unknown'),
                            'ipfsCID': cid,
                            'ipfsUrl': f"https://gateway.pinata.cloud/ipfs/{cid}" if cid else '',
                            'isRevoked': is_rev,
                            'status': 'Revoked' if is_rev else 'Active'
                        })
                        existing_hashes.add(h)
            except Exception as le:
                pass

        # Merge Enterprise DB assets (guarantees persistence across serverless container restarts)
        try:
            from utils.database import get_enterprise_db
            db = get_enterprise_db()
            with db._get_connection() as conn:
                cursor = conn.cursor()
                cursor.execute('SELECT image_hash, owner, filename, ipfs_cid, timestamp, is_revoked FROM asset_registry ORDER BY timestamp DESC')
                existing_hashes = {img['image_hash'].lower() for img in images}
                for row in cursor.fetchall():
                    h = (row['image_hash'] or '').lower()
                    if h and h not in existing_hashes:
                        ts = row['timestamp'] or 0
                        cid = row['ipfs_cid'] or ''
                        is_rev = bool(row['is_revoked'])
                        images.append({
                            'image_hash': row['image_hash'],
                            'owner': row['owner'] or 'Unknown',
                            'timestamp': ts,
                            'registration_date': datetime.fromtimestamp(ts).isoformat() if ts else '',
                            'filename': row['filename'] or 'Unknown',
                            'ipfsCID': cid,
                            'ipfsUrl': f"https://gateway.pinata.cloud/ipfs/{cid}" if cid else '',
                            'isRevoked': is_rev,
                            'status': 'Revoked' if is_rev else 'Active'
                        })
                        existing_hashes.add(h)
        except Exception as dbe:
            pass

        total_pages = (total + per_page - 1) // per_page if total > 0 else 1

        return jsonify({
            'success': True,
            'total': max(total, len(images)),
            'page': page,
            'per_page': per_page,
            'total_pages': total_pages,
            'images': images
        }), 200

    except Exception as e:
        return jsonify({'error': f'Failed to fetch images: {str(e)}'}), 500


@history_bp.route('/api/networks', methods=['GET'])
def get_supported_networks():
    """Return all supported multi-chain and Layer-2 rollup networks"""
    try:
        current_chain = Config.CHAIN_ID
        networks = []
        for chain_id, info in Config.SUPPORTED_NETWORKS.items():
            networks.append({
                'chainId': chain_id,
                'name': info.get('name'),
                'shortName': info.get('shortName'),
                'isL2': info.get('isL2', False),
                'currency': info.get('currency', 'ETH'),
                'explorer': info.get('explorer', ''),
                'contractAddress': info.get('contract', ''),
                'isCurrent': (chain_id == current_chain)
            })
        return jsonify({
            'success': True,
            'currentChainId': current_chain,
            'networks': networks
        }), 200
    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500
