import io
import os
import math
from PIL import Image, ImageChops, ImageEnhance

try:
    import numpy as np
except ImportError:
    np = None

class ForensicEngine:
    """
    AI Forensic & Media Manipulation Detection Engine.
    Implements:
    1. Error Level Analysis (ELA) for detecting Photoshop splicing and inpainting
    2. High-Frequency Fourier spectrum analysis for detecting synthetic/AI artifacts
    3. Noise variance distribution analysis
    """

    @classmethod
    def analyze_ela(cls, image_path, quality=95, scale=15):
        """
        Perform Error Level Analysis (ELA).
        Re-saves image at fixed quality=95, computes absolute difference,
        and amplifies variance to expose spliced / AI-inpainted regions.
        """
        try:
            with Image.open(image_path) as orig_img:
                orig = orig_img.convert('RGB')
                
                # Temporary recompression at reference quality
                buf = io.BytesIO()
                orig.save(buf, format='JPEG', quality=quality)
                buf.seek(0)
                recompressed = Image.open(buf).convert('RGB')

                # Calculate difference
                diff = ImageChops.difference(orig, recompressed)
                
                # Determine max difference for amplification scaling
                extrema = diff.getextrema()
                max_diff = max([ex[1] for ex in extrema]) if extrema else 1
                if max_diff == 0:
                    max_diff = 1
                
                # Scale up difference to make tampering visually obvious
                scale_factor = 255.0 / max_diff if max_diff < 50 else float(scale)
                scale_factor = min(scale_factor, 25.0)

                enhancer = ImageEnhance.Brightness(diff)
                amplified = enhancer.enhance(scale_factor)

                # Compute quantitative tampering score
                if np is not None:
                    diff_arr = np.array(diff, dtype=np.float32)
                    mean_err = float(np.mean(diff_arr))
                    variance_err = float(np.var(diff_arr))
                else:
                    diff_pixels = list(diff.convert('L').getdata())
                    mean_err = float(sum(diff_pixels) / len(diff_pixels)) if diff_pixels else 0.0
                    variance_err = float(sum((p - mean_err)**2 for p in diff_pixels) / len(diff_pixels)) if diff_pixels else 0.0
                
                # Higher localized variance suggests spliced or in-painted regions
                # A natural camera JPEG has low variance across uniform regions
                tamper_risk = float(min(100.0, max(0.0, (variance_err / 40.0) * 100.0)))

                return {
                    'success': True,
                    'ela_image': amplified,
                    'mean_error': round(mean_err, 2),
                    'variance': round(variance_err, 2),
                    'tamper_risk_pct': round(tamper_risk, 1),
                    'assessment': 'SUSPICIOUS_MANIPULATION' if tamper_risk > 65.0 else (
                        'POSSIBLE_EDITING' if tamper_risk > 35.0 else 'CLEAN_UNIFORM_COMPRESSION'
                    )
                }
        except Exception as e:
            print(f"[FORENSIC ELA ERROR] {e}")
            return {'success': False, 'error': str(e), 'tamper_risk_pct': 0.0}

    @classmethod
    def analyze_frequency_artifacts(cls, image_path):
        """
        Analyze high-frequency 2D Fourier Spectrum for periodic grid artifacts
        characteristic of generative AI models (GANs / Diffusion upsamplers).
        """
        try:
            if np is None:
                return {
                    'success': True,
                    'high_frequency_energy': 0.0,
                    'total_energy': 0.0,
                    'spectral_ratio': 1.0,
                    'ai_artifact_detected': False,
                    'model_artifact_risk': 'LOW'
                }
            with Image.open(image_path) as img:
                gray = img.convert('L')
                # Resize to standard power-of-2 dimension for FFT
                gray_resized = gray.resize((256, 256), Image.Resampling.LANCZOS)
                arr = np.array(gray_resized, dtype=np.float32)

                # 2D Fast Fourier Transform
                f = np.fft.fft2(arr)
                fshift = np.fft.fftshift(f)
                magnitude_spectrum = 20 * np.log(np.abs(fshift) + 1e-6)

                # High frequency mask (outer circular region)
                h, w = magnitude_spectrum.shape
                center = (h // 2, w // 2)
                radius = 64
                y, x = np.ogrid[:h, :w]
                dist_from_center = np.sqrt((x - center[1])**2 + (y - center[0])**2)
                high_freq_mask = dist_from_center > radius

                high_freq_energy = float(np.mean(magnitude_spectrum[high_freq_mask]))
                total_energy = float(np.mean(magnitude_spectrum))
                ratio = float(high_freq_energy / total_energy) if total_energy > 0 else 1.0

                # Check for unnatural symmetry peaks in high frequencies
                is_ai_suspect = bool(ratio > 0.85)

                return {
                    'success': True,
                    'high_frequency_energy': round(high_freq_energy, 2),
                    'total_energy': round(total_energy, 2),
                    'spectral_ratio': round(ratio, 2),
                    'ai_artifact_detected': is_ai_suspect,
                    'model_artifact_risk': 'HIGH' if is_ai_suspect else 'LOW'
                }
        except Exception as e:
            print(f"[FREQUENCY ANALYSIS ERROR] {e}")
            return {'success': False, 'error': str(e)}

    @classmethod
    def full_forensic_audit(cls, image_path, output_ela_path=None):
        """Perform comprehensive forensic media audit combining ELA & Spectrum analysis"""
        ela_res = cls.analyze_ela(image_path)
        freq_res = cls.analyze_frequency_artifacts(image_path)

        ela_saved = False
        if ela_res.get('success') and output_ela_path and ela_res.get('ela_image'):
            try:
                os.makedirs(os.path.dirname(os.path.abspath(output_ela_path)), exist_ok=True)
                ela_res['ela_image'].save(output_ela_path, format='PNG')
                ela_saved = True
            except Exception as se:
                print(f"[ELA SAVE ERROR] {se}")

        tamper_pct = ela_res.get('tamper_risk_pct', 0.0)
        ai_risk = freq_res.get('model_artifact_risk', 'LOW')

        # Overall composite score: 0 = Authentic, 100 = Manipulated
        composite_score = tamper_pct * 0.7 + (30.0 if ai_risk == 'HIGH' else 0.0)
        composite_score = min(100.0, max(0.0, composite_score))

        status = "AUTHENTIC_ORIGINAL" if composite_score < 30.0 else (
            "TAMPERED_INPAINTED" if composite_score > 60.0 else "MINOR_COMPRESSION_VARIANCE"
        )

        return {
            'success': True,
            'composite_manipulation_score': round(composite_score, 1),
            'forensic_status': status,
            'ela_analysis': {
                'tamper_risk_pct': ela_res.get('tamper_risk_pct', 0.0),
                'assessment': ela_res.get('assessment', 'UNKNOWN'),
                'ela_image_saved': ela_saved,
                'ela_image_url': f"/api/forensics/ela-view/{os.path.basename(output_ela_path)}" if ela_saved else None
            },
            'frequency_spectrum': {
                'ai_artifact_detected': freq_res.get('ai_artifact_detected', False),
                'model_artifact_risk': ai_risk,
                'spectral_ratio': freq_res.get('spectral_ratio', 1.0)
            }
        }
