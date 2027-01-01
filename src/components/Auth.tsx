import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';

interface AuthProps {
  onTokenReceived: (token: string) => void;
}

export const Auth: React.FC<AuthProps> = ({ onTokenReceived }) => {
  const [isLoading, setIsLoading] = useState(false);
  const [status, setStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [deliveryWarning, setDeliveryWarning] = useState<string | null>(null);
  const mounted = useRef(true);
  const pendingAttempts = useRef(new Set<() => void>());
  const latestAttempt = useRef(0);

  useEffect(() => {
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
    if (!mounted.current) return;
    const attempt = ++latestAttempt.current;
    setIsLoading(true);
    setStatus('idle');
    setErrorMsg(null);
    setDeliveryWarning(null);
    const controller = typeof AbortController === 'function' ? new AbortController() : undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    let cancelAttempt = () => {};
    const deadline = new Promise<never>((_, reject) => {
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
      if (!isCurrent()) return;
      const orgData = await Promise.race([orgRes.json(), deadline]);
      if (!isCurrent()) return;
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
      if (!isCurrent()) return;
      const tokenData = await Promise.race([tokenRes.json(), deadline]);
      if (!isCurrent()) return;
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
      } catch {
        reportDeliveryFailure();
      }
    } catch (e: any) {
      if (isCurrent()) {
        setErrorMsg(e?.message || 'Unknown error');
        setStatus('error');
        console.error('Auth error:', e);
      }
    } finally {
      clearTimeout(timeout);
      pendingAttempts.current.delete(cancelAttempt);
      if (isCurrent()) setIsLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      <TouchableOpacity
        style={styles.button}
        onPress={handleAuth}
        disabled={isLoading}
      >
        {isLoading ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Text style={styles.buttonText}>Create Organization & Get Token</Text>
        )}
      </TouchableOpacity>
      {status === 'success' && <Text style={styles.success}>Token generated!</Text>}
      {status === 'error' && (
        <Text style={styles.error}>{errorMsg || 'Something went wrong. Try again.'}</Text>
      )}
      {deliveryWarning && <Text style={styles.warning}>{deliveryWarning}</Text>}
    </View>
  );
};

const styles = StyleSheet.create({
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
