# Project Change History

## Project Overview
- **Project Name:** BlockVision-2.0 — Blockchain-Based Digital Image Verification & Provenance System
- **Purpose:** Tamper-proof digital image ownership registration, perceptual similarity & ELA forensic tampering detection, steganographic/visible watermarking, C2PA provenance manifests, and A4 PDF/QR verification certificates.
- **Version:** 2.0.0
- **Date of Update:** 2026-12-08

---

## 1. Bugs Fixed

| No. | Bug | File Modified | Fix Applied |
|---|---|---|---|
| 1 | `POST /api/v1/keys` generated API keys without persisting them to SQLite, and `POST /api/v1/verify` never checked `X-API-Key` against the database. | `backend/utils/database.py`, `backend/routes/api_v1.py` | Added `create_api_key()` and `is_valid_api_key()` to `EnterpriseDatabase`; wired persistence on key generation and validation in `validate_api_key()` + `api_v1_verify()`. |
| 2 | `POST /api/v1/verify`, `POST /api/forensics/audit`, and `POST /api/c2pa/extract` did not validate uploaded file extensions or ensure `Config.UPLOAD_FOLDER` existed before `file.save()`. | `backend/routes/api_v1.py`, `backend/routes/forensics.py`, `backend/routes/c2pa.py` | Added `ImageHandler.allowed_file()` validation, empty filename checks, and `os.makedirs(Config.UPLOAD_FOLDER, exist_ok=True)`. |
| 3 | `GET /api/c2pa/manifest/<image_hash>` accepted arbitrary strings without SHA-256 format validation. | `backend/routes/c2pa.py` | Added 64-character hex regex validation returning HTTP 400 on malformed hashes. |
| 4 | `datetime.fromtimestamp(ts)` in `api_v1.py` and `history.py` raised `TypeError` when `timestamp` was an ISO string. | `backend/routes/api_v1.py`, `backend/routes/history.py` | Added `_safe_iso_timestamp()` helper supporting `int`, `float`, numeric strings, and ISO-8601 strings. |
| 5 | `/api/image/<image_hash>`, `/api/watermark/<image_hash>`, and `/api/watermark/download/<image_hash>` did not sanitize path parameters with `secure_filename()` and generated fallback PNGs for non-hash strings. | `backend/app.py` | Applied `secure_filename()` on incoming hash parameters and restricted self-healing canvas generation in `serve_image()` to valid 64-char hex SHA-256 hashes. |
| 6 | E2E QA: `Utils.formatDate()` showed `Invalid Date` for ISO strings; `dashboard.js` overwrote `StateManager` personal stats with `0` on serverless cold starts; `/api/image/live_verify_1796050740_abc123` returned 404; `/verify` missed `StateManager` fallback across cold-start lambdas; `/admin` shared identical infra views. | `public/js/main.js`, `public/js/dashboard.js`, `public/js/verify.js`, `public/js/admin.js`, `frontend/*`, `backend/app.py` | Updated `Utils.formatDate()` to parse ISO strings, seconds, and ms; preserved `Math.max(local, server)` for personal stats in `dashboard.js`; allowed `LocalLedger`-seeded IDs in `serve_image()`; added `StateManager` fallback in `verify.js`; and differentiated Blockchain/IPFS/DB/Admin views in `admin.js`. |

---

## 2. Existing Features Improved

| No. | Feature | Previous Behaviour | Improvement Made |
|---|---|---|---|
| 1 | Developer API v1 Key Lifecycle | Ephemeral keys returned without DB storage or verification. | Keys are now persisted in `api_keys` SQLite table and verified on `X-API-Key` requests. |
| 2 | Timestamp Normalization | Crashed on string timestamps in `history.py` and `api_v1.py`. | Uniformly handles Unix epoch seconds, numeric strings, and ISO timestamps. |
| 3 | Image Serving Fallback | Any arbitrary string triggered fallback PNG generation on disk. | Only valid 64-character SHA-256 hashes trigger self-healing provenance rendering; invalid identifiers return 404. |

---

## 3. New Features Added

| No. | Feature | Files Added / Modified | Description |
|---|---|---|---|
| 1 | Project Change History Documentation | `CHANGES.md` | Structured changelog tracking bugs fixed, improvements, security updates, testing, and deployment details. |
| 2 | Company Control Centre (`/admin`) | `public/admin.html`, `public/css/admin.css`, `public/js/admin.js`, `frontend/*`, `backend/routes/admin.py`, `backend/utils/admin_auth.py` | Dedicated Super Admin & 6-role RBAC portal (`super_admin`, `platform_admin`, `security_admin`, `technical_admin`, `support_admin`, `auditor`) with TOTP MFA, Company Overview, User 360° (with live suspension/session revocation), Global Activity Feed, Image Provenance Registry, Verification/ELA Monitoring, Infrastructure Health, Security Centre, Immutable Audit Logs, Support Tickets, and Platform Governance Settings. |
| 3 | Real Activity & Verification Event Tracking | `backend/utils/database.py`, `backend/routes/auth.py`, `upload.py`, `verify.py`, `forensics.py`, `api_v1.py`, `app.py` | Added `admin_users`, `user_profiles`, `activity_events`, `verification_logs`, `audit_logs`, `support_tickets`, and `platform_settings` tables in `EnterpriseDatabase` recording real application events without fabricated data. |
| 4 | Free MetaMask Admin Login, Rate Limiting & Optional TOTP QR | `backend/utils/database.py`, `backend/utils/admin_auth.py`, `backend/routes/admin.py`, `public/admin.html`, `public/js/admin.js`, `frontend/*` | Added 100% free MetaMask `personal_sign` Admin Login (`/api/admin/auth/wallet-nonce`, `/wallet-login`, `/wallet-bind` with `ADMIN_SUPER_WALLET` / allowlist enforcement), brute-force login rate limiting (`429`), scannable TOTP QR code (`qr_data_uri`), and `/api/admin/auth/mfa/disable` so no paid authenticator app is ever required. |
| 5 | Direct `/admin` Access (Login Bypassed for Now) | `backend/utils/admin_auth.py`, `public/admin.html`, `public/js/admin.js`, `frontend/*` | Bypassed the `/admin` login gate (`ADMIN_REQUIRE_LOGIN=false` default) per user request so `/admin` opens directly into the Control Centre. Set `ADMIN_REQUIRE_LOGIN=true` in env to re-enable login anytime. |

---

## 4. UI/UX Changes
- Preserved the existing glossy Apple iOS-inspired glassmorphism interface across `public/` and `frontend/` (`index.html`, `upload.html`, `verify.html`, `history.html`, `dashboard.html`).
- Confirmed 100% file and content parity between `public/` (Vercel CDN) and `frontend/` (local Flask).

## 5. Backend Changes
- Hardened input validation across `api_v1.py`, `forensics.py`, `c2pa.py`, `history.py`, and `app.py`.
- Added `_safe_iso_timestamp()` helpers in `api_v1.py` and `history.py`.

## 6. Database Changes
- Extended `EnterpriseDatabase` (`backend/utils/database.py`) with `create_api_key()` and `is_valid_api_key()` interacting with the existing `api_keys` table without altering or deleting existing records.

## 7. Security Improvements
- Enforced `ImageHandler.allowed_file()` extension whitelist on `api_v1.py`, `forensics.py`, and `c2pa.py` upload endpoints.
- Added `secure_filename()` sanitization on `/api/image/`, `/api/watermark/`, and `/api/watermark/download/`.
- Enforced 64-character hex validation on SHA-256 hash lookups in `c2pa.py` and `api_v1.py`.
- Verified `.env` and key files remain excluded from Git tracking via `.gitignore`.

## 8. Performance Improvements
- Prevented unnecessary disk writes/image generation in `serve_image()` for invalid non-hash requests.

## 9. Testing Performed

| Test | Result | Notes |
|---|---|---|
| `npx hardhat test` (`blockchain/`) | **Passed (17/17)** | All Solidity `ImageVerification.sol` unit tests passed in 5s. |
| `python backend/test_flow.py` | **Passed** | Core registration, view verification, non-existent hash check, and count increment passed via `LocalLedger` fallback. |
| Flask API & Security Test Suite | **Passed (9/9)** | Verified `/api/health`, `/api/v1/health`, `/api/v1/keys` persistence, `X-API-Key` 401/200 enforcement, 400 on malformed hashes/extensions, and path-traversal protection. |
| Python & JS Syntax Checks | **Passed** | `python -m compileall -q backend` and `node --check` on all `public/js/*.js` exited 0. |

## 10. Deployment Details
- **GitHub Repository:** `https://github.com/Bhanutejareddyk/BlockVision_Major_project`
- **Branch:** `main`
- **Vercel Deployment URL:** `https://blockvision-nu.vercel.app`
- **Deployment Date:** 2026-12-08

## 11. Remaining Issues & Limitations
- **GitHub Push Credentials:** Local Git credentials are currently authenticated as `sharuu123-gif`, which lacks push permission (`403`) to `Bhanutejareddyk/BlockVision_Major_project.git`.
- **PostgreSQL `pgvector` & Layer-2 Mainnet Contracts:** `EnterpriseDatabase` uses SQLite in production (`DATABASE_URL` PostgreSQL driver is not bundled), and live smart contract deployment is on Ethereum Sepolia (`11155111`) while Base/Polygon L2 entries in `Config.SUPPORTED_NETWORKS` remain configuration-ready.
- **Chrome Extension (`extension/`):** Implemented as an unpacked Manifest V3 extension; not published to the Chrome Web Store.
