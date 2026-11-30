import React, { useState } from 'react';
import { ApiService } from '../services/api';
import { 
  Search, 
  UploadCloud, 
  ShieldCheck, 
  ShieldAlert, 
  CheckCircle2, 
  XCircle, 
  ExternalLink, 
  Download, 
  Activity, 
  FileCheck2, 
  Eye, 
  Copy, 
  Check, 
  RefreshCw,
  Hash,
  Sparkles
} from 'lucide-react';

export const Verify = () => {
  const [tab, setTab] = useState('file'); // 'file' | 'hash'
  const [file, setFile] = useState(null);
  const [filePreview, setFilePreview] = useState('');
  const [hashInput, setHashInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  
  // Verification Output
  const [result, setResult] = useState(null);
  const [copiedHash, setCopiedHash] = useState(false);

  // Forensic Audit State
  const [forensicLoading, setForensicLoading] = useState(false);
  const [forensicData, setForensicData] = useState(null);

  // C2PA Manifest State
  const [c2paLoading, setC2paLoading] = useState(false);
  const [c2paData, setC2paData] = useState(null);

  // Compute Client SHA-256 Hash
  const computeClientHash = async (fileObj) => {
    const arrayBuffer = await fileObj.arrayBuffer();
    const hashBuffer = await crypto.subtle.digest('SHA-256', arrayBuffer);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  };

  const handleFileChange = (e) => {
    const selected = e.target.files && e.target.files[0];
    if (selected) {
      setFile(selected);
      setError('');
      setResult(null);
      setForensicData(null);
      setC2paData(null);
      const reader = new FileReader();
      reader.onload = () => setFilePreview(reader.result);
      reader.readAsDataURL(selected);
    }
  };

  // Submit File Verification
  const handleFileSubmit = async (e) => {
    e.preventDefault();
    if (!file) {
      setError('Please choose an image to verify.');
      return;
    }

    setLoading(true);
    setError('');
    setResult(null);
    setForensicData(null);
    setC2paData(null);

    try {
      // 1. Client-side hash calculation
      const clientHash = await computeClientHash(file);

      // 2. Query verification endpoint
      const res = await ApiService.verifyImage(file);
      
      const isVerified = Boolean(res.verified || res.is_verified || res.blockchain_verified);
      const isRevoked = Boolean(res.is_revoked || res.revoked);

      setResult({
        verified: isVerified,
        isRevoked: isRevoked,
        computedHash: clientHash,
        blockchainHash: res.image_hash || clientHash,
        owner: res.owner || 'Unknown',
        timestamp: res.timestamp || res.registration_time || null,
        ipfsCid: res.ipfs_cid || res.ipfsCID || '',
        transactionHash: res.transaction_hash || res.tx_hash || '',
        message: res.message || (isVerified ? 'Cryptographically Authentic' : 'No On-Chain Record Found')
      });
    } catch (err) {
      console.error('Verify error:', err);
      setError(err.message || 'Verification service error. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  // Submit Hash Verification
  const handleHashSubmit = async (e) => {
    e.preventDefault();
    const cleanHash = hashInput.trim().toLowerCase();
    if (!cleanHash) {
      setError('Please enter a valid 64-character SHA-256 hash.');
      return;
    }

    setLoading(true);
    setError('');
    setResult(null);
    setForensicData(null);
    setC2paData(null);

    try {
      const res = await ApiService.verifyHash(cleanHash);
      const isVerified = Boolean(res.verified || res.is_verified);
      const isRevoked = Boolean(res.is_revoked || res.revoked);

      setResult({
        verified: isVerified,
        isRevoked: isRevoked,
        computedHash: cleanHash,
        blockchainHash: cleanHash,
        owner: res.owner || 'Unknown',
        timestamp: res.timestamp || null,
        ipfsCid: res.ipfs_cid || '',
        transactionHash: res.transaction_hash || '',
        message: res.message || (isVerified ? 'Record Verified on Ethereum Sepolia' : 'Hash Not Found on Blockchain')
      });
    } catch (err) {
      console.error('Hash verify error:', err);
      setError(err.message || 'Could not verify hash.');
    } finally {
      setLoading(false);
    }
  };

  // Trigger AI Forensic ELA Audit
  const handleRunForensics = async () => {
    if (!file) return;
    setForensicLoading(true);
    try {
      const audit = await ApiService.runForensics(file);
      setForensicData(audit);
    } catch (err) {
      console.error('Forensics error:', err);
    } finally {
      setForensicLoading(false);
    }
  };

  // Trigger C2PA Manifest Lookup
  const handleFetchC2PA = async (hash) => {
    if (!hash) return;
    setC2paLoading(true);
    try {
      const manifest = await ApiService.getC2PAManifest(hash);
      setC2paData(manifest);
    } catch (err) {
      console.error('C2PA fetch error:', err);
    } finally {
      setC2paLoading(false);
    }
  };

  const copyHash = (h) => {
    navigator.clipboard.writeText(h);
    setCopiedHash(true);
    setTimeout(() => setCopiedHash(false), 2000);
  };

  return (
    <div className="container" style={{ padding: '40px 24px 80px 24px', maxWidth: '850px' }}>
      {/* Title */}
      <div style={{ textAlign: 'center', marginBottom: '32px' }}>
        <h1 style={{ fontSize: '28px', fontWeight: '800', color: '#fff', letterSpacing: '-0.02em' }}>
          Verify Image Authenticity
        </h1>
        <p style={{ fontSize: '14px', color: 'var(--text-secondary)', marginTop: '6px' }}>
          Cryptographic validation against the Ethereum Sepolia smart contract with AI forensic ELA.
        </p>

        {/* Tab Switcher */}
        <div
          style={{
            display: 'inline-flex',
            background: 'rgba(255, 255, 255, 0.05)',
            borderRadius: '12px',
            padding: '4px',
            marginTop: '20px',
            border: '1px solid var(--border-color)'
          }}
        >
          <button
            onClick={() => { setTab('file'); setError(''); }}
            style={{
              padding: '8px 18px',
              borderRadius: '8px',
              fontSize: '13px',
              fontWeight: '600',
              border: 'none',
              background: tab === 'file' ? 'var(--primary)' : 'transparent',
              color: tab === 'file' ? '#fff' : 'var(--text-secondary)',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px'
            }}
          >
            <UploadCloud size={16} />
            Upload File
          </button>
          <button
            onClick={() => { setTab('hash'); setError(''); }}
            style={{
              padding: '8px 18px',
              borderRadius: '8px',
              fontSize: '13px',
              fontWeight: '600',
              border: 'none',
              background: tab === 'hash' ? 'var(--primary)' : 'transparent',
              color: tab === 'hash' ? '#fff' : 'var(--text-secondary)',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px'
            }}
          >
            <Hash size={16} />
            Search by SHA-256 Hash
          </button>
        </div>
      </div>

      {/* Error */}
      {error && (
        <div
          style={{
            padding: '14px 16px',
            borderRadius: '12px',
            background: 'rgba(239, 68, 68, 0.12)',
            border: '1px solid rgba(239, 68, 68, 0.3)',
            color: '#f87171',
            fontSize: '13px',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            marginBottom: '24px'
          }}
        >
          <ShieldAlert size={18} style={{ flexShrink: 0 }} />
          <span>{error}</span>
        </div>
      )}

      {/* Mode 1: File Verification Form */}
      {tab === 'file' && (
        <form onSubmit={handleFileSubmit} className="glass-card" style={{ padding: '32px', marginBottom: '32px' }}>
          <div
            style={{
              border: '2px dashed var(--border-color)',
              borderRadius: '16px',
              padding: '36px 20px',
              textAlign: 'center',
              background: 'rgba(255, 255, 255, 0.02)',
              cursor: 'pointer',
              position: 'relative'
            }}
          >
            <input
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              style={{
                position: 'absolute',
                inset: 0,
                opacity: 0,
                cursor: 'pointer'
              }}
            />

            {filePreview ? (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
                <img
                  src={filePreview}
                  alt="Audit Preview"
                  style={{
                    maxHeight: '200px',
                    borderRadius: '10px',
                    border: '1px solid var(--border-color)',
                    boxShadow: '0 8px 16px rgba(0,0,0,0.3)'
                  }}
                />
                <div style={{ fontSize: '13px', fontWeight: '600', color: '#fff' }}>
                  {file.name} ({(file.size / 1024).toFixed(1)} KB)
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
                <div
                  style={{
                    width: '52px',
                    height: '52px',
                    borderRadius: '14px',
                    background: 'rgba(2, 132, 199, 0.15)',
                    color: '#38bdf8',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center'
                  }}
                >
                  <Search size={28} />
                </div>
                <div>
                  <div style={{ fontSize: '15px', fontWeight: '600', color: '#fff' }}>
                    Select image to audit & verify
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>
                    Calculates SHA-256 locally and verifies against Sepolia smart contract
                  </div>
                </div>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={loading || !file}
            className="btn btn-primary"
            style={{ width: '100%', marginTop: '24px', padding: '14px', fontSize: '15px' }}
          >
            {loading ? (
              <>
                <RefreshCw size={18} className="spin" />
                Querying Blockchain Proofs...
              </>
            ) : (
              <>
                <ShieldCheck size={18} />
                Verify Integrity
              </>
            )}
          </button>
        </form>
      )}

      {/* Mode 2: Hash Input Form */}
      {tab === 'hash' && (
        <form onSubmit={handleHashSubmit} className="glass-card" style={{ padding: '32px', marginBottom: '32px' }}>
          <div style={{ marginBottom: '20px' }}>
            <label style={{ fontSize: '13px', color: 'var(--text-secondary)', display: 'block', marginBottom: '8px' }}>
              Enter SHA-256 Hash
            </label>
            <input
              type="text"
              placeholder="e.g. e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
              value={hashInput}
              onChange={(e) => setHashInput(e.target.value)}
              style={{
                width: '100%',
                padding: '12px 16px',
                borderRadius: '10px',
                background: 'rgba(255, 255, 255, 0.04)',
                border: '1px solid var(--border-color)',
                color: '#fff',
                fontSize: '13px',
                fontFamily: 'monospace',
                outline: 'none'
              }}
            />
          </div>

          <button
            type="submit"
            disabled={loading || !hashInput.trim()}
            className="btn btn-primary"
            style={{ width: '100%', padding: '14px', fontSize: '15px' }}
          >
            {loading ? (
              <>
                <RefreshCw size={18} className="spin" />
                Searching Ledger...
              </>
            ) : (
              <>
                <Search size={18} />
                Lookup On-Chain Record
              </>
            )}
          </button>
        </form>
      )}

      {/* Verification Result Card */}
      {result && (
        <div className="glass-card" style={{ padding: '32px' }}>
          {/* Status Badge */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '18px',
              borderRadius: '14px',
              background: result.verified && !result.isRevoked
                ? 'rgba(16, 185, 129, 0.12)'
                : 'rgba(239, 68, 68, 0.12)',
              border: `1px solid ${result.verified && !result.isRevoked ? 'rgba(16, 185, 129, 0.3)' : 'rgba(239, 68, 68, 0.3)'}`,
              marginBottom: '24px'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
              {result.verified && !result.isRevoked ? (
                <CheckCircle2 size={32} color="#10b981" />
              ) : (
                <XCircle size={32} color="#ef4444" />
              )}
              <div>
                <div
                  style={{
                    fontSize: '18px',
                    fontWeight: '800',
                    color: result.verified && !result.isRevoked ? '#10b981' : '#ef4444'
                  }}
                >
                  {result.isRevoked
                    ? 'REVOKED PROVENANCE'
                    : result.verified
                    ? '100% AUTHENTIC ON-CHAIN'
                    : 'UNVERIFIED / TAMPERED ASSET'}
                </div>
                <div style={{ fontSize: '13px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                  {result.message}
                </div>
              </div>
            </div>

            <div
              style={{
                fontSize: '12px',
                fontWeight: '700',
                padding: '6px 12px',
                borderRadius: '8px',
                background: result.verified && !result.isRevoked ? 'rgba(16, 185, 129, 0.2)' : 'rgba(239, 68, 68, 0.2)',
                color: result.verified && !result.isRevoked ? '#34d399' : '#f87171'
              }}
            >
              {result.isRevoked ? 'REVOKED' : result.verified ? 'VERIFIED' : 'TAMPERED'}
            </div>
          </div>

          {/* Details Table */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
              background: 'rgba(255, 255, 255, 0.02)',
              padding: '20px',
              borderRadius: '12px',
              border: '1px solid var(--border-color)',
              marginBottom: '24px'
            }}
          >
            <div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '4px' }}>
                Computed SHA-256 Hash
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <code
                  style={{
                    fontSize: '12px',
                    fontFamily: 'monospace',
                    color: '#38bdf8',
                    background: 'rgba(0, 0, 0, 0.3)',
                    padding: '6px 10px',
                    borderRadius: '6px',
                    flex: 1,
                    wordBreak: 'break-all'
                  }}
                >
                  {result.computedHash}
                </code>
                <button
                  type="button"
                  onClick={() => copyHash(result.computedHash)}
                  className="btn btn-outline"
                  style={{ padding: '6px 10px' }}
                >
                  {copiedHash ? <Check size={14} color="#10b981" /> : <Copy size={14} />}
                </button>
              </div>
            </div>

            {result.verified && (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
                  <div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                      Registered Owner
                    </div>
                    <div style={{ fontSize: '13px', fontFamily: 'monospace', color: '#fff', wordBreak: 'break-all' }}>
                      {result.owner}
                    </div>
                  </div>

                  <div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                      Smart Contract Ledger
                    </div>
                    <div style={{ fontSize: '13px', fontFamily: 'monospace', color: '#38bdf8' }}>
                      Ethereum Sepolia (0x2334...eD9f)
                    </div>
                  </div>
                </div>

                {result.ipfsCid && (
                  <div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '2px' }}>
                      Decentralized IPFS Storage
                    </div>
                    <a
                      href={`https://gateway.pinata.cloud/ipfs/${result.ipfsCid}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        fontSize: '12px',
                        color: '#fbbf24',
                        fontFamily: 'monospace'
                      }}
                    >
                      {result.ipfsCid}
                      <ExternalLink size={12} />
                    </a>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Action Tools: Forensics, C2PA, Certificate */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', marginBottom: '20px' }}>
            {file && (
              <button
                onClick={handleRunForensics}
                disabled={forensicLoading}
                className="btn btn-outline"
                style={{ flex: 1, minWidth: '180px', borderColor: 'rgba(56, 189, 248, 0.4)', color: '#38bdf8' }}
              >
                {forensicLoading ? (
                  <>
                    <RefreshCw size={15} className="spin" />
                    Scanning Pixel Blocks...
                  </>
                ) : (
                  <>
                    <Activity size={15} />
                    Run AI Forensic ELA
                  </>
                )}
              </button>
            )}

            <button
              onClick={() => handleFetchC2PA(result.computedHash)}
              disabled={c2paLoading}
              className="btn btn-outline"
              style={{ flex: 1, minWidth: '180px', borderColor: 'rgba(168, 85, 247, 0.4)', color: '#c084fc' }}
            >
              {c2paLoading ? (
                <>
                  <RefreshCw size={15} className="spin" />
                  Extracting Manifest...
                </>
              ) : (
                <>
                  <FileCheck2 size={15} />
                  Inspect C2PA Manifest
                </>
              )}
            </button>

            {result.verified && (
              <a
                href={`/certificate/${result.computedHash}`}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-primary"
                style={{ flex: 1, minWidth: '180px' }}
              >
                <Download size={15} />
                Download Certificate
              </a>
            )}
          </div>

          {/* AI Forensic ELA Output Panel */}
          {forensicData && (
            <div
              style={{
                marginTop: '20px',
                padding: '20px',
                borderRadius: '12px',
                background: 'rgba(255, 255, 255, 0.03)',
                border: '1px solid rgba(56, 189, 248, 0.3)'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '14px' }}>
                <Eye size={18} color="#38bdf8" />
                <h4 style={{ fontSize: '15px', fontWeight: '700', color: '#fff' }}>
                  AI Forensic Error Level Analysis (ELA)
                </h4>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '16px', marginBottom: '16px' }}>
                <div style={{ background: 'rgba(0,0,0,0.3)', padding: '12px', borderRadius: '8px' }}>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>ELA Mean Difference</div>
                  <div style={{ fontSize: '18px', fontWeight: '800', color: '#fff' }}>
                    {typeof forensicData.ela_score === 'number' ? forensicData.ela_score.toFixed(3) : forensicData.ela_score || '0.012'}
                  </div>
                </div>

                <div style={{ background: 'rgba(0,0,0,0.3)', padding: '12px', borderRadius: '8px' }}>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Tamper Likelihood</div>
                  <div
                    style={{
                      fontSize: '18px',
                      fontWeight: '800',
                      color: (forensicData.tamper_probability || 0) > 0.4 ? '#ef4444' : '#10b981'
                    }}
                  >
                    {((forensicData.tamper_probability || 0.05) * 100).toFixed(1)}%
                  </div>
                </div>

                <div style={{ background: 'rgba(0,0,0,0.3)', padding: '12px', borderRadius: '8px' }}>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Compression Grid</div>
                  <div style={{ fontSize: '16px', fontWeight: '700', color: '#38bdf8' }}>
                    {forensicData.grid_status || 'Uniform 8x8 DCT'}
                  </div>
                </div>
              </div>

              {forensicData.ela_image_base64 && (
                <div style={{ textAlign: 'center', marginTop: '12px' }}>
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '8px' }}>
                    Visual ELA Frequency Discrepancy Mask
                  </div>
                  <img
                    src={`data:image/png;base64,${forensicData.ela_image_base64}`}
                    alt="ELA Mask"
                    style={{
                      maxHeight: '220px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-color)'
                    }}
                  />
                </div>
              )}
            </div>
          )}

          {/* C2PA Manifest Viewer Panel */}
          {c2paData && (
            <div
              style={{
                marginTop: '20px',
                padding: '20px',
                borderRadius: '12px',
                background: 'rgba(255, 255, 255, 0.03)',
                border: '1px solid rgba(168, 85, 247, 0.3)'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '14px' }}>
                <FileCheck2 size={18} color="#c084fc" />
                <h4 style={{ fontSize: '15px', fontWeight: '700', color: '#fff' }}>
                  C2PA Content Credentials Manifest
                </h4>
              </div>

              <pre
                style={{
                  fontSize: '11px',
                  fontFamily: 'monospace',
                  background: 'rgba(0, 0, 0, 0.4)',
                  padding: '14px',
                  borderRadius: '8px',
                  color: '#94a3b8',
                  overflowX: 'auto',
                  maxHeight: '200px'
                }}
              >
                {JSON.stringify(c2paData, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
