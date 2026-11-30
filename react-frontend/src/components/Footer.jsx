import React from 'react';
import { ExternalLink, Shield, Layers, FileCheck, Database } from 'lucide-react';

export const Footer = () => {
  return (
    <footer
      style={{
        marginTop: 'auto',
        borderTop: '1px solid var(--border-color)',
        background: '#080c14',
        padding: '36px 0 24px 0',
        fontSize: '13px',
        color: 'var(--text-secondary)'
      }}
    >
      <div className="container">
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
            gap: '32px',
            marginBottom: '32px'
          }}
        >
          {/* Brand & Contract */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
              <Shield size={18} color="#38bdf8" />
              <span style={{ fontSize: '15px', fontWeight: '700', color: '#fff' }}>BlockVision 2.0</span>
            </div>
            <p style={{ fontSize: '12px', lineHeight: '1.6', color: 'var(--text-muted)', marginBottom: '12px' }}>
              Enterprise decentralized digital asset provenance, multi-chain timestamping, AI forensic ELA integrity, and C2PA content credentials.
            </p>
            <a
              href="https://sepolia.etherscan.io/address/0x2334f06Ca3247c88Fc6D169122956ccD0aE5eD9f"
              target="_blank"
              rel="noopener noreferrer"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 10px',
                borderRadius: '6px',
                background: 'rgba(255, 255, 255, 0.04)',
                border: '1px solid var(--border-color)',
                fontSize: '11px',
                fontFamily: 'monospace',
                color: '#38bdf8'
              }}
            >
              Contract: 0x2334...eD9f
              <ExternalLink size={12} />
            </a>
          </div>

          {/* Infrastructure */}
          <div>
            <h4 style={{ fontSize: '13px', fontWeight: '600', color: '#fff', marginBottom: '12px' }}>
              Protocol Standards
            </h4>
            <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <li style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px' }}>
                <Layers size={14} color="#10b981" />
                Ethereum Sepolia Layer-1 Contract
              </li>
              <li style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px' }}>
                <Database size={14} color="#f59e0b" />
                Pinata Decentralized IPFS Storage
              </li>
              <li style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px' }}>
                <FileCheck size={14} color="#38bdf8" />
                C2PA Coalition for Content Provenance
              </li>
            </ul>
          </div>

          {/* Security & Forensics */}
          <div>
            <h4 style={{ fontSize: '13px', fontWeight: '600', color: '#fff', marginBottom: '12px' }}>
              Tamper & Forensics
            </h4>
            <p style={{ fontSize: '12px', lineHeight: '1.6', color: 'var(--text-muted)' }}>
              Dual cryptographic SHA-256 validation combined with Error Level Analysis (ELA) frequency heatmaps to detect Photoshop splicing, deepfakes, and pixel manipulation.
            </p>
          </div>
        </div>

        {/* Bottom Bar */}
        <div
          style={{
            paddingTop: '20px',
            borderTop: '1px solid var(--border-color)',
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
            fontSize: '11px',
            color: 'var(--text-muted)'
          }}
        >
          <div>
            © {new Date().getFullYear()} BlockVision 2.0. Built for immutable digital authenticity.
          </div>
          <div style={{ display: 'flex', gap: '16px' }}>
            <span>Network: Sepolia (11155111)</span>
            <span>Ledger: Multi-Store Failover</span>
          </div>
        </div>
      </div>
    </footer>
  );
};
