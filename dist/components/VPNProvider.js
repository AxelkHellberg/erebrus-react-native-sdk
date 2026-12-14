"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.VPNProvider = exports.useVPN = void 0;
const react_1 = __importStar(require("react"));
const react_native_wireguard_vpn_connect_1 = __importDefault(require("react-native-wireguard-vpn-connect"));
const react_native_1 = require("react-native");
const VPNContext = (0, react_1.createContext)(undefined);
const useVPN = () => {
    const context = (0, react_1.useContext)(VPNContext);
    if (!context) {
        throw new Error('useVPN must be used within a VPNProvider');
    }
    return context;
};
exports.useVPN = useVPN;
const VPNProvider = ({ children }) => {
    const [vpnStatus, setVpnStatus] = (0, react_1.useState)(null);
    const [isConnecting, setIsConnecting] = (0, react_1.useState)(false);
    const [isDisconnecting, setIsDisconnecting] = (0, react_1.useState)(false);
    const [isInitialized, setIsInitialized] = (0, react_1.useState)(false);
    const mounted = (0, react_1.useRef)(false);
    const statusRequest = (0, react_1.useRef)(0);
    const statusAttempt = (0, react_1.useRef)(null);
    const operation = (0, react_1.useRef)(null);
    const initializeVPN = (0, react_1.useCallback)(async () => {
        try {
            await react_native_wireguard_vpn_connect_1.default.initialize();
            setIsInitialized(true);
            await updateStatus();
        }
        catch (error) {
            console.error("VPN initialization failed:", error);
            react_native_1.Alert.alert("Initialization Error", error.message || "Unknown error occurred");
        }
    }, []);
    const updateStatus = (0, react_1.useCallback)(async () => {
        if (!mounted.current)
            return;
        const request = ++statusRequest.current;
        statusAttempt.current?.cancel();
        let cancelled = false;
        let timeout;
        let cancel = () => { };
        const interrupted = new Promise((_, reject) => {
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
            const status = await Promise.race([react_native_wireguard_vpn_connect_1.default.getStatus(), interrupted]);
            if (!cancelled && mounted.current && request === statusRequest.current)
                setVpnStatus(status);
        }
        catch (error) {
            if (!cancelled && mounted.current && request === statusRequest.current) {
                console.error("Failed to get VPN status:", error);
            }
        }
        finally {
            clearTimeout(timeout);
            if (statusAttempt.current === attempt)
                statusAttempt.current = null;
        }
    }, []);
    const connectVPN = (0, react_1.useCallback)(async (config) => {
        if (operation.current !== null || !isInitialized) {
            return;
        }
        operation.current = 'connect';
        setIsConnecting(true);
        try {
            if (!config.privateKey || !config.publicKey) {
                throw new Error("Invalid cryptographic keys");
            }
            await react_native_wireguard_vpn_connect_1.default.connect(config);
            await updateStatus();
        }
        catch (error) {
            console.error("Connection failed:", error);
            let errorMessage = error.message || "Unknown error occurred";
            if (errorMessage.includes("KeyFormat")) {
                errorMessage = "Invalid key format";
            }
            else if (errorMessage.includes("timeout")) {
                errorMessage = "Connection timeout";
            }
            react_native_1.Alert.alert("Connection Failed", errorMessage);
        }
        finally {
            operation.current = null;
            setIsConnecting(false);
        }
    }, [isInitialized, updateStatus]);
    const disconnectVPN = (0, react_1.useCallback)(async () => {
        if (operation.current !== null)
            return;
        operation.current = 'disconnect';
        setIsDisconnecting(true);
        try {
            await react_native_wireguard_vpn_connect_1.default.disconnect();
            await updateStatus();
        }
        catch (error) {
            console.error("Disconnection failed:", error);
            react_native_1.Alert.alert("Disconnection Failed", error.message || "Unknown error occurred");
        }
        finally {
            operation.current = null;
            setIsDisconnecting(false);
        }
    }, [updateStatus]);
    (0, react_1.useEffect)(() => {
        mounted.current = true;
        initializeVPN();
        return () => {
            mounted.current = false;
            statusRequest.current += 1;
            statusAttempt.current?.cancel();
        };
    }, [initializeVPN]);
    (0, react_1.useEffect)(() => {
        if (!isInitialized)
            return;
        let listening = true;
        let previousState = react_native_1.AppState.currentState;
        const subscription = react_native_1.AppState.addEventListener('change', nextState => {
            if (!listening || !mounted.current)
                return;
            const returning = previousState === 'background' || previousState === 'inactive';
            previousState = nextState;
            if (returning && nextState === 'active')
                void updateStatus();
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
exports.VPNProvider = VPNProvider;
