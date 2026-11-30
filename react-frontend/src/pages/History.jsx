import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '../context/AuthContext';
import { ApiService } from '../services/api';
import { ClientStore } from '../services/state';
import { 
  History as HistoryIcon, 
  Search, 
  Download, 
  ExternalLink, 
  RefreshCw, 
  Copy, 
  Check, 
  ShieldAlert, 
  Share2, 
  Trash2, 
  X, 
  CheckCircle2, 
  Filter,
  User,
  Clock
} from 'lucide-react';

export const History = () => {
  const { currentIdentifier, isLoggedIn, openModal } = useAuth();

  // Instant hydration from local persistent store
  const [images, setImages] = useState(() => ClientStore.getAllImages());
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState('all'); // 'all' | 'mine' | 'revoked' | 'recent'
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedHash, setCopiedHash] = useState('');

  // Modals
  const [transferTarget, setTransferTarget] = useState(null);
  const [newOwnerInput, setNewOwnerInput] = useState('');
  const [transferLoading, setTransferLoading] = useState(false);
  const [transferMsg, setTransferMsg] = useState('');

  const [revokeTarget, setRevokeTarget] = useState(null);
  const [revokeLoading, setRevokeLoading] = useState(false);
  const [revokeMsg, setRevokeMsg] = useState('');

  // Network background sync
  const refreshHistory = async () => {
    setLoading(true);
    try {
      const res = await ApiService.getAllImages(1, 100);
      const incoming = res.images || res.data || [];
      if (Array.isArray(incoming) && incoming.length > 0) {
        const merged = ClientStore.merge(incoming);
        setImages(merged);
      }
    } catch (err) {
      console.warn('Network sync failed, keeping persistent local cache:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refreshHistory();
  }, []);

  // Filtered dataset
  const filteredImages = useMemo(() => {
    let list = [...images];

    // Tab filter
    if (activeTab === 'mine') {
      if (!currentIdentifier) return [];
      const myId = currentIdentifier.toLowerCase();
      list = list.filter(img => (img.owner || '').toLowerCase() === myId);
    } else if (activeTab === 'revoked') {
      list = list.filter(img => Boolean(img.isRevoked));
    } else if (activeTab === 'recent') {
      list.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    }

    // Search query filter
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(img => 
        (img.filename || '').toLowerCase().includes(q) ||
        (img.image_hash || '').toLowerCase().includes(q) ||
        (img.owner || '').toLowerCase().includes(q)
      );
    }

    return list;
  }, [images, activeTab, currentIdentifier, searchQuery]);

  const copyHash = (h) => {
    navigator.clipboard.writeText(h);
    setCopiedHash(h);
    setTimeout(() => setCopiedHash(''), 2000);
  };

  // Handle Transfer
  const handleTransferSubmit = async (e) => {
    e.preventDefault();
    if (!transferTarget || !newOwnerInput.trim()) return;
    setTransferLoading(true);
    setTransferMsg('');
    try {
      await ApiService.transferOwnership(transferTarget.image_hash, newOwnerInput.trim());
      // Update local item
      const updated = ClientStore.addOrUpdate({
        ...transferTarget,
        owner: newOwnerInput.trim()
      });
      setImages(ClientStore.getAllImages());
      setTransferMsg('Ownership successfully transferred on-chain!');
      setTimeout(() => {
        setTransferTarget(null);
        setNewOwnerInput('');
        setTransferMsg('');
      }, 1500);
    } catch (err) {
      setTransferMsg(err.message || 'Transfer failed.');
    } finally {
      setTransferLoading(false);
    }
  };

  // Handle Revoke
  const handleRevokeSubmit = async () => {
    if (!revokeTarget) return;
    setRevokeLoading(true);
    setRevokeMsg('');
    try {
      await ApiService.revokeImage(revokeTarget.image_hash);
      // Update local item
      ClientStore.addOrUpdate({
        ...revokeTarget,
        isRevoked: true,
        status: 'Revoked'
      });
      setImages(ClientStore.getAllImages());
      setRevokeMsg('Asset provenance successfully revoked.');
      setTimeout(() => {
        setRevokeTarget(null);
        setRevokeMsg('');
      }, 1500);
    } catch (err) {
      setRevokeMsg(err.message || 'Revocation failed.');
    } finally {
      setRevokeLoading(false);
    }
  };

  const formatDate = (ts) => {
    if (!ts) return 'Unknown date';
    const d = typeof ts === 'number' ? new Date(ts * 1000) : new Date(ts);
    return isNaN(d.getTime()) ? 'Recent' : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  };

  const formatShort = (str) => {
    if (!str) return '—';
    if (str.length <= 14) return str;
    return `${str.slice(0, 6)}...${str.slice(-4)}`;
  };

  return (
    <div className="container" style={{ padding: '40px 24px 80px 24px', maxWidth: '1100px' }}>
      {/* Title & Refresh */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '16px',
          marginBottom: '28px'
        }}
      >
        <div>
          <h1 style={{ fontSize: '28px', fontWeight: '800', color: '#fff', letterSpacing: '-0.02em' }}>
            Provenance Ledger History
          </h1>
          <p style={{ fontSize: '14px', color: 'var(--text-secondary)', marginTop: '4px' }}>
            Persisted on Ethereum Sepolia and cached locally across reloads.
          </p>
        </div>

        <button
          onClick={refreshHistory}
          disabled={loading}
          className="btn btn-outline"
          style={{ padding: '8px 16px', fontSize: '13px' }}
        >
          <RefreshCw size={15} className={loading ? 'spin' : ''} />
          {loading ? 'Syncing...' : 'Sync Ledger'}
        </button>
      </div>

      {/* Tabs & Search Filter */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '16px',
          marginBottom: '24px'
        }}
      >
        {/* Filter Tabs */}
        <div
          style={{
            display: 'flex',
            background: 'rgba(255, 255, 255, 0.04)',
            borderRadius: '12px',
            padding: '4px',
            border: '1px solid var(--border-color)'
          }}
        >
          {[
            { id: 'all', label: 'All Images' },
            { id: 'mine', label: 'My Images' },
            { id: 'revoked', label: 'Revoked' },
            { id: 'recent', label: 'Recent' }
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              style={{
                padding: '8px 16px',
                borderRadius: '8px',
                fontSize: '13px',
                fontWeight: '600',
                border: 'none',
                background: activeTab === tab.id ? 'var(--primary)' : 'transparent',
                color: activeTab === tab.id ? '#fff' : 'var(--text-secondary)',
                cursor: 'pointer',
                transition: 'all 0.15s ease'
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Search Input */}
        <div style={{ position: 'relative', minWidth: '260px' }}>
          <Search
            size={16}
            style={{
              position: 'absolute',
              left: '12px',
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--text-muted)'
            }}
          />
          <input
            type="text"
            placeholder="Search by filename, hash, or owner..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{
              width: '100%',
              padding: '9px 12px 9px 36px',
              borderRadius: '10px',
              background: 'rgba(255, 255, 255, 0.04)',
              border: '1px solid var(--border-color)',
              color: '#fff',
              fontSize: '13px',
              outline: 'none'
            }}
          />
        </div>
      </div>

      {/* Table Container */}
      <div className="glass-card" style={{ overflow: 'hidden' }}>
        {filteredImages.length === 0 ? (
          <div style={{ padding: '48px 24px', textAlign: 'center' }}>
            <HistoryIcon size={36} color="var(--text-muted)" style={{ marginBottom: '12px' }} />
            <div style={{ fontSize: '15px', fontWeight: '600', color: '#fff' }}>
              No images found in this view
            </div>
            <div style={{ fontSize: '13px', color: 'var(--text-muted)', marginTop: '4px' }}>
              {activeTab === 'mine' && !isLoggedIn
                ? 'Sign in to view your protected portfolio'
                : 'Upload an image in the Protect tab to register provenance.'}
            </div>
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-color)', background: 'rgba(255, 255, 255, 0.02)' }}>
                  <th style={{ padding: '14px 16px', color: 'var(--text-secondary)', fontWeight: '600' }}>Asset</th>
                  <th style={{ padding: '14px 16px', color: 'var(--text-secondary)', fontWeight: '600' }}>SHA-256 Hash</th>
                  <th style={{ padding: '14px 16px', color: 'var(--text-secondary)', fontWeight: '600' }}>Owner</th>
                  <th style={{ padding: '14px 16px', color: 'var(--text-secondary)', fontWeight: '600' }}>Date</th>
                  <th style={{ padding: '14px 16px', color: 'var(--text-secondary)', fontWeight: '600' }}>Status</th>
                  <th style={{ padding: '14px 16px', color: 'var(--text-secondary)', fontWeight: '600', textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredImages.map((img, idx) => {
                  const hash = img.image_hash || img.imageHash || '';
                  const isMine = currentIdentifier && (img.owner || '').toLowerCase() === currentIdentifier.toLowerCase();
                  const isRev = Boolean(img.isRevoked);

                  return (
                    <tr
                      key={hash || idx}
                      style={{
                        borderBottom: '1px solid var(--border-color)',
                        transition: 'background 0.15s ease'
                      }}
                      onMouseEnter={(e) => (e.currentTarget.style.background = 'rgba(255, 255, 255, 0.02)')}
                      onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                    >
                      {/* Asset & IPFS */}
                      <td style={{ padding: '14px 16px' }}>
                        <div style={{ fontWeight: '600', color: '#fff' }}>
                          {img.filename || 'asset.png'}
                        </div>
                        {img.ipfsCID && (
                          <a
                            href={`https://gateway.pinata.cloud/ipfs/${img.ipfsCID}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              fontSize: '11px',
                              color: '#fbbf24',
                              marginTop: '2px'
                            }}
                          >
                            IPFS: {formatShort(img.ipfsCID)}
                            <ExternalLink size={10} />
                          </a>
                        )}
                      </td>

                      {/* Hash */}
                      <td style={{ padding: '14px 16px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <span style={{ fontFamily: 'monospace', color: '#38bdf8' }}>
                            {formatShort(hash)}
                          </span>
                          <button
                            onClick={() => copyHash(hash)}
                            style={{
                              background: 'transparent',
                              border: 'none',
                              color: 'var(--text-muted)',
                              cursor: 'pointer',
                              padding: '2px'
                            }}
                          >
                            {copiedHash === hash ? <Check size={12} color="#10b981" /> : <Copy size={12} />}
                          </button>
                        </div>
                      </td>

                      {/* Owner */}
                      <td style={{ padding: '14px 16px' }}>
                        <span style={{ fontFamily: 'monospace', color: isMine ? '#34d399' : 'var(--text-secondary)' }}>
                          {isMine ? 'You' : formatShort(img.owner)}
                        </span>
                      </td>

                      {/* Date */}
                      <td style={{ padding: '14px 16px', color: 'var(--text-muted)' }}>
                        {formatDate(img.timestamp)}
                      </td>

                      {/* Status */}
                      <td style={{ padding: '14px 16px' }}>
                        <span
                          style={{
                            padding: '4px 8px',
                            borderRadius: '6px',
                            fontSize: '11px',
                            fontWeight: '600',
                            background: isRev ? 'rgba(239, 68, 68, 0.15)' : 'rgba(16, 185, 129, 0.15)',
                            color: isRev ? '#f87171' : '#34d399'
                          }}
                        >
                          {isRev ? 'Revoked' : 'Active'}
                        </span>
                      </td>

                      {/* Actions */}
                      <td style={{ padding: '14px 16px', textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                          <a
                            href={`/certificate/${hash}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn btn-outline"
                            style={{ padding: '6px 10px', fontSize: '11px' }}
                            title="Download Certificate"
                          >
                            <Download size={13} />
                            PDF
                          </a>

                          {isMine && !isRev && (
                            <>
                              <button
                                onClick={() => setTransferTarget(img)}
                                className="btn btn-outline"
                                style={{ padding: '6px 10px', fontSize: '11px', color: '#38bdf8' }}
                                title="Transfer Ownership"
                              >
                                <Share2 size={13} />
                              </button>

                              <button
                                onClick={() => setRevokeTarget(img)}
                                className="btn btn-outline"
                                style={{ padding: '6px 10px', fontSize: '11px', color: '#ef4444' }}
                                title="Revoke Provenance"
                              >
                                <Trash2 size={13} />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Transfer Ownership Modal */}
      {transferTarget && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0, 0, 0, 0.75)',
            backdropFilter: 'blur(6px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: '16px'
          }}
        >
          <div className="glass-card" style={{ maxWidth: '440px', width: '100%', padding: '24px', background: '#0d1322' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 style={{ fontSize: '17px', fontWeight: '700', color: '#fff' }}>Transfer Ownership</h3>
              <button onClick={() => setTransferTarget(null)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}>
                <X size={18} />
              </button>
            </div>

            <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '16px' }}>
              Transfer provenance rights of <strong style={{ color: '#fff' }}>{transferTarget.filename}</strong> to a new Ethereum address or guest ID.
            </p>

            <form onSubmit={handleTransferSubmit}>
              <div style={{ marginBottom: '16px' }}>
                <label style={{ fontSize: '12px', color: 'var(--text-muted)', display: 'block', marginBottom: '6px' }}>
                  New Owner Address / Guest ID
                </label>
                <input
                  type="text"
                  placeholder="0x... or guest_..."
                  value={newOwnerInput}
                  onChange={(e) => setNewOwnerInput(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    borderRadius: '8px',
                    background: 'rgba(255, 255, 255, 0.05)',
                    border: '1px solid var(--border-color)',
                    color: '#fff',
                    fontSize: '13px',
                    fontFamily: 'monospace'
                  }}
                />
              </div>

              {transferMsg && (
                <div style={{ fontSize: '12px', color: '#38bdf8', marginBottom: '12px' }}>
                  {transferMsg}
                </div>
              )}

              <div style={{ display: 'flex', gap: '10px' }}>
                <button
                  type="button"
                  onClick={() => setTransferTarget(null)}
                  className="btn btn-outline"
                  style={{ flex: 1 }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={transferLoading || !newOwnerInput.trim()}
                  className="btn btn-primary"
                  style={{ flex: 1 }}
                >
                  {transferLoading ? 'Transferring...' : 'Confirm Transfer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Revoke Confirmation Modal */}
      {revokeTarget && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0, 0, 0, 0.75)',
            backdropFilter: 'blur(6px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: '16px'
          }}
        >
          <div className="glass-card" style={{ maxWidth: '440px', width: '100%', padding: '24px', background: '#0d1322' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#ef4444' }}>
                <ShieldAlert size={20} />
                <h3 style={{ fontSize: '17px', fontWeight: '700' }}>Revoke Provenance</h3>
              </div>
              <button onClick={() => setRevokeTarget(null)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}>
                <X size={18} />
              </button>
            </div>

            <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '16px', lineHeight: '1.5' }}>
              Are you sure you want to revoke <strong style={{ color: '#fff' }}>{revokeTarget.filename}</strong>? Future verification audits will flag this image as officially revoked by the original owner.
            </p>

            {revokeMsg && (
              <div style={{ fontSize: '12px', color: '#ef4444', marginBottom: '12px' }}>
                {revokeMsg}
              </div>
            )}

            <div style={{ display: 'flex', gap: '10px' }}>
              <button
                type="button"
                onClick={() => setRevokeTarget(null)}
                className="btn btn-outline"
                style={{ flex: 1 }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleRevokeSubmit}
                disabled={revokeLoading}
                className="btn"
                style={{ flex: 1, background: '#ef4444', color: '#fff' }}
              >
                {revokeLoading ? 'Revoking...' : 'Yes, Revoke Asset'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
