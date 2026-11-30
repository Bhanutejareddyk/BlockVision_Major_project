import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { Wallet, UserCheck, KeyRound, Copy, Check, X, ShieldAlert, ArrowRight, Sparkles } from 'lucide-react';

export const AuthModal = () => {
  const {
    isModalOpen,
    closeModal,
    connectWallet,
    createGuestAccount,
    loginWithGuestId,
    loading,
    authError
  } = useAuth();

  const [activeTab, setActiveTab] = useState('wallet'); // 'wallet' | 'guest'
  const [existingGuestId, setExistingGuestId] = useState('');
  const [copied, setCopied] = useState(false);
  const [generatedId, setGeneratedId] = useState('');

  if (!isModalOpen) return null;

  const handleWalletConnect = async () => {
    try {
      await connectWallet();
    } catch (err) {
      // Error handled in context
    }
  };

  const handleCreateGuest = async () => {
    try {
      const gid = await createGuestAccount();
      setGeneratedId(gid);
    } catch (err) {
      // Error handled in context
    }
  };

  const handleExistingGuestLogin = async (e) => {
    e.preventDefault();
    if (!existingGuestId.trim()) return;
    try {
      await loginWithGuestId(existingGuestId.trim());
    } catch (err) {
      // Error handled in context
    }
  };

  const copyGuestId = (id) => {
    navigator.clipboard.writeText(id);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'rgba(0, 0, 0, 0.75)',
        backdropFilter: 'blur(8px)',
        padding: '16px'
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) closeModal();
      }}
    >
      <div
        className="glass-card"
        style={{
          width: '100%',
          maxWidth: '460px',
          background: '#0d1322',
          border: '1px solid rgba(255, 255, 255, 0.12)',
          borderRadius: '20px',
          padding: '28px',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)',
          position: 'relative'
        }}
      >
        {/* Close Button */}
        <button
          onClick={closeModal}
          style={{
            position: 'absolute',
            top: '20px',
            right: '20px',
            background: 'transparent',
            border: 'none',
            color: 'var(--text-muted)',
            cursor: 'pointer',
            padding: '4px'
          }}
        >
          <X size={20} />
        </button>

        {/* Header */}
        <div style={{ textAlign: 'center', marginBottom: '24px' }}>
          <div
            style={{
              width: '48px',
              height: '48px',
              borderRadius: '14px',
              background: 'linear-gradient(135deg, #0284c7 0%, #38bdf8 100%)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#fff',
              marginBottom: '14px',
              boxShadow: '0 0 20px rgba(56, 189, 248, 0.35)'
            }}
          >
            <KeyRound size={24} />
          </div>
          <h2 style={{ fontSize: '20px', fontWeight: '700', color: '#fff' }}>Sign In to BlockVision</h2>
          <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginTop: '4px' }}>
            Choose your preferred on-chain or reusable guest identity
          </p>
        </div>

        {/* Tab Switcher */}
        <div
          style={{
            display: 'flex',
            background: 'rgba(255, 255, 255, 0.04)',
            borderRadius: '12px',
            padding: '4px',
            marginBottom: '20px',
            border: '1px solid var(--border-color)'
          }}
        >
          <button
            onClick={() => setActiveTab('wallet')}
            style={{
              flex: 1,
              padding: '10px 14px',
              borderRadius: '8px',
              fontSize: '13px',
              fontWeight: '600',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              border: 'none',
              transition: 'all 0.2s',
              background: activeTab === 'wallet' ? 'var(--primary)' : 'transparent',
              color: activeTab === 'wallet' ? '#fff' : 'var(--text-secondary)'
            }}
          >
            <Wallet size={16} />
            MetaMask / Web3
          </button>
          <button
            onClick={() => setActiveTab('guest')}
            style={{
              flex: 1,
              padding: '10px 14px',
              borderRadius: '8px',
              fontSize: '13px',
              fontWeight: '600',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              border: 'none',
              transition: 'all 0.2s',
              background: activeTab === 'guest' ? 'var(--primary)' : 'transparent',
              color: activeTab === 'guest' ? '#fff' : 'var(--text-secondary)'
            }}
          >
            <UserCheck size={16} />
            Guest Access
          </button>
        </div>

        {/* Auth Error Banner */}
        {authError && (
          <div
            style={{
              padding: '12px 14px',
              borderRadius: '10px',
              background: 'rgba(239, 68, 68, 0.12)',
              border: '1px solid rgba(239, 68, 68, 0.25)',
              color: '#f87171',
              fontSize: '12px',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              marginBottom: '16px'
            }}
          >
            <ShieldAlert size={16} style={{ flexShrink: 0 }} />
            <span>{authError}</span>
          </div>
        )}

        {/* Wallet Tab Content */}
        {activeTab === 'wallet' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div
              style={{
                padding: '16px',
                background: 'rgba(255, 255, 255, 0.02)',
                borderRadius: '12px',
                border: '1px solid var(--border-color)',
                fontSize: '13px',
                color: 'var(--text-secondary)',
                lineHeight: '1.6'
              }}
            >
              Connect your Ethereum wallet (MetaMask, Coinbase, or Brave) to register immutable cryptographic provenance on the Sepolia smart contract.
            </div>

            <button
              onClick={handleWalletConnect}
              disabled={loading}
              className="btn btn-primary"
              style={{
                width: '100%',
                padding: '13px',
                fontSize: '15px',
                fontWeight: '600',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '10px'
              }}
            >
              <Wallet size={18} />
              {loading ? 'Connecting MetaMask...' : 'Connect with MetaMask'}
            </button>

            <p style={{ fontSize: '11px', color: 'var(--text-muted)', textAlign: 'center' }}>
              Connected network: Ethereum Sepolia Testnet (Chain ID 11155111)
            </p>
          </div>
        )}

        {/* Guest Tab Content */}
        {activeTab === 'guest' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
            {/* Action 1: Create New Guest ID */}
            <div>
              <p style={{ fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '8px', fontWeight: '500' }}>
                Option 1: Generate a New Reusable Guest ID
              </p>
              <button
                onClick={handleCreateGuest}
                disabled={loading}
                className="btn btn-outline"
                style={{
                  width: '100%',
                  padding: '12px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  borderColor: 'rgba(56, 189, 248, 0.3)',
                  color: '#38bdf8'
                }}
              >
                <Sparkles size={16} />
                {loading ? 'Generating...' : 'Create Instant Guest ID'}
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div style={{ flex: 1, height: '1px', background: 'var(--border-color)' }}></div>
              <span style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase' }}>or</span>
              <div style={{ flex: 1, height: '1px', background: 'var(--border-color)' }}></div>
            </div>

            {/* Action 2: Login with Existing Guest ID */}
            <form onSubmit={handleExistingGuestLogin} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <label style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: '500' }}>
                Option 2: Login with Saved Guest ID
              </label>
              <div style={{ display: 'flex', gap: '8px' }}>
                <input
                  type="text"
                  placeholder="e.g. guest_a1b2c3d4..."
                  value={existingGuestId}
                  onChange={(e) => setExistingGuestId(e.target.value)}
                  style={{
                    flex: 1,
                    padding: '10px 14px',
                    borderRadius: '8px',
                    background: 'rgba(255, 255, 255, 0.05)',
                    border: '1px solid var(--border-color)',
                    color: '#fff',
                    fontSize: '13px',
                    outline: 'none',
                    fontFamily: 'monospace'
                  }}
                />
                <button
                  type="submit"
                  disabled={loading || !existingGuestId.trim()}
                  className="btn btn-primary"
                  style={{ padding: '0 16px' }}
                >
                  <ArrowRight size={16} />
                </button>
              </div>
            </form>

            <div
              style={{
                fontSize: '11px',
                color: 'var(--text-muted)',
                lineHeight: '1.5',
                background: 'rgba(255, 255, 255, 0.02)',
                padding: '10px 12px',
                borderRadius: '8px',
                border: '1px solid var(--border-color)'
              }}
            >
              Tip: Reusable Guest IDs preserve your ownership and uploaded image portfolio across reloads without needing an email address or wallet!
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
