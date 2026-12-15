import React from 'react';
import { StatusCard, useVPN, type WireGuardStatus } from '../..';
import type { WireGuardStatus as NativeStatus } from 'react-native-wireguard-vpn-connect';

// Native iOS names and future platform strings are preserved by the provider.
const statuses: WireGuardStatus[] = [
  { isConnected: true, tunnelState: 'ACTIVE' },
  { isConnected: false, tunnelState: 'INACTIVE' },
  { isConnected: false, tunnelState: 'CONNECTING' },
  { isConnected: true, tunnelState: 'DISCONNECTING' },
  { isConnected: false, tunnelState: 'FUTURE_NATIVE_STATE' },
  { isConnected: false },
  { isConnected: false, error: 'Unavailable', vpnPermissionGranted: false },
];

// The native dependency's existing Android contract remains assignable.
declare const nativeStatus: NativeStatus;
statuses.push(nativeStatus);

// The package export, hook and component declarations share the same contract.
type HookStatus = ReturnType<typeof useVPN>['vpnStatus'];
type CardStatus = React.ComponentProps<typeof StatusCard>['vpnStatus'];
const hookStatuses: HookStatus[] = statuses;
const cardStatuses: CardStatus[] = hookStatuses;
cardStatuses.forEach(vpnStatus => React.createElement(StatusCard, { vpnStatus }));
const roundTrip: WireGuardStatus | null = cardStatuses[0];
void roundTrip;

function StatusConsumer() {
  const { vpnStatus } = useVPN();
  if (vpnStatus?.tunnelState === 'CONNECTING') return null;
  return <StatusCard vpnStatus={vpnStatus} />;
}
void StatusConsumer;

// Runtime validation still requires a boolean and text optional fields.
// @ts-expect-error connection state must be boolean
const invalidConnection: WireGuardStatus = { isConnected: 'false' };
// @ts-expect-error tunnel state must be text
const invalidTunnel: WireGuardStatus = { isConnected: false, tunnelState: 1 };
// @ts-expect-error errors must be text
const invalidError: WireGuardStatus = { isConnected: false, error: {} };
// @ts-expect-error permission state must be boolean
const invalidPermission: WireGuardStatus = { isConnected: false, vpnPermissionGranted: 'yes' };
void [invalidConnection, invalidTunnel, invalidError, invalidPermission];
