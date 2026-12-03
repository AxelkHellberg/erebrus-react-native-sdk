const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const React = require('react');
const { act, create } = require('react-test-renderer');
jest.mock('react-native', () => ({
  View: 'View', Text: 'Text', TouchableOpacity: 'TouchableOpacity', TextInput: 'TextInput',
  ActivityIndicator: 'ActivityIndicator', ScrollView: 'ScrollView', FlatList: 'FlatList', Modal: 'Modal',
  StyleSheet: { create: value => value }, Alert: { alert: jest.fn() },
}), { virtual: true });
jest.mock('react-native-get-random-values', () => ({}), { virtual: true });
jest.mock('react-native-qrcode-svg', () => 'QRCode', { virtual: true });
jest.mock('axios', () => ({ get: jest.fn() }));
jest.mock('curve25519-js', () => ({ generateKeyPair: () => ({ private: new Uint8Array(32), public: new Uint8Array(32) }) }));
jest.mock('../src/components/Auth', () => ({ Auth: 'Auth' }));
const axios = require('axios');
const { Alert } = require('react-native');
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
const flush = async () => { for (let count = 0; count < 8; count++) await Promise.resolve(); };
const warning = ['Client created', 'The VPN client was created, but the application callback failed. Check the application before creating another client.'];

describe.each(['source', 'compiled'])('%s client delivery', entry => {
  const loadComponent = () => {
    if (entry === 'source') return require('../src/components/ClientCreator').ClientCreator;
    const source = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../dist/components/ClientCreator.js'), 'utf8'), {
      fileName: 'ClientCreator.tsx',
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, jsxFactory: 'react_1.default.createElement' },
    }).outputText;
    const context = {
      exports: {}, global, console, React, crypto: global.crypto,
      require: name => name === './Auth' ? { Auth: 'Auth' } : require(name),
      fetch: (...args) => global.fetch(...args), AbortController,
      setTimeout: (...args) => setTimeout(...args), clearTimeout: timer => clearTimeout(timer),
    };
    vm.runInNewContext(source, context);
    return context.exports.ClientCreator;
  };
  const ClientCreator = loadComponent();
  let renderer, onClientCreated, originalFetch;
  const node = { id: 'node', name: 'Node', region: 'US', status: 'active', chainName: 'test' };
  const props = (token = 'test', gatewayUrl = 'https://gateway.test/') => ({ apiConfig: { token, gatewayUrl }, onClientCreated });
  const button = () => renderer.root.findAllByType('TouchableOpacity').find(b => b.findAllByType('Text').some(t => t.props.children === 'Create Client'));
  const selectNode = () => {
    act(() => {
      renderer.root.findByType('TextInput').props.onChangeText('client');
      renderer.root.findAllByType('TouchableOpacity').find(b => b.findAllByType('Text').some(t => t.props.children === 'United States')).props.onPress();
    });
    act(() => renderer.root.findByType('FlatList').props.renderItem({ item: node }).props.onPress());
  };
  const createClient = async () => {
    await act(async () => { await button().props.onPress(); await flush(); });
  };
  beforeEach(async () => {
    jest.resetAllMocks();
    jest.useFakeTimers();
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
    originalFetch = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({ status: 200, json: async () => ({ payload: {
      client: { Address: ['10.0.0.2/32'], PresharedKey: 'psk' }, serverPublicKey: 'server', endpoint: 'vpn.test',
    } }) });
    onClientCreated = jest.fn();
    axios.get.mockResolvedValue({ status: 200, data: { payload: [node] } });
    await act(async () => { renderer = create(React.createElement(ClientCreator, props())); });
    selectNode();
  });
  afterEach(() => {
    if (renderer) act(() => renderer.unmount());
    renderer = null;
    global.fetch = originalFetch;
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test.each(['throw', 'reject'])('preserves creation success when the callback %ss', async kind => {
    const pending = deferred();
    const failure = new Error('application-private-error-detail');
    onClientCreated.mockImplementation(() => {
      if (kind === 'throw') throw failure;
      return pending.promise;
    });
    await createClient();
    if (kind === 'reject') await act(async () => { pending.reject(failure); await flush(); });
    expect(Alert.alert).toHaveBeenCalledTimes(1);
    expect(Alert.alert).toHaveBeenCalledWith(...warning);
    expect(console.error).not.toHaveBeenCalled();
    expect(renderer.root.findByType('QRCode').props.value).toBe(onClientCreated.mock.calls[0][0].configFile);
    expect(onClientCreated).toHaveBeenCalledTimes(1);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(button().props.disabled).toBe(false);
    expect(jest.getTimerCount()).toBe(0);
  });

  test.each(['synchronous', 'resolved', 'pending'])('does not wait or warn for a %s application callback', async kind => {
    const pending = deferred();
    onClientCreated.mockReturnValue(kind === 'resolved' ? Promise.resolve() : kind === 'pending' ? pending.promise : undefined);
    await createClient();
    expect(Alert.alert).not.toHaveBeenCalled();
    expect(onClientCreated).toHaveBeenCalledTimes(1);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(button().props.disabled).toBe(false);
    expect(renderer.root.findAllByType('QRCode')).toHaveLength(1);
    expect(jest.getTimerCount()).toBe(0);
    await act(async () => { jest.advanceTimersByTime(30000); pending.resolve(); await flush(); });
    expect(Alert.alert).not.toHaveBeenCalled();
  });

  test.each(['unmount', 'token', 'gateway', 'new attempt'])('ignores a callback rejection after %s', async kind => {
    const pending = deferred();
    onClientCreated.mockReturnValueOnce(pending.promise);
    await createClient();
    await act(async () => {
      if (kind === 'unmount') { renderer.unmount(); renderer = null; }
      else if (kind !== 'new attempt') renderer.update(React.createElement(ClientCreator, props(
        kind === 'token' ? 'replacement' : 'test', kind === 'gateway' ? 'https://other.test/' : 'https://gateway.test/',
      )));
      await flush();
    });
    if (kind === 'new attempt') await createClient();
    await act(async () => { pending.reject(new Error('obsolete-application-private-error')); await flush(); });
    expect(Alert.alert).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalled();
    expect(global.fetch).toHaveBeenCalledTimes(kind === 'new attempt' ? 2 : 1);
    expect(onClientCreated).toHaveBeenCalledTimes(kind === 'new attempt' ? 2 : 1);
  });
});
