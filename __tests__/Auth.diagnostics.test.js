const React = require('react');
const { act, create } = require('react-test-renderer');
const { inspect } = require('node:util');

jest.mock('react-native', () => ({
  View: 'View', Text: 'Text', TouchableOpacity: 'TouchableOpacity', ActivityIndicator: 'ActivityIndicator',
  StyleSheet: { create: value => value },
}), { virtual: true });
jest.mock('react-native-wireguard-vpn-connect', () => ({}), { virtual: true });
jest.mock('react-native-get-random-values', () => ({}), { virtual: true });
jest.mock('react-native-qrcode-svg', () => 'QRCode', { virtual: true });

const apiKey = 'synthetic-private-api-key-marker';
const token = 'synthetic-private-token-marker';
const credentialData = () => ({
  request: { headers: { 'X-ORG-API-KEY': apiKey, Authorization: `Bearer ${token}` } },
  response: { payload: { token } },
});
const org = () => ({ ok: true, json: async () => ({ api_key: apiKey }) });
const tokenResponse = () => ({ ok: true, json: async () => ({ payload: { token } }) });

describe.each([
  ['source package root', require('../src').Auth],
  ['compiled package root', require('../dist').Auth],
])('Auth diagnostic privacy (%s)', (_name, Auth) => {
  let renderer, onTokenReceived;
  const originalFetch = global.fetch;
  const messages = () => renderer.root.findAllByType('Text').map(text => text.props.children);
  const authenticate = async () => {
    await act(async () => {
      renderer = create(React.createElement(Auth, { onTokenReceived, gatewayUrl: 'https://gateway.test/' }));
    });
    await act(async () => { await renderer.root.findByType('TouchableOpacity').props.onPress(); });
  };
  const expectPrivateDiagnostic = () => {
    expect(console.error).toHaveBeenCalled();
    const diagnostics = inspect(console.error.mock.calls, { depth: null });
    expect(diagnostics).not.toContain(apiKey);
    expect(diagnostics).not.toContain(token);
    expect(onTokenReceived).not.toHaveBeenCalled();
    expect(renderer.root.findByType('TouchableOpacity').props.disabled).toBe(false);
  };

  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    onTokenReceived = jest.fn();
    global.fetch = jest.fn();
  });
  afterEach(() => {
    if (renderer) act(() => renderer.unmount());
    renderer = null;
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  test.each([
    ['organization HTTP error', { ok: false, data: { message: 'Gateway unavailable', api_key: apiKey, payload: { token } } }, 'Gateway unavailable'],
    ['malformed organization key', { ok: true, data: { api_key: { value: apiKey }, payload: { token } } }, 'No API key returned'],
    ['token HTTP error', { ok: false, data: { message: 'Token unavailable', ...credentialData() } }, 'Token unavailable'],
    ['malformed token', { ok: true, data: { payload: { token: { value: token } }, api_key: apiKey } }, 'No token returned'],
  ])('does not log response credentials after %s', async (phase, fixture, expectedMessage) => {
    if (phase.startsWith('token') || phase === 'malformed token') global.fetch.mockResolvedValueOnce(org());
    global.fetch.mockResolvedValueOnce({ ok: fixture.ok, json: async () => fixture.data });
    await authenticate();
    expectPrivateDiagnostic();
    expect(messages()).toContain(expectedMessage);
    expect(global.fetch).toHaveBeenCalledTimes(phase.startsWith('token') || phase === 'malformed token' ? 2 : 1);
  });

  test.each(['organization request', 'organization body', 'token request', 'token body'])
  ('does not log exception credentials after %s rejects', async phase => {
    const failure = Object.assign(new Error('Gateway unavailable'), credentialData());
    if (phase.startsWith('token')) global.fetch.mockResolvedValueOnce(org());
    if (phase.endsWith('body')) {
      global.fetch.mockResolvedValueOnce({ ok: true, json: async () => { throw failure; } });
    } else {
      global.fetch.mockRejectedValueOnce(failure);
    }
    await authenticate();
    expectPrivateDiagnostic();
    expect(messages()).toContain('Gateway unavailable');
    expect(global.fetch).toHaveBeenCalledTimes(phase.startsWith('token') ? 2 : 1);
  });

  test('delivers successful credentials unchanged without logging them', async () => {
    global.fetch.mockResolvedValueOnce(org()).mockResolvedValueOnce(tokenResponse());
    await authenticate();
    expect(global.fetch.mock.calls[1][1].headers['X-ORG-API-KEY']).toBe(apiKey);
    expect(onTokenReceived).toHaveBeenCalledTimes(1);
    expect(onTokenReceived).toHaveBeenCalledWith(token);
    expect(messages()).toContain('Token generated!');
    expect(console.error).not.toHaveBeenCalled();
  });
});
