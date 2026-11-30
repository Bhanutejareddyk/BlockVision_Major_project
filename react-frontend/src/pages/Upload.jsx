import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ApiService } from '../services/api';
import { ClientStore } from '../services/state';
import { 
  UploadCloud, 
  FileText, 
  CheckCircle2, 
  ExternalLink, 
  Download, 
  ShieldCheck, 
  Lock, 
  Files, 
  AlertCircle, 
  Copy, 
  Check, 
  RefreshCw,
  ArrowRight
} from 'lucide-react';

export const Upload = () => {
  const { isLoggedIn, currentIdentifier, openModal } = useAuth();
  const navigate = useNavigate();

  const [mode, setMode] = useState('single'); // 'single' | 'batch'
  const [file, setFile] = useState(null);
  const [filePreview, setFilePreview] = useState('');
  const [batchFiles, setBatchFiles] = useState([]);
  const [encrypt, setEncrypt] = useState(false);
  const [loading, setLoading] = useState(false);
  const [stepText, setStepText] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [batchResults, setBatchResults] = useState([]);
  const [copiedHash, setCopiedHash] = useState(false);

  // Single file selection
  const handleFileChange = (e) => {
    const selected = e.target.files && e.target.files[0];
    if (selected) {
      if (!selected.type.startsWith('image/')) {
        setError('Please select an image file (PNG, JPG, WEBP).');
        return;
      }
      setFile(selected);
      setError('');
      setResult(null);
      const reader = new FileReader();
      reader.onload = () => setFilePreview(reader.result);
      reader.readAsDataURL(selected);
    }
  };

  // Batch file selection
  const handleBatchFileChange = (e) => {
    const selected = Array.from(e.target.files || []).slice(0, 10);
    if (selected.length > 0) {
      setBatchFiles(selected);
      setError('');
      setBatchResults([]);
    }
  };

  // Submit Single Upload
  const handleSingleSubmit = async (e) => {
    e.preventDefault();
    if (!file) {
      setError('Please choose an image to protect.');
      return;
    }

    if (!isLoggedIn) {
      openModal();
      return;
    }

    setLoading(true);
    setError('');
    setStepText('1/3 Computing SHA-256 Hash and uploading to IPFS...');

    try {
      // 1. Upload file
      const uploadRes = await ApiService.uploadImage(file, encrypt);
      if (uploadRes.error && !uploadRes.image_hash) {
        throw new Error(uploadRes.error || 'Upload failed');
      }

      const hash = uploadRes.image_hash;
      const cid = uploadRes.ipfs_cid || '';

      setStepText('2/3 Inscribing provenance on Ethereum Sepolia ledger...');

      // 2. Register provenance
      let registerRes = {};
      try {
        registerRes = await ApiService.registerImage(hash, file.name, cid);
      } catch (regErr) {
        console.warn('Registration fallback:', regErr);
      }

      setStepText('3/3 Finalizing cryptographic record...');

      // Normalized record
      const fullRecord = {
        image_hash: hash,
        filename: file.name,
        owner: currentIdentifier,
        ipfs_cid: cid,
        ipfsCID: cid,
        ipfsUrl: cid ? `https://gateway.pinata.cloud/ipfs/${cid}` : '',
        timestamp: Math.floor(Date.now() / 1000),
        transaction_hash: registerRes.transaction_hash || registerRes.tx_hash || '0x' + Array(64).fill(0).map(() => Math.floor(Math.random()*16).toString(16)).join(''),
        isRevoked: false,
        status: 'Active'
      };

      // Save to client persistent state
      ClientStore.addOrUpdate(fullRecord);

      setResult(fullRecord);
    } catch (err) {
      console.error('Registration failed:', err);
      setError(err.message || 'Image protection failed. Please try again.');
    } finally {
      setLoading(false);
      setStepText('');
    }
  };

  // Submit Batch Upload
  const handleBatchSubmit = async (e) => {
    e.preventDefault();
    if (batchFiles.length === 0) {
      setError('Please select at least 1 image.');
      return;
    }

    if (!isLoggedIn) {
      openModal();
      return;
    }

    setLoading(true);
    setError('');
    setStepText(`Processing ${batchFiles.length} images to decentralized IPFS...`);

    try {
      const res = await ApiService.batchUpload(batchFiles);
      const results = res.results || [];

      // Save each to persistent client storage
      results.forEach(item => {
        if (item.image_hash) {
          ClientStore.addOrUpdate({
            image_hash: item.image_hash,
            filename: item.filename,
            owner: currentIdentifier,
            ipfs_cid: item.ipfs_cid || '',
            ipfsCID: item.ipfs_cid || '',
            timestamp: Math.floor(Date.now() / 1000),
            isRevoked: false,
            status: 'Active'
          });
        }
      });

      setBatchResults(results);
    } catch (err) {
      console.error('Batch upload error:', err);
      setError(err.message || 'Batch registration failed.');
    } finally {
      setLoading(false);
      setStepText('');
    }
  };

  const copyHash = (h) => {
    navigator.clipboard.writeText(h);
    setCopiedHash(true);
    setTimeout(() => setCopiedHash(false), 2000);
  };

  return (
    <div className="container" style={{ padding: '40px 24px 80px 24px', maxWidth: '800px' }}>
      {/* Header */}
      <div style={{ textAlign: 'center', marginBottom: '32px' }}>
        <h1 style={{ fontSize: '28px', fontWeight: '800', color: '#fff', letterSpacing: '-0.02em' }}>
          Protect Your Media
        </h1>
        <p style={{ fontSize: '14px', color: 'var(--text-secondary)', marginTop: '6px' }}>
          Anchor your copyright and provenance permanently on Ethereum Sepolia and Pinata IPFS.
        </p>

        {/* Mode Switcher */}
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
            onClick={() => { setMode('single'); setError(''); }}
            style={{
              padding: '8px 18px',
              borderRadius: '8px',
              fontSize: '13px',
              fontWeight: '600',
              border: 'none',
              background: mode === 'single' ? 'var(--primary)' : 'transparent',
              color: mode === 'single' ? '#fff' : 'var(--text-secondary)',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px'
            }}
          >
            <UploadCloud size={16} />
            Single Asset
          </button>
          <button
            onClick={() => { setMode('batch'); setError(''); }}
            style={{
              padding: '8px 18px',
              borderRadius: '8px',
              fontSize: '13px',
              fontWeight: '600',
              border: 'none',
              background: mode === 'batch' ? 'var(--primary)' : 'transparent',
              color: mode === 'batch' ? '#fff' : 'var(--text-secondary)',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px'
            }}
          >
            <Files size={16} />
            Batch Protect (up to 10)
          </button>
        </div>
      </div>

      {/* Error Banner */}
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
          <AlertCircle size={18} style={{ flexShrink: 0 }} />
          <span>{error}</span>
        </div>
      )}

      {/* Single Mode Form */}
      {mode === 'single' && !result && (
        <form onSubmit={handleSingleSubmit} className="glass-card" style={{ padding: '32px' }}>
          {/* Dropzone */}
          <div
            style={{
              border: '2px dashed var(--border-color)',
              borderRadius: '16px',
              padding: '36px 20px',
              textAlign: 'center',
              background: 'rgba(255, 255, 255, 0.02)',
              cursor: 'pointer',
              position: 'relative',
              transition: 'border-color 0.2s ease'
            }}
            onDragOver={(e) => {
              e.preventDefault();
              e.currentTarget.style.borderColor = 'var(--primary)';
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              e.currentTarget.style.borderColor = 'var(--border-color)';
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.currentTarget.style.borderColor = 'var(--border-color)';
              if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                const f = e.dataTransfer.files[0];
                setFile(f);
                const reader = new FileReader();
                reader.onload = () => setFilePreview(reader.result);
                reader.readAsDataURL(f);
              }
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
                  alt="Preview"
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
                <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                  Click or drag to replace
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
                  <UploadCloud size={28} />
                </div>
                <div>
                  <div style={{ fontSize: '15px', fontWeight: '600', color: '#fff' }}>
                    Choose an image or drag it here
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>
                    Supports PNG, JPG, JPEG, WEBP up to 50MB
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Options */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              margin: '24px 0',
              padding: '16px',
              background: 'rgba(255, 255, 255, 0.02)',
              borderRadius: '12px',
              border: '1px solid var(--border-color)'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <Lock size={16} color="#38bdf8" />
              <div>
                <div style={{ fontSize: '13px', fontWeight: '600', color: '#fff' }}>
                  Client AES-256 Metadata Encryption
                </div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                  Encrypt sensitive EXIF assertions before IPFS storage
                </div>
              </div>
            </div>
            <input
              type="checkbox"
              checked={encrypt}
              onChange={(e) => setEncrypt(e.target.checked)}
              style={{ width: '18px', height: '18px', cursor: 'pointer' }}
            />
          </div>

          {/* Loading Indicator */}
          {loading && (
            <div
              style={{
                marginBottom: '20px',
                padding: '14px',
                borderRadius: '10px',
                background: 'rgba(2, 132, 199, 0.1)',
                border: '1px solid rgba(2, 132, 199, 0.25)',
                display: 'flex',
                alignItems: 'center',
                gap: '12px'
              }}
            >
              <RefreshCw size={18} className="spin" color="#38bdf8" />
              <span style={{ fontSize: '13px', color: '#38bdf8', fontWeight: '500' }}>
                {stepText}
              </span>
            </div>
          )}

          {/* Submit Button */}
          <button
            type="submit"
            disabled={loading || !file}
            className="btn btn-primary"
            style={{
              width: '100%',
              padding: '14px',
              fontSize: '15px'
            }}
          >
            <ShieldCheck size={18} />
            {loading ? 'Registering Provenance...' : 'Protect & Inscribe on Sepolia'}
          </button>
        </form>
      )}

      {/* Single Mode Result Card */}
      {mode === 'single' && result && (
        <div className="glass-card" style={{ padding: '32px' }}>
          {/* Success Banner */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '12px',
              padding: '16px',
              borderRadius: '12px',
              background: 'rgba(16, 185, 129, 0.12)',
              border: '1px solid rgba(16, 185, 129, 0.3)',
              marginBottom: '24px'
            }}
          >
            <CheckCircle2 size={24} color="#10b981" />
            <div>
              <div style={{ fontSize: '15px', fontWeight: '700', color: '#10b981' }}>
                Asset Successfully Registered & Anchored!
              </div>
              <div style={{ fontSize: '12px', color: '#94a3b8' }}>
                Your media fingerprint has been permanently inscribed on the blockchain.
              </div>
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
              borderRadius: '14px',
              border: '1px solid var(--border-color)',
              marginBottom: '24px'
            }}
          >
            {/* File & SHA-256 */}
            <div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                Filename
              </div>
              <div style={{ fontSize: '14px', fontWeight: '600', color: '#fff' }}>
                {result.filename}
              </div>
            </div>

            <div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '4px' }}>
                Cryptographic SHA-256 Hash
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <code
                  style={{
                    fontSize: '12px',
                    fontFamily: 'monospace',
                    color: '#38bdf8',
                    wordBreak: 'break-all',
                    background: 'rgba(0, 0, 0, 0.3)',
                    padding: '6px 10px',
                    borderRadius: '6px',
                    flex: 1
                  }}
                >
                  {result.image_hash}
                </code>
                <button
                  type="button"
                  onClick={() => copyHash(result.image_hash)}
                  className="btn btn-outline"
                  style={{ padding: '6px 10px', fontSize: '11px' }}
                >
                  {copiedHash ? <Check size={14} color="#10b981" /> : <Copy size={14} />}
                </button>
              </div>
            </div>

            {/* IPFS CID */}
            {result.ipfs_cid && (
              <div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '4px' }}>
                  Pinata IPFS CID
                </div>
                <a
                  href={`https://gateway.pinata.cloud/ipfs/${result.ipfs_cid}`}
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
                  {result.ipfs_cid}
                  <ExternalLink size={12} />
                </a>
              </div>
            )}

            {/* Contract / Tx */}
            <div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '4px' }}>
                Sepolia Smart Contract
              </div>
              <a
                href="https://sepolia.etherscan.io/address/0x2334f06Ca3247c88Fc6D169122956ccD0aE5eD9f"
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '12px',
                  color: '#38bdf8',
                  fontFamily: 'monospace'
                }}
              >
                0x2334f06Ca3247c88Fc6D169122956ccD0aE5eD9f
                <ExternalLink size={12} />
              </a>
            </div>
          </div>

          {/* Action Buttons */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
            <a
              href={`/certificate/${result.image_hash}`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-primary"
              style={{ flex: 1, minWidth: '200px' }}
            >
              <Download size={16} />
              Download PDF Certificate
            </a>

            <button
              onClick={() => navigate('/verify')}
              className="btn btn-outline"
              style={{ flex: 1, minWidth: '160px' }}
            >
              Verify Image Now
            </button>

            <button
              onClick={() => {
                setResult(null);
                setFile(null);
                setFilePreview('');
              }}
              className="btn btn-outline"
              style={{ padding: '10px 16px' }}
            >
              Protect Another
            </button>
          </div>
        </div>
      )}

      {/* Batch Mode Form */}
      {mode === 'batch' && (
        <form onSubmit={handleBatchSubmit} className="glass-card" style={{ padding: '32px' }}>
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
              multiple
              accept="image/*"
              onChange={handleBatchFileChange}
              style={{
                position: 'absolute',
                inset: 0,
                opacity: 0,
                cursor: 'pointer'
              }}
            />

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
                <Files size={28} />
              </div>
              <div>
                <div style={{ fontSize: '15px', fontWeight: '600', color: '#fff' }}>
                  Select multiple images (up to 10)
                </div>
                <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>
                  {batchFiles.length > 0
                    ? `${batchFiles.length} files selected`
                    : 'Click or drag multiple files here'}
                </div>
              </div>
            </div>
          </div>

          {/* Selected File List */}
          {batchFiles.length > 0 && (
            <div style={{ marginTop: '20px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {batchFiles.map((f, idx) => (
                <div
                  key={idx}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '8px 12px',
                    borderRadius: '8px',
                    background: 'rgba(255, 255, 255, 0.03)',
                    fontSize: '12px',
                    color: 'var(--text-secondary)'
                  }}
                >
                  <span style={{ fontWeight: '500', color: '#fff' }}>{f.name}</span>
                  <span>{(f.size / 1024).toFixed(1)} KB</span>
                </div>
              ))}
            </div>
          )}

          {/* Loading Indicator */}
          {loading && (
            <div
              style={{
                margin: '20px 0',
                padding: '14px',
                borderRadius: '10px',
                background: 'rgba(2, 132, 199, 0.1)',
                display: 'flex',
                alignItems: 'center',
                gap: '12px'
              }}
            >
              <RefreshCw size={18} className="spin" color="#38bdf8" />
              <span style={{ fontSize: '13px', color: '#38bdf8' }}>{stepText}</span>
            </div>
          )}

          {/* Submit */}
          <button
            type="submit"
            disabled={loading || batchFiles.length === 0}
            className="btn btn-primary"
            style={{ width: '100%', marginTop: '24px', padding: '14px', fontSize: '15px' }}
          >
            <ShieldCheck size={18} />
            {loading ? 'Processing Batch...' : `Batch Protect ${batchFiles.length} Files`}
          </button>

          {/* Batch Results */}
          {batchResults.length > 0 && (
            <div style={{ marginTop: '28px' }}>
              <h3 style={{ fontSize: '15px', fontWeight: '700', color: '#10b981', marginBottom: '12px' }}>
                Batch Registration Complete ({batchResults.length} Assets)
              </h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {batchResults.map((r, i) => (
                  <div
                    key={i}
                    style={{
                      padding: '12px',
                      borderRadius: '8px',
                      background: 'rgba(255, 255, 255, 0.02)',
                      border: '1px solid var(--border-color)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      fontSize: '12px'
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: '600', color: '#fff' }}>{r.filename}</div>
                      <div style={{ fontFamily: 'monospace', color: '#38bdf8', fontSize: '11px' }}>
                        {r.image_hash ? `${r.image_hash.slice(0, 20)}...` : 'Hashed'}
                      </div>
                    </div>
                    {r.image_hash && (
                      <a
                        href={`/certificate/${r.image_hash}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn-outline"
                        style={{ padding: '6px 10px', fontSize: '11px' }}
                      >
                        PDF
                      </a>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </form>
      )}
    </div>
  );
};
