// History Page JavaScript
// Handles transaction history and image listing

document.addEventListener('DOMContentLoaded', async () => {
    // DOM Elements
    const refreshHistoryBtn = document.getElementById('refreshHistory');
    const searchInput = document.getElementById('searchInput');
    const clearSearchBtn = document.getElementById('clearSearchBtn');
    const historyResultCount = document.getElementById('historyResultCount');
    const filterButtons = document.querySelectorAll('.filter-btn');
    const historyTableBody = document.getElementById('historyTableBody');
    const loadingState = document.getElementById('loadingState');
    const emptyState = document.getElementById('emptyState');
    const pagination = document.getElementById('pagination');
    const prevPageBtn = document.getElementById('prevPage');
    const nextPageBtn = document.getElementById('nextPage');
    const pageInfo = document.getElementById('pageInfo');
    const exportCSVBtn = document.getElementById('exportCSV');
    
    // Stats Elements
    const statTotalImages = document.getElementById('statTotalImages');
    const statYourImages = document.getElementById('statYourImages');
    const statNetworkStatus = document.getElementById('statNetworkStatus');
    const statContractAddress = document.getElementById('statContractAddress');
    
    // Modal Elements
    const detailModal = document.getElementById('detailModal');
    const modalOverlay = document.getElementById('modalOverlay');
    const closeModalBtn = document.getElementById('closeModal');
    const modalBody = document.getElementById('modalBody');

    let allImages = [];
    let filteredImages = [];
    let currentPage = 1;
    let perPage = 20;
    let currentFilter = 'all';
    let userAddress = null;

    function escapeHtml(value) {
        return String(value ?? '').replace(/[&<>"']/g, c => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        }[c]));
    }

    function updateSearchControls() {
        const hasValue = Boolean(searchInput && searchInput.value.trim());
        if (clearSearchBtn) {
            clearSearchBtn.hidden = !hasValue;
        }
    }

    function syncSearchQueryParam(query) {
        try {
            const url = new URL(window.location.href);
            if (query) {
                url.searchParams.set('q', query);
            } else {
                url.searchParams.delete('q');
            }
            window.history.replaceState({}, '', url.pathname + url.search + url.hash);
        } catch (err) {
            // Ignore history API issues in restricted environments
        }
    }

    // Hydrate search input from URL query param (?q=...)
    const initialSearch = new URLSearchParams(window.location.search).get('q');
    if (initialSearch && searchInput) {
        searchInput.value = initialSearch;
    }
    updateSearchControls();

    // Event Listeners (attach before async init so controls work immediately on cached data)
    refreshHistoryBtn.addEventListener('click', () => loadHistory());
    searchInput.addEventListener('input', handleSearch);
    searchInput.addEventListener('search', handleSearch);
    searchInput.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            searchInput.value = '';
            handleSearch();
        }
    });
    if (clearSearchBtn) {
        clearSearchBtn.addEventListener('click', () => {
            searchInput.value = '';
            handleSearch();
            searchInput.focus();
        });
    }
    filterButtons.forEach(btn => {
        btn.addEventListener('click', () => handleFilter(btn.dataset.filter));
    });
    prevPageBtn.addEventListener('click', () => changePage(currentPage - 1));
    nextPageBtn.addEventListener('click', () => changePage(currentPage + 1));
    exportCSVBtn.addEventListener('click', exportToCSV);
    closeModalBtn.addEventListener('click', closeModal);
    modalOverlay.addEventListener('click', closeModal);

    window.addEventListener('auth:login', () => {
        userAddress = typeof Auth !== 'undefined' ? Auth.getWallet() : null;
        loadHistory();
    });
    window.addEventListener('auth:logout', () => {
        userAddress = null;
        loadHistory();
    });

    // Initialize
    await init();

    // Initialize function
    async function init() {
        // 1. Immediately hydrate from StateManager so data is never missing on page refresh
        if (typeof StateManager !== 'undefined') {
            const cached = StateManager.getAllImages();
            if (cached && cached.length > 0) {
                allImages = cached;
                const loggedInWallet = (typeof Auth !== 'undefined' && Auth.isLoggedIn() ? Auth.getWallet() : '') || localStorage.getItem('blockvision_wallet') || '';
                if (loggedInWallet) {
                    const mine = allImages.filter(img => img.owner && img.owner.toLowerCase() === loggedInWallet.toLowerCase());
                    statYourImages.textContent = mine.length;
                }
                applyFilter();
            }
        }

        // 2. Load stats & background sync with blockchain
        await loadStats();
        await loadHistory();
    }

    // Load stats
    async function loadStats() {
        try {
            const stats = await API.getStats();
            
            if (stats && stats.success) {
                statTotalImages.textContent = stats.total_images_registered || 0;
                if (stats.account_address) {
                    userAddress = stats.account_address;
                }
                
                if (stats.connected) {
                    const networkLabel = stats.mode === 'local' ? 'Local ledger' : 'Ethereum';
                    statNetworkStatus.innerHTML = `
                        <span class="status-dot"></span>
                        <span>${networkLabel}</span>
                    `;
                } else {
                    statNetworkStatus.innerHTML = `
                        <span class="status-dot" style="background: var(--error);"></span>
                        <span>Offline</span>
                    `;
                    statNetworkStatus.classList.add('offline');
                }
                
                if (stats.contract_address) {
                    statContractAddress.textContent = stats.contract_address.startsWith('0x')
                        ? Utils.formatAddress(stats.contract_address)
                        : stats.contract_address;
                    statContractAddress.title = `View on Sepolia Etherscan: ${stats.contract_address}`;
                    statContractAddress.style.cursor = 'pointer';
                    statContractAddress.addEventListener('click', () => {
                        if (stats.contract_address.startsWith('0x')) {
                            window.open(`https://sepolia.etherscan.io/address/${stats.contract_address}`, '_blank');
                        } else {
                            Utils.copyToClipboard(stats.contract_address);
                        }
                    });
                }
            }
        } catch (error) {
            console.error('Failed to load stats:', error);
        }
    }

    // Load history
    async function loadHistory() {
        try {
            console.log('Loading history...');
            if (allImages.length === 0) {
                loadingState.style.display = 'flex';
                emptyState.style.display = 'none';
            }

            // Update user history banner
            updateUserBanner();

            let myImages = [];
            const isLoggedIn = (typeof Auth !== 'undefined' && Auth.isLoggedIn());
            const loggedInWallet = (isLoggedIn ? Auth.getWallet() : '') || localStorage.getItem('blockvision_wallet') || '';
            const loggedInWalletLower = loggedInWallet.toLowerCase();

            // 1. Fetch authenticated user's personal uploads
            if (isLoggedIn) {
                try {
                    const myData = await API.getMyImages();
                    if (myData && myData.success && Array.isArray(myData.images)) {
                        myImages = myData.images;
                        statYourImages.textContent = myImages.length;
                        if (typeof StateManager !== 'undefined') {
                            StateManager.mergeImages(myImages);
                        }
                    }
                } catch (myErr) {
                    console.warn('Could not load /api/my-images:', myErr);
                }
            } else {
                statYourImages.textContent = '0';
            }

            // 2. Fetch all public images from blockchain network
            console.log('Calling API.getAllImages...');
            const data = await API.getAllImages(1, 100);
            console.log('API response:', data);
            
            if (data && data.success) {
                const incoming = data.images || [];

                // Merge into StateManager
                if (typeof StateManager !== 'undefined') {
                    allImages = StateManager.mergeImages([...myImages, ...incoming]);
                } else {
                    allImages = incoming;
                }

                if (loggedInWalletLower) {
                    const matchingUserImgs = allImages.filter(img => 
                        img.owner && img.owner.toLowerCase() === loggedInWalletLower
                    );
                    statYourImages.textContent = Math.max(matchingUserImgs.length, myImages.length);
                }
                
                if (allImages.length > 0) {
                    applyFilter();
                    loadingState.style.display = 'none';
                } else {
                    loadingState.style.display = 'none';
                    emptyState.style.display = 'flex';
                }
            } else {
                if (myImages.length > 0) {
                    allImages = myImages;
                    applyFilter();
                    loadingState.style.display = 'none';
                } else if (allImages.length === 0) {
                    loadingState.style.display = 'none';
                    emptyState.style.display = 'flex';
                    statYourImages.textContent = '0';
                }
            }
        } catch (error) {
            console.error('Failed to load history:', error);
            loadingState.style.display = 'none';
            emptyState.style.display = 'flex';
            Utils.showToast('Error', 'Failed to load history', 'error');
        }
    }

    function updateUserBanner() {
        const banner = document.getElementById('userHistoryBanner');
        if (!banner) return;

        if (typeof Auth !== 'undefined' && Auth.isLoggedIn()) {
            const loginType = Auth.getLoginType();
            const wallet = Auth.getWallet();
            const shortWallet = Utils.formatAddress(wallet);
            const guestId = (typeof Auth.getGuestId === 'function') ? Auth.getGuestId() : (localStorage.getItem('blockvision_guest_id') || '');

            let html = '';
            if (loginType === 'guest') {
                html = `Showing history for: <strong style="color: #f59e0b;">${guestId || 'Guest Demo'}</strong> (Wallet: <span style="font-family: monospace;">${shortWallet}</span>)`;
            } else {
                html = `Showing history for wallet: <strong style="color: var(--primary); font-family: monospace;">${shortWallet}</strong>`;
            }
            banner.innerHTML = html;
            banner.style.display = 'block';
        } else {
            banner.style.display = 'none';
        }
    }

    // Handle filter
    function handleFilter(filter) {
        currentFilter = filter;
        
        // Update button states
        filterButtons.forEach(btn => {
            if (btn.dataset.filter === filter) {
                btn.classList.add('active');
            } else {
                btn.classList.remove('active');
            }
        });
        
        applyFilter();
    }

    // Apply filter
    function applyFilter() {
        let filtered = [...allImages];
        const myWallet = ((typeof Auth !== 'undefined' && Auth.isLoggedIn()) ? Auth.getWallet() : '') ||
                         (localStorage.getItem('blockvision_wallet') || '') ||
                         (userAddress || '');
        const myWalletLower = myWallet.toLowerCase();
        
        // Apply filter
        if (currentFilter === 'mine') {
            if (myWalletLower) {
                filtered = filtered.filter(img => 
                    img.owner && img.owner.toLowerCase() === myWalletLower
                );
            } else {
                filtered = [];
            }
        } else if (currentFilter === 'revoked') {
            filtered = filtered.filter(img => Boolean(img.isRevoked || img.status === 'Revoked'));
        } else if (currentFilter === 'recent') {
            filtered = filtered.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)).slice(0, 20);
        }
        
        // Apply search across multiple fields (hash, filename, owner, previousOwner, block hash, CID, status, date)
        const rawSearch = searchInput.value.trim();
        const searchTokens = rawSearch.toLowerCase().split(/\s+/).filter(Boolean);
        updateSearchControls();
        if (searchTokens.length > 0) {
            filtered = filtered.filter(img => {
                const dateStr = img.timestamp ? (typeof Utils !== 'undefined' && Utils.formatDate ? Utils.formatDate(img.timestamp) : new Date(img.timestamp * 1000).toLocaleString()).toLowerCase() : '';
                const regDateStr = (img.registration_date || '').toLowerCase();
                const statusStr = (img.status || (img.isRevoked ? 'revoked' : 'active')).toLowerCase();
                const cidStr = (img.ipfsCID || img.ipfs_cid || '').toLowerCase();
                const txStr = (img.transaction_hash || img.tx_hash || '').toLowerCase();
                const blockHashStr = (img.block_hash || img.blockHash || '').toLowerCase();
                const prevOwnerStr = (img.previousOwner || '').toLowerCase();
                const searchable = [
                    img.image_hash || '',
                    img.filename || '',
                    img.owner || '',
                    prevOwnerStr,
                    cidStr,
                    txStr,
                    blockHashStr,
                    statusStr,
                    dateStr,
                    regDateStr
                ].join(' ').toLowerCase();

                return searchTokens.every(token => searchable.includes(token));
            });
        }
        
        filteredImages = filtered;
        currentPage = 1;
        renderTable();
    }

    // Handle search
    function handleSearch() {
        syncSearchQueryParam(searchInput ? searchInput.value.trim() : '');
        applyFilter();
    }

    // Render table
    function renderTable() {
        const start = (currentPage - 1) * perPage;
        const end = start + perPage;
        const pageImages = filteredImages.slice(start, end);
        const searchTerm = searchInput.value.trim();

        if (historyResultCount) {
            if (allImages.length === 0) {
                historyResultCount.textContent = '';
            } else if (searchTerm || currentFilter !== 'all') {
                historyResultCount.textContent = `${filteredImages.length} of ${allImages.length} matching`;
            } else {
                historyResultCount.textContent = `${allImages.length} ${allImages.length === 1 ? 'photo' : 'photos'}`;
            }
        }
        
        if (pageImages.length === 0) {
            let emptyMsg = 'No images found';
            if (searchTerm) {
                const escapedTerm = escapeHtml(searchTerm);
                emptyMsg = `No images matching "<strong>${escapedTerm}</strong>". <button type="button" class="btn btn-secondary" onclick="document.getElementById('searchInput').value=''; document.getElementById('searchInput').dispatchEvent(new Event('input'));" style="margin-left: 8px; padding: 4px 10px; font-size: 12px; cursor: pointer; display: inline-block;">Clear Search</button>`;
            } else if (currentFilter === 'mine') {
                const loginType = (typeof Auth !== 'undefined') ? Auth.getLoginType() : '';
                const guestId = (typeof Auth !== 'undefined' && typeof Auth.getGuestId === 'function') ? Auth.getGuestId() : (localStorage.getItem('blockvision_guest_id') || '');
                if (loginType === 'guest' && guestId) {
                    emptyMsg = `No uploads yet for Guest ID ${escapeHtml(guestId)}. Upload a photo to see it here.`;
                } else {
                    emptyMsg = 'No uploads yet for your wallet. Upload a photo to see it here.';
                }
            }
            historyTableBody.innerHTML = `
                <tr>
                    <td colspan="8" style="text-align: center; padding: 3rem; color: var(--text-muted);">
                        ${emptyMsg}
                    </td>
                </tr>
            `;
            pagination.style.display = 'none';
            return;
        }

        const loggedInWallet = (typeof Auth !== 'undefined' && Auth.isLoggedIn()) ? Auth.getWallet().toLowerCase() : '';
        
        historyTableBody.innerHTML = pageImages.map(img => {
            const isOwner = loggedInWallet && img.owner && img.owner.toLowerCase() === loggedInWallet;
            const isRevoked = Boolean(img.isRevoked);
            const canRevoke = isOwner && !isRevoked;
            const safeHash = escapeHtml(img.image_hash || '');
            const safeFilename = escapeHtml(img.filename || 'Unknown');
            const safeOwner = escapeHtml(img.owner || '');

            return `
            <tr class="${isRevoked ? 'revoked-row' : ''}">
                <td>
                    <div class="image-thumbnail">
                        <img src="${(typeof getApiBase === 'function' ? getApiBase() : '')}/api/image/${encodeURIComponent(img.image_hash || '')}" 
                             alt="${safeFilename}" 
                             loading="lazy"
                             onerror="this.onerror=null;this.src='data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2248%22 height=%2248%22%3E%3Crect fill=%22%23e8e8ed%22 width=%2248%22 height=%2248%22/%3E%3C/svg%3E'">
                    </div>
                </td>
                <td data-label="Fingerprint">
                    <div class="hash-cell" title="${safeHash}">
                        ${safeHash.slice(0, 16)}...
                    </div>
                </td>
                <td data-label="Name" class="name-cell">${safeFilename}</td>
                <td data-label="Owner">
                    <div class="owner-cell" title="${safeOwner}">
                        ${Utils.formatAddress(img.owner)}
                    </div>
                </td>
                <td data-label="Status" class="status-cell">
                    ${isRevoked 
                        ? '<span class="status-pill status-revoked" style="display:inline-block; padding: 2px 8px; border-radius: 12px; font-size: 11px; font-weight: 600; background: rgba(255, 59, 48, 0.15); color: #ff3b30; border: 1px solid rgba(255, 59, 48, 0.3);">Revoked</span>' 
                        : '<span class="status-pill status-active" style="display:inline-block; padding: 2px 8px; border-radius: 12px; font-size: 11px; font-weight: 600; background: rgba(52, 199, 89, 0.15); color: #34c759; border: 1px solid rgba(52, 199, 89, 0.3);">Active</span>'}
                </td>
                <td data-label="Registered" class="date-cell">${Utils.formatDate(img.timestamp)}</td>
                <td data-label="IPFS" class="ipfs-cell">
                    ${(img.ipfsCID || img.ipfs_cid) 
                        ? `<a href="${img.ipfsUrl || `https://gateway.pinata.cloud/ipfs/${img.ipfsCID || img.ipfs_cid}`}" target="_blank" rel="noopener noreferrer" style="color: var(--primary); text-decoration: underline; font-weight: 600;">View</a>` 
                        : '-'}
                </td>
                <td class="actions-cell">
                    <div class="action-buttons">
                        <button class="btn-action" onclick="window.viewDetails('${img.image_hash}')">
                            View
                        </button>
                        <button class="btn-action btn-cert" onclick="window.downloadCertificate('${img.image_hash}')" title="Download Certificate PDF">
                            Certificate
                        </button>
                        <button class="btn-action" onclick="window.copyHash('${img.image_hash}')">
                            Copy
                        </button>
                        ${canRevoke ? `
                        <button class="btn-action btn-transfer" onclick="window.handleTransfer('${img.image_hash}')" style="color: #0071e3; border-color: rgba(0, 113, 227, 0.3);" title="Transfer ownership to another wallet">
                            Transfer
                        </button>
                        <button class="btn-action btn-revoke" onclick="window.handleRevoke('${img.image_hash}')" style="color: #ff3b30; border-color: rgba(255, 59, 48, 0.3);" title="Revoke this registration">
                            Revoke
                        </button>` : ''}
                    </div>
                </td>
            </tr>
            `;
        }).join('');
        
        // Update pagination
        const totalPages = Math.ceil(filteredImages.length / perPage);
        if (totalPages > 1) {
            pagination.style.display = 'flex';
            pageInfo.textContent = `Page ${currentPage} of ${totalPages}`;
            prevPageBtn.disabled = currentPage === 1;
            nextPageBtn.disabled = currentPage === totalPages;
        } else {
            pagination.style.display = 'none';
        }
    }

    // Transfer ownership modal handling
    const transferModal = document.getElementById('transferModal');
    const transferModalOverlay = document.getElementById('transferModalOverlay');
    const closeTransferModal = document.getElementById('closeTransferModal');
    const cancelTransferBtn = document.getElementById('cancelTransferBtn');
    const confirmTransferBtn = document.getElementById('confirmTransferBtn');
    const transferImageHash = document.getElementById('transferImageHash');
    const transferNewOwner = document.getElementById('transferNewOwner');
    const transferAddressError = document.getElementById('transferAddressError');

    function hideTransferModal() {
        if (transferModal) transferModal.style.display = 'none';
        if (transferNewOwner) transferNewOwner.value = '';
        if (transferAddressError) transferAddressError.style.display = 'none';
    }

    if (closeTransferModal) closeTransferModal.addEventListener('click', hideTransferModal);
    if (cancelTransferBtn) cancelTransferBtn.addEventListener('click', hideTransferModal);
    if (transferModalOverlay) transferModalOverlay.addEventListener('click', hideTransferModal);

    // Transfer ownership (global function)
    window.handleTransfer = window.transferImage = function(imageHash) {
        if (!imageHash) return;
        if (transferImageHash) transferImageHash.value = imageHash;
        if (transferNewOwner) transferNewOwner.value = '';
        if (transferAddressError) transferAddressError.style.display = 'none';
        if (transferModal) {
            transferModal.style.display = 'block';
            if (transferNewOwner) transferNewOwner.focus();
        }
    };

    if (confirmTransferBtn) {
        confirmTransferBtn.addEventListener('click', async () => {
            const hash = transferImageHash ? transferImageHash.value.trim() : '';
            const newOwner = transferNewOwner ? transferNewOwner.value.trim() : '';

            if (!newOwner || !/^0x[a-fA-F0-9]{40}$/.test(newOwner)) {
                if (transferAddressError) transferAddressError.style.display = 'block';
                return;
            }
            if (transferAddressError) transferAddressError.style.display = 'none';

            try {
                confirmTransferBtn.disabled = true;
                confirmTransferBtn.textContent = 'Transferring...';
                Utils.showToast('Transferring', 'Submitting transfer transaction to blockchain...', 'info');

                const res = await API.transferImage(hash, newOwner);
                if (res.success) {
                    if (typeof StateManager !== 'undefined' && typeof StateManager.addOrUpdateImage === 'function') {
                        const existing = StateManager.getImage(hash) || {};
                        StateManager.addOrUpdateImage({
                            ...existing,
                            image_hash: hash,
                            owner: res.newOwner || newOwner,
                            transaction_hash: res.transaction_hash || existing.transaction_hash || '',
                            ledger_proof: res.ledger_proof || existing.ledger_proof || ''
                        });
                    }
                    Utils.showToast('Transfer Complete!', `Ownership successfully transferred to ${Utils.formatAddress(newOwner)}`, 'success');
                    hideTransferModal();
                    await loadHistory();
                } else {
                    Utils.showToast('Transfer Failed', res.error || 'Failed to transfer ownership', 'error');
                }
            } catch (err) {
                Utils.showToast('Error', err.message || 'Failed to transfer ownership', 'error');
            } finally {
                confirmTransferBtn.disabled = false;
                confirmTransferBtn.textContent = 'Transfer Ownership';
            }
        });
    }

    // Revoke registration (global function)
    window.handleRevoke = async function(imageHash) {
        if (!confirm("Are you sure you want to revoke this image? This cannot be undone.")) {
            return;
        }
        try {
            Utils.showToast('Revoking', 'Revoking registration on blockchain...', 'info');
            const res = await API.revokeImage(imageHash);
            if (res.success) {
                if (typeof StateManager !== 'undefined' && typeof StateManager.addOrUpdateImage === 'function') {
                    const existing = StateManager.getImage(imageHash) || {};
                    StateManager.addOrUpdateImage({
                        ...existing,
                        image_hash: imageHash,
                        isRevoked: true,
                        status: 'Revoked',
                        ledger_proof: res.ledger_proof || existing.ledger_proof || ''
                    });
                }
                Utils.showToast('Revoked!', 'Image registration has been revoked', 'success');
                await loadHistory();
            } else {
                Utils.showToast('Revocation Failed', res.error || 'Failed to revoke image', 'error');
            }
        } catch (err) {
            Utils.showToast('Error', err.message || 'Failed to revoke image', 'error');
        }
    };

    // Change page
    function changePage(page) {
        const totalPages = Math.ceil(filteredImages.length / perPage);
        if (page < 1 || page > totalPages) return;
        
        currentPage = page;
        renderTable();
        
        // Scroll to top of table
        document.querySelector('.history-table').scrollIntoView({ behavior: 'smooth' });
    }

    // View details (global function)
    window.viewDetails = function(imageHash) {
        const image = allImages.find(img => img.image_hash === imageHash);
        if (!image) return;
        
        const apiBase = (typeof getApiBase === 'function') ? getApiBase() : '';
        const cid = image.ipfsCID || image.ipfs_cid || '';
        const origImgUrl = cid 
            ? `https://gateway.pinata.cloud/ipfs/${cid}` 
            : `${apiBase}/api/image/${encodeURIComponent(image.image_hash)}`;
        const wmImgUrl = `${apiBase}/api/watermark/${encodeURIComponent(image.image_hash)}`;
        const safeFilename = (image.filename || image.image_hash || 'photo').replace(/'/g, "\\'");

        modalBody.innerHTML = `
            <!-- Visual Comparison: Original vs Watermarked -->
            <div class="watermark-comparison-section" style="margin-bottom: 20px; background: rgba(0, 0, 0, 0.03); border: 1px solid var(--border-color); border-radius: 16px; padding: 14px;">
                <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px;">
                    <div style="font-weight: 600; font-size: 13px; color: var(--text-color); display: flex; align-items: center; gap: 6px;">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>
                        <span>Visual Comparison</span>
                    </div>
                    <span class="status-badge verified" style="font-size: 11px; padding: 2px 8px;">DWT-DCT Watermark</span>
                </div>
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 14px;">
                    <!-- Original Image Card -->
                    <div style="display: flex; flex-direction: column; gap: 6px;">
                        <div style="display: flex; justify-content: space-between; align-items: center; font-size: 12px; color: var(--text-muted);">
                            <span>Original Registered</span>
                            <span style="font-size: 10px; background: rgba(0,0,0,0.06); padding: 2px 6px; border-radius: 4px;">Clean Raw</span>
                        </div>
                        <div style="position: relative; width: 100%; height: 160px; border-radius: 10px; overflow: hidden; background: #0c1017; border: 1px solid var(--border-color); display: flex; align-items: center; justify-content: center;">
                            <img src="${origImgUrl}" 
                                 alt="Original Image" 
                                 style="width: 100%; height: 100%; object-fit: contain;" 
                                 onerror="this.onerror=null; this.src='${apiBase}/api/image/${encodeURIComponent(image.image_hash)}';" 
                                 loading="lazy" />
                        </div>
                    </div>
                    <!-- Watermarked Copy Card -->
                    <div style="display: flex; flex-direction: column; gap: 6px;">
                        <div style="display: flex; justify-content: space-between; align-items: center; font-size: 12px; color: var(--primary); font-weight: 600;">
                            <span style="display: inline-flex; align-items: center; gap: 4px;">
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
                                Watermarked Copy
                            </span>
                            <span style="font-size: 10px; background: rgba(0, 113, 227, 0.1); color: var(--primary); padding: 2px 6px; border-radius: 4px;">Permanent Watermark</span>
                        </div>
                        <div style="position: relative; width: 100%; height: 160px; border-radius: 10px; overflow: hidden; background: #0c1017; border: 1px solid rgba(0, 113, 227, 0.35); display: flex; align-items: center; justify-content: center;">
                            <img src="${wmImgUrl}" 
                                 alt="Watermarked Copy" 
                                 style="width: 100%; height: 100%; object-fit: contain;" 
                                 onerror="this.onerror=null; this.src='${apiBase}/api/watermark/${encodeURIComponent(image.image_hash)}';" 
                                 loading="lazy" />
                        </div>
                    </div>
                </div>
            </div>

            <!-- Metadata Details -->
            <div class="modal-detail-item">
                <div class="modal-detail-label">Fingerprint (SHA-256)</div>
                <div class="modal-detail-value mono">
                    ${image.image_hash}
                </div>
            </div>
            <div class="modal-detail-item">
                <div class="modal-detail-label">Filename</div>
                <div class="modal-detail-value">${image.filename}</div>
            </div>
            <div class="modal-detail-item">
                <div class="modal-detail-label">Owner Address</div>
                <div class="modal-detail-value mono">
                    ${image.owner && image.owner.startsWith('0x') ? `<a href="https://sepolia.etherscan.io/address/${image.owner}" target="_blank" rel="noopener noreferrer" style="color: var(--primary); text-decoration: underline;">${image.owner}</a>` : image.owner}
                </div>
            </div>
            ${(image.previousOwner && image.previousOwner !== '0x0000000000000000000000000000000000000000') ? `
            <div class="modal-detail-item">
                <div class="modal-detail-label">Previous Owner</div>
                <div class="modal-detail-value mono">
                    <a href="https://sepolia.etherscan.io/address/${image.previousOwner}" target="_blank" rel="noopener noreferrer" style="color: var(--text-muted); text-decoration: underline;">${image.previousOwner}</a>
                </div>
            </div>` : ''}
            <div class="modal-detail-item">
                <div class="modal-detail-label">Registration Date</div>
                <div class="modal-detail-value">${image.registration_date}</div>
            </div>
            <div class="modal-detail-item">
                <div class="modal-detail-label">Timestamp</div>
                <div class="modal-detail-value">${image.timestamp}</div>
            </div>
            ${(image.block_hash || image.blockHash) ? `
            <div class="modal-detail-item">
                <div class="modal-detail-label">Block Hash</div>
                <div class="modal-detail-value mono">${image.block_hash || image.blockHash}</div>
            </div>` : ''}
            <div class="modal-detail-item">
                <div class="modal-detail-label">IPFS Storage</div>
                <div class="modal-detail-value mono">
                    ${cid 
                        ? `<a href="${image.ipfsUrl || `https://gateway.pinata.cloud/ipfs/${cid}`}" target="_blank" rel="noopener noreferrer" style="color: var(--primary); text-decoration: underline;">${cid}</a>` 
                        : 'Not uploaded'}
                </div>
            </div>
            <div class="modal-detail-item">
                <div class="modal-detail-label">Status</div>
                <div class="modal-detail-value">
                    ${image.isRevoked 
                        ? '<span class="status-badge" style="background: rgba(255, 59, 48, 0.15); color: #ff3b30; font-weight: 600; padding: 4px 10px; border-radius: 6px;">REVOKED</span>' 
                        : '<span class="status-badge verified">Verified on blockchain (Active)</span>'}
                </div>
            </div>
            <div class="modal-detail-item" style="margin-top: 16px; padding-top: 14px; border-top: 1px solid var(--border-color); display: flex; gap: 10px; flex-wrap: wrap;">
                <button type="button" 
                        onclick="window.downloadCertificate('${image.image_hash}')" 
                        class="btn btn-primary" 
                        style="display: inline-flex; align-items: center; gap: 6px; padding: 8px 16px; font-size: 13px;">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                    Download Certificate (PDF)
                </button>
                <button type="button" 
                        onclick="window.downloadWatermarkedCopy('${image.image_hash}', '${safeFilename}')" 
                        class="btn btn-secondary" 
                        style="display: inline-flex; align-items: center; gap: 6px; padding: 8px 16px; font-size: 13px; cursor: pointer;">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                    Download Watermarked Copy
                </button>
            </div>
        `;
        
        detailModal.classList.add('show');
    };

    // Download Certificate (global function)
    window.downloadCertificate = function(imageHash) {
        console.log("Certificate clicked for hash:", imageHash);
        const img = allImages.find(i => i.image_hash === imageHash);
        const isRevoked = img ? Boolean(img.isRevoked) : false;
        const certData = {
            ...(img || { image_hash: imageHash }),
            isVerified: !isRevoked,
            isRevoked: isRevoked
        };
        try {
            if (typeof CertificateGenerator !== 'undefined' && typeof CertificateGenerator.downloadPDF === 'function') {
                CertificateGenerator.downloadPDF(certData);
            } else {
                const apiBase = (typeof getApiBase === 'function') ? getApiBase() : '';
                window.open(`${apiBase}/api/certificate/${imageHash}`, '_blank');
            }
        } catch (err) {
            console.warn("History cert download error, using backend:", err);
            const apiBase = (typeof getApiBase === 'function') ? getApiBase() : '';
            window.open(`${apiBase}/api/certificate/${imageHash}`, '_blank');
        }
    };

    // Copy hash (global function)
    window.copyHash = function(hash) {
        Utils.copyToClipboard(hash);
    };

    // Close modal
    function closeModal() {
        detailModal.classList.remove('show');
    }

    // Export to CSV
    function exportToCSV() {
        if (filteredImages.length === 0) {
            Utils.showToast('No Data', 'No images to export', 'warning');
            return;
        }
        
        const headers = ['Image Hash', 'Filename', 'Owner Address', 'Registration Date', 'Timestamp', 'IPFS CID'];
        const rows = filteredImages.map(img => [
            img.image_hash,
            img.filename,
            img.owner,
            img.registration_date,
            img.timestamp,
            img.ipfsCID || img.ipfs_cid || ''
        ]);
        
        let csv = headers.join(',') + '\n';
        csv += rows.map(row => row.map(cell => `"${cell}"`).join(',')).join('\n');
        
        const blob = new Blob([csv], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `blockchain_images_${new Date().toISOString().split('T')[0]}.csv`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        
        Utils.showToast('Exported!', 'Data exported to CSV', 'success');
    }
});
