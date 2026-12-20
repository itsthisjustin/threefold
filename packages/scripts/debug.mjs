// The Defold debugger works in one-based Lua lines. TSTL emits zero-based
// ranges, relative to each module's *unbundled* output path. Resolve those
// paths while we still have the TypeScript program and its exact emit plan.
import { SourceMap } from 'node:module';
import path from 'node:path';

const slash = file => file.split(path.sep).join('/');

export class DebugLines {
  constructor(root) {
    this.root = path.resolve(root);
    this.files = [];
  }

  // Build this lookup once, even for a project with many components. Skip
  // virtual library modules, SDK files, declarations and the bundle entry.
  sources(program, tstl, skip = new Set()) {
    const sources = new Map();
    for (const file of program.getSourceFiles()) {
      if (file.isDeclarationFile || skip.has(file.fileName)) continue;
      const relative = slash(path.relative(this.root, file.fileName));
      if (!relative.endsWith('.ts') || path.isAbsolute(relative) ||
          /(^|\/)(?:\.[^/]*|node_modules|dist|build)\//.test(relative)) continue;
      const out = tstl.getEmitPath(file.fileName, program);
      const name = slash(path.relative(path.dirname(out), file.fileName));
      sources.set(name, relative);
    }
    return sources;
  }

  add(generated, code, mapJSON, sources, header) {
    const raw = JSON.parse(mapJSON);
    // Numeric keys keep Node from resolving sourceRoot against a temp path.
    const original = raw.sources.map(name => sources.get(name));
    if (!original.some(Boolean)) return;
    const map = new SourceMap({ ...raw, sourceRoot: '', sources: original.map((_, i) => String(i)) });
    const bySource = new Map();
    const first = header.split('\n').length;
    const lines = code.split('\n');
    for (let i = 0; i < lines.length; i++) {
      // A line can start and end with unmapped boilerplate. Walk boundaries
      // right to left, keeping the first mapped expression on this line.
      let match;
      for (let column = lines[i].length; column >= 0;) {
        const e = map.findEntry(i, column);
        if (e.generatedLine !== i || e.generatedColumn > column) break;
        if (Number.isInteger(e.originalLine) && original[e.originalSource]) match = e;
        column = e.generatedColumn - 1;
      }
      if (!match) continue;
      const source = original[match.originalSource];
      if (!bySource.has(source)) bySource.set(source, []);
      bySource.get(source).push([i + first, match.originalLine + 1]);
    }
    for (const [source, lines] of bySource) this.files.push({ generated, source, lines });
  }

  // Only relative file names and pairs of one-based line numbers. No source,
  // temp directories, machine names or local SDK installation paths.
  toJSON() {
    return { version: 1, files: this.files };
  }
}
