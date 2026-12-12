import React from 'react';
import type { Theme } from '../types/theme';
interface ConnectionButtonProps {
    isConnected: boolean;
    isConnecting: boolean;
    isDisconnecting: boolean;
    onConnect: () => void;
    onDisconnect: () => void;
    theme?: Partial<Theme>;
}
export declare const ConnectionButton: React.FC<ConnectionButtonProps>;
export {};
