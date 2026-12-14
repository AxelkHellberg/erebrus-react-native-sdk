const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const React = require('react');
const { act, create } = require('react-test-renderer');

jest.mock('react-native', () => ({
  Alert: { alert: jest.fn() },
  AppState: { currentState: 'active', addEventListener: jest.fn() },
}), { virtual: true });
jest.mock('react-native-wireguard-vpn-connect', () => ({
  initialize: jest.fn(), connect: jest.fn(), disconnect: jest.fn(), getStatus: jest.fn(),
}), { virtual: true });
// Keep unrelated UI and native dependencies outside this provider consumer fixture.
jest.mock('../src/components/Auth', () => ({ Auth: () => null }));
jest.mock('../src/components/ClientCreator', () => ({ ClientCreator: () => null }));
jest.mock('../src/components/ConnectionButton', () => ({ ConnectionButton: () => null }));
jest.mock('../src/components/StatusCard', () => ({ StatusCard: () => null }));

const native = require('react-native-wireguard-vpn-connect');
const { AppState, Alert } = require('react-native');
const disconnected = { isConnected: false, tunnelState: 'DOWN' };
const connected = { isConnected: true, tunnelState: 'UP' };
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};

function loadCompiledRoot() {
  const directory = path.join(__dirname, '../dist');
  const load = filename => {
    const source = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
      fileName: filename + '.tsx',
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, jsxFactory: 'react_1.default.createElement' },
    }).outputText;
    const exports = {};
    vm.runInNewContext(source, {
      exports, console, setTimeout: (...args) => setTimeout(...args), clearTimeout: timer => clearTimeout(timer),
      require: request => {
        if (request === './components/VPNProvider') return load(path.join(directory, 'components/VPNProvider.js'));
        if (request.startsWith('./components/')) return {};
        return require(request);
      },
    });
    return exports;
  };
  return load(path.join(directory, 'index.js'));
}

describe.each(['source', 'compiled'])('%s public VPNProvider foreground refresh', entry => {
  const { VPNProvider, useVPN } = entry === 'source' ? require('../src') : loadCompiledRoot();
  let renderer, current, listeners;
  const mount = async () => {
    function Consumer() { current = useVPN(); return null; }
    await act(async () => { renderer = create(React.createElement(VPNProvider, null, React.createElement(Consumer))); });
  };
  const emit = async state => {
    AppState.currentState = state;
    await act(async () => { for (const item of [...listeners]) item.callback(state); });
  };

  beforeEach(() => {
    jest.resetAllMocks();
    jest.useFakeTimers();
    jest.spyOn(console, 'error').mockImplementation(() => {});
    listeners = new Set();
    AppState.currentState = 'active';
    AppState.addEventListener.mockImplementation((event, callback) => {
      expect(event).toBe('change');
      const item = { callback, remove: jest.fn(() => listeners.delete(item)) };
      listeners.add(item);
      return item;
    });
    native.getStatus.mockResolvedValue(disconnected);
  });
  afterEach(() => {
    if (renderer) act(() => renderer.unmount());
    renderer = null;
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test.each(['background', 'inactive'])('refreshes the public status after returning from %s', async previous => {
    await mount();
    expect(current.vpnStatus).toEqual(disconnected);
    await emit(previous);
    native.getStatus.mockResolvedValue(connected);
    await emit('active');
    expect(native.getStatus).toHaveBeenCalledTimes(2);
    expect(current.vpnStatus).toEqual(connected);
    expect(native.connect).not.toHaveBeenCalled();
    expect(native.disconnect).not.toHaveBeenCalled();
    expect(Alert.alert).not.toHaveBeenCalled();
  });

  test('ignores repeated active and non-foreground changes', async () => {
    await mount();
    await emit('active');
    await emit('background');
    await emit('inactive');
    expect(native.getStatus).toHaveBeenCalledTimes(1);
    await emit('active');
    await emit('active');
    expect(native.getStatus).toHaveBeenCalledTimes(2);
  });

  test('does not read native status before initialization succeeds', async () => {
    const pending = deferred();
    native.initialize.mockReturnValue(pending.promise);
    await mount();
    await emit('background');
    await emit('active');
    expect(current.isInitialized).toBe(false);
    expect(native.getStatus).not.toHaveBeenCalled();
    await act(async () => { pending.resolve(); });
    expect(native.getStatus).toHaveBeenCalledTimes(1);
    await emit('background');
    await emit('active');
    expect(native.getStatus).toHaveBeenCalledTimes(2);
  });

  test('uses the initial app state when mounting in the background', async () => {
    AppState.currentState = 'background';
    await mount();
    native.getStatus.mockResolvedValue(connected);
    await emit('active');
    expect(native.getStatus).toHaveBeenCalledTimes(2);
    expect(current.vpnStatus).toEqual(connected);
  });

  test('does not start foreground reads after initialization fails', async () => {
    native.initialize.mockRejectedValueOnce(new Error('initialization unavailable'));
    await mount();
    await emit('background');
    await emit('active');
    expect(current.isInitialized).toBe(false);
    expect(native.getStatus).not.toHaveBeenCalled();
    expect(listeners.size).toBe(0);
    expect(Alert.alert).toHaveBeenCalledTimes(1);
  });

  test('does not treat an unknown initial state as a foreground return', async () => {
    AppState.currentState = null;
    await mount();
    await emit('active');
    expect(native.getStatus).toHaveBeenCalledTimes(1);
  });

  test('a foreground read supersedes a pending initial status read', async () => {
    const pending = deferred();
    native.getStatus.mockReturnValueOnce(pending.promise).mockResolvedValue(connected);
    await mount();
    await emit('background');
    await emit('active');
    expect(current.vpnStatus).toEqual(connected);
    await act(async () => { pending.resolve(disconnected); });
    expect(current.vpnStatus).toEqual(connected);
    expect(jest.getTimerCount()).toBe(0);
    expect(console.error).not.toHaveBeenCalled();
  });

  test('retains the last status on a failed foreground read and allows another return', async () => {
    await mount();
    native.getStatus.mockRejectedValueOnce(new Error('status unavailable'));
    await emit('background');
    await emit('active');
    expect(current.vpnStatus).toEqual(disconnected);
    expect(Alert.alert).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledTimes(1);
    native.getStatus.mockResolvedValue(connected);
    await emit('background');
    await emit('active');
    expect(current.vpnStatus).toEqual(connected);
    expect(native.getStatus).toHaveBeenCalledTimes(3);
  });

  test('bounds foreground reads with the existing deadline and ignores late results', async () => {
    await mount();
    const pending = deferred();
    native.getStatus.mockReturnValueOnce(pending.promise);
    await emit('background');
    await emit('active');
    await act(async () => { await jest.advanceTimersByTimeAsync(30_000); });
    expect(current.vpnStatus).toEqual(disconnected);
    expect(jest.getTimerCount()).toBe(0);
    expect(console.error).toHaveBeenCalledTimes(1);
    await act(async () => { pending.resolve(connected); });
    expect(current.vpnStatus).toEqual(disconnected);
    expect(Alert.alert).not.toHaveBeenCalled();
  });

  test('removes the listener and ignores retained callbacks after unmount', async () => {
    await mount();
    expect(listeners.size).toBe(1);
    const listener = [...listeners][0];
    await emit('background');
    act(() => renderer.unmount());
    renderer = null;
    expect(listener.remove).toHaveBeenCalledTimes(1);
    expect(listeners.size).toBe(0);
    await act(async () => { listener.callback('active'); });
    expect(native.getStatus).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
  });

  test('cleans up a pending foreground read on unmount', async () => {
    await mount();
    const pending = deferred();
    native.getStatus.mockReturnValueOnce(pending.promise);
    await emit('background');
    await emit('active');
    expect(jest.getTimerCount()).toBe(1);
    act(() => renderer.unmount());
    renderer = null;
    await act(async () => { pending.reject(new Error('late native failure')); });
    expect(listeners.size).toBe(0);
    expect(jest.getTimerCount()).toBe(0);
    expect(console.error).not.toHaveBeenCalled();
  });
});
