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
