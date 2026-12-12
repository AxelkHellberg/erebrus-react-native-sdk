const React = require('react');
const { act, create } = require('react-test-renderer');

jest.mock('react-native', () => ({
  View: 'View', Text: 'Text', TouchableOpacity: 'TouchableOpacity',
  ActivityIndicator: 'ActivityIndicator',
  StyleSheet: { create: (styles) => styles },
  Animated: { View: 'AnimatedView', Value: class { constructor(value) { this.value = value; } } },
}), { virtual: true });
jest.mock('react-native-wireguard-vpn-connect', () => ({}));
jest.mock('react-native-get-random-values', () => ({}));
jest.mock('react-native-qrcode-svg', () => 'QRCode');
jest.mock('axios', () => ({}));

const style = (node) => Object.assign({}, ...[node.props.style].flat());
const text = (renderer, content) => renderer.root.findAllByType('Text')
  .find((node) => [node.props.children].flat().join('') === content);

describe.each(['src', 'dist'])('%s status and connection themes', (entry) => {
  const { ConnectionButton, StatusCard } = require(`../${entry}`);
  let renderer;

  afterEach(() => {
    if (renderer) act(() => renderer.unmount());
    renderer = undefined;
  });

  const renderButton = (theme, isConnected = false) => {
    act(() => {
      renderer = create(React.createElement(ConnectionButton, {
        isConnected, isConnecting: false, isDisconnecting: false,
        onConnect: jest.fn(), onDisconnect: jest.fn(), theme,
      }));
    });
    return style(renderer.root.findByType('TouchableOpacity'));
  };

  test.each([false, true])('preserves omitted ConnectionButton defaults (connected: %s)', (connected) => {
    const button = renderButton(undefined, connected);
    const expected = connected ? '#ef4444' : '#10b981';
    expect(button.backgroundColor).toBe(expected);
    expect(button.borderColor).toBe(expected);
    expect(style(text(renderer, connected ? 'Your connection is secure' : 'Your connection is not secure')).color)
      .toBe('#6b7280');
  });

  test.each([false, true])('fills omitted ConnectionButton colors with a single override (connected: %s)', (connected) => {
    const button = renderButton({ textSecondary: '#123456' }, connected);
    const expected = connected ? '#ef4444' : '#10b981';
    expect(button.backgroundColor).toBe(expected);
    expect(button.borderColor).toBe(expected);
    expect(style(text(renderer, connected ? 'Your connection is secure' : 'Your connection is not secure')).color)
      .toBe('#123456');
  });

  test.each([false, true])('keeps ConnectionButton defaults for undefined overrides (connected: %s)', (connected) => {
    const button = renderButton({ success: undefined, error: undefined, textSecondary: undefined }, connected);
    const expected = connected ? '#ef4444' : '#10b981';
    expect(button.backgroundColor).toBe(expected);
    expect(button.borderColor).toBe(expected);
    expect(style(text(renderer, connected ? 'Your connection is secure' : 'Your connection is not secure')).color)
      .toBe('#6b7280');
  });

  test.each([false, true])('retains explicit custom ConnectionButton colors (connected: %s)', (connected) => {
    const button = renderButton({ success: '#010203', error: '#040506', textSecondary: '#070809' }, connected);
    expect(button.backgroundColor).toBe(connected ? '#040506' : '#010203');
    expect(button.borderColor).toBe(connected ? '#040506' : '#010203');
    expect(style(text(renderer, connected ? 'Your connection is secure' : 'Your connection is not secure')).color)
      .toBe('#070809');
  });

  test('preserves explicit empty ConnectionButton colors', () => {
    const button = renderButton({ success: '', error: '', textSecondary: '' });
    expect(button.backgroundColor).toBe('');
    expect(button.borderColor).toBe('');
    expect(style(text(renderer, 'Your connection is not secure')).color).toBe('');
  });

  const renderStatus = (theme, isConnected = false) => {
    act(() => {
      renderer = create(React.createElement(StatusCard, {
        vpnStatus: { isConnected, tunnelState: 'Known', error: 'Unavailable' }, theme,
      }));
    });
    return style(renderer.root.findAllByType('View')[0]);
  };

  test.each([false, true])('preserves omitted StatusCard defaults (connected: %s)', (connected) => {
    const card = renderStatus(undefined, connected);
    expect(card.backgroundColor).toBe('#ffffff');
    expect(card.borderColor).toBe('#e5e7eb');
    expect(style(text(renderer, connected ? 'Connected' : 'Disconnected')).color)
      .toBe(connected ? '#10b981' : '#ef4444');
    expect(style(text(renderer, 'Known')).color).toBe('#000000');
  });

  test.each([false, true])('fills omitted StatusCard colors with a single override (connected: %s)', (connected) => {
    const card = renderStatus({ surface: '#123456' }, connected);
    expect(card.backgroundColor).toBe('#123456');
    expect(card.borderColor).toBe('#e5e7eb');
    expect(style(text(renderer, 'VPN Status')).color).toBe('#000000');
    expect(style(text(renderer, 'Connection:')).color).toBe('#6b7280');
    expect(style(text(renderer, connected ? 'Connected' : 'Disconnected')).color)
      .toBe(connected ? '#10b981' : '#ef4444');
    expect(style(text(renderer, 'Unavailable')).color).toBe('#ef4444');
  });

  test('keeps StatusCard defaults for undefined overrides', () => {
    const card = renderStatus({
      surface: undefined, border: undefined, text: undefined,
      textSecondary: undefined, success: undefined, error: undefined,
    }, true);
    expect(card.backgroundColor).toBe('#ffffff');
    expect(card.borderColor).toBe('#e5e7eb');
    expect(style(text(renderer, 'VPN Status')).color).toBe('#000000');
    expect(style(text(renderer, 'Connection:')).color).toBe('#6b7280');
    expect(style(text(renderer, 'Connected')).color).toBe('#10b981');
    expect(style(text(renderer, 'Unavailable')).color).toBe('#ef4444');
  });

  test('retains explicit custom StatusCard colors', () => {
    const card = renderStatus({
      surface: '#010203', border: '#040506', text: '#070809',
      textSecondary: '#101112', success: '#131415', error: '#161718',
    }, true);
    expect(card.backgroundColor).toBe('#010203');
    expect(card.borderColor).toBe('#040506');
    expect(style(text(renderer, 'VPN Status')).color).toBe('#070809');
    expect(style(text(renderer, 'Connection:')).color).toBe('#101112');
    expect(style(text(renderer, 'Connected')).color).toBe('#131415');
    expect(style(text(renderer, 'Unavailable')).color).toBe('#161718');
  });

  test('preserves explicit empty StatusCard surface, border and text colors', () => {
    const card = renderStatus({ surface: '', border: '', text: '' });
    expect(card.backgroundColor).toBe('');
    expect(card.borderColor).toBe('');
    expect(style(text(renderer, 'VPN Status')).color).toBe('');
  });
});
