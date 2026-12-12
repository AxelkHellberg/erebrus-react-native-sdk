import React from 'react';
import type { Theme } from '../types/theme';
import { type WireGuardStatus } from 'react-native-wireguard-vpn-connect';
interface StatusCardProps {
    vpnStatus: WireGuardStatus | null;
    theme?: Partial<Theme>;
}
export declare const StatusCard: React.FC<StatusCardProps>;
export {};
