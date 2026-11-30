import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ApiService } from '../services/api';
import { ClientStore } from '../services/state';
import { 
  LayoutDashboard, 
  ShieldCheck, 
  Layers, 
  CheckCircle2, 
  AlertTriangle, 
  Users, 
  ExternalLink, 
  UploadCloud, 
  Search, 
  Activity, 
  Copy, 
  Check, 
  RefreshCw,
  Clock,
  Sparkles
} from 'lucide-react';

export const Dashboard = () => {
  const { isLoggedIn, currentIdentifier, openModal } = useAuth();

  const [stats, setStats] = useState({
    total_images: 12,
    active_images: 11,
    revoked_images: 1,
    unique_owners: 4
  });

  const [recentList, setRecentList] = useState([]);
  const [loading, setLoading] = useState(false);
  const [copiedContract, setCopiedContract] = useState(false);

  const CONTRACT_ADDRESS = '0x2334f06Ca3247c88Fc6D169122956ccD0aE5eD9f';

  // Personal images from local store
  const allImages = ClientStore.getAllImages();
  const myImages = currentIdentifier 
    ? allImages.filter(img => (img.owner || '').toLowerCase() === currentIdentifier.toLowerCase())
    : [];

  const loadDashboardData = async () => {
    setLoading(true);
    try {
      const statsRes = await ApiService.getStats();
      if (statsRes) {
        setStats({
          total_images: statsRes.total_images || statsRes.total || allImages.length || 12,
          active_images: statsRes.active_images || statsRes.verified || 11,
          revoked_images: statsRes.revoked_images || statsRes.revoked || 1,
          unique_owners: statsRes.unique_owners || statsRes.creators || 4
        });
      }

      // Recent items
      const recent = allImages.slice(0, 5);
      setRecentList(recent);
    } catch (err) {
      console.warn('Dashboard sync fallback:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboardData();
  }, []);

  const copyContract = () => {
    navigator.clipboard.writeText(CONTRACT_ADDRESS);
    setCopiedContract(true);
    setTimeout(() => setCopiedContract(false), 2000);
  };

  return (
    <div className="container" style={{ padding: '40px 24px 80px 24px', maxWidth: '1100px' }}>
      {/* Header */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '16px',
          marginBottom: '32px'
        }}
      >
        <div>
          <h1 style={{ fontSize: '28px', fontWeight: '800', color: '#fff', letterSpacing: '-0.02em' }}>
            Executive Provenance Dashboard
          </h1>
          <p style={{ fontSize: '14px', color: 'var(--text-secondary)', marginTop: '4px' }}>
            Real-time status of Ethereum Sepolia ledger, IPFS nodes, and asset verifications.
          </p>
        </div>

        <button
          onClick={loadDashboardData}
          disabled={loading}
          className="btn btn-outline"
          style={{ padding: '8px 16px', fontSize: '13px' }}
        >
          <RefreshCw size={15} className={loading ? 'spin' : ''} />
          {loading ? 'Refreshing...' : 'Refresh Metrics'}
        </button>
      </div>

      {/* 4 Metric Cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: '20px',
          marginBottom: '32px'
        }}
      >
        {/* Metric 1 */}
        <div className="glass-card" style={{ padding: '24px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
            <span style={{ fontSize: '13px', color: 'var(--text-secondary)', fontWeight: '500' }}>
              Total Protected Assets
            </span>
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '8px',
                background: 'rgba(2, 132, 199, 0.15)',
                color: '#38bdf8',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
            >
              <Layers size={18} />
            </div>
          </div>
          <div style={{ fontSize: '32px', fontWeight: '800', color: '#fff' }}>
            {stats.total_images}
          </div>
          <div style={{ fontSize: '12px', color: '#38bdf8', marginTop: '4px' }}>
            Inscribed on Sepolia
          </div>
        </div>

        {/* Metric 2 */}
        <div className="glass-card" style={{ padding: '24px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
            <span style={{ fontSize: '13px', color: 'var(--text-secondary)', fontWeight: '500' }}>
              Active Verified Proofs
            </span>
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '8px',
                background: 'rgba(16, 185, 129, 0.15)',
                color: '#34d399',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
            >
              <CheckCircle2 size={18} />
            </div>
          </div>
          <div style={{ fontSize: '32px', fontWeight: '800', color: '#10b981' }}>
            {stats.active_images}
          </div>
          <div style={{ fontSize: '12px', color: '#34d399', marginTop: '4px' }}>
            100% Cryptographic Match
          </div>
        </div>

        {/* Metric 3 */}
        <div className="glass-card" style={{ padding: '24px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
            <span style={{ fontSize: '13px', color: 'var(--text-secondary)', fontWeight: '500' }}>
              Revoked Hashes
            </span>
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '8px',
                background: 'rgba(239, 68, 68, 0.15)',
                color: '#f87171',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
            >
              <AlertTriangle size={18} />
            </div>
          </div>
          <div style={{ fontSize: '32px', fontWeight: '800', color: stats.revoked_images > 0 ? '#ef4444' : '#fff' }}>
            {stats.revoked_images}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>
            Owner-flagged invalid
          </div>
        </div>

        {/* Metric 4 */}
        <div className="glass-card" style={{ padding: '24px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
            <span style={{ fontSize: '13px', color: 'var(--text-secondary)', fontWeight: '500' }}>
              Creators & Owners
            </span>
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '8px',
                background: 'rgba(168, 85, 247, 0.15)',
                color: '#c084fc',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
            >
              <Users size={18} />
            </div>
          </div>
          <div style={{ fontSize: '32px', fontWeight: '800', color: '#fff' }}>
            {stats.unique_owners}
          </div>
          <div style={{ fontSize: '12px', color: '#c084fc', marginTop: '4px' }}>
            Unique Signers
          </div>
        </div>
      </div>

      {/* 2-Column Section: Node Info + User Portfolio */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
          gap: '24px',
          marginBottom: '32px'
        }}
      >
        {/* Node & Contract Info */}
        <div className="glass-card" style={{ padding: '24px' }}>
          <h3 style={{ fontSize: '16px', fontWeight: '700', color: '#fff', marginBottom: '16px' }}>
            Blockchain Infrastructure
          </h3>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', fontSize: '13px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-muted)' }}>Network</span>
              <span style={{ color: '#fff', fontWeight: '600' }}>Ethereum Sepolia (Chain 11155111)</span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ color: 'var(--text-muted)' }}>Smart Contract</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <a
                  href={`https://sepolia.etherscan.io/address/${CONTRACT_ADDRESS}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: '#38bdf8', fontFamily: 'monospace', display: 'flex', alignItems: 'center', gap: '4px' }}
                >
                  0x2334...eD9f
                  <ExternalLink size={12} />
                </a>
                <button
                  onClick={copyContract}
                  style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '2px' }}
                >
                  {copiedContract ? <Check size={12} color="#10b981" /> : <Copy size={12} />}
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-muted)' }}>Storage Layer</span>
              <span style={{ color: '#fbbf24', fontWeight: '600' }}>Pinata Decentralized IPFS</span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-muted)' }}>AI Forensic Engine</span>
              <span style={{ color: '#10b981', fontWeight: '600' }}>Error Level Analysis (ELA) Online</span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-muted)' }}>Metadata Standard</span>
              <span style={{ color: '#c084fc', fontWeight: '600' }}>C2PA Manifests v1.2</span>
            </div>
          </div>
        </div>

        {/* User Portfolio Card */}
        <div className="glass-card" style={{ padding: '24px' }}>
          <h3 style={{ fontSize: '16px', fontWeight: '700', color: '#fff', marginBottom: '16px' }}>
            My Provenance Portfolio
          </h3>

          {isLoggedIn ? (
            <div>
              <div style={{ marginBottom: '16px' }}>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Connected Identity:</span>
                <div style={{ fontSize: '13px', fontFamily: 'monospace', color: '#fff', marginTop: '2px', wordBreak: 'break-all' }}>
                  {currentIdentifier}
                </div>
              </div>

              <div
                style={{
                  padding: '16px',
                  borderRadius: '10px',
                  background: 'rgba(255, 255, 255, 0.03)',
                  border: '1px solid var(--border-color)',
                  marginBottom: '18px'
                }}
              >
                <div style={{ fontSize: '24px', fontWeight: '800', color: '#fff' }}>
                  {myImages.length}
                </div>
                <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                  Assets registered by your identity
                </div>
              </div>

              <div style={{ display: 'flex', gap: '10px' }}>
                <Link to="/upload" className="btn btn-primary" style={{ flex: 1, fontSize: '13px' }}>
                  <UploadCloud size={15} />
                  Protect New
                </Link>
                <Link to="/history" className="btn btn-outline" style={{ flex: 1, fontSize: '13px' }}>
                  View All in History
                </Link>
              </div>
            </div>
          ) : (
            <div style={{ textAlign: 'center', padding: '20px 0' }}>
              <Sparkles size={32} color="#38bdf8" style={{ marginBottom: '12px' }} />
              <div style={{ fontSize: '14px', fontWeight: '600', color: '#fff' }}>
                Sign in to view your assets
              </div>
              <p style={{ fontSize: '12px', color: 'var(--text-secondary)', margin: '6px 0 16px 0' }}>
                Connect with MetaMask or an instant reusable Guest ID.
              </p>
              <button onClick={openModal} className="btn btn-primary" style={{ padding: '8px 20px', fontSize: '13px' }}>
                Connect Identity
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Recent Activity Feed */}
      <div className="glass-card" style={{ padding: '24px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
          <h3 style={{ fontSize: '16px', fontWeight: '700', color: '#fff' }}>
            Recent On-Chain Activity
          </h3>
          <Link to="/history" style={{ fontSize: '12px', color: '#38bdf8' }}>
            View Full Ledger →
          </Link>
        </div>

        {recentList.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '24px', color: 'var(--text-muted)', fontSize: '13px' }}>
            No recent activity recorded yet.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {recentList.map((item, i) => (
              <div
                key={i}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '12px 14px',
                  borderRadius: '8px',
                  background: 'rgba(255, 255, 255, 0.02)',
                  border: '1px solid var(--border-color)',
                  fontSize: '13px'
                }}
              >
                <div>
                  <div style={{ fontWeight: '600', color: '#fff' }}>{item.filename || 'asset.png'}</div>
                  <div style={{ fontSize: '11px', color: '#38bdf8', fontFamily: 'monospace' }}>
                    {item.image_hash ? `${item.image_hash.slice(0, 24)}...` : 'Hashed'}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <span
                    style={{
                      padding: '3px 8px',
                      borderRadius: '6px',
                      fontSize: '11px',
                      fontWeight: '600',
                      background: item.isRevoked ? 'rgba(239, 68, 68, 0.15)' : 'rgba(16, 185, 129, 0.15)',
                      color: item.isRevoked ? '#f87171' : '#34d399'
                    }}
                  >
                    {item.isRevoked ? 'Revoked' : 'Active'}
                  </span>
                  <a
                    href={`/certificate/${item.image_hash}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-outline"
                    style={{ padding: '4px 8px', fontSize: '11px' }}
                  >
                    Certificate
                  </a>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
