// TypeScript's ES library describes globals that the Defold VM lacks. Check
// the resolved symbol so user modules, properties and type names stay legal.
export function runtimeCompatibility(ts, lua, program) {
  const conditions = new Map(), operators = new Map();
  const booleanRefs = new Set(), booleanCalls = new Set(), compactLiterals = new Set();
  const dynamicIndices = new Set();
  const S = ts.SyntaxKind;
  const visitors = {};
  const checker = program.getTypeChecker();
  const result = [];
  function report(node, code, category, messageText) {
    result.push({ file: node.getSourceFile(), start: node.getStart(), length: node.getWidth(),
      code, category, messageText, source: 'threefold' });
  }
  // Lua already agrees with JS on booleans, nil and objects. Only add
  // checks where the inferred type can include 0, NaN or the empty string.
  function guards(node) {
    const type = checker.getTypeAtLocation(node);
    let number = false, string = false;
    for (const t of type.isUnion() ? type.types : [type]) {
      if (t.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.TypeParameter))
        return { number: true, string: true };
      if (t.flags & ts.TypeFlags.Number || t.isLiteral() && t.value === 0) number = true;
      if (t.flags & (ts.TypeFlags.String | ts.TypeFlags.TemplateLiteral) || t.isLiteral() && t.value === '') string = true;
    }
    return number || string ? { number, string } : undefined;
  }
  function condition(node) {
    const checks = guards(node);
    if (!checks) return;
    conditions.set(node, checks);
    visitors[node.kind] = transform;
  }

  const K = lua.SyntaxKind;
  function temporary(ctx, value, node) {
    const temp = ctx.createTempNameForLuaExpression(value);
    ctx.addPrecedingStatements(lua.createVariableDeclarationStatement(temp, value, node));
    return lua.cloneIdentifier(temp);
  }
  function truth(value, checks) {
    let test = value;
    const compare = (op, other) => {
      const term = lua.createBinaryExpression(lua.cloneIdentifier(value), other, op);
      test = lua.createBinaryExpression(test, term, K.AndOperator);
    };
    if (checks.number) {
      compare(K.InequalityOperator, lua.createNumericLiteral(0));
      compare(K.EqualityOperator, lua.cloneIdentifier(value)); // NaN differs from itself
    }
    if (checks.string) compare(K.InequalityOperator, lua.createStringLiteral(''));
    return test;
  }
  function boolean(value) {
    return lua.createUnaryExpression(lua.createUnaryExpression(value, K.NotOperator), K.NotOperator);
  }
  function transform(node, ctx) {
    if (compactLiterals.has(node)) {
      // A nil slot can truncate Lua's #array. In a fresh array passed
      // straight to filter(Boolean), false is an equivalent rejected value.
      // Do not change arrays observable by any other code.
      const array = ctx.superTransformExpression(node);
      if (lua.isTableExpression(array)) for (const field of array.fields) {
        field.value = lua.createBinaryExpression(field.value, lua.createBooleanLiteral(false), K.OrOperator);
      }
      return array;
    }
    if (booleanRefs.has(node)) {
      // Aliases and array callbacks take TSTL's implicit this argument.
      const param = lua.createIdentifier('value');
      const test = truth(lua.cloneIdentifier(param), { number: true, string: true });
      return lua.createFunctionExpression(lua.createBlock([lua.createReturnStatement([boolean(test)])]),
        [lua.createIdentifier('_'), param]);
    }
    if (booleanCalls.has(node)) {
      if (!node.arguments.length) return lua.createBooleanLiteral(false, node);
      const arg = node.arguments[0], checks = guards(arg);
      let value = ctx.transformExpression(arg);
      if (checks) value = truth(lua.isIdentifier(value) ? value : temporary(ctx, value, arg), checks);
      return boolean(value);
    }
    // TSTL handles a standalone assignment via its statement visitor.
    if (ts.isExpressionStatement(node) && operators.has(node.expression)) {
      ctx.transformExpression(node.expression);
      return [];
    }
    const operation = operators.get(node), checks = conditions.get(node);
    if (!operation && !checks && !dynamicIndices.has(node)) return ctx.superTransformNode(node);
    // TSTL checks the original condition immediately before visiting it.
    // Its Lua truthiness warning is obsolete only for the exact expression
    // we guard. Other diagnostics (including unhandled cases) stay intact.
    const previous = ctx.diagnostics.at(-1);
    if (checks && previous?.code === 100037 && previous.file === node.getSourceFile() &&
        previous.start === node.getStart() && previous.length === node.getWidth()) ctx.diagnostics.pop();
    let value;
    if (operation) {
      // The result is the selected operand, including 0 and "" for &&.
      // Evaluate the left once. Keep even the generated prelude of the
      // right operand inside the branch so side effects stay conditional.
      let left = ctx.transformExpression(node.left);
      if (operation.assign && lua.isTableIndexExpression(left)) {
        // Capture both the receiver and key before reading. The RHS can
        // change either, and an index such as items[i++] must run only once.
        const table = temporary(ctx, left.table, node.left);
        const index = temporary(ctx, left.index, node.left);
        left = lua.createTableIndexExpression(table, index, node.left);
      } else if (operation.assign && !lua.isIdentifier(left)) {
        ctx.diagnostics.push({file:node.getSourceFile(),start:node.left.getStart(),length:node.left.getWidth(),
          code:99002, category:ts.DiagnosticCategory.Error, source:'threefold',
          messageText:'Logical assignment needs a writable field, index or variable. Use an explicit conditional here.'});
        return lua.createNilLiteral(node);
      }
      value = temporary(ctx, left, node.left);
      let test = truth(value, operation.checks);
      const op = node.operatorToken.kind;
      if (op === S.QuestionQuestionEqualsToken)
        test = lua.createBinaryExpression(lua.cloneIdentifier(value), lua.createNilLiteral(), K.EqualityOperator);
      if (op === S.BarBarToken || op === S.BarBarEqualsToken)
        test = lua.createUnaryExpression(test, K.NotOperator);
      ctx.pushPrecedingStatements();
      const right = ctx.transformExpression(node.right);
      const branch = ctx.popPrecedingStatements();
      branch.push(lua.createAssignmentStatement(lua.cloneIdentifier(value), right, node.right));
      if (operation.assign) branch.push(lua.createAssignmentStatement(left, lua.cloneIdentifier(value), node.left));
      ctx.addPrecedingStatements(lua.createIfStatement(test, lua.createBlock(branch), undefined, node));
    } else value = ctx.superTransformExpression(node);
    if (dynamicIndices.has(node)) {
      // TSTL offsets only statically numeric subscripts. A numeric key
      // from untyped script state is still zero-based on a TS array.
      // Convert the key (including for writes), evaluating it only once.
      const key = lua.isIdentifier(value) ? value : temporary(ctx, value, node);
      const kind = lua.createCallExpression(lua.createIdentifier('type'), [lua.cloneIdentifier(key)]);
      const numeric = lua.createBinaryExpression(kind, lua.createStringLiteral('number'), K.EqualityOperator);
      const next = lua.createBinaryExpression(lua.cloneIdentifier(key), lua.createNumericLiteral(1), K.AdditionOperator);
      value = lua.createBinaryExpression(lua.createBinaryExpression(numeric, next, K.AndOperator), key, K.OrOperator);
    }
    if (!checks) return value;
    return truth(lua.isIdentifier(value) ? value : temporary(ctx, value, node), checks);
  }

  function visit(node) {
    if (ts.isTypeNode(node)) return;
    if (ts.isElementAccessExpression(node) &&
        checker.getTypeAtLocation(node.argumentExpression).flags & ts.TypeFlags.Any) {
      const receiver = checker.getNonNullableType(checker.getTypeAtLocation(node.expression));
      const types = receiver.isUnion() ? receiver.types : [receiver];
      if (types.every(t => checker.isArrayType(t) || checker.isTupleType(t))) {
        dynamicIndices.add(node.argumentExpression);
        visitors[node.argumentExpression.kind] = transform;
      }
    }
    if (ts.isIdentifier(node) && (node.text === 'Date' || node.text === 'JSON' || node.text === 'Boolean')) {
      const symbol = ts.isShorthandPropertyAssignment(node.parent)
        ? checker.getShorthandAssignmentValueSymbol(node.parent) : checker.getSymbolAtLocation(node);
      if (symbol?.valueDeclaration && program.isSourceFileDefaultLibrary(symbol.valueDeclaration.getSourceFile())) {
        if (node.text === 'Boolean' && !ts.isNewExpression(node.parent)) {
          const call = node.parent;
          if (ts.isCallExpression(call) && call.expression === node &&
              call.arguments.length <= 1 && !call.arguments.some(ts.isSpreadElement)) {
            booleanCalls.add(call);
            visitors[call.kind] = transform;
          } else {
            if (ts.isCallExpression(call) && call.arguments[0] === node &&
                ts.isPropertyAccessExpression(call.expression) && call.expression.name.text === 'filter' &&
                ts.isArrayLiteralExpression(call.expression.expression)) {
              const array = call.expression.expression;
              compactLiterals.add(array);
              visitors[array.kind] = transform;
            }
            booleanRefs.add(node);
            visitors[node.kind] = transform;
          }
          return;
        }
        const hint = node.text === 'Boolean' ? 'Use Boolean(value) for a primitive instead of constructing a boxed object.' :
          node.text === 'JSON' ? 'Use json.encode or json.decode for Defold data.' :
          'Use the update delta for elapsed time or os.time for wall-clock seconds.';
        report(node, 99001, ts.DiagnosticCategory.Error, node.text + ' has no JavaScript runtime in Defold. ' + hint);
      }
    }
    if (ts.isIfStatement(node) || ts.isWhileStatement(node) || ts.isDoStatement(node)) condition(node.expression);
    if ((ts.isConditionalExpression(node) || ts.isForStatement(node)) && node.condition) condition(node.condition);
    if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken) condition(node.operand);
    if (ts.isBinaryExpression(node)) {
      const op = node.operatorToken.kind;
      const assign = op === S.BarBarEqualsToken || op === S.AmpersandAmpersandEqualsToken ||
        op === S.QuestionQuestionEqualsToken;
      if (assign || op === S.BarBarToken || op === S.AmpersandAmpersandToken) {
        const checks = guards(node.left);
        if (checks || assign) {
          operators.set(node, { checks: checks ?? {}, assign });
          visitors[node.kind] = transform;
          if (ts.isExpressionStatement(node.parent)) visitors[node.parent.kind] = transform;
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  for (const file of program.getSourceFiles()) if (!file.isDeclarationFile) visit(file);
  return { diagnostics: result, plugins: [{ visitors }] };
}
