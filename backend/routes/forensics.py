import os
import uuid
from flask import Blueprint, request, jsonify, send_file
from werkzeug.utils import secure_filename
from utils.forensics import ForensicEngine
from utils.image_handler import ImageHandler
from config import Config

forensics_bp = Blueprint('forensics', __name__)

@forensics_bp.route('/api/forensics/audit', methods=['POST'])
def forensic_audit_endpoint():
    """Perform AI forensic & Error Level Analysis (ELA) on an uploaded image"""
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
        safe_name = secure_filename(file.filename) or "audit.png"
        temp_path = os.path.join(Config.UPLOAD_FOLDER, f"forensic_{unique_id}_{safe_name}")
        output_ela = os.path.join(Config.UPLOAD_FOLDER, f"ela_{unique_id}.png")
        file.save(temp_path)

        is_valid, err = ImageHandler.validate_image(temp_path)
        if not is_valid:
            return jsonify({'success': False, 'error': err or 'Invalid image file'}), 400

        report = ForensicEngine.full_forensic_audit(temp_path, output_ela_path=output_ela)
        try:
            from utils.database import get_enterprise_db
            db = get_enterprise_db()
            ela_risk = float((report.get('ela_analysis') or {}).get('tamper_risk_pct', 0.0))
            verdict = report.get('overall_verdict') or 'FORENSIC_AUDIT'
            db.record_verification_log('forensic_ela', '', verdict, ela_risk_pct=ela_risk, actor='public')
            db.record_activity('forensic_audit', actor='public', status='success', details={'verdict': verdict, 'ela_risk_pct': ela_risk})
        except Exception:
            pass
        return jsonify(report), 200

    except Exception as e:
        return jsonify({'success': False, 'error': f'Forensic audit failed: {str(e)}'}), 500
    finally:
        if temp_path:
            ImageHandler.cleanup_file(temp_path)


@forensics_bp.route('/api/forensics/ela-view/<filename>', methods=['GET'])
def view_ela_image(filename):
    """Serve generated ELA differential heatmap"""
    try:
        safe_name = secure_filename(filename or '')
        if not safe_name or not safe_name.startswith('ela_') or not safe_name.endswith('.png'):
            return jsonify({'error': 'Invalid forensic image identifier'}), 400
        filepath = os.path.join(Config.UPLOAD_FOLDER, safe_name)
        if not os.path.isfile(filepath):
            return jsonify({'error': 'Forensic image not found or expired'}), 404
        return send_file(filepath, mimetype='image/png')
    except Exception as e:
        return jsonify({'error': str(e)}), 500
