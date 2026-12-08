// BlockVision-2.0 Dashboard JavaScript
// Handles system stats, personal wallet analytics, and recent registrations

document.addEventListener('DOMContentLoaded', async () => {
    const statTotalImages = document.getElementById('statTotalImages');
    const statVerifiedImages = document.getElementById('statVerifiedImages');
    const statRevokedImages = document.getElementById('statRevokedImages');
    const statTotalOwners = document.getElementById('statTotalOwners');
    const recentImagesTableBody = document.getElementById('recentImagesTableBody');
    const refreshDashboardBtn = document.getElementById('refreshDashboard');

    const userWalletAddressDisplay = document.getElementById('userWalletAddressDisplay');
    const userWalletAction = document.getElementById('userWalletAction');
    const userStatsGrid = document.getElementById('userStatsGrid');
    const myTotalStat = document.getElementById('myTotalStat');
    const myActiveStat = document.getElementById('myActiveStat');
    const myRevokedStat = document.getElementById('myRevokedStat');
    const myTransferredStat = document.getElementById('myTransferredStat');

    // Modal elements
    const detailModal = document.getElementById('detailModal');
    const modalOverlay = document.getElementById('modalOverlay');
    const closeModalBtn = document.getElementById('closeModal');
    const modalBody = document.getElementById('modalBody');

    let recentImagesList = [];

    // Initialize
    await loadAllDashboardData();

    // Event listeners
    if (refreshDashboardBtn) {
        refreshDashboardBtn.addEventListener('click', async () => {
            Utils.showToast('Refreshing', 'Updating blockchain metrics...', 'info');
            await loadAllDashboardData();
        });
    }

    if (closeModalBtn) closeModalBtn.addEventListener('click', closeModal);
    if (modalOverlay) modalOverlay.addEventListener('click', closeModal);

    window.addEventListener('auth:login', async () => {
        await loadAllDashboardData();
    });

    window.addEventListener('auth:logout', () => {
        updateUserSection(false);
    });

    async function loadAllDashboardData() {
        // 1. Immediately hydrate from StateManager so recent section is never blank on refresh
        if (typeof StateManager !== 'undefined') {
            const cachedRecent = StateManager.getRecentImages(5);
            if (cachedRecent && cachedRecent.length > 0) {
                recentImagesList = cachedRecent;
                renderRecentImages(recentImagesList);
            }
        }
        await loadPublicStats();
        await loadUserDashboard();
    }

    // Load Public System Stats from /api/stats
    async function loadPublicStats() {
        try {
            const data = await API.getStats();
            if (data && data.success !== false) {
                const total = data.totalImages ?? data.total_images_registered ?? 0;
                const active = data.totalActive ?? (total - (data.totalRevoked || 0));
                const verified = data.totalVerified ?? active;
                const revoked = data.totalRevoked ?? 0;
                const owners = data.totalOwners ?? (data.account_address ? 1 : 0);

                if (statTotalImages) statTotalImages.textContent = total;
                if (statVerifiedImages) statVerifiedImages.textContent = verified;
                if (statRevokedImages) statRevokedImages.textContent = revoked;
                if (statTotalOwners) statTotalOwners.textContent = owners;

                let serverRecent = data.recentImages || [];
                if (typeof StateManager !== 'undefined' && serverRecent.length > 0) {
                    StateManager.mergeImages(serverRecent);
                    recentImagesList = StateManager.getRecentImages(5);
                } else if (serverRecent.length > 0) {
                    recentImagesList = serverRecent;
                }
                renderRecentImages(recentImagesList);
            } else if (recentImagesList.length === 0) {
                renderRecentImages([]);
            }
        } catch (err) {
            console.error('Failed to load public stats:', err);
            if (recentImagesList.length === 0) {
                renderRecentImages([]);
            }
            Utils.showToast('Error', 'Failed to fetch network statistics', 'error');
        }
    }

    // Load User Personal Stats from /api/dashboard
    async function loadUserDashboard() {
        const wallet = ((typeof Auth !== 'undefined' && Auth.isLoggedIn()) ? Auth.getWallet() : '') || localStorage.getItem('blockvision_wallet') || '';
        if (!wallet) {
            updateUserSection(false);
            return;
        }

        updateUserSection(true, wallet);

        let localTotal = 0, localActive = 0, localRevoked = 0;
        if (typeof StateManager !== 'undefined') {
            const myImgs = StateManager.getUserImages(wallet);
            if (myImgs.length > 0) {
                localTotal = myImgs.length;
                localRevoked = myImgs.filter(i => i.isRevoked).length;
                localActive = localTotal - localRevoked;
                if (myTotalStat) myTotalStat.textContent = localTotal;
                if (myActiveStat) myActiveStat.textContent = localActive;
                if (myRevokedStat) myRevokedStat.textContent = localRevoked;
            }
        }

        try {
            const userStats = await API.getDashboard();
            if (userStats && userStats.success) {
                const srvTotal = userStats.myTotal ?? 0;
                const srvActive = userStats.myActive ?? 0;
                const srvRevoked = userStats.myRevoked ?? 0;
                if (myTotalStat) myTotalStat.textContent = Math.max(localTotal, srvTotal);
                if (myActiveStat) myActiveStat.textContent = Math.max(localActive, srvActive);
                if (myRevokedStat) myRevokedStat.textContent = Math.max(localRevoked, srvRevoked);
                if (myTransferredStat) myTransferredStat.textContent = userStats.myTransferred ?? 0;
            }
        } catch (err) {
            console.warn('Dashboard personal stats not available (auth issue):', err);
        }
    }

    function updateUserSection(isLoggedIn, wallet = '') {
        if (!userWalletAddressDisplay) return;

        if (isLoggedIn && wallet) {
            const loginType = (typeof Auth !== 'undefined' && Auth.getLoginType) ? Auth.getLoginType() : 'metamask';
            const guestId = (typeof Auth !== 'undefined' && typeof Auth.getGuestId === 'function') ? Auth.getGuestId() : (localStorage.getItem('blockvision_guest_id') || '');

            let badgeHtml = '';
            if (loginType === 'guest') {
                badgeHtml = `Signed in as Guest: <strong style="color: #f59e0b;">${guestId || 'Guest Demo'}</strong> (<span style="font-family: monospace;">${Utils.formatAddress(wallet)}</span>)`;
            } else {
                badgeHtml = `Connected Wallet: <strong style="color: var(--primary);">${Utils.formatAddress(wallet)}</strong> (${wallet})`;
            }

            userWalletAddressDisplay.innerHTML = badgeHtml;
            if (userWalletAction) {
                userWalletAction.innerHTML = `
                    <button class="btn btn-secondary" style="font-size: 12px; padding: 4px 10px;" onclick="Auth.logout()">Log Out</button>
                `;
            }
            if (userStatsGrid) userStatsGrid.style.display = 'grid';
        } else {
            userWalletAddressDisplay.textContent = 'Not signed in. Connect your MetaMask wallet or continue with Guest ID.';
            if (userWalletAction) {
                userWalletAction.innerHTML = `
                    <button class="btn btn-primary" style="font-size: 13px; padding: 6px 14px;" onclick="Auth.openLoginModal()">Sign In / Connect</button>
                `;
            }
            if (userStatsGrid) userStatsGrid.style.display = 'none';
        }
    }

    // Render Recent Images Table
    function renderRecentImages(images) {
        if (!recentImagesTableBody) return;

        if (!images || images.length === 0) {
            recentImagesTableBody.innerHTML = `
                <tr>
                    <td colspan="7" style="text-align: center; padding: 2.5rem; color: var(--text-muted);">
                        No registered images found on the network yet.
                    </td>
                </tr>
            `;
            return;
        }

        recentImagesTableBody.innerHTML = images.map(img => {
            const isRevoked = Boolean(img.isRevoked);
            const cid = img.ipfsCID || img.ipfs_cid || '';
            const ipfsLink = img.ipfsUrl || (cid ? `https://gateway.pinata.cloud/ipfs/${cid}` : '');

            return `
                <tr class="${isRevoked ? 'revoked-row' : ''}">
                    <td>
                        <div class="image-thumbnail">
                            <img src="${(typeof getApiBase === 'function' ? getApiBase() : '')}/api/image/${img.image_hash}" 
                                 alt="${img.filename || 'Image'}" 
                                 loading="lazy"
                                 onerror="this.onerror=null;this.src='data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2248%22 height=%2248%22%3E%3Crect fill=%22%23e8e8ed%22 width=%2248%22 height=%2248%22/%3E%3C/svg%3E'">
                        </div>
                    </td>
                    <td data-label="Fingerprint">
                        <div class="hash-cell" title="${img.image_hash}">
                            ${img.image_hash.slice(0, 16)}...
                        </div>
                    </td>
                    <td data-label="Name" class="name-cell">${img.filename || 'Unknown'}</td>
                    <td data-label="Owner">
                        <div class="owner-cell" title="${img.owner}">
                            ${Utils.formatAddress(img.owner)}
                        </div>
                    </td>
                    <td data-label="Status" class="status-cell">
                        ${isRevoked 
                            ? '<span class="status-pill status-revoked" style="display:inline-block; padding: 2px 8px; border-radius: 12px; font-size: 11px; font-weight: 600; background: rgba(255, 59, 48, 0.15); color: #ff3b30; border: 1px solid rgba(255, 59, 48, 0.3);">Revoked</span>' 
                            : '<span class="status-pill status-active" style="display:inline-block; padding: 2px 8px; border-radius: 12px; font-size: 11px; font-weight: 600; background: rgba(52, 199, 89, 0.15); color: #34c759; border: 1px solid rgba(52, 199, 89, 0.3);">Active</span>'}
                    </td>
                    <td data-label="Date" class="date-cell">${img.timestamp ? Utils.formatDate(img.timestamp) : (img.registration_date || 'N/A')}</td>
                    <td data-label="IPFS" class="ipfs-cell">
                        ${cid 
                            ? `<a href="${ipfsLink}" target="_blank" rel="noopener noreferrer" style="color: var(--primary); text-decoration: underline; font-weight: 600;">View IPFS</a>` 
                            : '<span style="color: var(--text-muted);">-</span>'}
                    </td>
                </tr>
            `;
        }).join('');
    }

    function closeModal() {
        if (detailModal) detailModal.classList.remove('show');
    }
});
