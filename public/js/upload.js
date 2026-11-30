// Upload Page JavaScript
// Handles image upload and blockchain registration

// Safe guard: Ensure API_BASE and fallback Utils/API exist without throwing
const API_BASE = (typeof getApiBase === 'function' ? getApiBase() : '');
if (typeof window.Utils === 'undefined') {
    window.Utils = {
        showToast: (title, msg, type = 'info') => {
            console.log(`[Toast ${type}] ${title}: ${msg}`);
            const t = document.getElementById('toast');
            if (t) {
                const tt = t.querySelector('.toast-title');
                const tm = t.querySelector('.toast-message');
                if (tt) tt.textContent = title;
                if (tm) tm.textContent = msg;
                t.classList.add('show');
                setTimeout(() => t.classList.remove('show'), 5000);
            } else {
                alert(`${title}: ${msg}`);
            }
        },
        validateImageFile: (file) => {
            if (!file) return { valid: false, error: 'No file provided' };
            const validTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/gif', 'image/bmp', 'image/webp'];
            if (!validTypes.includes(file.type)) return { valid: false, error: 'Invalid file type. Allowed: PNG, JPG, JPEG, GIF, BMP, WEBP' };
            if (file.size > 16 * 1024 * 1024) return { valid: false, error: 'File size exceeds 16MB' };
            return { valid: true };
        },
        formatFileSize: (bytes) => {
            if (!bytes) return '0 B';
            const k = 1024, sizes = ['B', 'KB', 'MB', 'GB'];
            const i = Math.floor(Math.log(bytes) / Math.log(k));
            return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
        }
    };
}

document.addEventListener('DOMContentLoaded', () => {
    // DOM Elements
    const uploadZone = document.getElementById('uploadZone');
    const fileInput = document.getElementById('fileInput');
    const uploadContent = document.getElementById('uploadContent');
    const imagePreview = document.getElementById('imagePreview');
    const previewImg = document.getElementById('previewImg');
    const removeImageBtn = document.getElementById('removeImage');
    const encryptOption = document.getElementById('encryptOption');
    const uploadBtn = document.getElementById('uploadBtn');
    const registerBtn = document.getElementById('registerBtn');
    const progressBar = document.getElementById('progressBar');
    const progressFill = document.getElementById('progressFill');
    const resultCard = document.getElementById('resultCard');
    const resultIcon = document.getElementById('resultIcon');
    const resultTitle = document.getElementById('resultTitle');
    const resultMessage = document.getElementById('resultMessage');
    const resultDetails = document.getElementById('resultDetails');
    const downloadCertificate = document.getElementById('downloadCertificate');
    const downloadWatermarkedCopyBtn = document.getElementById('downloadWatermarkedCopyBtn');
    const printCertificate = document.getElementById('printCertificate');
    const uploadAnother = document.getElementById('uploadAnother');
    const batchModeOption = document.getElementById('batchModeOption');
    const batchFileInput = document.getElementById('batchFileInput');

    let isBatchMode = false;
    let selectedBatchFiles = [];
    let selectedFile = null;
    let uploadedData = null;

    if (batchModeOption) {
        batchModeOption.checked = false; // Default batch mode = OFF
        batchModeOption.addEventListener('change', () => {
            isBatchMode = batchModeOption.checked;
            resetUpload();
            const uploadTitle = uploadZone.querySelector('.upload-title');
            const uploadText = uploadZone.querySelector('.upload-text');
            if (isBatchMode) {
                if (uploadTitle) uploadTitle.textContent = 'Drop up to 10 photos here';
                if (uploadText) uploadText.textContent = 'or click to select multiple files';
                if (uploadBtn.querySelector('span')) uploadBtn.querySelector('span').textContent = 'Upload & Register Batch';
            } else {
                if (uploadTitle) uploadTitle.textContent = 'Drop your photo here';
                if (uploadText) uploadText.textContent = 'or click to choose a file';
                if (uploadBtn.querySelector('span')) uploadBtn.querySelector('span').textContent = 'Continue';
            }
        });
    }

    if (batchFileInput) {
        batchFileInput.addEventListener('change', (e) => {
            const files = Array.from(e.target.files || []);
            batchFileInput.value = ''; // Allow selecting same files again
            if (!files || files.length === 0) {
                alert("Please select at least one image file");
                return;
            }
            handleBatchFilesSelect(files);
        });
    }

    // Click to upload
    uploadZone.addEventListener('click', (e) => {
        if (e.target !== removeImageBtn && !removeImageBtn.contains(e.target)) {
            if (isBatchMode && batchFileInput) {
                batchFileInput.click();
            } else if (fileInput) {
                fileInput.click();
            }
        }
    });

    uploadZone.addEventListener('keydown', (e) => {
        if ((e.key === 'Enter' || e.key === ' ') && e.target === uploadZone) {
            e.preventDefault();
            if (isBatchMode && batchFileInput) {
                batchFileInput.click();
            } else if (fileInput) {
                fileInput.click();
            }
        }
    });

    // File input change
    fileInput.addEventListener('change', (e) => {
        const file = (e.target.files && e.target.files.length > 0) ? e.target.files[0] : null;
        fileInput.value = ''; // Clear value so selecting the exact same file fires change event
        if (!file) {
            alert("Please select an image first");
            return;
        }
        handleFileSelect(file);
    });

    // Drag and drop
    uploadZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        uploadZone.classList.add('dragover');
    });

    uploadZone.addEventListener('dragleave', () => {
        uploadZone.classList.remove('dragover');
    });

    uploadZone.addEventListener('drop', (e) => {
        e.preventDefault();
        uploadZone.classList.remove('dragover');
        
        const files = Array.from(e.dataTransfer.files || []);
        if (!files || files.length === 0) {
            alert("Please select an image first");
            return;
        }

        if (isBatchMode) {
            handleBatchFilesSelect(files);
        } else {
            handleFileSelect(files[0]);
        }
    });

    // Remove image
    removeImageBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        resetUpload();
    });

    // Upload button
    uploadBtn.addEventListener('click', async (e) => {
        if (e && typeof e.preventDefault === 'function') e.preventDefault();
        console.log("Upload button clicked");

        // Validate selection
        if (isBatchMode) {
            if (!selectedBatchFiles || selectedBatchFiles.length === 0) {
                alert("Please select images for batch upload first");
                return;
            }
            console.log("Batch files selected count:", selectedBatchFiles.length);
        } else {
            if (!selectedFile) {
                alert("Please select an image first");
                return;
            }
            console.log("File selected:", selectedFile.name);
        }

        const token = (typeof Auth !== 'undefined' && Auth.getToken) ? Auth.getToken() : null;
        console.log("Token:", token ? "present" : "MISSING");

        if (typeof Auth !== 'undefined' && !Auth.isLoggedIn()) {
            Utils.showToast('Sign In Required', 'Please choose a sign-in method or continue as guest to upload.', 'info');
            Auth.openLoginModal();
            return;
        }

        // Make button ALWAYS responsive: immediately disable and change text
        const originalBtnText = uploadBtn.querySelector('span') ? uploadBtn.querySelector('span').textContent : 'Continue';
        uploadBtn.disabled = true;
        if (uploadBtn.querySelector('span')) {
            uploadBtn.querySelector('span').textContent = 'Uploading...';
        }

        try {
            if (isBatchMode) {
                await handleBatchUploadAndRegister();
            } else {
                // Upload image
                await uploadImage();

                // If this image is ALREADY registered, show the existing record card immediately without duplicate error!
                if (uploadedData && uploadedData.already_registered) {
                    progressBar.style.display = 'none';
                    displayAlreadyRegistered(uploadedData.existing_record || uploadedData);
                    return;
                }

                // Genuinely new image: proceed to register on blockchain
                if (uploadedData && uploadedData.success && uploadedData.image_hash) {
                    if (uploadBtn.querySelector('span')) {
                        uploadBtn.querySelector('span').textContent = 'Registering on Blockchain...';
                    }
                    await registerOnBlockchain();
                }
            }
        } catch (err) {
            console.error('Upload click handler caught error:', err);
            if (err.data && (err.data.already_registered || err.message === 'Image already registered')) {
                displayAlreadyRegistered(err.data.existing_record || err.data || uploadedData);
            } else {
                Utils.showToast('Upload Error', err.message || 'An error occurred during upload', 'error');
            }
        } finally {
            // Button must NEVER stay frozen!
            uploadBtn.disabled = false;
            if (uploadBtn.querySelector('span')) {
                uploadBtn.querySelector('span').textContent = originalBtnText;
            }
        }
    });

    // Register button
    registerBtn.addEventListener('click', async (e) => {
        if (e && typeof e.preventDefault === 'function') e.preventDefault();
        console.log("Register button clicked");
        if (!uploadedData) return;

        // Prevent duplicate action if already completed
        if (uploadedData.transaction_hash && uploadedData.success && !uploadedData.already_registered) {
            displayResult(uploadedData);
            return;
        }

        if (uploadedData.already_registered) {
            displayAlreadyRegistered(uploadedData.existing_record || uploadedData);
            return;
        }

        if (uploadedData.isRegistering) {
            console.log("Registration in progress, ignoring extra click");
            return;
        }
        
        if (typeof Auth !== 'undefined' && !Auth.isLoggedIn()) {
            Utils.showToast('Sign In Required', 'Please sign in or continue as guest to register on blockchain.', 'info');
            Auth.openLoginModal();
            return;
        }

        const originalText = registerBtn.querySelector('span') ? registerBtn.querySelector('span').textContent : 'Save to Blockchain';
        registerBtn.disabled = true;
        if (registerBtn.querySelector('span')) {
            registerBtn.querySelector('span').textContent = 'Registering on Chain...';
        }

        try {
            await registerOnBlockchain();
        } catch (err) {
            console.error('Registration handler error:', err);
            if (err.status === 409 || (err.data && (err.data.already_registered || err.message === 'Image already registered')) || (err.message && err.message.includes('already registered'))) {
                displayAlreadyRegistered((err.data && (err.data.existing_record || err.data)) || uploadedData);
            } else {
                Utils.showToast('Registration Error', err.message || 'Failed to register on blockchain', 'error');
            }
        } finally {
            registerBtn.disabled = false;
            if (registerBtn.querySelector('span')) {
                registerBtn.querySelector('span').textContent = originalText;
            }
        }
    });

    // Download certificate
    if (downloadCertificate) {
        downloadCertificate.addEventListener('click', () => {
            console.log("Download Certificate clicked");
            if (uploadedData) {
                generateCertificate();
            }
        });
    }

    // Print certificate
    if (printCertificate) {
        printCertificate.addEventListener('click', () => {
            console.log("Print Certificate clicked");
            if (uploadedData) {
                if (typeof printCertificateA4 === 'function') {
                    printCertificateA4(uploadedData);
                } else if (typeof CertificateGenerator !== 'undefined' && typeof CertificateGenerator.print === 'function') {
                    CertificateGenerator.print(uploadedData);
                } else if (uploadedData.image_hash) {
                    window.open(`${API_BASE}/certificate/${uploadedData.image_hash}`, '_blank');
                }
            }
        });
    }

    // Upload another
    if (uploadAnother) {
        uploadAnother.addEventListener('click', () => {
            resultCard.style.display = 'none';
            resetUpload();
        });
    }

    // Handle single file selection
    function handleFileSelect(file) {
        if (!file) {
            alert("Please select an image first");
            return;
        }

        const validation = Utils.validateImageFile(file);
        if (!validation.valid) {
            Utils.showToast('Invalid File', validation.error, 'error');
            alert(validation.error);
            return;
        }

        selectedFile = file;
        console.log("File selected:", selectedFile.name, "Size:", selectedFile.size);

        // Show preview
        const reader = new FileReader();
        reader.onload = (e) => {
            previewImg.src = e.target.result;
            previewImg.style.display = 'block';
            const prevSum = document.getElementById('batchPreviewSummary');
            if (prevSum) prevSum.style.display = 'none';

            uploadContent.style.display = 'none';
            imagePreview.style.display = 'flex';
            uploadBtn.disabled = false;
            if (uploadBtn.querySelector('span')) {
                uploadBtn.querySelector('span').textContent = 'Continue';
            }
        };
        reader.readAsDataURL(file);
    }

    // Handle batch multiple files selection
    function handleBatchFilesSelect(files) {
        if (!files || files.length === 0) {
            alert("Please select images for batch upload first");
            return;
        }

        if (files.length > 10) {
            Utils.showToast('Limit Exceeded', 'Maximum 10 images allowed in batch mode. Taking first 10.', 'warning');
            files = files.slice(0, 10);
        }
        selectedBatchFiles = files;
        uploadContent.style.display = 'none';
        imagePreview.style.display = 'flex';
        previewImg.style.display = 'none';

        let previewSummary = document.getElementById('batchPreviewSummary');
        if (!previewSummary) {
            previewSummary = document.createElement('div');
            previewSummary.id = 'batchPreviewSummary';
            previewSummary.style.textAlign = 'center';
            previewSummary.style.padding = '14px';
            imagePreview.appendChild(previewSummary);
        }
        previewSummary.style.display = 'block';
        previewSummary.innerHTML = `
            <div style="font-size: 16px; font-weight: 700; color: var(--text-primary); margin-bottom: 6px;">
                ${files.length} photos selected for batch upload
            </div>
            <div style="font-size: 12px; color: var(--text-muted); max-height: 90px; overflow-y: auto; line-height: 1.4;">
                ${files.map(f => `<span>&bull; ${f.name}</span>`).join('<br>')}
            </div>
        `;

        uploadBtn.disabled = false;
        if (uploadBtn.querySelector('span')) {
            uploadBtn.querySelector('span').textContent = `Upload & Register Batch (${files.length} images)`;
        }
    }

    // Reset upload
    function resetUpload() {
        selectedFile = null;
        selectedBatchFiles = [];
        uploadedData = null;
        fileInput.value = '';
        if (batchFileInput) batchFileInput.value = '';
        previewImg.src = '';
        previewImg.style.display = 'block';
        const prevSum = document.getElementById('batchPreviewSummary');
        if (prevSum) prevSum.style.display = 'none';

        uploadContent.style.display = 'flex';
        imagePreview.style.display = 'none';
        uploadBtn.disabled = false;
        uploadBtn.style.display = 'inline-flex';
        if (uploadBtn.querySelector('span')) {
            uploadBtn.querySelector('span').textContent = isBatchMode ? 'Upload & Register Batch' : 'Continue';
        }
        registerBtn.style.display = 'none';
        progressBar.style.display = 'none';
        if (downloadCertificate) downloadCertificate.style.display = 'none';
        if (printCertificate) printCertificate.style.display = 'none';
        if (downloadWatermarkedCopyBtn) downloadWatermarkedCopyBtn.style.display = 'none';
        if (downloadWatermarkedCopyBtn) downloadWatermarkedCopyBtn.style.display = 'none';
        const histBtn = document.getElementById('batchViewHistoryBtn');
        if (histBtn) histBtn.remove();
    }

    // Upload single image
    async function uploadImage() {
        console.log("Starting uploadImage for:", selectedFile.name);
        try {
            progressBar.style.display = 'block';
            progressFill.style.width = '30%';

            const encrypt = encryptOption ? encryptOption.checked : false;
            let data;

            try {
                data = await API.uploadImage(selectedFile, encrypt);
            } catch (err) {
                // Prompt sign in on token expiration (401)
                if (err.status === 401 && typeof Auth !== 'undefined') {
                    console.log("401 detected, opening login modal...");
                    Auth.openLoginModal();
                    throw new Error('Authentication expired. Please sign in again.');
                } else {
                    throw err;
                }
            }

            console.log("Upload response received:", data);
            progressFill.style.width = '70%';

            if (data && data.success) {
                uploadedData = data;
                
                if (data.near_duplicate || data.warning) {
                    const topMatch = data.near_duplicate || {};
                    const sim = topMatch.similarity || '95%';
                    const owner = topMatch.existingOwner || 'Unknown';
                    const shortOwner = (owner && owner.startsWith('0x')) ? `${owner.slice(0, 6)}...${owner.slice(-4)}` : owner;
                    Utils.showToast(
                        'Near-Duplicate Warning', 
                        `Warning: Very similar image already registered (${sim} similar) - Owner: ${shortOwner}`, 
                        'warning'
                    );
                } else {
                    Utils.showToast('Uploaded!', 'Fingerprint created. Registering on blockchain...', 'info');
                }
            } else {
                throw new Error(data?.error || 'Failed to generate image fingerprint');
            }
        } catch (error) {
            console.error('uploadImage error:', error);
            Utils.showToast('Upload Failed', error.message, 'error');
            progressBar.style.display = 'none';
            throw error;
        }
    }

    // Register single image on blockchain
    async function registerOnBlockchain() {
        if (!uploadedData || !uploadedData.image_hash) {
            console.warn("No uploadedData to register");
            return;
        }

        // Prevent redundant requests if already registered or confirmed
        if (uploadedData.transaction_hash && uploadedData.success && !uploadedData.already_registered) {
            displayResult(uploadedData);
            return;
        }
        if (uploadedData.already_registered) {
            progressBar.style.display = 'none';
            displayAlreadyRegistered(uploadedData.existing_record || uploadedData);
            return;
        }
        if (uploadedData.isRegistering) {
            console.log("Registration already in progress");
            return;
        }

        uploadedData.isRegistering = true;
        registerBtn.disabled = true;
        uploadBtn.disabled = true;

        console.log("Starting registerOnBlockchain for hash:", uploadedData.image_hash);
        try {
            progressBar.style.display = 'block';
            progressFill.style.width = '80%';

            let result;
            try {
                result = await API.registerOnBlockchain(
                    uploadedData.image_hash,
                    uploadedData.filename
                );
            } catch (err) {
                if (err.status === 401 && typeof Auth !== 'undefined') {
                    console.log("401 during registration, opening login modal...");
                    Auth.openLoginModal();
                    throw new Error('Authentication expired. Please sign in again.');
                }
                
                // Handle 409 Image already registered gracefully without showing scary failure!
                if (err.status === 409 || (err.data && err.data.already_registered) || (err.message && err.message.includes('already registered'))) {
                    console.log("Detected 409 already registered response:", err.data);
                    progressBar.style.display = 'none';
                    const recordData = (err.data && (err.data.existing_record || err.data)) || uploadedData;
                    displayAlreadyRegistered(recordData);
                    return;
                }
                throw err;
            }

            console.log("Blockchain register response:", result);
            progressFill.style.width = '100%';

            if (result && result.success) {
                if (result.warning) {
                    Utils.showToast('Re-registered!', result.warning, 'warning');
                } else {
                    Utils.showToast('Registered!', 'Image registered on blockchain', 'success');
                }
                
                const fullData = { ...uploadedData, ...result };
                uploadedData = fullData;

                // Persist in client-side StateManager across page refresh
                if (typeof StateManager !== 'undefined') {
                    try {
                        StateManager.addOrUpdateImage(fullData);
                    } catch (smErr) {
                        console.warn('[StateManager] Storage notice:', smErr);
                    }
                }

                setTimeout(() => {
                    displayResult(fullData);
                    progressBar.style.display = 'none';
                    progressFill.style.width = '0%';
                }, 400);
            } else if (result && result.already_registered) {
                progressBar.style.display = 'none';
                displayAlreadyRegistered(result.existing_record || result);
            } else {
                throw new Error(result?.error || 'Blockchain registration failed');
            }
        } catch (error) {
            console.error('registerOnBlockchain error:', error);
            progressBar.style.display = 'none';
            // Show registerBtn so user can retry registration if desired
            uploadBtn.style.display = 'none';
            registerBtn.style.display = 'flex';
            registerBtn.disabled = false;
            throw error;
        } finally {
            if (uploadedData) uploadedData.isRegistering = false;
            registerBtn.disabled = false;
            uploadBtn.disabled = false;
        }
    }

    // Handle batch upload and auto registration
    async function handleBatchUploadAndRegister() {
        console.log("Starting handleBatchUploadAndRegister for files:", selectedBatchFiles.length);
        try {
            progressBar.style.display = 'block';
            progressFill.style.width = '20%';

            Utils.showToast('Uploading Batch', `Uploading ${selectedBatchFiles.length} photos and pinning to IPFS...`, 'info');
            const encrypt = encryptOption ? encryptOption.checked : false;

            // 1. Batch Upload
            let upResult;
            try {
                upResult = await API.batchUpload(selectedBatchFiles, encrypt);
            } catch (err) {
                if (err.status === 401 && typeof Auth !== 'undefined') {
                    Auth.openLoginModal();
                    throw new Error('Authentication expired. Please sign in again.');
                } else {
                    throw err;
                }
            }

            progressFill.style.width = '60%';

            if (!upResult.uploaded || upResult.uploaded.length === 0) {
                throw new Error(upResult.failed?.[0]?.error || 'Failed to upload images in batch');
            }

            Utils.showToast('Registering Batch', `Uploaded ${upResult.uploaded.length} images. Registering on Sepolia blockchain...`, 'info');

            // 2. Batch Register
            const regPayload = upResult.uploaded.map(item => ({
                image_hash: item.image_hash,
                filename: item.filename,
                ipfsCID: item.ipfsCID || item.ipfs_cid || ''
            }));

            let regResult;
            try {
                regResult = await API.batchRegister(regPayload);
            } catch (err) {
                if (err.status === 401 && typeof Auth !== 'undefined') {
                    Auth.openLoginModal();
                    throw new Error('Authentication expired. Please sign in again.');
                } else {
                    throw err;
                }
            }

            progressFill.style.width = '100%';

            // Persist batch registrations in StateManager across page refresh
            if (regResult && regResult.registered && Array.isArray(regResult.registered) && typeof StateManager !== 'undefined') {
                const curWallet = (typeof Auth !== 'undefined' && Auth.isLoggedIn() ? Auth.getWallet() : '') || localStorage.getItem('blockvision_wallet') || '';
                for (const item of regResult.registered) {
                    StateManager.addOrUpdateImage({
                        ...item,
                        owner: curWallet,
                        isRevoked: false
                    });
                }
            }

            setTimeout(() => {
                progressBar.style.display = 'none';
                displayBatchResult(upResult, regResult);
            }, 600);

        } catch (error) {
            console.error('Batch upload/register error:', error);
            Utils.showToast('Batch Error', error.message || 'Batch operation failed', 'error');
            progressBar.style.display = 'none';
            throw error;
        }
    }

    // Display single result
    function displayResult(data) {
        resultTitle.textContent = 'Successfully Registered!';
        const ownerAddr = data.owner || (typeof Auth !== 'undefined' ? Auth.getWallet() : '');
        if (ownerAddr) {
            resultMessage.innerHTML = `Registered to your wallet: <a href="https://sepolia.etherscan.io/address/${ownerAddr}" target="_blank" rel="noopener noreferrer" style="color: var(--primary); font-family: monospace; font-weight: 600; text-decoration: underline;">${ownerAddr.slice(0, 6)}...${ownerAddr.slice(-4)}</a>`;
        } else {
            resultMessage.textContent = 'Your image has been registered on the blockchain';
        }
        
        resultIcon.innerHTML = `
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
                <polyline points="22 4 12 14.01 9 11.01"/>
            </svg>
        `;
        resultIcon.classList.remove('error');
        resultIcon.classList.add('success');

        const apiBase = (typeof getApiBase === 'function') ? getApiBase() : (typeof API_BASE !== 'undefined' ? API_BASE : '');
        const origUrl = data.ipfsCID 
            ? `https://gateway.pinata.cloud/ipfs/${data.ipfsCID}` 
            : `${apiBase}/api/image/${encodeURIComponent(data.image_hash)}`;
        const wmUrl = `${apiBase}/api/watermark/${encodeURIComponent(data.image_hash)}`;

        const previewHtml = `
            <div class="watermark-preview-banner" style="margin-bottom: 20px; background: rgba(0, 113, 227, 0.05); border: 1px solid rgba(0, 113, 227, 0.2); border-radius: 16px; padding: 16px;">
                <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px;">
                    <span style="font-weight: 600; font-size: 14px; color: var(--text-color); display: flex; align-items: center; gap: 8px;">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--primary)" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><circle cx="12" cy="11" r="3"/></svg>
                        Protected Watermark Embedded
                    </span>
                    <span class="status-badge verified" style="font-size: 11px; padding: 2px 8px;">DWT-DCT Provenance</span>
                </div>
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 14px;">
                    <div>
                        <div style="font-size: 12px; color: var(--text-muted); margin-bottom: 6px;">Original Photo (Clean)</div>
                        <div style="width: 100%; height: 160px; border-radius: 10px; overflow: hidden; background: #0c1017; border: 1px solid var(--border-color); display: flex; align-items: center; justify-content: center;">
                            <img src="${origUrl}" alt="Original" style="width: 100%; height: 100%; object-fit: contain;" onerror="this.onerror=null; this.src='${apiBase}/api/image/${encodeURIComponent(data.image_hash)}';" />
                        </div>
                    </div>
                    <div>
                        <div style="font-size: 12px; color: var(--primary); font-weight: 600; margin-bottom: 6px; display: flex; align-items: center; gap: 4px;">
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
                            Watermarked Copy
                        </div>
                        <div style="width: 100%; height: 160px; border-radius: 10px; overflow: hidden; background: #0c1017; border: 1px solid rgba(0,113,227,0.35); display: flex; align-items: center; justify-content: center;">
                            <img src="${wmUrl}" alt="Watermarked Copy" style="width: 100%; height: 100%; object-fit: contain;" onerror="this.onerror=null; this.src='${apiBase}/api/watermark/${encodeURIComponent(data.image_hash)}';" />
                        </div>
                    </div>
                </div>
            </div>
        `;

        const details = [
            { label: 'Image Hash', value: data.image_hash, class: 'hash' },
            { label: 'Filename', value: data.filename },
            { 
                label: 'Registered Owner', 
                value: ownerAddr 
                    ? `<a href="https://sepolia.etherscan.io/address/${ownerAddr}" target="_blank" rel="noopener noreferrer" style="color: var(--primary); text-decoration: underline; font-family: monospace;">${ownerAddr}</a>` 
                    : 'N/A'
            },
            { label: 'File Size', value: Utils.formatFileSize(data.file_size) },
            { label: 'Dimensions', value: data.dimensions },
            { label: 'Format', value: data.format },
            { 
                label: 'Transaction Hash', 
                value: data.transaction_hash && data.transaction_hash.startsWith('0x')
                    ? `<a href="https://sepolia.etherscan.io/tx/${data.transaction_hash}" target="_blank" rel="noopener noreferrer" style="color: var(--primary); text-decoration: underline;">${data.transaction_hash}</a>`
                    : (data.transaction_hash || 'N/A'), 
                class: 'hash' 
            },
            { label: 'Block Number', value: data.block_number },
            { 
                label: 'Block Hash', 
                value: (data.block_hash || data.blockHash) || 'Confirmed', 
                class: 'hash' 
            },
            { label: 'Gas Used', value: data.gas_used },
            { label: 'Encrypted', value: data.encrypted ? 'Yes (AES-256)' : 'No' }
        ];

        if (data.ipfsCID) {
            details.push({
                label: 'IPFS Storage',
                value: `<a href="${data.ipfsUrl || `https://gateway.pinata.cloud/ipfs/${data.ipfsCID}`}" target="_blank" rel="noopener noreferrer" style="color: var(--primary); font-family: monospace; text-decoration: underline;">${data.ipfsCID}</a>`
            });
        }

        if (data.encryption_key) {
            details.push({
                label: 'Decryption Key',
                value: data.encryption_key,
                class: 'hash'
            });
        }

        resultDetails.innerHTML = previewHtml + details.map(detail => `
            <div class="detail-item">
                <span class="detail-label">${detail.label}</span>
                <span class="detail-value ${detail.class || ''}">${detail.value}</span>
            </div>
        `).join('');

        if (downloadCertificate) downloadCertificate.style.display = 'inline-flex';
        if (printCertificate) printCertificate.style.display = 'inline-flex';
        if (downloadWatermarkedCopyBtn) {
            downloadWatermarkedCopyBtn.style.display = 'inline-flex';
            downloadWatermarkedCopyBtn.onclick = () => {
                if (typeof window.downloadWatermarkedCopy === 'function') {
                    window.downloadWatermarkedCopy(data.image_hash, data.filename);
                } else {
                    const fallbackUrl = `${apiBase}/api/watermark/download/${encodeURIComponent(data.image_hash)}`;
                    window.open(fallbackUrl, '_blank');
                }
            };
        }

        resultCard.style.display = 'block';
        resultCard.scrollIntoView({ behavior: 'smooth' });
    }

    // Display already registered card (Case B: graceful duplicate handling)
    function displayAlreadyRegistered(record) {
        if (!record) return;
        resultTitle.textContent = 'Already Registered';
        resultTitle.style.color = 'var(--text-color)';

        const ownerAddr = record.owner || (record.existing_record && record.existing_record.owner) || '';
        const shortOwner = (ownerAddr && ownerAddr.startsWith('0x')) ? `${ownerAddr.slice(0, 6)}...${ownerAddr.slice(-4)}` : ownerAddr;
        
        resultMessage.innerHTML = `<span style="color: #ff9500; font-weight: 600;">This photo is already registered on the blockchain.</span> Record belongs to ${shortOwner ? `<span style="font-family: monospace;">${shortOwner}</span>` : 'registered owner'}.`;

        resultIcon.innerHTML = `
            <svg viewBox="0 0 24 24" fill="none" stroke="#ff9500" stroke-width="2">
                <circle cx="12" cy="12" r="10"/>
                <line x1="12" y1="8" x2="12" y2="12"/>
                <line x1="12" y1="16" x2="12.01" y2="16"/>
            </svg>
        `;
        resultIcon.classList.remove('error');
        resultIcon.classList.remove('success');

        const apiBase = (typeof getApiBase === 'function') ? getApiBase() : (typeof API_BASE !== 'undefined' ? API_BASE : '');
        const hash = record.image_hash || record.imageHash;
        const cid = record.ipfsCID || record.ipfs_cid || (record.existing_record && record.existing_record.ipfsCID) || '';
        const origUrl = cid ? `https://gateway.pinata.cloud/ipfs/${cid}` : `${apiBase}/api/image/${encodeURIComponent(hash)}`;
        const wmUrl = `${apiBase}/api/watermark/${encodeURIComponent(hash)}`;

        const previewHtml = `
            <div class="watermark-preview-banner" style="margin-bottom: 20px; background: rgba(255, 149, 0, 0.06); border: 1px solid rgba(255, 149, 0, 0.25); border-radius: 16px; padding: 16px;">
                <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px;">
                    <span style="font-weight: 600; font-size: 14px; color: var(--text-color); display: flex; align-items: center; gap: 8px;">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ff9500" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
                        Existing Blockchain Record Found
                    </span>
                    <span class="status-badge" style="background: rgba(255, 149, 0, 0.15); color: #ff9500; font-size: 11px; padding: 2px 8px; border-radius: 6px; font-weight: 600;">Duplicate Prevented</span>
                </div>
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 14px;">
                    <div>
                        <div style="font-size: 12px; color: var(--text-muted); margin-bottom: 6px;">Original Photo</div>
                        <div style="width: 100%; height: 160px; border-radius: 10px; overflow: hidden; background: #0c1017; border: 1px solid var(--border-color); display: flex; align-items: center; justify-content: center;">
                            <img src="${origUrl}" alt="Original" style="width: 100%; height: 100%; object-fit: contain;" onerror="this.onerror=null; this.src='${apiBase}/api/image/${encodeURIComponent(hash)}';" />
                        </div>
                    </div>
                    <div>
                        <div style="font-size: 12px; color: var(--primary); font-weight: 600; margin-bottom: 6px; display: flex; align-items: center; gap: 4px;">
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
                            Watermarked Copy
                        </div>
                        <div style="width: 100%; height: 160px; border-radius: 10px; overflow: hidden; background: #0c1017; border: 1px solid rgba(0,113,227,0.35); display: flex; align-items: center; justify-content: center;">
                            <img src="${wmUrl}" alt="Watermarked Copy" style="width: 100%; height: 100%; object-fit: contain;" onerror="this.onerror=null; this.src='${apiBase}/api/watermark/${encodeURIComponent(hash)}';" />
                        </div>
                    </div>
                </div>
            </div>
        `;

        let txHash = record.transaction_hash || (record.existing_record && (record.existing_record.transaction_hash || record.existing_record.tx_hash)) || '';
        let bHash = record.block_hash || record.blockHash || (record.existing_record && (record.existing_record.block_hash || record.existing_record.blockHash)) || '';
        let bNum = record.block_number || record.blockNumber || (record.existing_record && record.existing_record.block_number) || '';

        if (typeof StateManager !== 'undefined') {
            const cached = StateManager.getImage(hash);
            if (cached) {
                if (!txHash && cached.transaction_hash) txHash = cached.transaction_hash;
                if (!bHash && (cached.block_hash || cached.blockHash)) bHash = cached.block_hash || cached.blockHash;
                if (!bNum && cached.block_number) bNum = cached.block_number;
            }
        }

        let regDateStr = 'Confirmed';
        let rawTs = record.timestamp || (record.existing_record && record.existing_record.timestamp);
        if (rawTs) {
            if (typeof rawTs === 'string') {
                const num = Number(rawTs);
                if (!isNaN(num) && num > 0) rawTs = num;
            }
            if (typeof rawTs === 'number') {
                if (rawTs < 1e12) rawTs = rawTs * 1000;
                regDateStr = new Date(rawTs).toLocaleString();
            } else {
                const d = new Date(rawTs);
                if (!isNaN(d.getTime())) regDateStr = d.toLocaleString();
            }
        }

        const details = [
            { label: 'Image Hash', value: hash, class: 'hash' },
            { label: 'Filename', value: record.filename || record.fileName || (record.existing_record && record.existing_record.filename) || 'asset.png' },
            { 
                label: 'Registered Owner', 
                value: ownerAddr 
                    ? `<a href="https://sepolia.etherscan.io/address/${ownerAddr}" target="_blank" rel="noopener noreferrer" style="color: var(--primary); text-decoration: underline; font-family: monospace;">${ownerAddr}</a>` 
                    : 'N/A'
            },
            { label: 'Registration Date', value: regDateStr },
            { label: 'Status', value: '<span style="color: #34c759; font-weight: 600;">Active & Verified</span>' }
        ];

        if (bNum) {
            details.push({
                label: 'Block Number',
                value: bNum
            });
        }

        if (txHash) {
            details.push({
                label: 'Transaction Hash',
                value: txHash.startsWith('0x') ? `<a href="https://sepolia.etherscan.io/tx/${txHash}" target="_blank" rel="noopener noreferrer" style="color: var(--primary); text-decoration: underline;">${txHash}</a>` : txHash,
                class: 'hash'
            });
        }

        if (bHash) {
            details.push({
                label: 'Block Hash',
                value: bHash,
                class: 'hash'
            });
        }

        if (cid) {
            details.push({
                label: 'IPFS Storage',
                value: `<a href="https://gateway.pinata.cloud/ipfs/${cid}" target="_blank" rel="noopener noreferrer" style="color: var(--primary); font-family: monospace; text-decoration: underline;">${cid}</a>`
            });
        }

        resultDetails.innerHTML = previewHtml + details.map(detail => `
            <div class="detail-item">
                <span class="detail-label">${detail.label}</span>
                <span class="detail-value ${detail.class || ''}">${detail.value}</span>
            </div>
        `).join('');

        if (downloadCertificate) {
            downloadCertificate.style.display = 'inline-flex';
            downloadCertificate.onclick = () => {
                if (typeof CertificateGenerator !== 'undefined') {
                    CertificateGenerator.downloadPDF(record);
                } else {
                    window.open(`${apiBase}/api/certificate/${hash}`, '_blank');
                }
            };
        }
        if (printCertificate) printCertificate.style.display = 'inline-flex';
        
        const downloadWatermarkedBtn = document.getElementById('downloadWatermarkedCopyBtn');
        if (downloadWatermarkedBtn) {
            downloadWatermarkedBtn.style.display = 'inline-flex';
            downloadWatermarkedBtn.onclick = () => {
                if (typeof window.downloadWatermarkedCopy === 'function') {
                    window.downloadWatermarkedCopy(hash, record.filename);
                }
            };
        }

        let historyBtn = document.getElementById('duplicateViewHistoryBtn');
        if (!historyBtn) {
            historyBtn = document.createElement('a');
            historyBtn.id = 'duplicateViewHistoryBtn';
            historyBtn.href = '/history';
            historyBtn.className = 'btn btn-primary';
            historyBtn.textContent = 'View in History';
            historyBtn.style.textDecoration = 'none';
            resultCard.querySelector('.result-actions').prepend(historyBtn);
        }

        Utils.showToast('Already Registered', 'This image is already permanently recorded on the blockchain.', 'info');

        resultCard.style.display = 'block';
        resultCard.scrollIntoView({ behavior: 'smooth' });
    }

    // Display batch results
    function displayBatchResult(upResult, regResult) {
        resultTitle.textContent = 'Batch Registration Complete!';
        const registered = regResult.registered || [];
        const skipped = regResult.skippedDuplicate || [];
        const failed = (regResult.failed || []).concat(upResult.failed || []);

        resultMessage.innerHTML = `Processed ${upResult.total || (registered.length + skipped.length)} photos: <strong style="color: #34c759;">${registered.length} registered on Sepolia</strong>, <strong style="color: #ff9500;">${skipped.length} duplicate(s) skipped</strong>${failed.length > 0 ? `, <strong style="color: #ff3b30;">${failed.length} failed</strong>` : ''}.`;

        resultIcon.innerHTML = `
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
                <polyline points="22 4 12 14.01 9 11.01"/>
            </svg>
        `;
        resultIcon.classList.remove('error');
        resultIcon.classList.add('success');

        let tableHtml = `
            <div style="margin-top: 14px; overflow-x: auto;">
                <table style="width: 100%; border-collapse: collapse; font-size: 13px; text-align: left;">
                    <thead>
                        <tr style="border-bottom: 1px solid var(--border-color); color: var(--text-muted);">
                            <th style="padding: 8px 10px;">Filename</th>
                            <th style="padding: 8px 10px;">Fingerprint</th>
                            <th style="padding: 8px 10px;">Status</th>
                            <th style="padding: 8px 10px;">IPFS</th>
                        </tr>
                    </thead>
                    <tbody>
        `;

        registered.forEach(item => {
            const cid = item.ipfsCID || '';
            tableHtml += `
                <tr style="border-bottom: 1px solid var(--border-color);">
                    <td style="padding: 8px 10px; font-weight: 600;">${item.filename}</td>
                    <td style="padding: 8px 10px; font-family: monospace;">${item.image_hash.slice(0, 14)}...</td>
                    <td style="padding: 8px 10px;"><span style="background: rgba(52, 199, 89, 0.15); color: #34c759; padding: 2px 8px; border-radius: 10px; font-size: 11px; font-weight: 600;">Registered</span></td>
                    <td style="padding: 8px 10px;">${cid ? `<a href="https://gateway.pinata.cloud/ipfs/${cid}" target="_blank" rel="noopener noreferrer" style="color: var(--primary); text-decoration: underline;">View</a>` : '-'}</td>
                </tr>
            `;
        });

        skipped.forEach(item => {
            tableHtml += `
                <tr style="border-bottom: 1px solid var(--border-color);">
                    <td style="padding: 8px 10px; font-weight: 600;">${item.filename}</td>
                    <td style="padding: 8px 10px; font-family: monospace;">${item.image_hash.slice(0, 14)}...</td>
                    <td style="padding: 8px 10px;"><span style="background: rgba(255, 149, 0, 0.15); color: #ff9500; padding: 2px 8px; border-radius: 10px; font-size: 11px; font-weight: 600;">Duplicate Skipped</span></td>
                    <td style="padding: 8px 10px; color: var(--text-muted);">-</td>
                </tr>
            `;
        });

        failed.forEach(item => {
            tableHtml += `
                <tr style="border-bottom: 1px solid var(--border-color);">
                    <td style="padding: 8px 10px; font-weight: 600;">${item.filename}</td>
                    <td style="padding: 8px 10px; font-family: monospace;">${(item.image_hash || 'N/A').slice(0, 14)}...</td>
                    <td style="padding: 8px 10px;"><span style="background: rgba(255, 59, 48, 0.15); color: #ff3b30; padding: 2px 8px; border-radius: 10px; font-size: 11px; font-weight: 600;">Failed: ${item.error || 'Error'}</span></td>
                    <td style="padding: 8px 10px; color: var(--text-muted);">-</td>
                </tr>
            `;
        });

        tableHtml += `
                    </tbody>
                </table>
            </div>
        `;

        resultDetails.innerHTML = tableHtml;

        if (downloadCertificate) downloadCertificate.style.display = 'none';
        if (printCertificate) printCertificate.style.display = 'none';
        if (downloadWatermarkedCopyBtn) downloadWatermarkedCopyBtn.style.display = 'none';

        let historyBtn = document.getElementById('batchViewHistoryBtn');
        if (!historyBtn) {
            historyBtn = document.createElement('a');
            historyBtn.id = 'batchViewHistoryBtn';
            historyBtn.href = '/history';
            historyBtn.className = 'btn btn-primary';
            historyBtn.textContent = 'View All in History';
            historyBtn.style.textDecoration = 'none';
            resultCard.querySelector('.result-actions').prepend(historyBtn);
        }

        resultCard.style.display = 'block';
        resultCard.scrollIntoView({ behavior: 'smooth' });
    }

    // Display already registered card (Case B: graceful duplicate handling)
    function displayAlreadyRegistered(record) {
        if (!record) return;
        resultTitle.textContent = 'Already Registered';
        resultTitle.style.color = 'var(--text-color)';

        const ownerAddr = record.owner || (record.existing_record && record.existing_record.owner) || '';
        const shortOwner = (ownerAddr && ownerAddr.startsWith('0x')) ? `${ownerAddr.slice(0, 6)}...${ownerAddr.slice(-4)}` : ownerAddr;
        
        resultMessage.innerHTML = `<span style="color: #ff9500; font-weight: 600;">This photo is already registered on the blockchain.</span> Record belongs to ${shortOwner ? `<span style="font-family: monospace;">${shortOwner}</span>` : 'registered owner'}.`;

        resultIcon.innerHTML = `
            <svg viewBox="0 0 24 24" fill="none" stroke="#ff9500" stroke-width="2">
                <circle cx="12" cy="12" r="10"/>
                <line x1="12" y1="8" x2="12" y2="12"/>
                <line x1="12" y1="16" x2="12.01" y2="16"/>
            </svg>
        `;
        resultIcon.classList.remove('error');
        resultIcon.classList.remove('success');

        const apiBase = (typeof getApiBase === 'function') ? getApiBase() : (typeof API_BASE !== 'undefined' ? API_BASE : '');
        const hash = record.image_hash || record.imageHash;
        const cid = record.ipfsCID || record.ipfs_cid || (record.existing_record && record.existing_record.ipfsCID) || '';
        const origUrl = cid ? `https://gateway.pinata.cloud/ipfs/${cid}` : `${apiBase}/api/image/${encodeURIComponent(hash)}`;
        const wmUrl = `${apiBase}/api/watermark/${encodeURIComponent(hash)}`;

        const previewHtml = `
            <div class="watermark-preview-banner" style="margin-bottom: 20px; background: rgba(255, 149, 0, 0.06); border: 1px solid rgba(255, 149, 0, 0.25); border-radius: 16px; padding: 16px;">
                <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px;">
                    <span style="font-weight: 600; font-size: 14px; color: var(--text-color); display: flex; align-items: center; gap: 8px;">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ff9500" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
                        Existing Blockchain Record Found
                    </span>
                    <span class="status-badge" style="background: rgba(255, 149, 0, 0.15); color: #ff9500; font-size: 11px; padding: 2px 8px; border-radius: 6px; font-weight: 600;">Duplicate Prevented</span>
                </div>
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 14px;">
                    <div>
                        <div style="font-size: 12px; color: var(--text-muted); margin-bottom: 6px;">Original Photo</div>
                        <div style="width: 100%; height: 160px; border-radius: 10px; overflow: hidden; background: #0c1017; border: 1px solid var(--border-color); display: flex; align-items: center; justify-content: center;">
                            <img src="${origUrl}" alt="Original" style="width: 100%; height: 100%; object-fit: contain;" onerror="this.onerror=null; this.src='${apiBase}/api/image/${encodeURIComponent(hash)}';" />
                        </div>
                    </div>
                    <div>
                        <div style="font-size: 12px; color: var(--primary); font-weight: 600; margin-bottom: 6px; display: flex; align-items: center; gap: 4px;">
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
                            Watermarked Copy
                        </div>
                        <div style="width: 100%; height: 160px; border-radius: 10px; overflow: hidden; background: #0c1017; border: 1px solid rgba(0,113,227,0.35); display: flex; align-items: center; justify-content: center;">
                            <img src="${wmUrl}" alt="Watermarked Copy" style="width: 100%; height: 100%; object-fit: contain;" onerror="this.onerror=null; this.src='${apiBase}/api/watermark/${encodeURIComponent(hash)}';" />
                        </div>
                    </div>
                </div>
            </div>
        `;

        let txHash = record.transaction_hash || (record.existing_record && (record.existing_record.transaction_hash || record.existing_record.tx_hash)) || '';
        let bHash = record.block_hash || record.blockHash || (record.existing_record && (record.existing_record.block_hash || record.existing_record.blockHash)) || '';
        let bNum = record.block_number || record.blockNumber || (record.existing_record && record.existing_record.block_number) || '';

        if (typeof StateManager !== 'undefined') {
            const cached = StateManager.getImage(hash);
            if (cached) {
                if (!txHash && cached.transaction_hash) txHash = cached.transaction_hash;
                if (!bHash && (cached.block_hash || cached.blockHash)) bHash = cached.block_hash || cached.blockHash;
                if (!bNum && cached.block_number) bNum = cached.block_number;
            }
        }

        let regDateStr = 'Confirmed';
        let rawTs = record.timestamp || (record.existing_record && record.existing_record.timestamp);
        if (rawTs) {
            if (typeof rawTs === 'string') {
                const num = Number(rawTs);
                if (!isNaN(num) && num > 0) rawTs = num;
            }
            if (typeof rawTs === 'number') {
                if (rawTs < 1e12) rawTs = rawTs * 1000;
                regDateStr = new Date(rawTs).toLocaleString();
            } else {
                const d = new Date(rawTs);
                if (!isNaN(d.getTime())) regDateStr = d.toLocaleString();
            }
        }

        const details = [
            { label: 'Image Hash', value: hash, class: 'hash' },
            { label: 'Filename', value: record.filename || record.fileName || (record.existing_record && record.existing_record.filename) || 'asset.png' },
            { 
                label: 'Registered Owner', 
                value: ownerAddr 
                    ? `<a href="https://sepolia.etherscan.io/address/${ownerAddr}" target="_blank" rel="noopener noreferrer" style="color: var(--primary); text-decoration: underline; font-family: monospace;">${ownerAddr}</a>` 
                    : 'N/A'
            },
            { label: 'Registration Date', value: regDateStr },
            { label: 'Status', value: '<span style="color: #34c759; font-weight: 600;">Active & Verified</span>' }
        ];

        if (bNum) {
            details.push({
                label: 'Block Number',
                value: bNum
            });
        }

        if (txHash) {
            details.push({
                label: 'Transaction Hash',
                value: txHash.startsWith('0x') ? `<a href="https://sepolia.etherscan.io/tx/${txHash}" target="_blank" rel="noopener noreferrer" style="color: var(--primary); text-decoration: underline;">${txHash}</a>` : txHash,
                class: 'hash'
            });
        }

        if (bHash) {
            details.push({
                label: 'Block Hash',
                value: bHash,
                class: 'hash'
            });
        }

        if (cid) {
            details.push({
                label: 'IPFS Storage',
                value: `<a href="https://gateway.pinata.cloud/ipfs/${cid}" target="_blank" rel="noopener noreferrer" style="color: var(--primary); font-family: monospace; text-decoration: underline;">${cid}</a>`
            });
        }

        resultDetails.innerHTML = previewHtml + details.map(detail => `
            <div class="detail-item">
                <span class="detail-label">${detail.label}</span>
                <span class="detail-value ${detail.class || ''}">${detail.value}</span>
            </div>
        `).join('');

        if (downloadCertificate) {
            downloadCertificate.style.display = 'inline-flex';
            downloadCertificate.onclick = () => {
                if (typeof CertificateGenerator !== 'undefined') {
                    CertificateGenerator.downloadPDF(record);
                } else {
                    window.open(`${apiBase}/api/certificate/${hash}`, '_blank');
                }
            };
        }
        if (printCertificate) printCertificate.style.display = 'inline-flex';
        
        const downloadWatermarkedBtn = document.getElementById('downloadWatermarkedCopyBtn');
        if (downloadWatermarkedBtn) {
            downloadWatermarkedBtn.style.display = 'inline-flex';
            downloadWatermarkedBtn.onclick = () => {
                if (typeof window.downloadWatermarkedCopy === 'function') {
                    window.downloadWatermarkedCopy(hash, record.filename);
                }
            };
        }

        let historyBtn = document.getElementById('duplicateViewHistoryBtn');
        if (!historyBtn) {
            historyBtn = document.createElement('a');
            historyBtn.id = 'duplicateViewHistoryBtn';
            historyBtn.href = '/history';
            historyBtn.className = 'btn btn-primary';
            historyBtn.textContent = 'View in History';
            historyBtn.style.textDecoration = 'none';
            resultCard.querySelector('.result-actions').prepend(historyBtn);
        }

        Utils.showToast('Already Registered', 'This image is already permanently recorded on the blockchain.', 'info');

        resultCard.style.display = 'block';
        resultCard.scrollIntoView({ behavior: 'smooth' });
    }

    // Helper to generate certificate from certificate.js with backend fallback
    function generateCertificate() {
        if (!uploadedData) return;
        const hash = uploadedData.image_hash || uploadedData.hash || '';
        try {
            if (typeof CertificateGenerator !== 'undefined' && typeof CertificateGenerator.downloadPDF === 'function') {
                CertificateGenerator.downloadPDF(uploadedData);
            } else if (hash) {
                window.open(`${API_BASE}/api/certificate/${hash}`, '_blank');
            } else {
                alert('Certificate generator library not loaded. Please refresh the page.');
            }
        } catch (err) {
            console.warn('Frontend certificate error, using backend download fallback:', err);
            if (hash) {
                window.open(`${API_BASE}/api/certificate/${hash}`, '_blank');
            }
        }
    }
});
