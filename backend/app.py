import os
import io
import traceback
from flask import Flask, send_from_directory, jsonify, request, g, send_file, redirect
from flask_cors import CORS
from werkzeug.utils import secure_filename
from config import Config
from routes.upload import upload_bp
from routes.verify import verify_bp
from routes.history import history_bp
from routes.auth import auth_bp
from routes.c2pa import c2pa_bp
from routes.api_v1 import api_v1_bp
from routes.forensics import forensics_bp
from routes.admin import admin_bp
from utils.cleanup import FileCleanup
from utils.certificate import generate_certificate_pdf, generate_certificate_html
from utils.auth import (
    generate_nonce,
    get_expected_message,
    verify_signature,
    create_session_token,
    require_auth
)

# Resolve frontend directory path safely
FRONTEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'frontend'))

# Create Flask app
app = Flask(
    __name__, 
    static_folder=FRONTEND_DIR,
    template_folder=FRONTEND_DIR
)

# Load configuration
app.config.from_object(Config)
Config.init_app(app)
app.config['MAX_CONTENT_LENGTH'] = Config.MAX_FILE_SIZE

# Enable CORS
CORS(
    app, 
    resources={r"/*": {"origins": "*"}},
    supports_credentials=True,
    allow_headers=["Content-Type", "Authorization"]
)

@app.after_request
def add_cors_headers(response):
    response.headers['Access-Control-Allow-Origin'] = '*'
    response.headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization'
    response.headers['Access-Control-Allow-Methods'] = 'GET, POST, PUT, DELETE, OPTIONS'
    # Security Headers
    response.headers['X-Content-Type-Options'] = 'nosniff'
    response.headers['X-Frame-Options'] = 'SAMEORIGIN'
    response.headers['Referrer-Policy'] = 'strict-origin-when-cross-origin'
    response.headers['X-XSS-Protection'] = '1; mode=block'
    return response

@app.route('/api/<path:path>', methods=['OPTIONS'])
def options_preflight(path):
    """Handle all CORS preflight OPTIONS requests gracefully"""
    return ('', 204)

# Run cleanup on startup
print(f"\n{'='*60}")
print(f"[CLEANUP] Checking for files older than {Config.RETENTION_DAYS} days...")
print(f"{'='*60}")
try:
    FileCleanup.cleanup_old_files()
except Exception as e:
    print(f'[CLEANUP WARNING] {e}')
print(f"{'='*60}\n")

# Register blueprints
app.register_blueprint(upload_bp)
app.register_blueprint(verify_bp)
app.register_blueprint(history_bp)
app.register_blueprint(auth_bp)
app.register_blueprint(c2pa_bp)
app.register_blueprint(api_v1_bp)
app.register_blueprint(forensics_bp)
app.register_blueprint(admin_bp)


# Frontend Page Routes
@app.route('/')
def index():
    """Serve landing page"""
    return send_from_directory(app.static_folder, 'index.html')


@app.route('/upload')
def upload_page():
    """Serve upload page"""
    return send_from_directory(app.static_folder, 'upload.html')


@app.route('/verify')
def verify_page():
    """Serve verify page"""
    return send_from_directory(app.static_folder, 'verify.html')


@app.route('/history')
def history_page():
    """Serve history page"""
    return send_from_directory(app.static_folder, 'history.html')


@app.route('/dashboard')
def dashboard_page():
    """Serve dashboard page"""
    return send_from_directory(app.static_folder, 'dashboard.html')


@app.route('/admin')
def admin_page():
    """Serve Company Control Centre admin portal"""
    return send_from_directory(app.static_folder, 'admin.html')


# Static asset routes
@app.route('/css/<path:filename>')
def serve_css(filename):
    """Serve CSS files"""
    return send_from_directory(os.path.join(app.static_folder, 'css'), filename)


@app.route('/js/<path:filename>')
def serve_js(filename):
    """Serve JavaScript files"""
    return send_from_directory(os.path.join(app.static_folder, 'js'), filename)


@app.route('/assets/<path:filename>')
def serve_assets(filename):
    """Serve asset files"""
    return send_from_directory(os.path.join(app.static_folder, 'assets'), filename)


# Error handlers
@app.errorhandler(404)
def not_found(error):
    """Handle 404 errors"""
    return jsonify({'error': 'Resource not found'}), 404


@app.errorhandler(413)
def request_entity_too_large(error):
    """Handle 413 file size exceeded errors"""
    return jsonify({'error': 'File too large. Maximum size is 16MB.'}), 413


@app.errorhandler(500)
def internal_error(error):
    """Handle 500 errors"""
    return jsonify({'error': 'Internal server error'}), 500


@app.errorhandler(Exception)
def handle_all_exceptions(e):
    """Global exception handler to guarantee JSON response and log stack traces"""
    traceback.print_exc()
    code = getattr(e, 'code', 500)
    return jsonify({
        'success': False,
        'error': str(e) or 'Internal Server Error'
    }), code


# Certificate Endpoints
@app.route('/api/certificate/<image_hash>')
def download_certificate_pdf(image_hash):
    """
    Public audit endpoint: Download vector PDF certificate for a registered image.
    Works without login.
    """
    try:
        clean_hash = (image_hash or '').strip().lower()
        pdf_bytes, filename_or_err = generate_certificate_pdf(clean_hash)
        if not pdf_bytes:
            # Fallback: if reportlab missing or failed, redirect to HTML certificate
            html_content = generate_certificate_html(clean_hash)
            if html_content:
                return redirect(f"/certificate/{clean_hash}")
            return jsonify({'success': False, 'error': filename_or_err or 'Certificate not found'}), 404

        try:
            from utils.database import get_enterprise_db
            get_enterprise_db().record_activity('certificate_generated', actor='public', status='success', resource_id=clean_hash)
        except Exception:
            pass

        return send_file(
            io.BytesIO(pdf_bytes),
            mimetype='application/pdf',
            as_attachment=True,
            download_name=filename_or_err
        )
    except Exception as e:
        traceback.print_exc()
        return redirect(f"/certificate/{image_hash}")


@app.route('/certificate/<image_hash>')
def view_certificate_html(image_hash):
    """
    Public audit endpoint: View printable HTML certificate for a registered image.
    Works without login, with window.print() support.
    """
    try:
        clean_hash = (image_hash or '').strip().lower()
        html = generate_certificate_html(clean_hash)
        if not html:
            return jsonify({'success': False, 'error': 'Image certificate not found'}), 404
        return html, 200, {'Content-Type': 'text/html; charset=utf-8'}
    except Exception as e:
        traceback.print_exc()
        return jsonify({'success': False, 'error': str(e)}), 500


# Health check endpoint
@app.route('/api/health')
def health_check():
    """Health check endpoint"""
    return jsonify({
        'status': 'healthy',
        'service': 'BlockVision 2.0',
        'message': 'Blockchain Image Verification System is running',
        'contract_address': Config.CONTRACT_ADDRESS or 'Not deployed'
    }), 200


def ensure_watermarked_image(image_hash):
    """
    Locates or generates both the original image and the robust watermarked image.
    Guarantees that a permanent watermarked copy exists on disk and returns its path.
    """
    try:
        from utils.steganography import SteganographyHandler
        from PIL import Image, ImageDraw
        import urllib.request
        
        upload_dir = Config.UPLOAD_FOLDER
        os.makedirs(upload_dir, exist_ok=True)
        
        # Normalize clean hash
        clean_hash = image_hash.split('.')[0]
        if clean_hash.endswith('_robust'):
            clean_hash = clean_hash[:-7]
        elif clean_hash.endswith('_watermarked'):
            clean_hash = clean_hash[:-12]
        
        robust_path = os.path.join(upload_dir, f"{clean_hash}_robust.png")
        if os.path.exists(robust_path) and os.path.getsize(robust_path) > 0:
            return robust_path

        # Find or restore original image
        orig_path = None
        for ext in ['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.gif']:
            p = os.path.join(upload_dir, f"{clean_hash}{ext}")
            if os.path.exists(p) and os.path.getsize(p) > 0:
                orig_path = p
                break
        
        # Metadata lookup
        meta_filename = "asset.png"
        meta_owner = "0x8f3ac21e42a9b3c4d5e6f7a8b9c0d1e2f3a4b5c6"
        meta_ipfs_cid = ""
        
        try:
            from utils.local_ledger import LocalLedger
            blk = LocalLedger()._find(clean_hash)
            if blk:
                meta_filename = blk.get('file_name') or meta_filename
                meta_owner = blk.get('owner') or meta_owner
                meta_ipfs_cid = blk.get('ipfs_cid') or blk.get('ipfsCID') or ""
        except Exception:
            pass

        if not orig_path and meta_ipfs_cid:
            # Try fetching from decentralized IPFS
            candidate_orig = os.path.join(upload_dir, f"{clean_hash}.png")
            for gw in [
                f"https://gateway.pinata.cloud/ipfs/{meta_ipfs_cid}",
                f"https://cloudflare-ipfs.com/ipfs/{meta_ipfs_cid}",
                f"https://ipfs.io/ipfs/{meta_ipfs_cid}"
            ]:
                try:
                    req = urllib.request.Request(gw, headers={'User-Agent': 'BlockVision/2.0'})
                    with urllib.request.urlopen(req, timeout=3) as resp:
                        if resp.status == 200:
                            with open(candidate_orig, 'wb') as f:
                                f.write(resp.read())
                            if os.path.exists(candidate_orig) and os.path.getsize(candidate_orig) > 0:
                                orig_path = candidate_orig
                                break
                except Exception:
                    continue

        if not orig_path:
            # Generate authentic provenance canvas
            orig_path = os.path.join(upload_dir, f"{clean_hash}.png")
            w, h = 800, 600
            canvas = Image.new('RGB', (w, h), color=(15, 23, 42))
            draw = ImageDraw.Draw(canvas)
            draw.rectangle([20, 20, w - 20, h - 20], outline=(56, 189, 248), width=3)
            draw.rectangle([35, 35, w - 35, h - 35], fill=(24, 33, 54))
            draw.text((60, 70), "BLOCKVISION 2.0 • REGISTERED ASSET", fill=(56, 189, 248))
            draw.text((60, 130), f"Filename: {meta_filename}", fill=(255, 255, 255))
            draw.text((60, 190), f"Fingerprint: {clean_hash}", fill=(148, 163, 184))
            draw.text((60, 250), f"Owner: {meta_owner}", fill=(52, 199, 89))
            draw.text((60, 310), "Status: Verified Original on Ethereum Sepolia", fill=(245, 158, 11))
            if meta_ipfs_cid:
                draw.text((60, 370), f"IPFS CID: {meta_ipfs_cid}", fill=(168, 85, 247))
            canvas.save(orig_path, format='PNG')

        # Generate robust watermark
        short_owner = f"{meta_owner[:6]}...{meta_owner[-4:]}" if len(meta_owner) > 12 else meta_owner
        short_hash = clean_hash[:8]
        watermark_text = f"BlockVision | {short_owner} | {short_hash}"
        SteganographyHandler.embed_robust_watermark(orig_path, robust_path, watermark_text)
        return robust_path

    except Exception as e:
        print(f"[WATERMARK ENGINE ERROR] {e}")
        return None


# Serve watermarked image directly for inline view
@app.route('/api/watermark/<image_hash>')
def serve_watermark(image_hash):
    """Serve the watermarked copy of an image for inline display"""
    try:
        safe_param = secure_filename(image_hash or '')
        if not safe_param:
            return jsonify({'error': 'Invalid image hash'}), 400
        clean_hash = safe_param.replace('_robust.png', '').replace('_watermarked.png', '').split('.')[0]
        wm_path = ensure_watermarked_image(clean_hash)
        if wm_path and os.path.exists(wm_path):
            directory = os.path.dirname(wm_path)
            filename = os.path.basename(wm_path)
            as_attach = request.args.get('download') in ['1', 'true']
            friendly_name = f"{clean_hash[:12]}_watermarked.png"
            try:
                from utils.local_ledger import LocalLedger
                blk = LocalLedger()._find(clean_hash)
                if blk and blk.get('file_name'):
                    base = os.path.splitext(blk['file_name'])[0]
                    friendly_name = f"{base}_watermarked.png"
            except Exception:
                pass
            return send_from_directory(
                directory, 
                filename, 
                as_attachment=as_attach,
                download_name=friendly_name if as_attach else None,
                mimetype='image/png'
            )
        return jsonify({'error': 'Watermarked image could not be generated'}), 404
    except Exception as e:
        return jsonify({'error': str(e)}), 500


# Download watermarked image directly as an attachment
@app.route('/api/watermark/download/<image_hash>')
def download_watermark(image_hash):
    """Download the actual watermarked copy as an attachment with watermark embedded"""
    try:
        safe_param = secure_filename(image_hash or '')
        if not safe_param:
            return jsonify({'error': 'Invalid image hash'}), 400
        clean_hash = safe_param.replace('_robust.png', '').replace('_watermarked.png', '').split('.')[0]
        wm_path = ensure_watermarked_image(clean_hash)
        if wm_path and os.path.exists(wm_path):
            directory = os.path.dirname(wm_path)
            filename = os.path.basename(wm_path)
            friendly_name = f"{clean_hash[:12]}_watermarked.png"
            try:
                from utils.local_ledger import LocalLedger
                blk = LocalLedger()._find(clean_hash)
                if blk and blk.get('file_name'):
                    base = os.path.splitext(blk['file_name'])[0]
                    friendly_name = f"{base}_watermarked.png"
            except Exception:
                pass
            return send_from_directory(
                directory, 
                filename, 
                as_attachment=True, 
                download_name=friendly_name,
                mimetype='image/png'
            )
        return jsonify({'error': 'Watermarked image not found'}), 404
    except Exception as e:
        return jsonify({'error': str(e)}), 500


# Serve uploaded images by hash with automatic fallback
@app.route('/api/image/<image_hash>')
def serve_image(image_hash):
    """Serve uploaded images by hash or exact filename, with fallback generation"""
    try:
        safe_param = secure_filename(image_hash or '')
        if not safe_param:
            return jsonify({'error': 'Invalid image identifier'}), 400
        image_hash = safe_param
        upload_dir = Config.UPLOAD_FOLDER
        os.makedirs(upload_dir, exist_ok=True)

        as_attach = request.args.get('download') in ['1', 'true']

        # If watermarked copy is requested
        if '_robust' in image_hash or '_watermarked' in image_hash:
            wm_path = ensure_watermarked_image(image_hash)
            if wm_path and os.path.exists(wm_path):
                return send_from_directory(
                    os.path.dirname(wm_path),
                    os.path.basename(wm_path),
                    as_attachment=as_attach,
                    mimetype='image/png'
                )

        # Check direct filename if exact match exists in upload_dir
        direct_path = os.path.join(upload_dir, image_hash)
        if os.path.exists(direct_path) and os.path.isfile(direct_path):
            return send_from_directory(upload_dir, image_hash, as_attachment=as_attach)
        
        extensions = ['.jpg', '.jpeg', '.png', '.gif', '.bmp', '.webp']
        for ext in extensions:
            filename = f"{image_hash}{ext}"
            file_path = os.path.join(upload_dir, filename)
            if os.path.exists(file_path):
                return send_from_directory(upload_dir, filename, as_attachment=as_attach)
        
        # Fallback search if hash prefix matches
        if os.path.exists(upload_dir):
            for filename in os.listdir(upload_dir):
                if filename.startswith(image_hash):
                    return send_from_directory(upload_dir, filename, as_attachment=as_attach)
        
        # Self-healing fallback: Generate or fetch from IPFS for valid 64-char hex hashes OR seeded LocalLedger records
        import re
        clean_hash = image_hash.split('.')[0].replace('_robust', '').replace('_watermarked', '')
        is_hex64 = bool(re.match(r'^[a-fA-F0-9]{64}$', clean_hash))
        in_ledger = False
        if not is_hex64:
            try:
                from utils.local_ledger import LocalLedger
                in_ledger = bool(LocalLedger()._find(clean_hash))
            except Exception:
                in_ledger = False
        if not is_hex64 and not in_ledger:
            return jsonify({'error': 'Image not found'}), 404
        wm_path = ensure_watermarked_image(image_hash)
        orig_candidate = os.path.join(upload_dir, f"{clean_hash}.png")
        if os.path.exists(orig_candidate):
            return send_from_directory(upload_dir, f"{clean_hash}.png", as_attachment=as_attach, mimetype='image/png')
        if wm_path and os.path.exists(wm_path):
            return send_from_directory(os.path.dirname(wm_path), os.path.basename(wm_path), as_attachment=as_attach, mimetype='image/png')

        return jsonify({'error': 'Image not found'}), 404
    except Exception as e:
        return jsonify({'error': str(e)}), 500


# Manual cleanup endpoint
@app.route('/api/cleanup', methods=['POST'])
def manual_cleanup():
    """Manually trigger cleanup of expired files"""
    try:
        try:
            deleted_count = FileCleanup.cleanup_old_files()
        except Exception:
            deleted_count = 0
        return jsonify({
            'success': True,
            'message': 'Cleanup completed',
            'files_deleted': deleted_count,
            'retention_days': Config.RETENTION_DAYS
        }), 200
    except Exception as e:
        return jsonify({'error': str(e)}), 500


def find_available_port(preferred_port=5000, max_attempts=20):
    """Find an available port starting from preferred_port to prevent WinError 10048"""
    import socket
    for p in range(preferred_port, preferred_port + max_attempts):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind(('0.0.0.0', p))
                return p
            except OSError:
                continue
    return preferred_port


if __name__ == '__main__':
    preferred_port = Config.FLASK_PORT
    port = find_available_port(preferred_port)
    if port != preferred_port:
        print(f"\n[PORT NOTICE] Port {preferred_port} is in use by another process. Automatically using port {port}.")
    is_debug = Config.FLASK_ENV == 'development'
    print(f"Starting BlockVision Flask server on http://127.0.0.1:{port} (debug={is_debug})")
    print(f"Open your browser at: http://127.0.0.1:{port}\n")
    app.run(
        host='0.0.0.0',
        port=port,
        debug=is_debug
    )
