// TypeScript's ES library describes globals that the Defold VM lacks. Check
// the resolved symbol so user modules, properties and type names stay legal.
export function runtimeDiagnostics(ts, program) {
  const checker = program.getTypeChecker();
  const result = [];
  function report(node, code, category, messageText) {
    result.push({ file: node.getSourceFile(), start: node.getStart(), length: node.getWidth(),
      code, category, messageText, source: 'threefold' });
  }
  function visit(node) {
    if (ts.isTypeNode(node)) return;
    if (ts.isIdentifier(node) && (node.text === 'Date' || node.text === 'JSON')) {
      const symbol = ts.isShorthandPropertyAssignment(node.parent)
        ? checker.getShorthandAssignmentValueSymbol(node.parent) : checker.getSymbolAtLocation(node);
      if (symbol?.valueDeclaration && program.isSourceFileDefaultLibrary(symbol.valueDeclaration.getSourceFile())) {
        const hint = node.text === 'JSON' ? 'Use json.encode or json.decode for Defold data.' :
          'Use the update delta for elapsed time or os.time for wall-clock seconds.';
        report(node, 99001, ts.DiagnosticCategory.Error, node.text + ' has no JavaScript runtime in Defold. ' + hint);
      }
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.BarBarToken) {
      const left = checker.getTypeAtLocation(node.left);
      const types = left.isUnion() ? left.types : [left];
      if (types.some(t => t.flags & (ts.TypeFlags.Number | ts.TypeFlags.String) ||
          (t.isLiteral() && (t.value === 0 || t.value === '')))) {
        report(node.left, 99002, ts.DiagnosticCategory.Warning,
          'Lua treats 0 and empty strings as true in ||. Use ?? to keep those values or an explicit comparison to replace them.');
      }
    }
    ts.forEachChild(node, visit);
  }
  for (const file of program.getSourceFiles()) if (!file.isDeclarationFile) visit(file);
  return result;
}
