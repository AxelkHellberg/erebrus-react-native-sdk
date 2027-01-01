const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  // Keep the deliberately broken baseline from producing an unhandled rejection.
  promise.catch(() => {});
  return { promise, resolve, reject };
}

function renderAuth(entry, onTokenReceived) {
  const slots = [];
  const effects = [];
  const pendingEffects = [];
  let index = 0;
  let mounted = true;
  let updatesAfterUnmount = 0;
  const React = {
    useState(initial) {
      const slot = index++;
      if (!(slot in slots)) slots[slot] = initial;
      return [slots[slot], value => {
        if (!mounted) updatesAfterUnmount++;
        slots[slot] = value;
      }];
    },
    useRef(initial) {
      const slot = index++;
      if (!(slot in slots)) slots[slot] = { current: initial };
      return slots[slot];
    },
    useEffect(effect) {
      const slot = index++;
      if (!(slot in effects)) {
        effects[slot] = { effect };
        pendingEffects.push(() => { effects[slot].cleanup = effect(); });
      }
    },
    createElement(type, props, ...children) { return { type, props: props || {}, children }; },
  };
  const native = {
    View: 'View', Text: 'Text', TouchableOpacity: 'TouchableOpacity',
    ActivityIndicator: 'ActivityIndicator', StyleSheet: { create: value => value },
  };
  const fetch = jest.fn().mockImplementation(async () => ({
    ok: true,
    json: async () => fetch.mock.calls.length % 2
      ? { api_key: 'fixture-api-key' } : { payload: { token: 'fixture-token' } },
  }));
  const errors = jest.fn();
  function load(relative) {
    const file = path.join(__dirname, '..', relative);
    const source = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      fileName: file,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true,
        jsxFactory: relative.startsWith('dist/') ? 'react_1.default.createElement' : 'React.createElement',
      },
    }).outputText;
    const context = {
      exports: {}, fetch, setTimeout, clearTimeout, AbortController,
      console: { error: errors },
      require(name) {
        if (name === 'react') return React;
        if (name === 'react-native') return native;
        if (name === './components/Auth') {
          return load(relative.startsWith('dist/') ? 'dist/components/Auth.js' : 'src/components/Auth.tsx');
        }
        if (name.startsWith('./components/')) return {};
        throw new Error(`Unexpected module: ${name}`);
      },
    };
    vm.runInNewContext(source, context, { filename: relative });
    return context.exports;
  }
  const { Auth } = load(entry);
  const render = () => {
    index = 0;
    const tree = Auth({ onTokenReceived });
    while (pendingEffects.length) pendingEffects.shift()();
    return tree;
  };
  function text(node) {
    if (typeof node === 'string') return node;
    if (!node || typeof node !== 'object') return '';
    return (node.children || []).map(text).join(' ');
  }
  return {
    press: () => render().children[0].props.onPress(),
    disabled: () => render().children[0].props.disabled,
    text: () => text(render()),
    fetch, errors,
    updatesAfterUnmount: () => updatesAfterUnmount,
    unmount() {
      mounted = false;
      effects.forEach(({ cleanup }) => cleanup?.());
    },
    restartEffects() {
      effects.forEach(record => {
        record.cleanup?.();
        record.cleanup = record.effect();
      });
    },
  };
}

async function flush() {
  for (let count = 0; count < 24; count++) await Promise.resolve();
}

beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); });

const packageEntry = JSON.parse(fs.readFileSync(path.join(__dirname, '../package.json'), 'utf8')).main;
describe.each(['src/index.ts', packageEntry])('%s public Auth export', entry => {
  test.each(['throw', 'reject'])('preserves authentication success when the callback will %s', async failure => {
    const pending = deferred();
    const callback = jest.fn(() => {
      if (failure === 'throw') throw new Error('private application detail');
      return pending.promise;
    });
    const auth = renderAuth(entry, callback);
    await auth.press();
    if (failure === 'reject') pending.reject(new Error('private application detail'));
    await flush();
    expect(auth.text()).toContain('Token generated!');
    expect(auth.text()).toMatch(/application.*check the application/i);
    expect(auth.text()).not.toContain('private application detail');
    expect(auth.errors).not.toHaveBeenCalled();
    expect(callback).toHaveBeenCalledTimes(1);
    expect(callback).toHaveBeenCalledWith('fixture-token');
    expect(auth.disabled()).toBe(false);
    expect(jest.getTimerCount()).toBe(0);
    await jest.advanceTimersByTimeAsync(60000);
    expect(auth.fetch).toHaveBeenCalledTimes(2);
    expect(callback).toHaveBeenCalledTimes(1);
  });

  test.each(['synchronous', 'asynchronous'])('keeps successful %s callbacks unchanged', async timing => {
    const callback = jest.fn(() => timing === 'asynchronous' ? Promise.resolve() : undefined);
    const auth = renderAuth(entry, callback);
    await auth.press();
    await flush();
    expect(auth.text()).toContain('Token generated!');
    expect(auth.text()).not.toMatch(/check the application/i);
    expect(callback).toHaveBeenCalledTimes(1);
    expect(auth.disabled()).toBe(false);
    expect(auth.errors).not.toHaveBeenCalled();
    expect(auth.fetch).toHaveBeenCalledTimes(2);
    expect(jest.getTimerCount()).toBe(0);
  });

  test('does not retain the network deadline or busy state while callback delivery is pending', async () => {
    const pending = deferred();
    const auth = renderAuth(entry, jest.fn(() => pending.promise));
    await auth.press();
    expect(auth.text()).toContain('Token generated!');
    expect(auth.disabled()).toBe(false);
    expect(jest.getTimerCount()).toBe(0);
    await jest.advanceTimersByTimeAsync(60000);
    expect(auth.fetch).toHaveBeenCalledTimes(2);
    pending.resolve();
    await flush();
    expect(auth.text()).not.toMatch(/check the application/i);
  });

  test('clears an earlier delivery warning when a new manual authentication starts', async () => {
    const callback = jest.fn().mockImplementationOnce(() => { throw new Error('private detail'); });
    const auth = renderAuth(entry, callback);
    await auth.press();
    expect(auth.text()).toMatch(/check the application/i);
    const attempt = auth.press();
    expect(auth.text()).not.toMatch(/check the application/i);
    await attempt;
    expect(auth.text()).toContain('Token generated!');
    expect(callback).toHaveBeenCalledTimes(2);
    expect(auth.fetch).toHaveBeenCalledTimes(4);
  });

  test.each(['unmount', 'effect restart', 'new attempt'])(
    'discards a late callback rejection after %s', async boundary => {
      const pending = deferred();
      const callback = jest.fn().mockReturnValueOnce(pending.promise);
      const auth = renderAuth(entry, callback);
      await auth.press();
      if (boundary === 'unmount') auth.unmount();
      if (boundary === 'effect restart') auth.restartEffects();
      if (boundary === 'new attempt') await auth.press();
      pending.reject(new Error('late private detail'));
      await flush();
      expect(auth.updatesAfterUnmount()).toBe(0);
      expect(auth.text()).not.toMatch(/check the application|late private detail/i);
      expect(auth.errors).not.toHaveBeenCalled();
      expect(auth.fetch).toHaveBeenCalledTimes(boundary === 'new attempt' ? 4 : 2);
      expect(jest.getTimerCount()).toBe(0);
    },
  );
});
