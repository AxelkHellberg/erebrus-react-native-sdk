/** A validated native status. Tunnel-state names vary by platform. */
export interface WireGuardStatus {
    isConnected: boolean;
    tunnelState?: string;
    error?: string;
    vpnPermissionGranted?: boolean;
}
