const React = require('react');
const { act, create } = require('react-test-renderer');

jest.mock('react-native', () => ({
  View: 'View', Text: 'Text', TouchableOpacity: 'TouchableOpacity', ActivityIndicator: 'ActivityIndicator',
  StyleSheet: { create: value => value },
}), { virtual: true });
jest.mock('react-native-wireguard-vpn-connect', () => ({}), { virtual: true });
jest.mock('react-native-get-random-values', () => ({}), { virtual: true });
jest.mock('react-native-qrcode-svg', () => 'QRCode', { virtual: true });

const org = () => ({ ok: true, json: async () => ({ api_key: 'test-api-key' }) });
const token = () => ({ ok: true, json: async () => ({ payload: { token: 'new-gateway-token' } }) });
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
const phases = ['organization request', 'organization body', 'token request', 'token body'];

describe.each([
  ['source package root', require('../src').Auth],
  ['compiled package root', require('../dist').Auth],
])('Auth gateway changes (%s)', (_name, Auth) => {
  let renderer, onTokenReceived;
  const originalFetch = global.fetch;
  const originalAbortController = global.AbortController;
  const render = gatewayUrl => React.createElement(Auth, { gatewayUrl, onTokenReceived });
  const button = () => renderer.root.findByType('TouchableOpacity');
  const press = () => button().props.onPress();
  const messages = () => renderer.root.findAllByType('Text').map(text => text.props.children);
  const stall = phase => {
    const work = deferred();
    if (phase.startsWith('token')) global.fetch.mockResolvedValueOnce(org());
    if (phase.endsWith('body')) global.fetch.mockResolvedValueOnce({ ok: true, json: () => work.promise });
    else global.fetch.mockReturnValueOnce(work.promise);
    return {
      ...work,
      result: phase.endsWith('request')
        ? phase.startsWith('organization') ? org() : token()
        : phase.startsWith('organization') ? { api_key: 'old-api-key' } : { payload: { token: 'old-gateway-token' } },
    };
  };

  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(console, 'error').mockImplementation(() => {});
    onTokenReceived = jest.fn();
    global.fetch = jest.fn();
  });
  afterEach(async () => {
    if (renderer) await act(async () => { renderer.unmount(); });
    renderer = null;
    global.fetch = originalFetch;
    global.AbortController = originalAbortController;
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test.each(phases)('settles and aborts a stalled %s without retrying automatically', async phase => {
    stall(phase);
    await act(async () => { renderer = create(render('https://old.test/')); });
    let settled = false;
    await act(async () => { void press().then(() => { settled = true; }); });
    const oldSignal = global.fetch.mock.calls.at(-1)[1].signal;
    const oldCalls = global.fetch.mock.calls.length;
    expect(button().props.disabled).toBe(true);

    await act(async () => { renderer.update(render('https://new.test/')); });

    expect(settled).toBe(true);
    expect(oldSignal.aborted).toBe(true);
    expect(jest.getTimerCount()).toBe(0);
    expect(button().props.disabled).toBe(false);
    expect(messages()).toEqual(['Create Organization & Get Token']);
    expect(global.fetch).toHaveBeenCalledTimes(oldCalls);
    expect(onTokenReceived).not.toHaveBeenCalled();
    await act(async () => { await jest.advanceTimersByTimeAsync(30_000); });
    expect(global.fetch).toHaveBeenCalledTimes(oldCalls);
    expect(console.error).not.toHaveBeenCalled();

    global.fetch.mockResolvedValueOnce(org()).mockResolvedValueOnce(token());
    await act(async () => { await press(); });
    expect(global.fetch.mock.calls.slice(oldCalls).map(([url]) => url)).toEqual([
      'https://new.test/api/v1.1/organisation',
      'https://new.test/api/v1.1/organisation/token',
    ]);
    expect(onTokenReceived).toHaveBeenCalledTimes(1);
    expect(onTokenReceived).toHaveBeenCalledWith('new-gateway-token');
    expect(jest.getTimerCount()).toBe(0);
  });

  test.each(phases)('releases a stalled %s when AbortController is unavailable', async phase => {
    global.AbortController = undefined;
    stall(phase);
    await act(async () => { renderer = create(render('https://old.test/')); });
    let settled = false;
    await act(async () => { void press().then(() => { settled = true; }); });
    await act(async () => { renderer.update(render('https://new.test/')); });
    expect(settled).toBe(true);
    expect(jest.getTimerCount()).toBe(0);
    expect(button().props.disabled).toBe(false);
    global.fetch.mockResolvedValueOnce(org()).mockResolvedValueOnce(token());
    await act(async () => { await press(); });
    expect(onTokenReceived).toHaveBeenCalledWith('new-gateway-token');
  });

  test.each(phases.flatMap(phase => ['success', 'failure'].map(outcome => [phase, outcome])))
  ('ignores late %s %s while the new gateway is authenticating', async (phase, outcome) => {
    const oldWork = stall(phase);
    await act(async () => { renderer = create(render('https://old.test/')); });
    let oldSettled = false;
    await act(async () => { void press().then(() => { oldSettled = true; }); });
    const oldCalls = global.fetch.mock.calls.length;
    await act(async () => { renderer.update(render('https://new.test/')); });
    expect(oldSettled).toBe(true);

    const newWork = deferred();
    global.fetch.mockReturnValueOnce(newWork.promise).mockResolvedValueOnce(token());
    let current;
    await act(async () => { current = press(); });
    const newSignal = global.fetch.mock.calls.at(-1)[1].signal;
    expect(button().props.disabled).toBe(true);
    expect(jest.getTimerCount()).toBe(1);

    await act(async () => {
      if (outcome === 'success') oldWork.resolve(oldWork.result);
      else oldWork.reject(new Error('old gateway unavailable'));
    });
    expect(global.fetch).toHaveBeenCalledTimes(oldCalls + 1);
    expect(onTokenReceived).not.toHaveBeenCalled();
    expect(button().props.disabled).toBe(true);
    expect(newSignal.aborted).toBe(false);
    expect(jest.getTimerCount()).toBe(1);
    expect(console.error).not.toHaveBeenCalled();

    await act(async () => { newWork.resolve(org()); await current; });
    expect(onTokenReceived).toHaveBeenCalledTimes(1);
    expect(onTokenReceived).toHaveBeenCalledWith('new-gateway-token');
    expect(messages()).toContain('Token generated!');
    expect(button().props.disabled).toBe(false);
    expect(jest.getTimerCount()).toBe(0);
  });

  test('preserves a pending flow for equivalent trailing-slash spellings', async () => {
    const work = stall('organization request');
    global.fetch.mockResolvedValueOnce(token());
    await act(async () => { renderer = create(render('https://same.test/base/')); });
    let pending, settled = false;
    await act(async () => { pending = press().then(() => { settled = true; }); });
    const signal = global.fetch.mock.calls[0][1].signal;
    await act(async () => { renderer.update(render('https://same.test/base///')); });
    expect(settled).toBe(false);
    expect(signal.aborted).toBe(false);
    expect(button().props.disabled).toBe(true);
    expect(jest.getTimerCount()).toBe(1);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    await act(async () => { work.resolve(org()); await pending; });
    expect(onTokenReceived).toHaveBeenCalledWith('new-gateway-token');
    expect(global.fetch.mock.calls[1][0]).toBe('https://same.test/base/api/v1.1/organisation/token');
    expect(jest.getTimerCount()).toBe(0);
  });
});
