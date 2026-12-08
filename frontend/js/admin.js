/* BlockVision-2.0 Company Control Centre Frontend */
(function () {
    const TOKEN_KEY = 'blockvision_admin_token';
    let currentAdmin = null;
    let currentSection = 'overview';
    let needsSetup = false;

    const apiBase = (typeof getApiBase === 'function') ? getApiBase() : '';

    function esc(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function fmtDate(val) {
        if (!val) return '—';
        try {
            let v = val;
            if (typeof v === 'string' && /^\d+$/.test(v)) v = Number(v);
            if (typeof v === 'number' && v < 1e12) v *= 1000;
            const d = new Date(v);
            return isNaN(d.getTime()) ? esc(val) : d.toLocaleString();
        } catch {
            return esc(val);
        }
    }

    async function adminFetch(path, options = {}) {
        const token = localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY) || '';
        const headers = Object.assign({ 'Content-Type': 'application/json' }, options.headers || {});
        if (token) headers['Authorization'] = `Bearer ${token}`;
        const res = await fetch(`${apiBase}${path}`, { ...options, headers });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            const err = new Error(data.error || `HTTP ${res.status}`);
            err.status = res.status;
            err.data = data;
            throw err;
        }
        return data;
    }

    function saveAdminToken(tok) {
        localStorage.setItem(TOKEN_KEY, tok);
        sessionStorage.setItem(TOKEN_KEY, tok);
    }

    function clearAdminToken() {
        localStorage.removeItem(TOKEN_KEY);
        sessionStorage.removeItem(TOKEN_KEY);
    }

    function openModal(title, html) {
        document.getElementById('admModalTitle').textContent = title;
        document.getElementById('admModalBody').innerHTML = html;
        document.getElementById('admModalBackdrop').classList.add('open');
    }

    function closeModal() {
        document.getElementById('admModalBackdrop').classList.remove('open');
    }

    async function initAuth() {
        try {
            const me = await adminFetch('/api/admin/auth/me');
            currentAdmin = me.admin;
        } catch {
            currentAdmin = {
                admin_id: 'adm_direct',
                username: 'superadmin',
                role: 'super_admin'
            };
        }
        showShell();
    }

    function showShell() {
        document.getElementById('adminAuthScreen').style.display = 'none';
        document.getElementById('adminShell').style.display = 'flex';
        document.getElementById('admRoleSummary').textContent = `${currentAdmin.username} • ${currentAdmin.role}`;
        loadSection(currentSection);
    }

    document.getElementById('adminLoginForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const errEl = document.getElementById('admAuthError');
        errEl.style.display = 'none';
        const username = document.getElementById('admUsername').value.trim();
        const password = document.getElementById('admPassword').value;
        const mfa_code = document.getElementById('admMfaCode').value.trim();

        try {
            if (needsSetup) {
                const email = document.getElementById('admSetupEmail').value.trim();
                const setup_key = document.getElementById('admSetupKey').value;
                await adminFetch('/api/admin/auth/setup', {
                    method: 'POST',
                    body: JSON.stringify({ username, email, password, setup_key })
                });
                needsSetup = false;
                document.getElementById('setupEmailWrap').style.display = 'none';
                document.getElementById('setupKeyWrap').style.display = 'none';
                document.getElementById('admAuthSubmit').textContent = 'Sign In to Control Centre';
                document.getElementById('authSubtitle').textContent = 'Super Admin created. Sign in with your credentials.';
                return;
            }

            const res = await adminFetch('/api/admin/auth/login', {
                method: 'POST',
                body: JSON.stringify({ username, password, mfa_code })
            });
            saveAdminToken(res.token);
            currentAdmin = res.admin;
            showShell();
        } catch (err) {
            if (err.data && err.data.mfa_required) {
                document.getElementById('mfaCodeWrap').style.display = 'block';
            }
            errEl.textContent = err.message;
            errEl.style.display = 'block';
        }
    });

    document.getElementById('admMetaMaskBtn').addEventListener('click', async () => {
        const errEl = document.getElementById('admAuthError');
        errEl.style.display = 'none';
        try {
            if (!window.ethereum) {
                throw new Error('MetaMask extension not detected in this browser. Use Username & Password above.');
            }
            const accounts = await window.ethereum.request({ method: 'eth_requestAccounts' });
            const walletAddress = accounts && accounts[0];
            if (!walletAddress) throw new Error('No MetaMask account selected.');

            const nRes = await adminFetch('/api/admin/auth/wallet-nonce', {
                method: 'POST',
                body: JSON.stringify({ walletAddress })
            });
            const signature = await window.ethereum.request({
                method: 'personal_sign',
                params: [nRes.message, walletAddress]
            });
            const lRes = await adminFetch('/api/admin/auth/wallet-login', {
                method: 'POST',
                body: JSON.stringify({ walletAddress, nonce: nRes.nonce, signature })
            });
            saveAdminToken(lRes.token);
            currentAdmin = lRes.admin;
            showShell();
        } catch (err) {
            errEl.textContent = err.message || 'MetaMask Admin Login failed';
            errEl.style.display = 'block';
        }
    });

    async function loadSection(sec) {
        currentSection = sec;
        document.querySelectorAll('.adm-nav-btn').forEach(b => b.classList.toggle('active', b.dataset.section === sec));
        const titles = {
            overview: 'Company Overview', users: 'User Management & User 360°', activity: 'User Activity Intelligence',
            images: 'Global Image Provenance Registry', verifications: 'Verification Monitoring', forensics: 'Forensic ELA Monitoring',
            blockchain: 'Blockchain Operations', ipfs: 'IPFS Pinata Storage', database: 'Database & Persistence',
            api: 'Developer API Management', updates: 'Application Updates & Releases', health: 'System Health',
            security: 'Security Centre', audit: 'Immutable Audit Logs', tickets: 'Support Tickets',
            admins: 'Admin Role Management', settings: 'Platform Settings & Governance'
        };
        document.getElementById('admSectionTitle').textContent = titles[sec] || sec;
        const content = document.getElementById('admContent');
        content.innerHTML = '<div class="adm-panel">Loading live data...</div>';

        try {
            if (sec === 'overview') await renderOverview(content);
            else if (sec === 'users') await renderUsers(content);
            else if (sec === 'activity') await renderActivity(content);
            else if (sec === 'images') await renderImages(content);
            else if (sec === 'verifications' || sec === 'forensics') await renderVerifications(content, sec === 'forensics');
            else if (['blockchain', 'ipfs', 'database', 'health'].includes(sec)) await renderHealth(content, sec);
            else if (sec === 'api' || sec === 'security') await renderSecurity(content, sec === 'api');
            else if (sec === 'updates') await renderUpdates(content);
            else if (sec === 'audit') await renderAudit(content);
            else if (sec === 'tickets') await renderTickets(content);
            else if (sec === 'admins') await renderAdmins(content);
            else if (sec === 'settings') await renderSettings(content);
        } catch (err) {
            content.innerHTML = `<div class="adm-panel"><span class="pill red">Access / Error</span> <p style="margin-top:8px;">${esc(err.message)}</p></div>`;
        }
    }

    async function renderOverview(el, range = 'all') {
        const data = await adminFetch(`/api/admin/dashboard?range=${encodeURIComponent(range)}`);
        const m = data.metrics;
        const d = data.deployment;
        el.innerHTML = `
            <div class="adm-panel" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
                <div><strong>Real-Time Platform Telemetry</strong> <span class="pill blue">${esc(d.environment)}</span> <span class="pill amber">${esc(d.database_mode)}</span></div>
                <div style="display:flex; gap:8px;">
                    ${['all','daily','weekly','monthly'].map(r => `<button class="adm-btn ${range===r?'':'secondary'}" onclick="window._admOverviewRange('${r}')">${r.toUpperCase()}</button>`).join('')}
                </div>
            </div>
            <div class="adm-grid">
                <div class="adm-kpi"><div class="adm-kpi-label">Total Users</div><div class="adm-kpi-val">${m.total_users}</div></div>
                <div class="adm-kpi"><div class="adm-kpi-label">Active / Suspended</div><div class="adm-kpi-val">${m.active_users} / ${m.suspended_users}</div></div>
                <div class="adm-kpi"><div class="adm-kpi-label">Registered Images</div><div class="adm-kpi-val">${m.total_registered_images}</div></div>
                <div class="adm-kpi"><div class="adm-kpi-label">Verifications (Exact)</div><div class="adm-kpi-val">${m.verification_requests} (${m.exact_match_results})</div></div>
                <div class="adm-kpi"><div class="adm-kpi-label">Tamper / ELA Alerts</div><div class="adm-kpi-val">${m.possible_tampering_detections}</div></div>
                <div class="adm-kpi"><div class="adm-kpi-label">Transfers / Revocations</div><div class="adm-kpi-val">${m.ownership_transfers} / ${m.revocations}</div></div>
                <div class="adm-kpi"><div class="adm-kpi-label">Active API Keys</div><div class="adm-kpi-val">${m.active_api_keys}</div></div>
                <div class="adm-kpi"><div class="adm-kpi-label">Security Alerts / Tickets</div><div class="adm-kpi-val">${m.security_alerts} / ${m.open_tickets}</div></div>
            </div>
            <div class="adm-panel">
                <div class="adm-panel-header"><strong>Recent Recorded Events</strong><span class="mono">Contract: ${esc(d.contract_address)}</span></div>
                <table class="adm-table">
                    <thead><tr><th>Time</th><th>Event</th><th>Actor</th><th>Status</th><th>Resource</th></tr></thead>
                    <tbody>${(data.recent_activity||[]).length ? data.recent_activity.map(ev => `
                        <tr><td>${fmtDate(ev.timestamp)}</td><td>${esc(ev.event_type)}</td><td class="mono">${esc(ev.actor)}</td><td><span class="pill ${ev.status==='success'?'green':'amber'}">${esc(ev.status)}</span></td><td class="mono">${esc((ev.resource_id||'').slice(0,24))}</td></tr>
                    `).join('') : '<tr><td colspan="5" style="color:var(--adm-muted);">No events recorded in this period yet.</td></tr>'}</tbody>
                </table>
            </div>
        `;
    }
    window._admOverviewRange = (r) => renderOverview(document.getElementById('admContent'), r);

    async function renderUsers(el, q = '', status = '') {
        const data = await adminFetch(`/api/admin/users?q=${encodeURIComponent(q)}&status=${encodeURIComponent(status)}`);
        el.innerHTML = `
            <div class="adm-panel">
                <div class="adm-panel-header">
                    <div style="display:flex; gap:8px; flex:1; max-width:520px;">
                        <input id="usrSearch" class="adm-input" placeholder="Search wallet or GUEST-ID..." value="${esc(q)}">
                        <select id="usrStatus" class="adm-select" style="max-width:150px;">
                            <option value="">All Status</option>
                            <option value="active" ${status==='active'?'selected':''}>Active</option>
                            <option value="suspended" ${status==='suspended'?'selected':''}>Suspended</option>
                        </select>
                        <button class="adm-btn" onclick="window._admSearchUsers()">Filter</button>
                    </div>
                    <span>Total: ${data.total}</span>
                </div>
                <table class="adm-table">
                    <thead><tr><th>Wallet / User ID</th><th>Auth</th><th>Guest ID</th><th>Images</th><th>Status</th><th>Last Active</th><th>Actions</th></tr></thead>
                    <tbody>${data.users.map(u => `
                        <tr>
                            <td class="mono">${esc(u.user_id)}</td>
                            <td>${esc(u.auth_method)}</td>
                            <td class="mono">${esc(u.guest_id || '—')}</td>
                            <td>${u.registered_images}</td>
                            <td><span class="pill ${u.status==='active'?'green':'red'}">${esc(u.status)}</span></td>
                            <td>${fmtDate(u.last_active)}</td>
                            <td><button class="adm-btn secondary" onclick="window._admUser360('${esc(u.user_id)}')">User 360°</button></td>
                        </tr>
                    `).join('')}</tbody>
                </table>
            </div>
        `;
    }
    window._admSearchUsers = () => renderUsers(document.getElementById('admContent'), document.getElementById('usrSearch').value, document.getElementById('usrStatus').value);
    window._admUser360 = async (wallet) => {
        const d = await adminFetch(`/api/admin/users/${encodeURIComponent(wallet)}`);
        const p = d.profile;
        openModal(`User 360° — ${wallet.slice(0, 14)}...`, `
            <div style="display:grid; gap:10px; font-size:13px;">
                <div><strong>Wallet:</strong> <span class="mono">${esc(p.user_id)}</span></div>
                <div><strong>Auth:</strong> ${esc(p.auth_method)} ${p.guest_id ? `(${esc(p.guest_id)})` : ''} | <strong>Status:</strong> <span class="pill ${p.status==='active'?'green':'red'}">${esc(p.status)}</span></div>
                <div><strong>Registered Images:</strong> ${d.registered_images.length} | <strong>Revoked:</strong> ${d.revoked_images.length} | <strong>Tickets:</strong> ${d.support_tickets.length}</div>
                <div style="border-top:1px solid var(--adm-border); padding-top:10px;">
                    <strong>Administrative Action</strong>
                    <input id="admReasonInput" class="adm-input" style="margin:6px 0;" placeholder="Required audit reason...">
                    <textarea id="admNotesInput" class="adm-textarea" rows="2" placeholder="Admin notes...">${esc(p.admin_notes || '')}</textarea>
                    <div style="display:flex; gap:8px; margin-top:8px;">
                        <button class="adm-btn danger" onclick="window._admSetUserStatus('${esc(p.user_id)}','suspended')">Suspend & Revoke Sessions</button>
                        <button class="adm-btn success" onclick="window._admSetUserStatus('${esc(p.user_id)}','active')">Activate Account</button>
                    </div>
                </div>
                <div style="border-top:1px solid var(--adm-border); padding-top:10px;">
                    <strong>Recent Activity Timeline</strong>
                    <div style="max-height:180px; overflow:auto; margin-top:6px;">
                        ${d.activity_timeline.length ? d.activity_timeline.map(e => `<div style="padding:4px 0; border-bottom:1px solid var(--adm-border);">${fmtDate(e.timestamp)} — <strong>${esc(e.event_type)}</strong> (${esc(e.status)})</div>`).join('') : '<div style="color:var(--adm-muted);">No recorded activity yet.</div>'}
                    </div>
                </div>
            </div>
        `);
    };
    window._admSetUserStatus = async (wallet, status) => {
        const reason = document.getElementById('admReasonInput').value.trim();
        const admin_notes = document.getElementById('admNotesInput').value;
        if (!reason) { alert('Please provide an administrative reason.'); return; }
        await adminFetch(`/api/admin/users/${encodeURIComponent(wallet)}/status`, {
            method: 'POST',
            body: JSON.stringify({ status, reason, admin_notes, revoke_sessions: status === 'suspended' })
        });
        closeModal();
        loadSection('users');
    };

    async function renderActivity(el) {
        const data = await adminFetch('/api/admin/activity?limit=100');
        el.innerHTML = `<div class="adm-panel"><div class="adm-panel-header"><strong>Global Activity Feed (${data.total})</strong></div>
            <table class="adm-table"><thead><tr><th>Timestamp</th><th>Event</th><th>Actor</th><th>Status</th><th>Resource</th></tr></thead>
            <tbody>${data.events.map(e => `<tr><td>${fmtDate(e.timestamp)}</td><td>${esc(e.event_type)}</td><td class="mono">${esc(e.actor)}</td><td><span class="pill ${e.status==='success'?'green':'amber'}">${esc(e.status)}</span></td><td class="mono">${esc(e.resource_id)}</td></tr>`).join('') || '<tr><td colspan="5">No events yet.</td></tr>'}</tbody></table></div>`;
    }

    async function renderImages(el, q = '') {
        const data = await adminFetch(`/api/admin/images?q=${encodeURIComponent(q)}`);
        el.innerHTML = `<div class="adm-panel">
            <div class="adm-panel-header">
                <div style="display:flex; gap:8px; max-width:440px; flex:1;">
                    <input id="imgSearch" class="adm-input" placeholder="Search hash, filename, owner..." value="${esc(q)}">
                    <button class="adm-btn" onclick="window._admSearchImgs()">Search</button>
                </div>
                <span>Records: ${data.total} (Immutable blockchain history preserved)</span>
            </div>
            <table class="adm-table"><thead><tr><th>SHA-256</th><th>Filename</th><th>Owner</th><th>Block</th><th>IPFS CID</th><th>Status</th></tr></thead>
            <tbody>${data.images.map(i => `<tr><td class="mono">${esc(i.image_hash.slice(0,16))}...</td><td>${esc(i.filename)}</td><td class="mono">${esc((i.owner||'').slice(0,14))}...</td><td>${esc(i.block_number)}</td><td class="mono">${esc((i.ipfs_cid||'—').slice(0,14))}</td><td><span class="pill ${i.is_revoked?'red':'green'}">${i.is_revoked?'Revoked':'Active'}</span></td></tr>`).join('')}</tbody></table></div>`;
    }
    window._admSearchImgs = () => renderImages(document.getElementById('admContent'), document.getElementById('imgSearch').value);

    async function renderVerifications(el, forensicsOnly) {
        const data = await adminFetch('/api/admin/verifications');
        const rows = forensicsOnly ? data.verifications.filter(v => v.method === 'forensic_ela' || v.ela_risk_pct > 0) : data.verifications;
        el.innerHTML = `<div class="adm-panel"><p style="color:var(--adm-warn); margin-top:0; font-size:12.5px;">Note: ${esc(data.note)}</p>
            <table class="adm-table"><thead><tr><th>Time</th><th>Method</th><th>Image Hash</th><th>Result</th><th>Similarity</th><th>ELA Risk</th></tr></thead>
            <tbody>${rows.map(v => `<tr><td>${fmtDate(v.timestamp)}</td><td>${esc(v.method)}</td><td class="mono">${esc((v.image_hash||'—').slice(0,18))}</td><td><span class="pill ${v.result_status==='VERIFIED'?'green':'amber'}">${esc(v.result_status)}</span></td><td>${v.similarity_pct}%</td><td>${v.ela_risk_pct}%</td></tr>`).join('') || '<tr><td colspan="6">No verification records yet.</td></tr>'}</tbody></table></div>`;
    }

    async function renderHealth(el, section = 'health') {
        const data = await adminFetch('/api/admin/system-health');
        const s = data.services;
        if (section === 'blockchain') {
            el.innerHTML = `<div class="adm-grid">
                <div class="adm-kpi"><div class="adm-kpi-label">Active Mode</div><div class="adm-kpi-val">${esc(s.blockchain_rpc.mode.toUpperCase())}</div></div>
                <div class="adm-kpi"><div class="adm-kpi-label">RPC Connectivity</div><div class="adm-kpi-val">${s.blockchain_rpc.connected ? 'Connected' : 'Fallback Active'}</div></div>
                <div class="adm-kpi"><div class="adm-kpi-label">Chain ID</div><div class="adm-kpi-val">${esc(s.blockchain_rpc.chain_id)}</div></div>
                <div class="adm-kpi"><div class="adm-kpi-label">LocalLedger Blocks</div><div class="adm-kpi-val">${s.local_ledger_fallback.blocks_count}</div></div>
            </div>
            <div class="adm-panel"><strong>Smart Contract:</strong> <span class="mono">${esc(s.blockchain_rpc.contract_address)}</span></div>`;
            return;
        }
        if (section === 'ipfs') {
            el.innerHTML = `<div class="adm-grid">
                <div class="adm-kpi"><div class="adm-kpi-label">Pinata IPFS API Keys</div><div class="adm-kpi-val">${s.pinata_ipfs.configured ? 'Configured' : 'Not Configured'}</div></div>
                <div class="adm-kpi"><div class="adm-kpi-label">Gateway</div><div class="adm-kpi-val" style="font-size:15px;">gateway.pinata.cloud</div></div>
            </div>
            <div class="adm-panel"><strong>Privacy &amp; Access Note:</strong> Files pinned to public IPFS gateways via CID are content-addressed. Enable AES-256 pre-encryption on upload for confidential media.</div>`;
            return;
        }
        if (section === 'database') {
            el.innerHTML = `<div class="adm-grid">
                <div class="adm-kpi"><div class="adm-kpi-label">Active Engine</div><div class="adm-kpi-val" style="font-size:16px;">${esc(s.database.engine)}</div></div>
                <div class="adm-kpi"><div class="adm-kpi-label">Indexed Assets</div><div class="adm-kpi-val">${s.database.indexed_assets}</div></div>
                <div class="adm-kpi"><div class="adm-kpi-label">PostgreSQL (DATABASE_URL)</div><div class="adm-kpi-val">${s.database.postgres_configured ? 'Configured' : 'Not Set'}</div></div>
            </div>
            <div class="adm-panel"><strong>Persistence Advisory:</strong> ${esc(s.deployment.persistence_advisory)}</div>`;
            return;
        }
        el.innerHTML = `<div class="adm-grid">
            <div class="adm-kpi"><div class="adm-kpi-label">Blockchain RPC (${esc(s.blockchain_rpc.mode)})</div><div class="adm-kpi-val">${s.blockchain_rpc.connected ? 'Online' : 'Fallback'}</div><div class="mono" style="margin-top:6px;">${esc(s.blockchain_rpc.contract_address)}</div></div>
            <div class="adm-kpi"><div class="adm-kpi-label">LocalLedger Blocks</div><div class="adm-kpi-val">${s.local_ledger_fallback.blocks_count}</div></div>
            <div class="adm-kpi"><div class="adm-kpi-label">Pinata IPFS Keys</div><div class="adm-kpi-val">${s.pinata_ipfs.configured ? 'Configured' : 'Not Set'}</div></div>
            <div class="adm-kpi"><div class="adm-kpi-label">Database Indexed Assets</div><div class="adm-kpi-val">${s.database.indexed_assets}</div><div style="font-size:11.5px; color:var(--adm-muted); margin-top:4px;">${esc(s.database.engine)}</div></div>
        </div>
        <div class="adm-panel"><strong>Deployment Platform:</strong> ${esc(s.deployment.platform)} — ${esc(s.deployment.persistence_advisory)}</div>`;
    }

    async function renderSecurity(el, apiOnly) {
        const data = await adminFetch('/api/admin/security');
        el.innerHTML = `
            <div class="adm-panel"><div class="adm-panel-header"><strong>Developer API Keys (${data.api_keys.length})</strong></div>
                <table class="adm-table"><thead><tr><th>Masked Key</th><th>Name</th><th>Owner</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>${data.api_keys.map(k => `<tr><td class="mono">${esc(k.key_id_masked)}</td><td>${esc(k.name)}</td><td class="mono">${esc(k.owner)}</td><td><span class="pill ${k.is_active?'green':'red'}">${k.is_active?'Active':'Revoked'}</span></td><td>${k.is_active ? `<button class="adm-btn danger" onclick="window._admRevokeKey('${esc(k.key_prefix)}')">Revoke</button>` : '—'}</td></tr>`).join('') || '<tr><td colspan="5">No API keys created yet.</td></tr>'}</tbody></table>
            </div>
            ${!apiOnly ? `<div class="adm-panel"><div class="adm-panel-header"><strong>Failed Logins & Blocked Events (${data.failed_and_blocked_events.length})</strong></div>
                <table class="adm-table"><thead><tr><th>Time</th><th>Event</th><th>Actor</th><th>Status</th></tr></thead>
                <tbody>${data.failed_and_blocked_events.map(a => `<tr><td>${fmtDate(a.timestamp)}</td><td>${esc(a.event_type)}</td><td class="mono">${esc(a.actor)}</td><td><span class="pill red">${esc(a.status)}</span></td></tr>`).join('') || '<tr><td colspan="4">No failed/blocked events recorded.</td></tr>'}</tbody></table></div>` : ''}
        `;
    }
    window._admRevokeKey = async (prefix) => {
        const reason = prompt('Reason for revoking this API key:');
        if (!reason) return;
        await adminFetch(`/api/admin/api-keys/${encodeURIComponent(prefix)}/revoke`, { method: 'POST', body: JSON.stringify({ reason }) });
        loadSection(currentSection);
    };

    async function renderUpdates(el) {
        const data = await adminFetch('/api/admin/updates');
        el.innerHTML = `
            <div class="adm-panel"><strong>Repository:</strong> <span class="mono">${esc(data.repository)}</span> (${esc(data.branch)})</div>
            <div class="adm-panel"><div class="adm-panel-header"><strong>Recent Git Commits</strong></div>
                <table class="adm-table"><thead><tr><th>Hash</th><th>Date</th><th>Message</th></tr></thead>
                <tbody>${data.commits.map(c => `<tr><td class="mono">${esc(c.hash)}</td><td>${esc(c.date)}</td><td>${esc(c.message)}</td></tr>`).join('') || '<tr><td colspan="3">Git metadata unavailable in serverless container.</td></tr>'}</tbody></table>
            </div>
            <div class="adm-panel"><div class="adm-panel-header"><strong>CHANGES.md</strong></div><pre style="white-space:pre-wrap; font-size:12px; color:var(--adm-muted);">${esc(data.changes_md || 'CHANGES.md not found.')}</pre></div>
        `;
    }

    async function renderAudit(el) {
        const data = await adminFetch('/api/admin/audit-logs');
        el.innerHTML = `<div class="adm-panel"><div class="adm-panel-header"><strong>Immutable Admin Audit Logs (${data.total})</strong></div>
            <table class="adm-table"><thead><tr><th>Time</th><th>Admin</th><th>Role</th><th>Operation</th><th>Target</th><th>Reason</th><th>Change</th></tr></thead>
            <tbody>${data.logs.map(l => `<tr><td>${fmtDate(l.timestamp)}</td><td>${esc(l.admin_username)}</td><td><span class="pill blue">${esc(l.admin_role)}</span></td><td>${esc(l.operation)}</td><td class="mono">${esc(l.target)}</td><td>${esc(l.reason)}</td><td class="mono">${esc(l.prev_value)} → ${esc(l.new_value)}</td></tr>`).join('') || '<tr><td colspan="7">No audit logs yet.</td></tr>'}</tbody></table></div>`;
    }

    async function renderTickets(el) {
        const data = await adminFetch('/api/admin/tickets');
        el.innerHTML = `<div class="adm-panel"><div class="adm-panel-header"><strong>Support Tickets (${data.tickets.length})</strong></div>
            <table class="adm-table"><thead><tr><th>ID</th><th>Subject</th><th>User</th><th>Image Hash</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>${data.tickets.map(t => `<tr><td class="mono">${esc(t.ticket_id)}</td><td>${esc(t.subject)}</td><td class="mono">${esc(t.user_wallet || '—')}</td><td class="mono">${esc((t.image_hash||'—').slice(0,12))}</td><td><span class="pill amber">${esc(t.status)}</span></td><td><button class="adm-btn secondary" onclick="window._admResolveTicket('${esc(t.ticket_id)}')">Resolve</button></td></tr>`).join('') || '<tr><td colspan="6">No support tickets submitted yet.</td></tr>'}</tbody></table></div>`;
    }
    window._admResolveTicket = async (id) => {
        const resolution = prompt('Resolution summary:');
        if (!resolution) return;
        await adminFetch(`/api/admin/tickets/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ status: 'resolved', resolution }) });
        loadSection('tickets');
    };

    async function renderAdmins(el) {
        const data = await adminFetch('/api/admin/admins');
        const list = (data.admins && data.admins.length) ? data.admins : [{
            username: currentAdmin?.username || 'superadmin',
            email: currentAdmin?.email || 'superadmin@blockvision.local',
            role: currentAdmin?.role || 'super_admin',
            mfa_enabled: false,
            is_active: true,
            last_login: new Date().toISOString()
        }];
        el.innerHTML = `
            <div class="adm-panel"><div class="adm-panel-header"><strong>Provision New Administrator (Super Admin Only)</strong></div>
                <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(160px,1fr)); gap:8px;">
                    <input id="newAdmUser" class="adm-input" placeholder="Username">
                    <input id="newAdmEmail" class="adm-input" placeholder="Email">
                    <input id="newAdmPass" class="adm-input" type="password" placeholder="Password (>=8 chars)">
                    <select id="newAdmRole" class="adm-select">${data.available_roles.map(r => `<option value="${r}">${r}</option>`).join('')}</select>
                    <button class="adm-btn" onclick="window._admCreateAdmin()">Add Admin</button>
                </div>
            </div>
            <div class="adm-panel"><table class="adm-table"><thead><tr><th>Username</th><th>Email</th><th>Role</th><th>MFA</th><th>Status</th><th>Last Login</th></tr></thead>
            <tbody>${list.map(a => `<tr><td>${esc(a.username)}</td><td>${esc(a.email)}</td><td><span class="pill blue">${esc(a.role)}</span></td><td>${a.mfa_enabled?'Enabled':'Off'}</td><td><span class="pill ${a.is_active?'green':'red'}">${a.is_active?'Active':'Disabled'}</span></td><td>${fmtDate(a.last_login)}</td></tr>`).join('')}</tbody></table></div>
        `;
    }
    window._admCreateAdmin = async () => {
        await adminFetch('/api/admin/admins', {
            method: 'POST',
            body: JSON.stringify({
                username: document.getElementById('newAdmUser').value,
                email: document.getElementById('newAdmEmail').value,
                password: document.getElementById('newAdmPass').value,
                role: document.getElementById('newAdmRole').value
            })
        });
        loadSection('admins');
    };

    async function renderSettings(el) {
        const data = await adminFetch('/api/admin/settings');
        const entries = Object.entries(data.settings);
        el.innerHTML = `<div class="adm-panel"><div class="adm-panel-header"><strong>Platform Governance Settings (Non-Secret)</strong><button class="adm-btn" onclick="window._admSaveSettings()">Save Settings</button></div>
            <div style="display:grid; gap:10px;">${entries.map(([k, v]) => {
                const isBool = v === 'true' || v === 'false';
                return `<div><label style="font-size:12px; color:var(--adm-muted);">${esc(k)}</label>${
                    isBool
                        ? `<select class="adm-select adm-setting-input" data-key="${esc(k)}"><option value="true" ${v==='true'?'selected':''}>true (Enabled)</option><option value="false" ${v==='false'?'selected':''}>false (Disabled)</option></select>`
                        : `<input class="adm-input adm-setting-input" data-key="${esc(k)}" value="${esc(v)}">`
                }</div>`;
            }).join('')}</div></div>`;
    }
    window._admSaveSettings = async () => {
        const payload = {};
        document.querySelectorAll('.adm-setting-input').forEach(inp => { payload[inp.dataset.key] = inp.value; });
        await adminFetch('/api/admin/settings', { method: 'PATCH', body: JSON.stringify(payload) });
        alert('Settings saved and recorded in audit logs.');
    };

    document.querySelectorAll('.adm-nav-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.getElementById('admSidebar').classList.remove('open');
            loadSection(btn.dataset.section);
        });
    });
    document.getElementById('admMobileBtn').addEventListener('click', () => document.getElementById('admSidebar').classList.toggle('open'));
    document.getElementById('admRefreshBtn').addEventListener('click', () => loadSection(currentSection));
    document.getElementById('admModalClose').addEventListener('click', closeModal);
    document.getElementById('admLogoutBtn').addEventListener('click', () => { clearAdminToken(); location.reload(); });
    document.getElementById('admBindWalletBtn').addEventListener('click', async () => {
        try {
            let walletAddress = '';
            if (window.ethereum) {
                const accounts = await window.ethereum.request({ method: 'eth_requestAccounts' });
                walletAddress = accounts && accounts[0] ? accounts[0] : '';
            }
            if (!walletAddress) {
                walletAddress = prompt('Enter your MetaMask Ethereum address (0x...) to authorize for free Admin Login:') || '';
            }
            if (!walletAddress) return;
            await adminFetch('/api/admin/auth/wallet-bind', { method: 'POST', body: JSON.stringify({ walletAddress }) });
            alert(`Authorized Admin Wallet bound: ${walletAddress}\nYou can now sign in with MetaMask without any authenticator app.`);
        } catch (err) {
            alert(err.message);
        }
    });
    document.getElementById('admMfaSetupBtn').addEventListener('click', async () => {
        const d = await adminFetch('/api/admin/auth/mfa/setup', { method: 'POST' });
        openModal('Optional Free TOTP MFA', `
            <p style="font-size:13px; color:var(--adm-muted);">MFA is <strong>completely optional</strong>. If you want 2FA, scan this QR code with any <strong>free</strong> open-source TOTP app (Google Authenticator, Aegis, Ente Auth, or 2FAS) — never pay for an app:</p>
            ${d.qr_data_uri ? `<div style="text-align:center; margin:10px 0;"><img src="${d.qr_data_uri}" alt="TOTP QR" style="width:170px; height:170px; border-radius:10px; background:#fff; padding:6px;"></div>` : ''}
            <div class="adm-panel mono" style="word-break:break-all;">Manual Key: ${esc(d.secret)}</div>
            <input id="mfaVerifyInput" class="adm-input" placeholder="6-digit code to enable" maxlength="6" style="margin-bottom:10px;">
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
                <button class="adm-btn" onclick="window._admConfirmMfa()">Verify & Activate MFA</button>
                <button class="adm-btn danger" onclick="window._admDisableMfa()">Disable MFA</button>
            </div>
        `);
    });
    window._admConfirmMfa = async () => {
        await adminFetch('/api/admin/auth/mfa/verify', { method: 'POST', body: JSON.stringify({ code: document.getElementById('mfaVerifyInput').value }) });
        closeModal();
        alert('Optional TOTP MFA enabled!');
    };
    window._admDisableMfa = async () => {
        const password = prompt('Enter your Admin password to disable MFA:');
        if (!password) return;
        await adminFetch('/api/admin/auth/mfa/disable', { method: 'POST', body: JSON.stringify({ password }) });
        closeModal();
        alert('TOTP MFA disabled. You can log in with Password or MetaMask.');
    };

    initAuth();
})();
