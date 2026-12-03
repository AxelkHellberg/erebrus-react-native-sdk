import 'react-native-get-random-values';
import { Buffer } from 'buffer';
if (typeof global.Buffer === 'undefined') {
  global.Buffer = Buffer;
}
import React, { useState, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  ScrollView,
  FlatList,
  Modal,
} from 'react-native';
import axios from 'axios';
import { generateKeyPair } from 'curve25519-js';
import QRCode from 'react-native-qrcode-svg';
import { Auth } from './Auth';

const clientCreationErrorMessage = (error: unknown): string => {
  const message = typeof error === 'string' ? error :
    error !== null && typeof error === 'object' && 'message' in error ? error.message : undefined;
  return typeof message === 'string' && message.trim() ? message : 'Unknown error occurred';
};

// @ts-ignore
interface Node {
  id: string;
  name: string;
  region: string;
  status: string;
  chainName: string;
  walletAddress: string;
}

interface Region {
  id: string;
  name: string;
}

interface ClientCreatorProps {
  apiConfig: {
    token: string;
    gatewayUrl: string;
  };
  onClientCreated: (config: {
    configFile: string;
    vpnConfig: {
      privateKey: string;
      publicKey: string;
      serverAddress: string;
      serverPort: number;
      allowedIPs: string[];
      dns?: string[];
      mtu?: number;
      presharedKey?: string;
      persistentKeepalive?: number;
    };
  }) => void;
  theme?: {
    surface: string;
    background: string;
    text: string;
    textSecondary: string;
    primary: string;
    border: string;
  };
}

const REGIONS: Region[] = [
  { id: "SG", name: "Singapore" },
  { id: "IN", name: "India" },
  { id: "US", name: "United States" },
  { id: "JP", name: "Japan" },
  { id: "CA", name: "Canada" },
  { id: "GB", name: "United Kingdom" },
  { id: "AU", name: "Australia" },
  { id: "DE", name: "Germany" },
];

export const ClientCreator: React.FC<ClientCreatorProps> = ({
  apiConfig,
  onClientCreated,
  theme = {
    surface: '#ffffff',
    background: '#f5f5f5',
    text: '#000000',
    textSecondary: '#6b7280',
    primary: '#6366f1',
    border: '#e5e7eb',
  },
}) => {
  const gatewayUrl = apiConfig.gatewayUrl.replace(/\/+$/, '') + '/';
  const [newClientName, setNewClientName] = useState('');
  const [selectedRegion, setSelectedRegion] = useState('');
  const [isCreatingClient, setIsCreatingClient] = useState(false);
  const creationAttempt = useRef<{ cancel: () => void } | null>(null);
  const creationGeneration = useRef(0);
  const mounted = useRef(false);
  const [nodesData, setNodesData] = useState<Node[]>([]);
  const [selectedNodeId, setSelectedNodeId] = useState('');
  const [selectedNodeName, setSelectedNodeName] = useState('');
  const [showNodeModal, setShowNodeModal] = useState(false);
  const [showQrCode, setShowQrCode] = useState(false);
  const [configFile, setConfigFile] = useState('');
  const [authentication, setAuthentication] = useState({
    suppliedToken: apiConfig.token,
    gatewayUrl,
    token: apiConfig.token,
  });
  const sameAuthentication = authentication.suppliedToken === apiConfig.token &&
    authentication.gatewayUrl === gatewayUrl;
  // Reset before committing effects so a new gateway never receives an old token.
  if (!sameAuthentication) {
    setAuthentication({ suppliedToken: apiConfig.token, gatewayUrl, token: apiConfig.token });
  }
  const token = sameAuthentication ? authentication.token : apiConfig.token;
  const currentAuthentication = useRef({ gatewayUrl, token });
  currentAuthentication.current = { gatewayUrl, token };
  const [isLoadingNodes, setIsLoadingNodes] = useState(false);
  const [nodesError, setNodesError] = useState<string | null>(null);

  React.useEffect(() => {
    mounted.current = true;
    creationGeneration.current += 1;
    setConfigFile('');
    setShowQrCode(false);
    return () => {
      mounted.current = false;
      creationGeneration.current += 1;
      creationAttempt.current?.cancel();
    };
  }, [gatewayUrl, token]);

  const handleTokenReceived = (newToken: string) => {
    setAuthentication({ suppliedToken: apiConfig.token, gatewayUrl, token: newToken });
  };

  const generateKeys = () => {
    try {
      const randomBytesArray = new Uint8Array(32);
      crypto.getRandomValues(randomBytesArray);

      const keyPair = generateKeyPair(randomBytesArray);
      const privKey = Buffer.from(keyPair.private).toString('base64');
      const pubKey = Buffer.from(keyPair.public).toString('base64');

      const preSharedKeyArray = new Uint8Array(32);
      crypto.getRandomValues(preSharedKeyArray);
      const preSharedKeyB64 = Buffer.from(preSharedKeyArray).toString('base64');

      return {
        preSharedKey: preSharedKeyB64,
        privKey,
        pubKey,
      };
    } catch (error) {
      console.error('Key generation failed:', error);
      throw new Error('Failed to generate cryptographic keys');
    }
  };

  React.useEffect(() => {
    let active = true;
    setNodesData([]);
    setSelectedNodeId('');
    setSelectedNodeName('');
    if (!token) {
      setNodesError('Please authenticate first');
      setIsLoadingNodes(false);
      return;
    }
    const fetchNodesData = async () => {
      setIsLoadingNodes(true);
      setNodesError(null);
      try {
        const response = await axios.get(`${gatewayUrl}api/v1.0/nodes/all`, {
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
        });
        if (!active) return;
        if (response.status === 200) {
          const payload = response.data.payload;
          const filteredNodes = payload.filter(
            (node: Node) =>
              node.status === 'active' && node.region !== undefined && node.region !== null && node.region.trim(),
          );
          setNodesData(filteredNodes);
        } else {
          setNodesError('Failed to fetch available nodes');
        }
      } catch (error) {
        if (!active) return;
        setNodesError('Failed to fetch available nodes');
        console.error('Error fetching nodes data:', error);
      } finally {
        if (active) setIsLoadingNodes(false);
      }
    };
    void fetchNodesData();
    return () => { active = false; };
  }, [gatewayUrl, token]);

  const createVPNClient = useCallback(async () => {
    if (creationAttempt.current || !mounted.current ||
        currentAuthentication.current.gatewayUrl !== gatewayUrl ||
        currentAuthentication.current.token !== token) return;
    if (!token) {
      Alert.alert('Error', 'Please authenticate first');
      return;
    }
    const selectedNode = nodesData.find((n) => n.id === selectedNodeId);
    if (!selectedNode) {
      Alert.alert('Error', 'Please select a node first');
      return;
    }
    const generation = ++creationGeneration.current;
    let cancelled = false;
    const isCurrent = () => !cancelled && mounted.current && generation === creationGeneration.current;
    const attempt = { cancel: () => {} };
    creationAttempt.current = attempt;
    setIsCreatingClient(true);
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      const controller = typeof AbortController === 'function' ? new AbortController() : undefined;
      const abortRequest = () => {
        // Cancellation is best-effort; an adapter may throw while aborting.
        try { controller?.abort(); } catch {}
      };
      const deadline = new Promise<never>((_, reject) => {
        attempt.cancel = () => {
          cancelled = true;
          clearTimeout(timeout);
          reject(new Error('Client creation cancelled'));
          abortRequest();
        };
        timeout = setTimeout(() => {
          reject(new Error('Client creation timed out. The gateway may have created the client; check the gateway before trying again.'));
          abortRequest();
        }, 30000);
      });
      const keys = generateKeys();
      const requestData = {
        name: newClientName,
        presharedKey: keys.preSharedKey,
        publicKey: keys.pubKey,
      };
      const url = `${gatewayUrl}api/v1.0/erebrus/client/${selectedNodeId}`;
      console.log('Token used for client creation:', token);
      console.log('POST URL:', url);
      console.log('Request body:', requestData);

      const response = await Promise.race([fetch(url, {
        method: 'POST',
        headers: {
          Accept: 'application/json, text/plain, */*',
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(requestData),
        signal: controller?.signal,
      }), deadline]);

      if (!isCurrent()) return;
      if (response.status === 200) {
        const data = await Promise.race([response.json(), deadline]);
        if (!isCurrent()) return;
        const payload = data?.payload;
        const client = payload?.client;
        const isText = (value: unknown): value is string =>
          typeof value === 'string' && value.trim().length > 0;
        if (!Array.isArray(client?.Address) || !isText(client.Address[0]) ||
            !isText(client.PresharedKey) || !isText(payload?.serverPublicKey) ||
            !isText(payload?.endpoint)) {
          throw new Error('Invalid VPN client response');
        }
        // WireGuard text endpoints need brackets around IPv6 literals.
        const endpoint = payload.endpoint;
        const endpointHost = endpoint.includes(':') &&
          !(endpoint.startsWith('[') && endpoint.endsWith(']')) ? `[${endpoint}]` : endpoint;
        const vpnConfig = {
          privateKey: keys.privKey,
          publicKey: data.payload.serverPublicKey,
          address: client.Address[0],
          serverAddress: data.payload.endpoint,
          serverPort: 51820,
          allowedIPs: ['0.0.0.0/0', '::/0'],
          dns: ['1.1.1.1', '8.8.8.8'],
          mtu: 1280,
          presharedKey: client.PresharedKey,
          persistentKeepalive: 16,
        };
        const configFile = `
[Interface]
Address = ${vpnConfig.address}
PrivateKey = ${vpnConfig.privateKey}
DNS = ${vpnConfig.dns.join(', ')}
MTU = ${vpnConfig.mtu}

[Peer]
PublicKey = ${vpnConfig.publicKey}
PresharedKey = ${vpnConfig.presharedKey}
AllowedIPs = ${vpnConfig.allowedIPs.join(', ')}
Endpoint = ${endpointHost}:${vpnConfig.serverPort}
PersistentKeepalive = ${vpnConfig.persistentKeepalive}`;
        setConfigFile(configFile);
        setShowQrCode(true);
        const reportDeliveryFailure = () => {
          if (!isCurrent()) return;
          Alert.alert('Client created', 'The VPN client was created, but the application callback failed. Check the application before creating another client.');
        };
        // Application failures do not undo the successful gateway creation.
        // Observe async failures without extending the request's busy state.
        try {
          void Promise.resolve(onClientCreated({ configFile, vpnConfig })).catch(reportDeliveryFailure);
        } catch {
          reportDeliveryFailure();
        }
      } else {
        const errorText = await Promise.race([response.text(), deadline]);
        if (!isCurrent()) return;
        console.error('Failed to create VPN client:', errorText);
        Alert.alert('Error', `Failed to create VPN client: ${errorText}`);
      }
    } catch (error: unknown) {
      if (!isCurrent()) return;
      console.error('Failed to create VPN client:', error);
      Alert.alert('Error', `Failed to create VPN client: ${clientCreationErrorMessage(error)}`);
    } finally {
      clearTimeout(timeout);
      if (creationAttempt.current === attempt) {
        creationAttempt.current = null;
        if (mounted.current) setIsCreatingClient(false);
      }
    }
  }, [gatewayUrl, token, selectedNodeId, newClientName, nodesData, onClientCreated]);

  return (
    <ScrollView style={[styles.container, { backgroundColor: theme.background }]}>
      {!token ? (
        <Auth onTokenReceived={handleTokenReceived} />
      ) : (
        <>
          <View style={[styles.section, { backgroundColor: theme.surface }]}>
            <Text style={[styles.sectionTitle, { color: theme.text }]}>Create New Client</Text>
            <View style={styles.form}>
              <Text style={[styles.label, { color: theme.text }]}>Client Name</Text>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: theme.background,
                    borderColor: theme.border,
                    color: theme.text,
                  },
                ]}
                value={newClientName}
                onChangeText={setNewClientName}
                placeholder="Enter client name (max 8 chars)"
                placeholderTextColor={theme.textSecondary}
                maxLength={8}
              />

              <Text style={[styles.label, { color: theme.text }]}>Region</Text>
              <ScrollView horizontal style={{ marginBottom: 16 }} showsHorizontalScrollIndicator={false}>
                {REGIONS.map((region) => (
                  <TouchableOpacity
                    key={region.id}
                    style={[
                      styles.regionButton,
                      {
                        backgroundColor: selectedRegion === region.id ? theme.primary : theme.background,
                        borderColor: theme.border,
                      },
                    ]}
                    onPress={() => {
                      setSelectedRegion(region.id);
                      setSelectedNodeId('');
                      setSelectedNodeName('');
                    }}
                  >
                    <Text style={{ color: selectedRegion === region.id ? '#fff' : theme.text }}>
                      {region.name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              <Text style={[styles.label, { color: theme.text }]}>Node</Text>
              {isLoadingNodes ? (
                <ActivityIndicator size="small" color={theme.primary} style={{ marginVertical: 10 }} />
              ) : nodesError ? (
                <Text style={{ color: '#ef4444', marginBottom: 10 }}>{nodesError}</Text>
              ) : (
                <>
                  <TouchableOpacity
                    style={[
                      styles.nodeSelectButton,
                      {
                        backgroundColor: theme.background,
                        borderColor: theme.border,
                      },
                    ]}
                    onPress={() => setShowNodeModal(true)}
                    disabled={!selectedRegion || nodesData.filter((n) => n.region === selectedRegion).length === 0}
                  >
                    <Text style={{ color: theme.text }}>
                      {selectedNodeName || 'Select Node'}
                    </Text>
                  </TouchableOpacity>
                  <Modal
                    visible={showNodeModal}
                    animationType="slide"
                    transparent={true}
                    onRequestClose={() => setShowNodeModal(false)}
                  >
                    <View style={styles.modalOverlay}>
                      <View style={[styles.modalContent, { backgroundColor: theme.surface }]}> 
                        <Text style={[styles.sectionTitle, { color: theme.text, marginBottom: 10 }]}>Select Node</Text>
                        <FlatList
                          data={nodesData.filter((node) => node.region === selectedRegion)}
                          keyExtractor={(item) => item.id}
                          renderItem={({ item }) => (
                            <TouchableOpacity
                              style={[
                                styles.nodeItem,
                                {
                                  backgroundColor: selectedNodeId === item.id ? theme.primary : theme.background,
                                  borderColor: theme.border,
                                },
                              ]}
                              onPress={() => {
                                setSelectedNodeId(item.id);
                                setSelectedNodeName(`${item.name || item.id.slice(0, 8)} (${item.chainName})`);
                                setShowNodeModal(false);
                              }}
                            >
                              <Text style={{ color: selectedNodeId === item.id ? '#fff' : theme.text }}>
                                {item.name || item.id.slice(0, 8)} ({item.chainName})
                              </Text>
                            </TouchableOpacity>
                          )}
                          ListEmptyComponent={<Text style={{ color: theme.textSecondary, textAlign: 'center', marginTop: 20 }}>No nodes available for this region.</Text>}
                          style={{ maxHeight: 300 }}
                        />
                        <TouchableOpacity
                          style={[styles.closeButton, { backgroundColor: theme.primary, marginTop: 20 }]}
                          onPress={() => setShowNodeModal(false)}
                        >
                          <Text style={{ color: '#fff' }}>Close</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  </Modal>
                </>
              )}

              <TouchableOpacity
                style={[
                  styles.createButton,
                  {
                    backgroundColor: theme.primary,
                    opacity: !newClientName || !selectedRegion || !selectedNodeId || isCreatingClient ? 0.5 : 1,
                  },
                ]}
                onPress={createVPNClient}
                disabled={!newClientName || !selectedRegion || !selectedNodeId || isCreatingClient}
              >
                {isCreatingClient ? (
                  <ActivityIndicator color="#ffffff" size="small" />
                ) : (
                  <Text style={styles.createButtonText}>Create Client</Text>
                )}
              </TouchableOpacity>
            </View>

            {showQrCode && configFile && (
              <View style={styles.qrCodeContainer}>
                <QRCode value={configFile} size={200} backgroundColor={theme.surface} color={theme.text} />
                <Text style={[styles.qrCodeText, { color: theme.textSecondary }]}>
                  Scan this QR code with the WireGuard app
                </Text>
              </View>
            )}
          </View>
        </>
      )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    padding: 20,
    borderRadius: 16,
  },
  section: {
    padding: 20,
    borderRadius: 16,
  },
  sectionTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    marginBottom: 20,
  },
  form: {
    gap: 16,
  },
  label: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 4,
  },
  input: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
  },
  pickerWrapper: {
    borderWidth: 1,
    borderColor: '#e5e7eb',
    borderRadius: 8,
    marginBottom: 16,
    overflow: 'hidden',
  },
  createButton: {
    padding: 16,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 16,
  },
  createButtonText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '600',
  },
  qrCodeContainer: {
    alignItems: 'center',
    marginTop: 20,
  },
  qrCodeText: {
    fontSize: 14,
    textAlign: 'center',
    marginTop: 16,
  },
  regionButton: {
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 8,
    borderWidth: 1,
    marginRight: 10,
    marginBottom: 8,
  },
  nodeSelectButton: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 14,
    marginBottom: 16,
    alignItems: 'center',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    width: '90%',
    maxWidth: 400,
    borderRadius: 16,
    padding: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3.84,
    elevation: 5,
  },
  nodeItem: {
    padding: 14,
    borderRadius: 8,
    borderWidth: 1,
    marginBottom: 10,
    alignItems: 'center',
  },
  closeButton: {
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
});
