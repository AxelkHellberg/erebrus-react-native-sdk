import React from 'react';
import type { WireGuardStatus } from '../types/status';
interface StatusCardProps {
    vpnStatus: WireGuardStatus | null;
    theme?: {
        surface: string;
        border: string;
        text: string;
        textSecondary: string;
        success: string;
        error: string;
    };
}
export declare const StatusCard: React.FC<StatusCardProps>;
export {};
