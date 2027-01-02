const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const readme = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
const example = readme.split('### Complete Example')[1].match(/```tsx\n([\s\S]*?)```/)[1];
const entry = `
import { AppRegistry } from 'react-native';
import App from './App';
AppRegistry.registerComponent('Example', () => App);
`;

function loadExample() {
  const state = [];
  let cursor = 0;
  const connectVPN = jest.fn();
  const jsx = (type, props) => ({ type, props });
  let componentProvider;
  const modules = {
    react: {
      useCallback: fn => fn,
      useRef: initial => {
        const index = cursor++;
        if (!(index in state)) state[index] = { current: initial };
        return state[index];
      },
      useState: initial => {
        const index = cursor++;
        if (!(index in state)) state[index] = initial;
        return [state[index], value => { state[index] = value; }];
      },
    },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': {
      Modal: 'Modal', SafeAreaView: 'SafeAreaView', Text: 'Text',
      TouchableOpacity: 'TouchableOpacity', StyleSheet: { create: styles => styles },
      AppRegistry: { registerComponent: (name, provider) => { componentProvider = provider; } },
    },
    'erebrus-react-native-sdk': {
      VPNProvider: 'VPNProvider', Auth: 'Auth', StatusCard: 'StatusCard',
      ConnectionButton: 'ConnectionButton', ClientCreator: 'ClientCreator',
      useVPN: () => ({ vpnStatus: null, isConnecting: false, isDisconnecting: false,
        connectVPN, disconnectVPN: jest.fn() }),
    },
  };
  function evaluate(source) {
    const exports = {};
    const output = ts.transpileModule(source, { compilerOptions: {
      module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2020,
    } }).outputText;
    vm.runInNewContext(output, { exports, require: name => {
      if (!(name in modules)) throw new Error(`Unexpected dependency: ${name}`);
      return modules[name];
    } });
    return exports;
  }
  modules['./App'] = evaluate(example);
  evaluate(entry);
  return {
    componentProvider, connectVPN,
    renderScreen: () => {
      cursor = 0;
      const provider = componentProvider()();
      expect(provider.type).toBe('VPNProvider');
      return provider.props.children.type();
    },
  };
}

function find(node, type, predicate = () => true) {
  if (!node || typeof node !== 'object') return undefined;
  if (node.type === type && predicate(node.props)) return node;
  const children = node.props?.children;
  for (const child of Array.isArray(children) ? children : [children]) {
    const match = find(child, type, predicate);
    if (match) return match;
  }
}

test('the complete example supplies the normal React Native app entry point', () => {
  const app = loadExample();
  expect(typeof app.componentProvider()).toBe('function');
  expect(app.renderScreen().type).toBe('SafeAreaView');
});

test('the exported example retains modal dismissal and successful client creation', () => {
  const app = loadExample();
  const open = () => {
    find(app.renderScreen(), 'TouchableOpacity', props => !props.accessibilityLabel).props.onPress();
    return app.renderScreen();
  };
  find(open(), 'Modal').props.onRequestClose();
  expect(find(app.renderScreen(), 'Modal')).toBeUndefined();

  find(open(), 'TouchableOpacity', props => props.accessibilityLabel === 'Close client creation').props.onPress();
  expect(find(app.renderScreen(), 'Modal')).toBeUndefined();

  const vpnConfig = { address: '10.0.0.2/32' };
  find(open(), 'ClientCreator').props.onClientCreated({ vpnConfig });
  const screen = app.renderScreen();
  expect(find(screen, 'Modal')).toBeUndefined();
  find(screen, 'ConnectionButton').props.onConnect();
  expect(app.connectVPN).toHaveBeenCalledWith(vpnConfig);
});

const authenticate = (app, token) => find(app.renderScreen(), 'Auth').props.onTokenReceived(token);
const openClientCreation = app => {
  find(app.renderScreen(), 'TouchableOpacity', props => !props.accessibilityLabel).props.onPress();
  return find(app.renderScreen(), 'ClientCreator');
};

test.each(['before rerender', 'after rerender'])(
  'replacement authentication retires a completed configuration and retained Connect callback %s', timing => {
    const app = loadExample();
    authenticate(app, 'account-a-token');
    const firstConfig = { address: '10.0.0.2/32' };
    openClientCreation(app).props.onClientCreated({ vpnConfig: firstConfig });
    const oldConnect = find(app.renderScreen(), 'ConnectionButton').props.onConnect;
    oldConnect();
    expect(app.connectVPN).toHaveBeenLastCalledWith(firstConfig);
    app.connectVPN.mockClear();

    authenticate(app, 'account-b-token');
    if (timing === 'after rerender') app.renderScreen();
    oldConnect();
    find(app.renderScreen(), 'ConnectionButton').props.onConnect();
    expect(app.connectVPN).not.toHaveBeenCalled();

    const creator = openClientCreation(app);
    expect(creator.props.apiConfig.token).toBe('account-b-token');
    const nextConfig = { address: '10.0.0.3/32' };
    creator.props.onClientCreated({ vpnConfig: nextConfig });
    find(app.renderScreen(), 'ConnectionButton').props.onConnect();
    expect(app.connectVPN).toHaveBeenCalledTimes(1);
    expect(app.connectVPN).toHaveBeenCalledWith(nextConfig);
  },
);

test.each(['before rerender', 'after rerender'])(
  'replacement authentication ignores a retained creation callback %s', timing => {
    const app = loadExample();
    authenticate(app, 'account-a-token');
    const oldCreated = openClientCreation(app).props.onClientCreated;
    authenticate(app, 'account-b-token');
    if (timing === 'before rerender') {
      oldCreated({ vpnConfig: { address: '10.0.0.2/32' } });
      expect(find(app.renderScreen(), 'Modal')).toBeUndefined();
    }
    const currentCreator = openClientCreation(app);
    oldCreated({ vpnConfig: { address: '10.0.0.2/32' } });
    expect(find(app.renderScreen(), 'Modal')).toBeDefined();
    find(app.renderScreen(), 'ConnectionButton').props.onConnect();
    expect(app.connectVPN).not.toHaveBeenCalled();
    const currentConfig = { address: '10.0.0.3/32' };
    currentCreator.props.onClientCreated({ vpnConfig: currentConfig });
    expect(find(app.renderScreen(), 'Modal')).toBeUndefined();
    find(app.renderScreen(), 'ConnectionButton').props.onConnect();
    expect(app.connectVPN).toHaveBeenCalledWith(currentConfig);
  },
);

test('returning to a previous token does not restore callbacks from its previous session', () => {
  const app = loadExample();
  authenticate(app, 'account-a-token');
  const oldCreated = openClientCreation(app).props.onClientCreated;
  const firstConfig = { address: '10.0.0.2/32' };
  oldCreated({ vpnConfig: firstConfig });
  const oldConnect = find(app.renderScreen(), 'ConnectionButton').props.onConnect;
  authenticate(app, 'account-b-token');
  authenticate(app, 'account-a-token');
  oldConnect();
  const currentCreator = openClientCreation(app);
  oldCreated({ vpnConfig: firstConfig });
  expect(find(app.renderScreen(), 'Modal')).toBeDefined();
  find(app.renderScreen(), 'ConnectionButton').props.onConnect();
  expect(app.connectVPN).not.toHaveBeenCalled();
  const nextConfig = { address: '10.0.0.4/32' };
  currentCreator.props.onClientCreated({ vpnConfig: nextConfig });
  find(app.renderScreen(), 'ConnectionButton').props.onConnect();
  expect(app.connectVPN).toHaveBeenCalledWith(nextConfig);
});

test('repeated delivery of the same token preserves pending and completed current configuration', () => {
  const app = loadExample();
  authenticate(app, 'account-a-token');
  const creator = openClientCreation(app);
  authenticate(app, 'account-a-token');
  expect(find(app.renderScreen(), 'Modal')).toBeDefined();
  const currentConfig = { address: '10.0.0.2/32' };
  creator.props.onClientCreated({ vpnConfig: currentConfig });
  const connect = find(app.renderScreen(), 'ConnectionButton').props.onConnect;
  authenticate(app, 'account-a-token');
  connect();
  find(app.renderScreen(), 'ConnectionButton').props.onConnect();
  expect(app.connectVPN).toHaveBeenCalledTimes(2);
  expect(app.connectVPN).toHaveBeenLastCalledWith(currentConfig);
});
