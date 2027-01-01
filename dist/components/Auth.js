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
Object.defineProperty(exports, "__esModule", { value: true });
exports.Auth = void 0;
const react_1 = __importStar(require("react"));
const react_native_1 = require("react-native");
const Auth = ({ onTokenReceived }) => {
    const [isLoading, setIsLoading] = (0, react_1.useState)(false);
    const [status, setStatus] = (0, react_1.useState)('idle');
    const [errorMsg, setErrorMsg] = (0, react_1.useState)(null);
    const [deliveryWarning, setDeliveryWarning] = (0, react_1.useState)(null);
    const mounted = (0, react_1.useRef)(true);
    const pendingAttempts = (0, react_1.useRef)(new Set());
    const latestAttempt = (0, react_1.useRef)(0);
    (0, react_1.useEffect)(() => {
        mounted.current = true;
        const attempts = pendingAttempts.current;
        return () => {
            mounted.current = false;
            latestAttempt.current++;
            attempts.forEach(cancel => cancel());
            attempts.clear();
        };
    }, []);
    const handleAuth = async () => {
        if (!mounted.current)
            return;
        const attempt = ++latestAttempt.current;
        setIsLoading(true);
        setStatus('idle');
        setErrorMsg(null);
        setDeliveryWarning(null);
        const controller = typeof AbortController === 'function' ? new AbortController() : undefined;
        let timeout;
        let cancelled = false;
        let cancelAttempt = () => { };
        const deadline = new Promise((_, reject) => {
            cancelAttempt = () => {
                cancelled = true;
                clearTimeout(timeout);
                reject(new Error('Authentication cancelled'));
                controller?.abort();
            };
            timeout = setTimeout(() => {
                reject(new Error('Authentication timed out. Organization creation may have completed; check the gateway before trying again.'));
                controller?.abort();
            }, 30000);
        });
        pendingAttempts.current.add(cancelAttempt);
        const isCurrent = () => !cancelled && mounted.current;
        try {
            // Step 1: Create organization
            const orgRes = await Promise.race([fetch('https://gateway.dev.netsepio.com/api/v1.1/organisation', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    signal: controller?.signal,
                }), deadline]);
            if (!isCurrent())
                return;
            const orgData = await Promise.race([orgRes.json(), deadline]);
            if (!isCurrent())
                return;
            if (!orgRes.ok) {
                const msg = orgData?.message || 'Failed to create organization';
                setErrorMsg(msg);
                setStatus('error');
                console.error('Org creation error:', orgData);
                return;
            }
            const apiKey = orgData.api_key;
            if (!apiKey) {
                setErrorMsg('No API key returned');
                setStatus('error');
                console.error('No API key in orgData:', orgData);
                return;
            }
            // Step 2: Get token
            const tokenRes = await Promise.race([fetch('https://gateway.dev.netsepio.com/api/v1.1/organisation/token', {
                    method: 'GET',
                    headers: { 'X-ORG-API-KEY': apiKey },
                    signal: controller?.signal,
                }), deadline]);
            if (!isCurrent())
                return;
            const tokenData = await Promise.race([tokenRes.json(), deadline]);
            if (!isCurrent())
                return;
            if (!tokenRes.ok) {
                const msg = tokenData?.message || 'Failed to generate token';
                setErrorMsg(msg);
                setStatus('error');
                console.error('Token generation error:', tokenData);
                return;
            }
            const token = tokenData?.payload?.token || tokenData?.payload?.Token;
            if (!token) {
                setErrorMsg('No token returned');
                setStatus('error');
                console.error('No token in tokenData:', tokenData);
                return;
            }
            setStatus('success');
            const reportDeliveryFailure = () => {
                if (isCurrent() && attempt === latestAttempt.current) {
                    setDeliveryWarning('The application could not finish handling the generated token. Check the application before creating another organization.');
                }
            };
            try {
                Promise.resolve(onTokenReceived(token)).catch(reportDeliveryFailure);
            }
            catch {
                reportDeliveryFailure();
            }
        }
        catch (e) {
            if (isCurrent()) {
                setErrorMsg(e?.message || 'Unknown error');
                setStatus('error');
                console.error('Auth error:', e);
            }
        }
        finally {
            clearTimeout(timeout);
            pendingAttempts.current.delete(cancelAttempt);
            if (isCurrent())
                setIsLoading(false);
        }
    };
    return (<react_native_1.View style={styles.container}>
      <react_native_1.TouchableOpacity style={styles.button} onPress={handleAuth} disabled={isLoading}>
        {isLoading ? (<react_native_1.ActivityIndicator color="#fff"/>) : (<react_native_1.Text style={styles.buttonText}>Create Organization & Get Token</react_native_1.Text>)}
      </react_native_1.TouchableOpacity>
      {status === 'success' && <react_native_1.Text style={styles.success}>Token generated!</react_native_1.Text>}
      {status === 'error' && (<react_native_1.Text style={styles.error}>{errorMsg || 'Something went wrong. Try again.'}</react_native_1.Text>)}
      {deliveryWarning && <react_native_1.Text style={styles.warning}>{deliveryWarning}</react_native_1.Text>}
    </react_native_1.View>);
};
exports.Auth = Auth;
const styles = react_native_1.StyleSheet.create({
    container: {
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
    },
    button: {
        backgroundColor: '#007AFF',
        padding: 16,
        borderRadius: 8,
        minWidth: 220,
        alignItems: 'center',
        marginBottom: 16,
    },
    buttonText: {
        color: '#fff',
        fontSize: 16,
        fontWeight: 'bold',
    },
    success: {
        color: '#10b981',
        fontSize: 16,
        marginTop: 8,
    },
    error: {
        color: '#ef4444',
        fontSize: 16,
        marginTop: 8,
    },
    warning: {
        color: '#92400e',
        fontSize: 16,
        marginTop: 8,
    },
});
