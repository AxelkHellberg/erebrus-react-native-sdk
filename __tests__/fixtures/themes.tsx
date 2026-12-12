import React from 'react';
import { Auth, ClientCreator, ConnectionButton, StatusCard, type Theme } from 'erebrus-react-native-sdk';
import { Auth as DirectAuth } from 'erebrus-react-native-sdk/components/Auth';
import { ClientCreator as DirectClientCreator } from 'erebrus-react-native-sdk/components/ClientCreator';
import { ConnectionButton as DirectConnectionButton } from 'erebrus-react-native-sdk/components/ConnectionButton';
import { StatusCard as DirectStatusCard } from 'erebrus-react-native-sdk/components/StatusCard';

const props = {
  apiConfig: { token: '', gatewayUrl: 'https://gateway.example/' },
  onClientCreated: () => {},
};

// Consumers can customize only the fallback status colors through either entry point.
<ClientCreator {...props} theme={{ success: '#123456', error: '#654321' }} />;
<DirectClientCreator {...props} theme={{ success: '#123456' }} />;
<Auth onTokenReceived={() => {}} theme={{ error: '#654321' }} />;
<DirectAuth onTokenReceived={() => {}} theme={{ success: '#123456' }} />;
<ClientCreator {...props} theme={{}} />;

const sharedTheme: Theme = {
  surface: '#fff', background: '#eee', text: '#000', textSecondary: '#666',
  primary: '#123456', border: '#ddd', success: '#0f0', error: '#f00', warning: '#ff0',
};
<ClientCreator {...props} theme={sharedTheme} />;
<Auth onTokenReceived={() => {}} theme={sharedTheme} />;

// Dynamic optional colors are valid overrides and keep the component defaults when absent.
const optionalColors: Partial<Theme> = { primary: undefined, background: undefined };
<ClientCreator {...props} theme={optionalColors} />;
<Auth onTokenReceived={() => {}} theme={optionalColors} />;

const connectionProps = {
  isConnected: false, isConnecting: false, isDisconnecting: false,
  onConnect: () => {}, onDisconnect: () => {},
};
<ConnectionButton {...connectionProps} theme={{ success: '#123456' }} />;
<DirectConnectionButton {...connectionProps} theme={{ textSecondary: '#654321' }} />;
<ConnectionButton {...connectionProps} theme={optionalColors} />;
<ConnectionButton {...connectionProps} theme={sharedTheme} />;
<ConnectionButton {...connectionProps} theme={{}} />;
<StatusCard vpnStatus={null} theme={{ surface: '#123456' }} />;
<DirectStatusCard vpnStatus={null} theme={{ error: '#654321' }} />;
<StatusCard vpnStatus={null} theme={optionalColors} />;
<StatusCard vpnStatus={null} theme={sharedTheme} />;
<StatusCard vpnStatus={null} theme={{}} />;

// Invalid values and misspelled properties remain compile-time errors.
// @ts-expect-error Theme colors must be strings.
<ClientCreator {...props} theme={{ success: 123 }} />;
// @ts-expect-error Unknown theme properties are rejected.
<ClientCreator {...props} theme={{ succes: '#123456' }} />;
// @ts-expect-error Auth follows the same string-valued theme contract.
<Auth onTokenReceived={() => {}} theme={{ error: false }} />;
// @ts-expect-error Connection colors must be strings.
<ConnectionButton {...connectionProps} theme={{ error: 123 }} />;
// @ts-expect-error Status colors use the shared theme contract.
<StatusCard vpnStatus={null} theme={{ surface: false }} />;
// @ts-expect-error Misspelled status theme colors are rejected.
<DirectStatusCard vpnStatus={null} theme={{ succes: '#123456' }} />;
