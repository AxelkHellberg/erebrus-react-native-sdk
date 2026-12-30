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
const AUTH_TIMEOUT_MS = 30_000;
const CALLBACK_WARNING = 'Token generated, but the application callback failed. Check the application before creating another organization.';
const Auth = ({ onTokenReceived, gatewayUrl = 'https://gateway.dev.netsepio.com/', }) => {
    const [isLoading, setIsLoading] = (0, react_1.useState)(false);
    const [status, setStatus] = (0, react_1.useState)('idle');
    const [errorMsg, setErrorMsg] = (0, react_1.useState)(null);
    const [callbackWarning, setCallbackWarning] = (0, react_1.useState)(null);
    const gatewayBaseUrl = gatewayUrl.replace(/\/+$/, '');
    const attempt = (0, react_1.useRef)(0);
    const inFlight = (0, react_1.useRef)(false);
    const mounted = (0, react_1.useRef)(false);
    const cancelPending = (0, react_1.useRef)(null);
    (0, react_1.useEffect)(() => {
        mounted.current = true;
        attempt.current += 1;
        setIsLoading(inFlight.current);
        setStatus('idle');
        setErrorMsg(null);
        setCallbackWarning(null);
        return () => {
            mounted.current = false;
            attempt.current += 1;
            cancelPending.current?.();
        };
    }, [gatewayBaseUrl]);
    const handleAuth = async () => {
        if (!mounted.current || inFlight.current)
            return;
        inFlight.current = true;
        const request = ++attempt.current;
        const isCurrent = () => request === attempt.current;
        const notifyTokenReceived = (token) => {
            const reportFailure = () => {
                if (mounted.current && isCurrent())
                    setCallbackWarning(CALLBACK_WARNING);
            };
            try {
                // Application notification errors do not invalidate the completed authentication.
                void Promise.resolve(onTokenReceived(token)).catch(reportFailure);
            }
            catch {
                reportFailure();
            }
        };
        const controller = typeof AbortController === 'undefined' ? undefined : new AbortController();
        let interrupt = () => { };
        const interrupted = new Promise((_, reject) => { interrupt = reject; });
        const deadline = setTimeout(() => {
            interrupt(new Error('Authentication timed out. The organization may already have been created. Check the gateway before trying again.'));
            controller?.abort();
        }, AUTH_TIMEOUT_MS);
        const cancel = () => {
            clearTimeout(deadline);
            interrupt(new Error('Authentication cancelled'));
            controller?.abort();
        };
        cancelPending.current = cancel;
        // Some native transports do not settle on abort. Bound requests and body reads.
        const bounded = (work) => Promise.race([work, interrupted]);
        setIsLoading(true);
        setStatus('idle');
        setErrorMsg(null);
        setCallbackWarning(null);
        try {
            // Step 1: Create organization
            const orgRes = await bounded(fetch(`${gatewayBaseUrl}/api/v1.1/organisation`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                signal: controller?.signal,
            }));
            if (!isCurrent())
                return;
            const orgData = await bounded(orgRes.json());
            if (!isCurrent())
                return;
            if (!orgRes.ok) {
                const msg = typeof orgData?.message === 'string' && orgData.message.trim()
                    ? orgData.message : 'Failed to create organization';
                setErrorMsg(msg);
                setStatus('error');
                console.error('Organization creation failed');
                return;
            }
            const apiKey = orgData?.api_key;
            if (typeof apiKey !== 'string' || !apiKey.trim()) {
                setErrorMsg('No API key returned');
                setStatus('error');
                console.error('No valid API key returned during authentication');
                return;
            }
            // Step 2: Get token
            const tokenRes = await bounded(fetch(`${gatewayBaseUrl}/api/v1.1/organisation/token`, {
                method: 'GET',
                headers: { 'X-ORG-API-KEY': apiKey },
                signal: controller?.signal,
            }));
            if (!isCurrent())
                return;
            const tokenData = await bounded(tokenRes.json());
            if (!isCurrent())
                return;
            if (!tokenRes.ok) {
                const msg = typeof tokenData?.message === 'string' && tokenData.message.trim()
                    ? tokenData.message : 'Failed to generate token';
                setErrorMsg(msg);
                setStatus('error');
                console.error('Token generation failed');
                return;
            }
            const token = tokenData?.payload?.token || tokenData?.payload?.Token;
            if (typeof token !== 'string' || !token.trim()) {
                setErrorMsg('No token returned');
                setStatus('error');
                console.error('No valid token returned during authentication');
                return;
            }
            setStatus('success');
            notifyTokenReceived(token);
        }
        catch (e) {
            if (!isCurrent())
                return;
            const message = typeof e === 'string' ? e
                : e && typeof e === 'object' && 'message' in e ? e.message : undefined;
            setErrorMsg(typeof message === 'string' && message.trim() ? message : 'Unknown error');
            setStatus('error');
            console.error('Authentication failed');
        }
        finally {
            clearTimeout(deadline);
            if (cancelPending.current === cancel)
                cancelPending.current = null;
            inFlight.current = false;
            if (mounted.current)
                setIsLoading(false);
        }
    };
    return (<react_native_1.View style={styles.container}>
      <react_native_1.TouchableOpacity style={styles.button} onPress={handleAuth} disabled={isLoading}>
        {isLoading ? (<react_native_1.ActivityIndicator color="#fff"/>) : (<react_native_1.Text style={styles.buttonText}>Create Organization & Get Token</react_native_1.Text>)}
      </react_native_1.TouchableOpacity>
      {status === 'success' && <react_native_1.Text style={styles.success}>Token generated!</react_native_1.Text>}
      {callbackWarning && (<react_native_1.Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.warning}>{callbackWarning}</react_native_1.Text>)}
      {status === 'error' && (<react_native_1.Text style={styles.error}>{errorMsg || 'Something went wrong. Try again.'}</react_native_1.Text>)}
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
