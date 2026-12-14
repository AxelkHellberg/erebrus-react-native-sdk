import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import WireGuardVpnModule, { type WireGuardStatus } from "react-native-wireguard-vpn-connect";
import { Alert, AppState } from 'react-native';

interface VPNConfig {
  privateKey: string;
  publicKey: string;
  address: string;
  serverAddress: string;
  serverPort: number;
  allowedIPs: string[];
  dns?: string[];
  mtu?: number;
  presharedKey?: string;
  persistentKeepalive?: number;
}

interface VPNContextType {
  vpnStatus: WireGuardStatus | null;
  isConnecting: boolean;
  isDisconnecting: boolean;
  isInitialized: boolean;
  connectVPN: (config: VPNConfig) => Promise<void>;
  disconnectVPN: () => Promise<void>;
  updateStatus: () => Promise<void>;
}

const VPNContext = createContext<VPNContextType | undefined>(undefined);

export const useVPN = () => {
  const context = useContext(VPNContext);
  if (!context) {
    throw new Error('useVPN must be used within a VPNProvider');
  }
  return context;
};

interface VPNProviderProps {
  children: React.ReactNode;
}

export const VPNProvider: React.FC<VPNProviderProps> = ({ children }) => {
  const [vpnStatus, setVpnStatus] = useState<WireGuardStatus | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isDisconnecting, setIsDisconnecting] = useState(false);
  const [isInitialized, setIsInitialized] = useState(false);
  const mounted = useRef(false);
  const statusRequest = useRef(0);
  const statusAttempt = useRef<{ cancel: () => void } | null>(null);
  const operation = useRef<'connect' | 'disconnect' | null>(null);

  const initializeVPN = useCallback(async () => {
    try {
      await WireGuardVpnModule.initialize();
      setIsInitialized(true);
      await updateStatus();
    } catch (error: any) {
      console.error("VPN initialization failed:", error);
      Alert.alert("Initialization Error", error.message || "Unknown error occurred");
    }
  }, []);

  const updateStatus = useCallback(async () => {
    if (!mounted.current) return;
    const request = ++statusRequest.current;
    statusAttempt.current?.cancel();
    let cancelled = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let cancel = () => {};
    const interrupted = new Promise<never>((_, reject) => {
      cancel = () => {
        cancelled = true;
        clearTimeout(timeout);
        reject(new Error('VPN status request cancelled'));
      };
      timeout = setTimeout(() => reject(new Error('VPN status request timed out')), 30_000);
    });
    const attempt = { cancel };
    statusAttempt.current = attempt;
    try {
      // A stalled read must not retain ownership after a native connection change completes.
      const status = await Promise.race([WireGuardVpnModule.getStatus(), interrupted]);
      if (!cancelled && mounted.current && request === statusRequest.current) setVpnStatus(status);
    } catch (error: any) {
      if (!cancelled && mounted.current && request === statusRequest.current) {
        console.error("Failed to get VPN status:", error);
      }
    } finally {
      clearTimeout(timeout);
      if (statusAttempt.current === attempt) statusAttempt.current = null;
    }
  }, []);

  const connectVPN = useCallback(async (config: VPNConfig) => {
    if (operation.current !== null || !isInitialized) {
      return;
    }

    operation.current = 'connect';
    setIsConnecting(true);
    try {
      if (!config.privateKey || !config.publicKey) {
        throw new Error("Invalid cryptographic keys");
      }

      await WireGuardVpnModule.connect(config);
      await updateStatus();
    } catch (error: any) {
      console.error("Connection failed:", error);
      let errorMessage = error.message || "Unknown error occurred";
      if (errorMessage.includes("KeyFormat")) {
        errorMessage = "Invalid key format";
      } else if (errorMessage.includes("timeout")) {
        errorMessage = "Connection timeout";
      }
      Alert.alert("Connection Failed", errorMessage);
    } finally {
      operation.current = null;
      setIsConnecting(false);
    }
  }, [isInitialized, updateStatus]);

  const disconnectVPN = useCallback(async () => {
    if (operation.current !== null) return;

    operation.current = 'disconnect';
    setIsDisconnecting(true);
    try {
      await WireGuardVpnModule.disconnect();
      await updateStatus();
    } catch (error: any) {
      console.error("Disconnection failed:", error);
      Alert.alert("Disconnection Failed", error.message || "Unknown error occurred");
    } finally {
      operation.current = null;
      setIsDisconnecting(false);
    }
  }, [updateStatus]);

  useEffect(() => {
    mounted.current = true;
    initializeVPN();
    return () => {
      mounted.current = false;
      statusRequest.current += 1;
      statusAttempt.current?.cancel();
    };
  }, [initializeVPN]);

  useEffect(() => {
    if (!isInitialized) return;
    let listening = true;
    let previousState = AppState.currentState;
    const subscription = AppState.addEventListener('change', nextState => {
      if (!listening || !mounted.current) return;
      const returning = previousState === 'background' || previousState === 'inactive';
      previousState = nextState;
      if (returning && nextState === 'active') void updateStatus();
    });
    return () => {
      listening = false;
      subscription.remove();
    };
  }, [isInitialized, updateStatus]);

  const value = {
    vpnStatus,
    isConnecting,
    isDisconnecting,
    isInitialized,
    connectVPN,
    disconnectVPN,
    updateStatus,
  };

  return <VPNContext.Provider value={value}>{children}</VPNContext.Provider>;
};
