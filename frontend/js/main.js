// Main JavaScript for BlockVision
// Handles global functionality and API calls

// Global helper to get the API base URL
function getApiBase() {
    if (typeof CONFIG !== 'undefined' && typeof CONFIG.API_BASE === 'string') {
        if (CONFIG.API_BASE !== '') return CONFIG.API_BASE;
    }
    const origin = window.location.origin || '';
    if (origin.includes(':3000') || origin.includes(':5500') || origin.includes(':8080') || origin.startsWith('file:')) {
        return 'http://127.0.0.1:5000';
    }
    // Same-origin (Vercel production or local Flask on :5000)
    return '';
}
window.getApiBase = getApiBase;

// API Base URL
const API_BASE_URL = getApiBase();

// Utility Functions
const Utils = {
    // Show toast notification
    showToast(title, message, type = 'info') {
        const toast = document.getElementById('toast');
        if (!toast) return;

        const toastTitle = toast.querySelector('.toast-title');
        const toastMessage = toast.querySelector('.toast-message');

        toastTitle.textContent = title;
        toastMessage.textContent = message;

        const toastIcons = {
            success: '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>',
            error: '<circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/>',
            warning: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
            info: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>'
        };
        const toastIcon = toast.querySelector('.toast-icon');
        if (toastIcon) {
            toastIcon.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">${toastIcons[type] || toastIcons.info}</svg>`;
        }
        clearTimeout(this._toastTimer);

        // Remove existing type classes
        toast.classList.remove('success', 'error', 'warning', 'info');
        toast.classList.add(type);

        // Show toast
        toast.classList.add('show');

        // Hide after 5 seconds
        this._toastTimer = setTimeout(() => {
            toast.classList.remove('show');
        }, 5000);
    },

    // Format date (handles Unix seconds, milliseconds, numeric strings, and ISO-8601 strings)
    formatDate(timestamp) {
        if (!timestamp) return 'N/A';
        let date;
        if (typeof timestamp === 'number') {
            date = new Date(timestamp < 1e12 ? timestamp * 1000 : timestamp);
        } else if (typeof timestamp === 'string') {
            const trimmed = timestamp.trim();
            if (/^\d+(\.\d+)?$/.test(trimmed)) {
                const num = Number(trimmed);
                date = new Date(num < 1e12 ? num * 1000 : num);
            } else {
                date = new Date(trimmed);
            }
        } else {
            date = new Date(timestamp);
        }
        if (isNaN(date.getTime())) return String(timestamp);
        return date.toLocaleString('en-US', {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });
    },

    // Format address (shorten)
    formatAddress(address) {
        if (!address) return 'N/A';
        return `${address.slice(0, 6)}...${address.slice(-4)}`;
    },

    // Sepolia Etherscan URL helpers
    getEtherscanTxUrl(txHash) {
        if (!txHash || txHash.startsWith('Not Available') || txHash === 'N/A') return '#';
        return `https://sepolia.etherscan.io/tx/${txHash}`;
    },

    getEtherscanAddressUrl(address) {
        if (!address || address.startsWith('Unassigned') || address === 'N/A') return '#';
        return `https://sepolia.etherscan.io/address/${address}`;
    },

    // Copy to clipboard
    copyToClipboard(text) {
        if (navigator.clipboard) {
            navigator.clipboard.writeText(text).then(() => {
                this.showToast('Copied!', 'Text copied to clipboard', 'success');
            }).catch(err => {
                console.error('Copy failed:', err);
            });
        } else {
            // Fallback for older browsers
            const textarea = document.createElement('textarea');
            textarea.value = text;
            textarea.style.position = 'fixed';
            textarea.style.opacity = '0';
            document.body.appendChild(textarea);
            textarea.select();
            document.execCommand('copy');
            document.body.removeChild(textarea);
            this.showToast('Copied!', 'Text copied to clipboard', 'success');
        }
    },

    // Validate file
    validateImageFile(file) {
        const allowedTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/gif', 'image/bmp', 'image/webp'];
        const maxSize = 16 * 1024 * 1024; // 16MB

        if (!allowedTypes.includes(file.type)) {
            return { valid: false, error: 'Invalid file type. Please upload an image file.' };
        }

        if (file.size > maxSize) {
            return { valid: false, error: 'File too large. Maximum size is 16MB.' };
        }

        return { valid: true };
    },

    // Format file size
    formatFileSize(bytes) {
        if (bytes === 0) return '0 Bytes';
        const k = 1024;
        const sizes = ['Bytes', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return Math.round(bytes / Math.pow(k, i) * 100) / 100 + ' ' + sizes[i];
    }
};

// =========================================================================
// Client-Side State Management & Persistence (Persists across Page Refresh)
// =========================================================================
const StateManager = {
    CACHE_KEY: 'blockvision_image_cache',

    getAllImages() {
        try {
            const raw = localStorage.getItem(this.CACHE_KEY);
            return raw ? JSON.parse(raw) : [];
        } catch (e) {
            console.warn('[StateManager] Failed to read image cache:', e);
            return [];
        }
    },

    getImage(hash) {
        if (!hash) return null;
        try {
            const target = hash.toLowerCase();
            const all = this.getAllImages();
            return all.find(item => {
                const h1 = (item.image_hash || item.imageHash || '').toLowerCase();
                return h1 === target;
            }) || null;
        } catch (e) {
            console.warn('[StateManager] getImage error:', e);
            return null;
        }
    },

    saveAllImages(images) {
        try {
            if (!Array.isArray(images)) return;
            localStorage.setItem(this.CACHE_KEY, JSON.stringify(images.slice(0, 300)));
        } catch (e) {
            console.warn('[StateManager] Failed to save image cache:', e);
        }
    },

    addOrUpdateImage(record) {
        if (!record || (!record.image_hash && !record.imageHash)) return null;
        try {
            const hash = (record.image_hash || record.imageHash).toLowerCase();
            const images = this.getAllImages();
            
            let regDate = record.registration_date;
            let ts = record.timestamp;
            if (!regDate) {
                if (typeof ts === 'number') {
                    regDate = new Date(ts > 1e11 ? ts : ts * 1000).toISOString();
                } else if (typeof ts === 'string') {
                    const parsed = Date.parse(ts);
                    regDate = !isNaN(parsed) ? new Date(parsed).toISOString() : new Date().toISOString();
                } else {
                    regDate = new Date().toISOString();
                }
            }
            if (!ts) {
                ts = Math.floor(Date.now() / 1000);
            }

            const normalized = {
                image_hash: hash,
                filename: record.filename || record.fileName || record.file_name || 'asset.png',
                owner: (record.owner || '').toLowerCase(),
                timestamp: ts,
                registration_date: regDate,
                ipfsCID: record.ipfsCID || record.ipfs_cid || '',
                ipfsUrl: record.ipfsUrl || (record.ipfsCID ? `https://gateway.pinata.cloud/ipfs/${record.ipfsCID}` : ''),
                isRevoked: Boolean(record.isRevoked),
                status: record.isRevoked ? 'Revoked' : 'Active',
                transaction_hash: record.transaction_hash || record.tx_hash || '',
                block_hash: record.block_hash || record.blockHash || '',
                blockHash: record.block_hash || record.blockHash || '',
                ledger_proof: record.ledger_proof || ''
            };

            const existingIndex = images.findIndex(img => (img.image_hash || '').toLowerCase() === hash);
            if (existingIndex >= 0) {
                images[existingIndex] = { ...images[existingIndex], ...normalized };
            } else {
                images.unshift(normalized);
            }

            this.saveAllImages(images);
            window.dispatchEvent(new CustomEvent('blockvision:state_updated', { detail: normalized }));
            return normalized;
        } catch (e) {
            console.warn('[StateManager] addOrUpdateImage safe fallback:', e);
            return null;
        }
    },

    mergeImages(incomingImages) {
        if (!Array.isArray(incomingImages) || incomingImages.length === 0) return this.getAllImages();
        try {
            const current = this.getAllImages();
            const map = new Map();

            for (const img of current) {
                const h = (img.image_hash || img.imageHash || '').toLowerCase();
                if (h) map.set(h, img);
            }

            for (const item of incomingImages) {
                const h = (item.image_hash || item.imageHash || '').toLowerCase();
                if (!h) continue;
                const existing = map.get(h) || {};
                const ts = item.timestamp || existing.timestamp || Math.floor(Date.now() / 1000);
                let regDate = item.registration_date || existing.registration_date;
                if (!regDate) {
                    if (typeof ts === 'number') {
                        regDate = new Date(ts > 1e11 ? ts : ts * 1000).toISOString();
                    } else if (typeof ts === 'string') {
                        const parsed = Date.parse(ts);
                        regDate = !isNaN(parsed) ? new Date(parsed).toISOString() : new Date().toISOString();
                    } else {
                        regDate = new Date().toISOString();
                    }
                }

                const normalized = {
                    image_hash: h,
                    filename: item.filename || item.fileName || item.file_name || existing.filename || 'asset.png',
                    owner: (item.owner || existing.owner || '').toLowerCase(),
                    timestamp: ts,
                    registration_date: regDate,
                    ipfsCID: item.ipfsCID || item.ipfs_cid || existing.ipfsCID || '',
                    ipfsUrl: item.ipfsUrl || existing.ipfsUrl || (item.ipfsCID ? `https://gateway.pinata.cloud/ipfs/${item.ipfsCID}` : ''),
                    isRevoked: typeof item.isRevoked !== 'undefined' ? Boolean(item.isRevoked) : Boolean(existing.isRevoked),
                    status: item.status || (item.isRevoked ? 'Revoked' : (existing.status || 'Active')),
                    transaction_hash: item.transaction_hash || item.tx_hash || existing.transaction_hash || '',
                    block_hash: item.block_hash || item.blockHash || existing.block_hash || '',
                    blockHash: item.block_hash || item.blockHash || existing.block_hash || '',
                    ledger_proof: item.ledger_proof || existing.ledger_proof || ''
                };
                map.set(h, normalized);
            }

            const merged = Array.from(map.values()).sort((a, b) => {
                const tA = typeof a.timestamp === 'number' ? a.timestamp : (Date.parse(a.timestamp) / 1000 || 0);
                const tB = typeof b.timestamp === 'number' ? b.timestamp : (Date.parse(b.timestamp) / 1000 || 0);
                return tB - tA;
            });
            this.saveAllImages(merged);
            return merged;
        } catch (e) {
            console.warn('[StateManager] mergeImages safe fallback:', e);
            return this.getAllImages();
        }
    },

    getUserImages(walletAddress) {
        if (!walletAddress) return [];
        const w = walletAddress.toLowerCase();
        return this.getAllImages().filter(img => (img.owner || '').toLowerCase() === w);
    },

    getRecentImages(limit = 10) {
        return this.getAllImages().slice(0, limit);
    }
};
window.StateManager = StateManager;

// API Service
const API = {
    // Fetch blockchain stats
    async getStats() {
        try {
            const response = await fetch(getApiBase() + '/api/stats');
            const data = await response.json();
            return data;
        } catch (error) {
            console.error('Error fetching stats:', error);
            throw error;
        }
    },

    // Fetch personal dashboard stats
    async getDashboard() {
        try {
            const authHeaders = (typeof Auth !== 'undefined' && Auth.authHeaders) ? Auth.authHeaders() : {};
            const response = await fetch(getApiBase() + '/api/dashboard', {
                headers: authHeaders
            });
            const data = await response.json();
            if (!response.ok) {
                const err = new Error(data.error || 'Failed to fetch dashboard stats');
                err.status = response.status;
                throw err;
            }
            return data;
        } catch (error) {
            console.error('Error fetching dashboard stats:', error);
            throw error;
        }
    },

    // Batch upload multiple images (up to 10)
    async batchUpload(files, encrypt = false) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 60000);
        try {
            const formData = new FormData();
            for (let i = 0; i < files.length; i++) {
                formData.append('images', files[i]);
            }
            formData.append('encrypt', encrypt);

            const authHeaders = (typeof Auth !== 'undefined' && Auth.authHeaders) ? Auth.authHeaders() : {};

            const url = getApiBase() + '/api/batch-upload';
            console.log("Fetching:", url);

            const response = await fetch(url, {
                method: 'POST',
                headers: authHeaders,
                body: formData,
                signal: controller.signal
            });

            clearTimeout(timeoutId);
            const data = await response.json();
            if (!response.ok) {
                const err = new Error(data.error || 'Batch upload failed');
                err.status = response.status;
                err.data = data;
                throw err;
            }
            return data;
        } catch (error) {
            clearTimeout(timeoutId);
            if (error.name === 'AbortError') {
                throw new Error('Upload timed out, please try again');
            }
            console.error('Error in batch upload:', error);
            throw error;
        }
    },

    // Batch register multiple images on blockchain
    async batchRegister(imagesList) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 60000);
        try {
            const authHeaders = (typeof Auth !== 'undefined' && Auth.authHeaders) ? Auth.authHeaders() : {};

            const url = getApiBase() + '/api/batch-register';
            console.log("Fetching:", url);

            const response = await fetch(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    ...authHeaders
                },
                body: JSON.stringify({
                    images: imagesList
                }),
                signal: controller.signal
            });

            clearTimeout(timeoutId);
            const data = await response.json();
            if (!response.ok) {
                const err = new Error(data.error || 'Batch registration failed');
                err.status = response.status;
                err.data = data;
                throw err;
            }
            return data;
        } catch (error) {
            clearTimeout(timeoutId);
            if (error.name === 'AbortError') {
                throw new Error('Registration timed out, please try again');
            }
            console.error('Error in batch register:', error);
            throw error;
        }
    },

    // Upload image
    async uploadImage(file, encrypt = false) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 60000);
        try {
            const formData = new FormData();
            formData.append('image', file);
            formData.append('encrypt', encrypt);

            const authHeaders = (typeof Auth !== 'undefined' && Auth.authHeaders) ? Auth.authHeaders() : {};

            const url = getApiBase() + '/api/upload';
            console.log("Fetching:", url);

            const response = await fetch(url, {
                method: 'POST',
                headers: authHeaders,
                body: formData,
                signal: controller.signal
            });

            clearTimeout(timeoutId);
            const data = await response.json();
            
            if (!response.ok) {
                const err = new Error(data.error || 'Upload failed');
                err.status = response.status;
                err.data = data;
                throw err;
            }

            return data;
        } catch (error) {
            clearTimeout(timeoutId);
            if (error.name === 'AbortError') {
                throw new Error('Upload timed out, please try again');
            }
            console.error('Error uploading image:', error);
            throw error;
        }
    },

    // Register on blockchain
    async registerOnBlockchain(imageHash, filename) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 60000);
        try {
            const authHeaders = (typeof Auth !== 'undefined' && Auth.authHeaders) ? Auth.authHeaders() : {};

            const url = getApiBase() + '/api/register';
            console.log("Fetching:", url);

            const response = await fetch(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    ...authHeaders
                },
                body: JSON.stringify({
                    image_hash: imageHash,
                    filename: filename
                }),
                signal: controller.signal
            });

            clearTimeout(timeoutId);
            const data = await response.json();
            
            if (!response.ok) {
                const err = new Error(data.error || 'Registration failed');
                err.status = response.status;
                err.data = data;
                throw err;
            }

            return data;
        } catch (error) {
            clearTimeout(timeoutId);
            if (error.name === 'AbortError') {
                throw new Error('Registration timed out, please try again');
            }
            console.error('Error registering on blockchain:', error);
            throw error;
        }
    },

    // Transfer image ownership
    async transferImage(imageHash, newOwner) {
        try {
            const authHeaders = (typeof Auth !== 'undefined' && Auth.authHeaders) ? Auth.authHeaders() : {};
            const cached = (typeof StateManager !== 'undefined' && typeof StateManager.getImage === 'function')
                ? StateManager.getImage(imageHash)
                : null;

            const response = await fetch(getApiBase() + '/api/transfer', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    ...authHeaders
                },
                body: JSON.stringify({
                    image_hash: imageHash,
                    new_owner: newOwner,
                    ledger_proof: (cached && cached.ledger_proof) ? cached.ledger_proof : undefined
                })
            });

            const data = await response.json();
            if (!response.ok) {
                const err = new Error(data.error || 'Transfer failed');
                err.status = response.status;
                err.data = data;
                throw err;
            }
            return data;
        } catch (error) {
            console.error('Error transferring image:', error);
            throw error;
        }
    },

    // Revoke image registration
    async revokeImage(imageHash) {
        try {
            const authHeaders = (typeof Auth !== 'undefined' && Auth.authHeaders) ? Auth.authHeaders() : {};
            const cached = (typeof StateManager !== 'undefined' && typeof StateManager.getImage === 'function')
                ? StateManager.getImage(imageHash)
                : null;

            const response = await fetch(getApiBase() + '/api/revoke', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    ...authHeaders
                },
                body: JSON.stringify({
                    imageHash: imageHash,
                    ledger_proof: (cached && cached.ledger_proof) ? cached.ledger_proof : undefined
                })
            });

            const data = await response.json();
            if (!response.ok) {
                const err = new Error(data.error || 'Revocation failed');
                err.status = response.status;
                err.data = data;
                throw err;
            }
            return data;
        } catch (error) {
            console.error('Error revoking image:', error);
            throw error;
        }
    },

    // Get current user's registered images
    async getMyImages() {
        try {
            const authHeaders = (typeof Auth !== 'undefined' && Auth.authHeaders) ? Auth.authHeaders() : {};
            const response = await fetch(getApiBase() + '/api/my-images', {
                headers: authHeaders
            });
            const data = await response.json();
            if (!response.ok) {
                throw new Error(data.error || 'Failed to fetch user images');
            }
            return data;
        } catch (error) {
            console.error('Error fetching user images:', error);
            throw error;
        }
    },

    // Verify image
    async verifyImage(file) {
        try {
            const formData = new FormData();
            formData.append('image', file);

            const response = await fetch(getApiBase() + '/api/verify', {
                method: 'POST',
                body: formData
            });

            const data = await response.json();
            
            if (!response.ok) {
                throw new Error(data.error || 'Verification failed');
            }

            return data;
        } catch (error) {
            console.error('Error verifying image:', error);
            throw error;
        }
    },

    // Verify by hash
    async verifyHash(hash) {
        try {
            const response = await fetch(getApiBase() + '/api/verify-hash', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    image_hash: hash
                })
            });

            const data = await response.json();
            
            if (!response.ok) {
                throw new Error(data.error || 'Hash verification failed');
            }

            return data;
        } catch (error) {
            console.error('Error verifying hash:', error);
            throw error;
        }
    },

    // Get user history
    async getUserHistory(address) {
        try {
            const response = await fetch(getApiBase() + `/api/history/${address}`);
            const data = await response.json();
            
            if (!response.ok) {
                throw new Error(data.error || 'Failed to fetch history');
            }

            return data;
        } catch (error) {
            console.error('Error fetching history:', error);
            throw error;
        }
    },

    // Get all images
    async getAllImages(page = 1, perPage = 20) {
        try {
            const response = await fetch(getApiBase() + `/api/all-images?page=${page}&per_page=${perPage}`);
            const data = await response.json();
            
            if (!response.ok) {
                throw new Error(data.error || 'Failed to fetch images');
            }

            return data;
        } catch (error) {
            console.error('Error fetching all images:', error);
            throw error;
        }
    }
};

// Initialize on page load
document.addEventListener('DOMContentLoaded', async () => {
    // Update stats on homepage
    const totalImagesElement = document.getElementById('totalImages');
    if (totalImagesElement) {
        try {
            const stats = await API.getStats();
            if (stats && stats.success) {
                totalImagesElement.textContent = stats.total_images_registered || 0;
            }
        } catch (error) {
            console.error('Failed to load stats:', error);
        }
    }
});

// Export utilities and API for use in other scripts
window.Utils = Utils;
window.API = API;

// Global helper for downloading watermarked copies with permanent DWT-DCT embed
window.downloadWatermarkedCopy = async function(imageHash, filename) {
    if (!imageHash) {
        if (typeof Utils !== 'undefined' && Utils.showToast) {
            Utils.showToast('Error', 'Image fingerprint is missing', 'error');
        }
        return;
    }
    const apiBase = (typeof getApiBase === 'function') ? getApiBase() : '';
    const safeBase = filename ? filename.replace(/\.[^/.]+$/, "") : imageHash.substring(0, 10);
    const downloadFilename = `${safeBase}_watermarked.png`;
    
    if (typeof Utils !== 'undefined' && Utils.showToast) {
        Utils.showToast('Downloading', 'Preparing watermarked copy...', 'info');
    }
    
    const downloadUrl = `${apiBase}/api/watermark/download/${encodeURIComponent(imageHash)}`;
    
    try {
        const response = await fetch(downloadUrl);
        if (!response.ok) {
            throw new Error(`Server returned status ${response.status}`);
        }
        const blob = await response.blob();
        const blobUrl = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = downloadFilename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => window.URL.revokeObjectURL(blobUrl), 2000);
        if (typeof Utils !== 'undefined' && Utils.showToast) {
            Utils.showToast('Downloaded!', `Saved as ${downloadFilename}`, 'success');
        }
    } catch (err) {
        console.warn('Fetch blob download error, triggering fallback direct download:', err);
        const a = document.createElement('a');
        a.href = downloadUrl;
        a.download = downloadFilename;
        a.target = '_blank';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
    }
};
