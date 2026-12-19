// A scene attaches a default-exported behavior object. A native Defold
// component binds named functions. TypeScript accepts extra properties
// on an inferred object, even if no runtime will call them.
export const componentHooks = ['init', 'final', 'update', 'fixed_update', 'late_update', 'on_input', 'on_message', 'on_reload'];

const canonical = name => name.replaceAll('_','').toLowerCase();

export function entryDiagnostics(ts, program, files, component = false) {
  const checker = program.getTypeChecker();
  const diagnostics = [];
  function report(node, code, messageText, error = false) {
    diagnostics.push({
      file:node.getSourceFile(), start:node.getStart(), length:node.getWidth(), source:'threefold', code, messageText,
      category:error ? ts.DiagnosticCategory.Error : ts.DiagnosticCategory.Warning,
    });
  }
  let hooks = componentHooks, factory;
  if (!component) {
    // Derive the scene callback names from the same interface game code sees.
    const runtime = checker.getAmbientModules().find(m => m.name === '"threefold/runtime"');
    const runtimeExports = runtime ? checker.getExportsOfModule(runtime) : [];
    factory = runtimeExports.find(s => s.name === 'defineScript')?.valueDeclaration;
    const script = runtimeExports.find(s => s.name === 'Script');
    if (!script) return diagnostics;
    hooks = checker.getPropertiesOfType(checker.getDeclaredTypeOfSymbol(script))
      .filter(p => p.declarations?.some(ts.isMethodSignature)).map(p => p.name);
  }
  for (const file of new Set(files)) {
    const src = program.getSourceFile(file);
    if (!src) continue;
    const module = checker.getSymbolAtLocation(src);
    let members = module ? checker.getExportsOfModule(module) : [];
    if (!component) {
      const entry = members.find(s => s.name === 'default');
      if (!entry) {
        report(src.statements[0] ?? src, 99003, 'A scene script needs a default export. Use export default defineScript({ ... }) for scene behavior.', true);
        continue;
      }
      // A variable passed to defineScript can carry extra fields which
      // the Script return type hides. Look through the SDK factory only.
      const bound = entry.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(entry) : entry;
      const decl = bound.valueDeclaration;
      const value = decl && (ts.isExportAssignment(decl) ? decl.expression :
        ts.isVariableDeclaration(decl) ? decl.initializer : undefined);
      const supplied = factory && value && ts.isCallExpression(value) &&
        checker.getResolvedSignature(value)?.declaration === factory && value.arguments[0];
      const type = supplied ? checker.getTypeAtLocation(supplied) : checker.getTypeOfSymbolAtLocation(entry, src);
      if (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) continue;
      if (type.getCallSignatures().length || type.getConstructSignatures().length ||
          type.flags & (ts.TypeFlags.StringLike | ts.TypeFlags.NumberLike | ts.TypeFlags.BooleanLike | ts.TypeFlags.Null | ts.TypeFlags.Undefined)) {
        report(entry.valueDeclaration ?? entry.declarations?.[0] ?? src, 99003,
          'The scene host expects an object with callbacks. Use export default defineScript({ ... }).', true);
        continue;
      }
      members = checker.getPropertiesOfType(type);
    }
    const names = new Set(members.map(s => s.name));
    for (const member of members) {
      const node = member.valueDeclaration ?? member.declarations?.[0];
      if (!node || node.getSourceFile().isDeclarationFile) continue;
      const name = member.name;
      const matching = hooks.find(h => canonical(h) === canonical(name));
      const field = checker.getNonNullableType(checker.getTypeOfSymbolAtLocation(member, src));
      if (!field.getCallSignatures().length) {
        if (!component && matching === name && !(field.flags & (ts.TypeFlags.Any | ts.TypeFlags.Never | ts.TypeFlags.Unknown)))
          report(node.name ?? node, 99003, 'Scene callback ' + name + ' must be a function.', true);
        continue;
      }
      if (component && name === 'onAnimation') {
        report(node.name ?? node, 99004, 'onAnimation is a scene script hook. Use the Defold animation completion callback in components.');
      }
      if (component && name === 'onWindow') {
        report(node.name ?? node, 99004, 'Defold components do not bind onWindow. Register window.set_listener in init.');
      }
      if (matching && !names.has(matching)) {
        const fix = !component && matching === 'onMessage' ? 'onMessage for send() or onDefoldMessage for engine messages' : matching;
        report(node.name ?? node, 99004, (component ? 'Defold components' : 'Scene scripts') +
          ' do not bind ' + name + '. Use ' + fix + '.');
      }
    }
  }
  return diagnostics;
}
