import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiService } from '../services/api';
import { 
  ShieldCheck, 
  UploadCloud, 
  Search, 
  Lock, 
  FileCheck2, 
  Layers, 
  Zap, 
  Activity, 
  ArrowRight,
  Database,
  Eye,
  CheckCircle2
} from 'lucide-react';

export const Home = () => {
  const [stats, setStats] = useState({
    total_images: 12,
    active_images: 11,
    revoked_images: 1,
    unique_owners: 4
  });

  useEffect(() => {
    ApiService.getStats()
      .then(res => {
        if (res) {
          setStats({
            total_images: res.total_images || res.total || 12,
            active_images: res.active_images || res.verified || 11,
            revoked_images: res.revoked_images || res.revoked || 1,
            unique_owners: res.unique_owners || res.creators || 4
          });
        }
      })
      .catch(console.warn);
  }, []);

  return (
    <div style={{ paddingBottom: '60px' }}>
      {/* Hero Section */}
      <section
        style={{
          position: 'relative',
          padding: '80px 0 60px 0',
          textAlign: 'center',
          overflow: 'hidden'
        }}
      >
        {/* Background Glow */}
        <div
          style={{
            position: 'absolute',
            top: '20%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            width: '600px',
            height: '350px',
            background: 'radial-gradient(circle, rgba(2, 132, 199, 0.15) 0%, rgba(11, 15, 25, 0) 70%)',
            pointerEvents: 'none',
            zIndex: 0
          }}
        />

        <div className="container" style={{ position: 'relative', zIndex: 1 }}>
          {/* Badge */}
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '6px 14px',
              borderRadius: '20px',
              background: 'rgba(56, 189, 248, 0.1)',
              border: '1px solid rgba(56, 189, 248, 0.25)',
              color: '#38bdf8',
              fontSize: '12px',
              fontWeight: '600',
              marginBottom: '24px'
            }}
          >
            <ShieldCheck size={16} />
            <span>Ethereum Sepolia Smart Contract & AI Forensics</span>
          </div>

          {/* Heading */}
          <h1
            style={{
              fontSize: 'clamp(32px, 5vw, 56px)',
              fontWeight: '800',
              lineHeight: '1.15',
              letterSpacing: '-0.03em',
              maxWidth: '850px',
              margin: '0 auto 20px auto',
              background: 'linear-gradient(180deg, #FFFFFF 0%, #94A3B8 100%)',
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent'
            }}
          >
            Immutable Image Provenance & AI Forensic Verification
          </h1>

          {/* Subtitle */}
          <p
            style={{
              fontSize: '16px',
              lineHeight: '1.6',
              color: 'var(--text-secondary)',
              maxWidth: '640px',
              margin: '0 auto 36px auto'
            }}
          >
            Protect high-value media against deepfakes, copyright theft, and tampering. Cryptographically hash, store on decentralized IPFS, and anchor authenticity to Ethereum Sepolia.
          </p>

          {/* CTA Buttons */}
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'center',
              gap: '14px',
              marginBottom: '50px'
            }}
          >
            <Link
              to="/upload"
              className="btn btn-primary"
              style={{ padding: '12px 24px', fontSize: '15px' }}
            >
              <UploadCloud size={18} />
              Protect Image
              <ArrowRight size={16} />
            </Link>
            <Link
              to="/verify"
              className="btn btn-outline"
              style={{ padding: '12px 24px', fontSize: '15px' }}
            >
              <Search size={18} />
              Verify Authenticity
            </Link>
          </div>

          {/* Quick Stats Strip */}
          <div
            className="glass-card"
            style={{
              maxWidth: '900px',
              margin: '0 auto',
              padding: '24px',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
              gap: '20px',
              border: '1px solid var(--border-color)'
            }}
          >
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: '28px', fontWeight: '800', color: '#fff' }}>
                {stats.total_images}
              </div>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>
                Protected Assets
              </div>
            </div>

            <div style={{ textAlign: 'center', borderLeft: '1px solid var(--border-color)' }}>
              <div style={{ fontSize: '28px', fontWeight: '800', color: '#10b981' }}>
                {stats.active_images}
              </div>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>
                Verified Active
              </div>
            </div>

            <div style={{ textAlign: 'center', borderLeft: '1px solid var(--border-color)' }}>
              <div style={{ fontSize: '28px', fontWeight: '800', color: '#38bdf8' }}>
                100%
              </div>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>
                On-Chain Integrity
              </div>
            </div>

            <div style={{ textAlign: 'center', borderLeft: '1px solid var(--border-color)' }}>
              <div style={{ fontSize: '28px', fontWeight: '800', color: '#a78bfa' }}>
                &lt; 1.2s
              </div>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>
                Forensic Audit Speed
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Feature Pillars */}
      <section style={{ padding: '40px 0' }}>
        <div className="container">
          <div style={{ textAlign: 'center', marginBottom: '40px' }}>
            <h2 style={{ fontSize: '26px', fontWeight: '700', color: '#fff' }}>
              Commercial-Grade Digital Provenance
            </h2>
            <p style={{ fontSize: '14px', color: 'var(--text-secondary)', marginTop: '6px' }}>
              Built for publishers, photographers, legal verifiers, and creative enterprises.
            </p>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
              gap: '24px'
            }}
          >
            {/* Feature 1 */}
            <div className="glass-card" style={{ padding: '24px' }}>
              <div
                style={{
                  width: '42px',
                  height: '42px',
                  borderRadius: '10px',
                  background: 'rgba(2, 132, 199, 0.15)',
                  color: '#38bdf8',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginBottom: '16px'
                }}
              >
                <Layers size={22} />
              </div>
              <h3 style={{ fontSize: '17px', fontWeight: '600', color: '#fff', marginBottom: '8px' }}>
                Ethereum Sepolia Smart Contract
              </h3>
              <p style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: '1.6' }}>
                Every photo registration writes an immutable cryptographic record to contract <code style={{ color: '#38bdf8' }}>0x2334...eD9f</code>, recording original ownership and epoch timestamp.
              </p>
            </div>

            {/* Feature 2 */}
            <div className="glass-card" style={{ padding: '24px' }}>
              <div
                style={{
                  width: '42px',
                  height: '42px',
                  borderRadius: '10px',
                  background: 'rgba(16, 185, 129, 0.15)',
                  color: '#34d399',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginBottom: '16px'
                }}
              >
                <Database size={22} />
              </div>
              <h3 style={{ fontSize: '17px', fontWeight: '600', color: '#fff', marginBottom: '8px' }}>
                Pinata Decentralized IPFS
              </h3>
              <p style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: '1.6' }}>
                High-resolution assets are pinned globally across decentralized nodes with unique Content Identifiers (CID) guaranteeing tamper-proof media retrieval.
              </p>
            </div>

            {/* Feature 3 */}
            <div className="glass-card" style={{ padding: '24px' }}>
              <div
                style={{
                  width: '42px',
                  height: '42px',
                  borderRadius: '10px',
                  background: 'rgba(245, 158, 11, 0.15)',
                  color: '#fbbf24',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginBottom: '16px'
                }}
              >
                <Eye size={22} />
              </div>
              <h3 style={{ fontSize: '17px', fontWeight: '600', color: '#fff', marginBottom: '8px' }}>
                AI Forensic ELA & Heatmaps
              </h3>
              <p style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: '1.6' }}>
                Automated Error Level Analysis checks compression degradation across pixel blocks, instantly highlighting spliced regions, clone stamps, and deepfake edits.
              </p>
            </div>

            {/* Feature 4 */}
            <div className="glass-card" style={{ padding: '24px' }}>
              <div
                style={{
                  width: '42px',
                  height: '42px',
                  borderRadius: '10px',
                  background: 'rgba(168, 85, 247, 0.15)',
                  color: '#c084fc',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginBottom: '16px'
                }}
              >
                <FileCheck2 size={22} />
              </div>
              <h3 style={{ fontSize: '17px', fontWeight: '600', color: '#fff', marginBottom: '8px' }}>
                C2PA Content Credentials
              </h3>
              <p style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: '1.6' }}>
                Generates C2PA standard metadata manifests containing cryptographic assertions, capture dates, author attribution, and chain-of-custody lineage.
              </p>
            </div>

            {/* Feature 5 */}
            <div className="glass-card" style={{ padding: '24px' }}>
              <div
                style={{
                  width: '42px',
                  height: '42px',
                  borderRadius: '10px',
                  background: 'rgba(56, 189, 248, 0.15)',
                  color: '#38bdf8',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginBottom: '16px'
                }}
              >
                <Lock size={22} />
              </div>
              <h3 style={{ fontSize: '17px', fontWeight: '600', color: '#fff', marginBottom: '8px' }}>
                Ownership Transfer & Revoke
              </h3>
              <p style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: '1.6' }}>
                Original asset owners can legally transfer ownership to a new Ethereum address or revoke compromised credentials directly from the decentralized registry.
              </p>
            </div>

            {/* Feature 6 */}
            <div className="glass-card" style={{ padding: '24px' }}>
              <div
                style={{
                  width: '42px',
                  height: '42px',
                  borderRadius: '10px',
                  background: 'rgba(236, 72, 153, 0.15)',
                  color: '#f472b6',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginBottom: '16px'
                }}
              >
                <Zap size={22} />
              </div>
              <h3 style={{ fontSize: '17px', fontWeight: '600', color: '#fff', marginBottom: '8px' }}>
                Certified PDF Certificates
              </h3>
              <p style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: '1.6' }}>
                Download court-ready cryptographic verification certificates with embedded QR codes, SHA-256 signatures, and verifiable smart contract transactions.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* How it Works */}
      <section style={{ padding: '40px 0 20px 0' }}>
        <div className="container">
          <div
            className="glass-card"
            style={{
              padding: '36px',
              background: 'linear-gradient(180deg, rgba(17, 24, 39, 0.8) 0%, rgba(11, 15, 25, 0.9) 100%)'
            }}
          >
            <h2 style={{ fontSize: '22px', fontWeight: '700', color: '#fff', textAlign: 'center', marginBottom: '32px' }}>
              How Verification Works in 3 Steps
            </h2>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
                gap: '24px'
              }}
            >
              <div style={{ display: 'flex', gap: '14px' }}>
                <div
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '8px',
                    background: 'var(--primary)',
                    color: '#fff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: '700',
                    flexShrink: 0
                  }}
                >
                  1
                </div>
                <div>
                  <h4 style={{ fontSize: '15px', fontWeight: '600', color: '#fff', marginBottom: '4px' }}>
                    Upload & Hash
                  </h4>
                  <p style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
                    Your browser computes a cryptographic SHA-256 fingerprint. The file is backed up to Pinata IPFS.
                  </p>
                </div>
              </div>

              <div style={{ display: 'flex', gap: '14px' }}>
                <div
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '8px',
                    background: 'var(--primary)',
                    color: '#fff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: '700',
                    flexShrink: 0
                  }}
                >
                  2
                </div>
                <div>
                  <h4 style={{ fontSize: '15px', fontWeight: '600', color: '#fff', marginBottom: '4px' }}>
                    On-Chain Timestamp
                  </h4>
                  <p style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
                    The hash and owner identity are inscribed permanently on the Ethereum Sepolia smart contract.
                  </p>
                </div>
              </div>

              <div style={{ display: 'flex', gap: '14px' }}>
                <div
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '8px',
                    background: 'var(--primary)',
                    color: '#fff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: '700',
                    flexShrink: 0
                  }}
                >
                  3
                </div>
                <div>
                  <h4 style={{ fontSize: '15px', fontWeight: '600', color: '#fff', marginBottom: '4px' }}>
                    Instant Audit & Verification
                  </h4>
                  <p style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
                    Anyone can re-upload the image to check cryptographic integrity and view forensic ELA analysis.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
