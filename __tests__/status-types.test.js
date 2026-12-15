const path = require('path');
const ts = require('typescript');

test('public package status types accept native platform states across the hook and card', () => {
  const program = ts.createProgram(
    [path.join(__dirname, 'fixtures/status-consumer.tsx')],
    {
      noEmit: true,
      strict: true,
      skipLibCheck: true,
      esModuleInterop: true,
      jsx: ts.JsxEmit.React,
      target: ts.ScriptTarget.ESNext,
      moduleResolution: ts.ModuleResolutionKind.NodeJs,
      types: [],
    },
  );
  const diagnostics = ts.getPreEmitDiagnostics(program);
  const messages = ts.formatDiagnosticsWithColorAndContext(diagnostics, {
    getCurrentDirectory: () => process.cwd(),
    getCanonicalFileName: filename => filename,
    getNewLine: () => '\n',
  });
  expect(messages).toBe('');
});
