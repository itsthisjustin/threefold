// Compile project-wide Defold lifecycle and GUI components alongside scene scripts.
// Each source module has a single identity in Defold, shared across entry points.
import { runtimeCompatibility } from './compatibility.mjs';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import tstl from 'typescript-to-lua';
import { ROOT, DEFOLD_MODULES, flatConstants } from './build.mjs';
import { componentHooks, entryDiagnostics } from './entries.mjs';

export function buildComponents({ source, project, entries, external = [], declarations, onWarning = console.warn, debugLines }) {
  const rootDir = path.resolve(source);
  const outDir = path.resolve(project);
  const files = fs.readdirSync(rootDir, { recursive: true }).filter(f => f.endsWith('.ts')).sort();
  const outputs = new Map();
  // TSTL needs sources under rootDir. Mount the optional package exports
  // there virtually, so unused libraries never enter the program or bundle.
  const modules = new Map();
  const paths = {};
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  for (const [name, source] of Object.entries(manifest.exports)) {
    if (!name.startsWith('./stdlib/')) continue;
    const id = 'threefold' + name.slice(1);
    const file = path.join(rootDir, id + '.ts');
    if (fs.existsSync(file)) throw Error('Reserved ThreeFold module: ' + file);
    modules.set(file, path.resolve(ROOT, source.types ?? source));
    paths[id] = [file];
  }
  const options = {
    // TSTL resolves non-relative dependencies from the importing folder
    // without baseUrl, even when TypeScript already matched a paths entry.
    baseUrl: rootDir, ignoreDeprecations: '6.0', paths, sourceMap: !!debugLines,
    target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.CommonJS,
    lib: ['lib.esnext.d.ts'], strict: true, skipLibCheck: true,
    types: ['@ts-defold/types'], typeRoots: [DEFOLD_MODULES],
    rootDir, outDir, noResolvePaths: [...external, 'threefold/runtime'], luaTarget: '5.1', noImplicitSelf: true, luaLibImport: 'inline',
  };
  const host = ts.createCompilerHost(options);
  const read = host.readFile;
  const exists = host.fileExists;
  host.fileExists = file => modules.has(file) || exists(file);
  const flat = path.join(ROOT, '.cache/defold-flat.d.ts');
  // Type references must precede declarations for the native buffer
  // overloads to take precedence over the generated Defold signatures.
  const constants = flatConstants() + read(path.join(ROOT, 'packages/scripts/types/presentation.d.ts')) +
    "\ndeclare module 'threefold/runtime' { export function present(self: object): void }\n";
  host.readFile = file => file === flat ? constants :
    read(modules.get(file) ?? file);
  const program = ts.createProgram([...files.map(f => path.join(rootDir, f)), flat], options, host);
  const checker = program.getTypeChecker();
  const { diagnostics: runtime, plugins } = runtimeCompatibility(ts, tstl, program);
  // Buffer emitted files so warnings can never erase generated components.
  const checks = [...ts.getPreEmitDiagnostics(program), ...runtime,
    ...entryDiagnostics(ts, program, Object.values(entries).map(f => path.join(rootDir,f)), true)];
  const result = checks.some(d => d.category === ts.DiagnosticCategory.Error)
    ? { emitSkipped: true, diagnostics: [] }
    : new tstl.Transpiler().emit({
        program, plugins,
        writeFile: (file, content) => outputs.set(path.relative(outDir, file).split(path.sep).join('/'), content),
      });
  result.diagnostics = ts.sortAndDeduplicateDiagnostics([...checks, ...result.diagnostics]);
  if (result.emitSkipped || result.diagnostics.some(d => d.category === ts.DiagnosticCategory.Error)) {
    throw Error(ts.formatDiagnostics(result.diagnostics, {
      getCanonicalFileName: s => s, getCurrentDirectory: process.cwd, getNewLine: () => '\n',
    }));
  }
  for (const d of result.diagnostics) {
    if (d.category === ts.DiagnosticCategory.Warning)
      onWarning(ts.formatDiagnostics([d], {
        getCanonicalFileName: s => s, getCurrentDirectory: process.cwd, getNewLine: () => '\n',
      }).trim());
  }
  for (const [dest, entry] of Object.entries(entries)) {
    if (!/^[\w/-]+\.(?:gui_script|script|render_script)$/.test(dest) || path.isAbsolute(dest))
      throw Error('Invalid component path ' + dest);
    const file = entry.replace(/\.ts$/, '.lua');
    if (!/^[\w/-]+\.ts$/.test(entry) || !outputs.has(file)) throw Error('Missing component source ' + entry);
    const src = program.getSourceFile(path.join(rootDir, entry));
    const symbol = checker.getSymbolAtLocation(src);
    const hooks = symbol ? checker.getExportsOfModule(symbol)
      .filter(s => componentHooks.includes(s.name) && checker.getTypeOfSymbolAtLocation(s, src).getCallSignatures().length)
      .map(s => s.name) : [];
    if (!hooks.length) throw Error('No exported Defold callbacks in ' + entry);
    const module = entry.slice(0, -3).split('/').join('.');
    outputs.set(dest, 'local component = require("' + module + '")\n' +
      hooks.map(h => h + ' = component.' + h).join('\n') + '\n');
  }
  const header = '-- Generated from TypeScript by ThreeFold.\n';
  if (debugLines) {
    const sources = debugLines.sources(program, tstl, modules);
    for (const [name, map] of outputs) {
      if (!name.endsWith('.lua.map')) continue;
      const generated = name.slice(0, -4);
      debugLines.add(generated, outputs.get(generated), map, sources, header);
      outputs.delete(name);
    }
  }
  for (const file of outputs.keys()) {
    if (file.startsWith('..') || path.isAbsolute(file)) throw Error('Unexpected compiler output ' + file);
  }
  if (declarations) {
    if (!declarations.endsWith('.d.ts')) throw Error('Expected a .d.ts declaration path');
    fs.mkdirSync(path.dirname(declarations), { recursive: true });
    fs.writeFileSync(declarations, constants);
  }
  for (const [file, code] of outputs) {
    const dest = path.join(outDir, file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, header +
      code.replaceAll('require("threefold/runtime")', 'require("threefold.runtime.view")'));
  }
  return [...outputs.keys()];
}
export { installPerspective } from './perspective.mjs';
export { withInstancePasses } from './instance-passes.mjs';
export { bakeColorBuffer, colorBufferGLB } from '../compiler/backends/color-buffer.mjs';
export { dataModule, inputBindings } from './resources.mjs';
