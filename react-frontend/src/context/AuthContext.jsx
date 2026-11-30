import React, { createContext, useContext, useState, useEffect } from 'react';
import { ApiService } from '../services/api';

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [wallet, setWallet] = useState(localStorage.getItem('blockvision_wallet') || '');
  const [guestId, setGuestId] = useState(localStorage.getItem('blockvision_guest_id') || '');
  const [token, setToken] = useState(localStorage.getItem('blockvision_token') || '');
  const [loginType, setLoginType] = useState(localStorage.getItem('blockvision_login_type') || '');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [authError, setAuthError] = useState('');

  const isLoggedIn = Boolean(wallet || guestId);

  // Sync state to localStorage
  useEffect(() => {
    if (wallet) {
      localStorage.setItem('blockvision_wallet', wallet);
      localStorage.setItem('blockvision_login_type', 'wallet');
    } else {
      localStorage.removeItem('blockvision_wallet');
    }
  }, [wallet]);

  useEffect(() => {
    if (guestId) {
      localStorage.setItem('blockvision_guest_id', guestId);
      localStorage.setItem('blockvision_login_type', 'guest');
    } else {
      localStorage.removeItem('blockvision_guest_id');
    }
  }, [guestId]);

  useEffect(() => {
    if (token) {
      localStorage.setItem('blockvision_token', token);
    } else {
      localStorage.removeItem('blockvision_token');
    }
  }, [token]);

  // MetaMask Account Change Listener
  useEffect(() => {
    if (typeof window !== 'undefined' && window.ethereum) {
      const handleAccountsChanged = (accounts) => {
        if (accounts.length === 0) {
          logout();
        } else if (loginType === 'wallet' && accounts[0].toLowerCase() !== wallet.toLowerCase()) {
          setWallet(accounts[0].toLowerCase());
          ApiService.walletLogin(accounts[0].toLowerCase()).then(res => {
            if (res.token) setToken(res.token);
          }).catch(console.error);
        }
      };

      window.ethereum.on('accountsChanged', handleAccountsChanged);
      return () => {
        if (window.ethereum.removeListener) {
          window.ethereum.removeListener('accountsChanged', handleAccountsChanged);
        }
      };
    }
  }, [loginType, wallet]);

  const connectWallet = async () => {
    setLoading(true);
    setAuthError('');
    try {
      if (typeof window === 'undefined' || !window.ethereum) {
        throw new Error('MetaMask or Web3 wallet is not detected. Please install MetaMask to connect.');
      }

      const accounts = await window.ethereum.request({ method: 'eth_requestAccounts' });
      if (!accounts || accounts.length === 0) {
        throw new Error('No account selected.');
      }

      const address = accounts[0].toLowerCase();
      // Authenticate with backend
      const loginRes = await ApiService.walletLogin(address);
      
      setWallet(address);
      setGuestId('');
      setLoginType('wallet');
      if (loginRes.token) {
        setToken(loginRes.token);
      }
      setIsModalOpen(false);
      return address;
    } catch (err) {
      console.error('Wallet connect error:', err);
      setAuthError(err.message || 'Failed to connect MetaMask');
      throw err;
    } finally {
      setLoading(false);
    }
  };

  const createGuestAccount = async () => {
    setLoading(true);
    setAuthError('');
    try {
      const res = await ApiService.createGuest();
      if (!res.guest_id) {
        throw new Error(res.error || 'Failed to generate Guest ID');
      }

      setGuestId(res.guest_id);
      setWallet('');
      setLoginType('guest');
      if (res.token) {
        setToken(res.token);
      }
      setIsModalOpen(false);
      return res.guest_id;
    } catch (err) {
      console.error('Guest creation error:', err);
      setAuthError(err.message || 'Could not generate guest session');
      throw err;
    } finally {
      setLoading(false);
    }
  };

  const loginWithGuestId = async (gid) => {
    setLoading(true);
    setAuthError('');
    try {
      if (!gid || !gid.trim()) {
        throw new Error('Please enter a valid Guest ID');
      }

      const res = await ApiService.guestLogin(gid.trim());
      if (res.error && !res.guest_id) {
        throw new Error(res.error || 'Invalid Guest ID');
      }

      const verifiedId = res.guest_id || gid.trim();
      setGuestId(verifiedId);
      setWallet('');
      setLoginType('guest');
      if (res.token) {
        setToken(res.token);
      }
      setIsModalOpen(false);
      return verifiedId;
    } catch (err) {
      console.error('Guest login error:', err);
      setAuthError(err.message || 'Failed to login with Guest ID');
      throw err;
    } finally {
      setLoading(false);
    }
  };

  const logout = () => {
    setWallet('');
    setGuestId('');
    setToken('');
    setLoginType('');
    localStorage.removeItem('blockvision_wallet');
    localStorage.removeItem('blockvision_guest_id');
    localStorage.removeItem('blockvision_token');
    localStorage.removeItem('blockvision_login_type');
  };

  const openModal = () => {
    setAuthError('');
    setIsModalOpen(true);
  };

  const closeModal = () => {
    setIsModalOpen(false);
  };

  const currentIdentifier = wallet || guestId;

  return (
    <AuthContext.Provider
      value={{
        wallet,
        guestId,
        token,
        loginType,
        isLoggedIn,
        currentIdentifier,
        isModalOpen,
        loading,
        authError,
        connectWallet,
        createGuestAccount,
        loginWithGuestId,
        logout,
        openModal,
        closeModal
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
