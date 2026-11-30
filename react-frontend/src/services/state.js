// BlockVision Client-side Persistent State Manager
const CACHE_KEY = 'blockvision_image_cache';

export const ClientStore = {
  getAllImages() {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  },

  saveAllImages(images) {
    try {
      if (!Array.isArray(images)) return;
      localStorage.setItem(CACHE_KEY, JSON.stringify(images.slice(0, 300)));
    } catch (e) {
      console.warn('Failed to save to localStorage:', e);
    }
  },

  addOrUpdate(record) {
    if (!record || (!record.image_hash && !record.imageHash)) return null;
    const hash = (record.image_hash || record.imageHash).toLowerCase();
    const images = this.getAllImages();
    const ts = record.timestamp || Math.floor(Date.now() / 1000);
    const normalized = {
      image_hash: hash,
      filename: record.filename || record.fileName || record.file_name || 'asset.png',
      owner: (record.owner || '').toLowerCase(),
      timestamp: ts,
      registration_date: record.registration_date || new Date(ts * 1000).toISOString(),
      ipfsCID: record.ipfsCID || record.ipfs_cid || '',
      ipfsUrl: record.ipfsUrl || (record.ipfsCID ? `https://gateway.pinata.cloud/ipfs/${record.ipfsCID}` : ''),
      isRevoked: Boolean(record.isRevoked),
      status: record.isRevoked ? 'Revoked' : 'Active',
      transaction_hash: record.transaction_hash || record.tx_hash || ''
    };

    const existingIndex = images.findIndex(img => (img.image_hash || '').toLowerCase() === hash);
    if (existingIndex >= 0) {
      images[existingIndex] = { ...images[existingIndex], ...normalized };
    } else {
      images.unshift(normalized);
    }

    this.saveAllImages(images);
    return normalized;
  },

  merge(incomingImages) {
    if (!Array.isArray(incomingImages) || incomingImages.length === 0) return this.getAllImages();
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
      const normalized = {
        image_hash: h,
        filename: item.filename || item.fileName || item.file_name || existing.filename || 'asset.png',
        owner: (item.owner || existing.owner || '').toLowerCase(),
        timestamp: ts,
        registration_date: item.registration_date || existing.registration_date || new Date(ts * 1000).toISOString(),
        ipfsCID: item.ipfsCID || item.ipfs_cid || existing.ipfsCID || '',
        ipfsUrl: item.ipfsUrl || existing.ipfsUrl || (item.ipfsCID ? `https://gateway.pinata.cloud/ipfs/${item.ipfsCID}` : ''),
        isRevoked: typeof item.isRevoked !== 'undefined' ? Boolean(item.isRevoked) : Boolean(existing.isRevoked),
        status: item.status || (item.isRevoked ? 'Revoked' : (existing.status || 'Active')),
        transaction_hash: item.transaction_hash || item.tx_hash || existing.transaction_hash || ''
      };
      map.set(h, normalized);
    }

    const merged = Array.from(map.values()).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    this.saveAllImages(merged);
    return merged;
  },

  getUserImages(wallet) {
    if (!wallet) return [];
    const w = wallet.toLowerCase();
    return this.getAllImages().filter(img => (img.owner || '').toLowerCase() === w);
  },

  getRecent(limit = 10) {
    return this.getAllImages().slice(0, limit);
  }
};
