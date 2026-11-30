// BlockVision 2.0 Unified API Client

export const API_BASE = '';

export function getAuthHeaders() {
  const token = localStorage.getItem('blockvision_token');
  return token ? { 'Authorization': `Bearer ${token}` } : {};
}

export const ApiService = {
  // Stats
  async getStats() {
    const res = await fetch(`${API_BASE}/api/stats`);
    return res.json();
  },

  // Networks
  async getNetworks() {
    const res = await fetch(`${API_BASE}/api/networks`);
    return res.json();
  },

  // Auth Endpoints
  async requestNonce(walletAddress) {
    const res = await fetch(`${API_BASE}/api/auth/nonce`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ wallet_address: walletAddress })
    });
    return res.json();
  },

  async walletLogin(walletAddress) {
    const res = await fetch(`${API_BASE}/api/auth/wallet-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ wallet_address: walletAddress })
    });
    return res.json();
  },

  async createGuest() {
    const res = await fetch(`${API_BASE}/api/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
    return res.json();
  },

  async guestLogin(guestId) {
    const res = await fetch(`${API_BASE}/api/auth/guest-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ guest_id: guestId })
    });
    return res.json();
  },

  // Upload
  async uploadImage(file, encrypt = false) {
    const formData = new FormData();
    formData.append('image', file);
    formData.append('encrypt', encrypt);
    const res = await fetch(`${API_BASE}/api/upload`, {
      method: 'POST',
      body: formData
    });
    return res.json();
  },

  async registerImage(imageHash, filename, ipfsCid = '') {
    const res = await fetch(`${API_BASE}/api/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders()
      },
      body: JSON.stringify({
        image_hash: imageHash,
        filename,
        ipfs_cid: ipfsCid
      })
    });
    return res.json();
  },

  async batchUpload(files) {
    const formData = new FormData();
    files.forEach(f => formData.append('images', f));
    const res = await fetch(`${API_BASE}/api/batch-upload`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: formData
    });
    return res.json();
  },

  async batchRegister(images) {
    const res = await fetch(`${API_BASE}/api/batch-register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders()
      },
      body: JSON.stringify({ images })
    });
    return res.json();
  },

  // Verification & Forensics
  async verifyImage(file) {
    const formData = new FormData();
    formData.append('image', file);
    const res = await fetch(`${API_BASE}/api/verify`, {
      method: 'POST',
      body: formData
    });
    return res.json();
  },

  async verifyHash(hash) {
    const res = await fetch(`${API_BASE}/api/verify-hash/${hash}`);
    return res.json();
  },

  async runForensics(file) {
    const formData = new FormData();
    formData.append('image', file);
    const res = await fetch(`${API_BASE}/api/forensics/audit`, {
      method: 'POST',
      body: formData
    });
    return res.json();
  },

  async getC2PAManifest(hash) {
    const res = await fetch(`${API_BASE}/api/c2pa/manifest/${hash}`);
    return res.json();
  },

  // History & Dashboard
  async getAllImages(page = 1, perPage = 20) {
    const res = await fetch(`${API_BASE}/api/all-images?page=${page}&per_page=${perPage}`);
    return res.json();
  },

  async getMyImages() {
    const res = await fetch(`${API_BASE}/api/my-images`, {
      headers: getAuthHeaders()
    });
    return res.json();
  },

  async getDashboard() {
    const res = await fetch(`${API_BASE}/api/dashboard`, {
      headers: getAuthHeaders()
    });
    return res.json();
  },

  async revokeImage(imageHash) {
    const res = await fetch(`${API_BASE}/api/revoke`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders()
      },
      body: JSON.stringify({ imageHash })
    });
    return res.json();
  },

  async transferOwnership(imageHash, newOwner) {
    const res = await fetch(`${API_BASE}/api/transfer`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders()
      },
      body: JSON.stringify({
        image_hash: imageHash,
        new_owner: newOwner
      })
    });
    return res.json();
  }
};
