import { tokenizeVhdl, Token } from './lexer';
import {
  AggregateAssoc,
  ArchitectureDecl,
  AssignTarget,
  AssocItem,
  CaseAlternative,
  ConcurrentStmt,
  DeclItem,
  DesignFile,
  Diagnostic,
  EntityDecl,
  Expr,
  GenericDecl,
  IfBranch,
  PackageDecl,
  PortDecl,
  PortDirection,
  RangeDir,
  SequentialStmt,
  SourceSpan,
  TypeRef,
} from './types';

export interface ParseResult {
  ast: DesignFile;
  diagnostics: Diagnostic[];
}

class Parser {
  private tokens: Token[];
  private pos = 0;
  private fileName: string;
  public diagnostics: Diagnostic[];

  constructor(tokens: Token[], fileName: string, initialDiags: Diagnostic[]) {
    this.tokens = tokens;
    this.fileName = fileName;
    this.diagnostics = [...initialDiags];
  }

  private peek(offset = 0): Token {
    const idx = Math.min(this.pos + offset, this.tokens.length - 1);
    return this.tokens[idx];
  }

  private atEof(): boolean {
    return this.peek().kind === 'eof';
  }

  private check(lower: string): boolean {
    return this.peek().lower === lower;
  }

  private match(lower: string): Token | null {
    if (this.check(lower)) {
      return this.advance();
    }
    return null;
  }

  private advance(): Token {
    const tok = this.peek();
    if (!this.atEof()) this.pos++;
    return tok;
  }

  private spanOf(tok: Token = this.peek()): SourceSpan {
    return { file: this.fileName, line: tok.line, col: tok.col };
  }

  private errorAt(tok: Token, msg: string) {
    // Avoid spamming duplicate errors at the exact same position
    const last = this.diagnostics[this.diagnostics.length - 1];
    if (last && last.line === tok.line && last.col === tok.col) return;
    this.diagnostics.push({
      file: this.fileName,
      line: tok.line,
      col: tok.col,
      severity: 'error',
      message: msg,
    });
  }

  private warningAt(tok: Token, msg: string) {
    const last = this.diagnostics[this.diagnostics.length - 1];
    if (last && last.line === tok.line && last.col === tok.col) return;
    this.diagnostics.push({
      file: this.fileName,
      line: tok.line,
      col: tok.col,
      severity: 'warning',
      message: msg,
    });
  }

  private expect(lower: string, msg?: string): Token {
    if (this.check(lower)) {
      return this.advance();
    }
    const tok = this.peek();
    this.errorAt(tok, msg ?? `Expected '${lower}', found '${tok.text || 'EOF'}'`);
    return tok;
  }

  private synchronizeToSemicolon() {
    while (!this.atEof() && !this.check(';')) {
      this.advance();
    }
    this.match(';');
  }

  private hasDesignUnits(): boolean {
    for (const t of this.tokens) {
      if (t.kind === 'keyword' && (t.lower === 'entity' || t.lower === 'architecture' || t.lower === 'package')) {
        return true;
      }
    }
    return false;
  }

  public parseDesignFile(): DesignFile {
    const packages: PackageDecl[] = [];
    const entities: EntityDecl[] = [];
    const architectures: ArchitectureDecl[] = [];

    if (this.atEof()) {
      return { fileName: this.fileName, packages, entities, architectures, isSnippet: false };
    }

    // RapidRTL zero-boilerplate snippet mode if file has no entity/architecture/package
    if (!this.hasDesignUnits()) {
      return this.parseSnippetAsDesignFile();
    }

    while (!this.atEof()) {
      if (this.check('library') || this.check('use')) {
        this.skipLibraryOrUse();
      } else if (this.check('package')) {
        const pkg = this.parsePackage();
        if (pkg) packages.push(pkg);
      } else if (this.check('entity')) {
        const ent = this.parseEntity();
        if (ent) entities.push(ent);
      } else if (this.check('architecture')) {
        const arch = this.parseArchitecture();
        if (arch) architectures.push(arch);
      } else {
        const tok = this.peek();
        this.errorAt(tok, `Unexpected token '${tok.text}' at top level`);
        this.advance();
      }
    }

    return { fileName: this.fileName, packages, entities, architectures, isSnippet: false };
  }

  private parseSnippetAsDesignFile(): DesignFile {
    const decls: DeclItem[] = [];
    const stmts: ConcurrentStmt[] = [];

    while (!this.atEof()) {
      if (this.check('library') || this.check('use')) {
        this.skipLibraryOrUse();
        continue;
      }
      if (
        this.check('signal') ||
        this.check('constant') ||
        this.check('type') ||
        this.check('subtype') ||
        this.check('component')
      ) {
        const d = this.parseDeclItem();
        if (d) decls.push(d);
      } else {
        const s = this.parseConcurrentStmt();
        if (s) stmts.push(s);
      }
    }

    // Infer ports from signals used vs driven in statements when no explicit signals/ports exist
    const declaredNames = new Set<string>();
    for (const d of decls) {
      if (d.kind === 'signal' || d.kind === 'constant') {
        for (const n of d.names) declaredNames.add(n.toLowerCase());
      }
    }

    const readSignals = new Set<string>();
    const drivenSignals = new Set<string>();
    const clockSignals = new Set<string>();
    const bitWidths = new Map<string, number>();

    const collectTarget = (t: AssignTarget) => {
      if (t.kind === 'id') drivenSignals.add(t.name.toLowerCase());
      else if (t.kind === 'index') {
        collectTarget(t.target);
        collectExpr(t.index);
      } else if (t.kind === 'slice') {
        collectTarget(t.target);
        collectExpr(t.left);
        collectExpr(t.right);
      }
    };

    const collectExpr = (e: Expr) => {
      switch (e.kind) {
        case 'id':
          readSignals.add(e.name.toLowerCase());
          break;
        case 'index':
          collectExpr(e.target);
          collectExpr(e.index);
          break;
        case 'slice':
          collectExpr(e.target);
          collectExpr(e.left);
          collectExpr(e.right);
          break;
        case 'attr':
          if (e.target.kind === 'id' && e.attr === 'event') {
            clockSignals.add(e.target.name.toLowerCase());
          }
          collectExpr(e.target);
          break;
        case 'unary':
          collectExpr(e.expr);
          break;
        case 'binary':
          collectExpr(e.left);
          collectExpr(e.right);
          break;
        case 'call':
          if ((e.name.toLowerCase() === 'rising_edge' || e.name.toLowerCase() === 'falling_edge') && e.args[0]?.kind === 'id') {
            clockSignals.add(e.args[0].name.toLowerCase());
          }
          e.args.forEach(collectExpr);
          break;
        case 'aggregate':
          e.assocs.forEach((a) => collectExpr(a.value));
          break;
      }
    };

    const collectSeq = (seq: SequentialStmt) => {
      switch (seq.kind) {
        case 'seq_signal_assign':
          collectTarget(seq.target);
          collectExpr(seq.value);
          if (seq.target.kind === 'id' && seq.value.kind === 'string_lit' && seq.value.bits.length > 1) {
            bitWidths.set(seq.target.name.toLowerCase(), seq.value.bits.length);
          }
          break;
        case 'seq_var_assign':
          collectExpr(seq.value);
          break;
        case 'if':
          seq.branches.forEach((b) => {
            collectExpr(b.cond);
            b.stmts.forEach(collectSeq);
          });
          seq.elseStmts.forEach(collectSeq);
          break;
        case 'case':
          collectExpr(seq.expr);
          seq.alternatives.forEach((a) => a.stmts.forEach(collectSeq));
          break;
        case 'for_loop':
          seq.stmts.forEach(collectSeq);
          break;
        case 'while_loop':
          collectExpr(seq.cond);
          seq.stmts.forEach(collectSeq);
          break;
      }
    };

    for (const s of stmts) {
      if (s.kind === 'signal_assign') {
        collectTarget(s.target);
        collectExpr(s.value);
        if (s.target.kind === 'id' && s.value.kind === 'string_lit' && s.value.bits.length > 1) {
          bitWidths.set(s.target.name.toLowerCase(), s.value.bits.length);
        }
      } else if (s.kind === 'cond_assign') {
        collectTarget(s.target);
        s.branches.forEach((b) => {
          collectExpr(b.value);
          if (b.cond) collectExpr(b.cond);
        });
      } else if (s.kind === 'select_assign') {
        collectTarget(s.target);
        collectExpr(s.selector);
        s.branches.forEach((b) => collectExpr(b.value));
      } else if (s.kind === 'process') {
        if (Array.isArray(s.sensitivity)) {
          s.sensitivity.forEach((n) => readSignals.add(n.toLowerCase()));
        }
        s.stmts.forEach(collectSeq);
      }
    }

    const ports: PortDecl[] = [];
    const span: SourceSpan = { file: this.fileName, line: 1, col: 1 };
    const allNames = new Set([...readSignals, ...drivenSignals, ...clockSignals]);

    for (const name of allNames) {
      if (declaredNames.has(name) || name === 'true' || name === 'false') continue;
      const isDriven = drivenSignals.has(name);
      const isRead = readSignals.has(name) || clockSignals.has(name);
      const direction: PortDirection = isDriven ? (isRead ? 'buffer' : 'out') : 'in';
      const w = bitWidths.get(name);
      const typeRef: TypeRef =
        w && w > 1
          ? {
              name: 'std_logic_vector',
              range: {
                left: { kind: 'int_lit', val: w - 1, span },
                dir: 'downto',
                right: { kind: 'int_lit', val: 0, span },
              },
              span,
            }
          : { name: 'std_logic', span };
      ports.push({ name, direction, typeRef, span });
    }

    const baseName =
      this.fileName.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_]/g, '_') || 'snippet_top';

    return {
      fileName: this.fileName,
      packages: [],
      entities: [{ kind: 'entity', name: baseName, generics: [], ports, span }],
      architectures: [{ kind: 'architecture', name: 'rtl', entityName: baseName, decls, stmts, span }],
      isSnippet: true,
    };
  }

  private skipLibraryOrUse() {
    this.synchronizeToSemicolon();
  }

  private parsePackage(): PackageDecl | null {
    const start = this.expect('package');
    const span = this.spanOf(start);
    // Skip `package body ...` if encountered
    if (this.match('body')) {
      while (!this.atEof() && !this.check('end')) this.advance();
      this.match('end');
      this.match('package');
      this.match('body');
      if (this.peek().kind === 'ident') this.advance();
      this.match(';');
      return null;
    }
    const nameTok = this.advance();
    this.expect('is');
    const decls: DeclItem[] = [];
    while (!this.atEof() && !this.check('end')) {
      const d = this.parseDeclItem();
      if (d) decls.push(d);
    }
    this.expect('end');
    this.match('package');
    if (this.peek().kind === 'ident') this.advance();
    this.expect(';');
    return { kind: 'package', name: nameTok.text, decls, span };
  }

  private parseEntity(): EntityDecl | null {
    const start = this.expect('entity');
    const span = this.spanOf(start);
    const nameTok = this.advance();
    this.expect('is');

    let generics: GenericDecl[] = [];
    let ports: PortDecl[] = [];

    while (!this.atEof() && !this.check('end')) {
      if (this.match('generic')) {
        generics = this.parseGenericList();
        this.expect(';');
      } else if (this.match('port')) {
        ports = this.parsePortList();
        this.expect(';');
      } else {
        this.advance();
      }
    }

    this.expect('end');
    this.match('entity');
    if (this.peek().kind === 'ident') this.advance();
    this.expect(';');

    return { kind: 'entity', name: nameTok.text, generics, ports, span };
  }

  private parseGenericList(): GenericDecl[] {
    const list: GenericDecl[] = [];
    this.expect('(');
    while (!this.atEof() && !this.check(')')) {
      const names = this.parseIdentList();
      this.expect(':');
      const typeRef = this.parseTypeRef();
      let defaultExpr: Expr | undefined;
      if (this.match(':=')) {
        defaultExpr = this.parseExpr();
      }
      for (const n of names) {
        list.push({ name: n, typeRef, defaultExpr, span: typeRef.span });
      }
      if (!this.match(';')) break;
    }
    this.expect(')');
    return list;
  }

  private parsePortList(): PortDecl[] {
    const list: PortDecl[] = [];
    this.expect('(');
    while (!this.atEof() && !this.check(')')) {
      const firstTok = this.peek();
      const names = this.parseIdentList();
      this.expect(':');
      let direction: PortDirection = 'in';
      if (this.match('in')) direction = 'in';
      else if (this.match('out')) direction = 'out';
      else if (this.match('inout')) direction = 'inout';
      else if (this.match('buffer')) direction = 'buffer';
      else if (this.match('linkage')) direction = 'in';

      const typeRef = this.parseTypeRef();
      let defaultExpr: Expr | undefined;
      if (this.match(':=')) {
        defaultExpr = this.parseExpr();
      }
      for (const n of names) {
        list.push({
          name: n,
          direction,
          typeRef,
          defaultExpr,
          span: this.spanOf(firstTok),
        });
      }
      if (!this.match(';')) break;
    }
    this.expect(')');
    return list;
  }

  private parseIdentList(): string[] {
    const names: string[] = [];
    const first = this.advance();
    if (first.text) names.push(first.text);
    while (this.match(',')) {
      const next = this.advance();
      if (next.text) names.push(next.text);
    }
    return names;
  }

  private parseTypeRef(): TypeRef {
    const span = this.spanOf();
    // Handle `work.pkg.type_name`
    let name = this.advance().text;
    while (this.match('.')) {
      name = this.advance().text;
    }

    let range: TypeRef['range'] | undefined;
    if (this.match('(')) {
      const left = this.parseExpr();
      const dir: RangeDir = this.match('downto') ? 'downto' : (this.expect('to'), 'to');
      const right = this.parseExpr();
      this.expect(')');
      range = { left, dir, right };
    } else if (this.match('range')) {
      const left = this.parseExpr();
      const dir: RangeDir = this.match('downto') ? 'downto' : (this.expect('to'), 'to');
      const right = this.parseExpr();
      range = { left, dir, right };
    }

    return { name, range, span };
  }

  private parseArchitecture(): ArchitectureDecl | null {
    const start = this.expect('architecture');
    const span = this.spanOf(start);
    const archName = this.advance().text;
    this.expect('of');
    const entityName = this.advance().text;
    this.expect('is');

    const decls: DeclItem[] = [];
    while (!this.atEof() && !this.check('begin') && !this.check('end')) {
      const d = this.parseDeclItem();
      if (d) decls.push(d);
    }

    this.expect('begin');
    const stmts: ConcurrentStmt[] = [];
    while (!this.atEof() && !this.check('end')) {
      const s = this.parseConcurrentStmt();
      if (s) stmts.push(s);
    }

    this.expect('end');
    this.match('architecture');
    if (this.peek().kind === 'ident') this.advance();
    this.expect(';');

    return { kind: 'architecture', name: archName, entityName, decls, stmts, span };
  }

  private parseDeclItem(): DeclItem | null {
    const tok = this.peek();
    const span = this.spanOf(tok);

    if (this.match('type')) {
      const name = this.advance().text;
      this.expect('is');
      if (this.match('(')) {
        const literals: string[] = [];
        while (!this.atEof() && !this.check(')')) {
          literals.push(this.advance().text);
          if (!this.match(',')) break;
        }
        this.expect(')');
        this.expect(';');
        return { kind: 'type_enum', name, literals, span };
      }
      if (this.match('array')) {
        this.expect('(');
        const left = this.parseExpr();
        let dir: RangeDir = 'to';
        if (this.match('downto')) dir = 'downto';
        else if (this.match('to')) dir = 'to';
        else if (this.match('range')) {
          this.match('<>');
        }
        const right =
          dir === 'to' || dir === 'downto'
            ? this.parseExpr()
            : { kind: 'int_lit' as const, val: 0, span };
        this.expect(')');
        this.expect('of');
        const elementTypeRef = this.parseTypeRef();
        this.expect(';');
        return { kind: 'type_array', name, left, dir, right, elementTypeRef, span };
      }
      this.synchronizeToSemicolon();
      return null;
    }

    if (this.match('subtype')) {
      const name = this.advance().text;
      this.expect('is');
      const baseTypeRef = this.parseTypeRef();
      this.expect(';');
      return { kind: 'subtype', name, baseTypeRef, span };
    }

    if (this.match('signal')) {
      const names = this.parseIdentList();
      this.expect(':');
      const typeRef = this.parseTypeRef();
      let initExpr: Expr | undefined;
      if (this.match(':=')) {
        initExpr = this.parseExpr();
      }
      this.expect(';');
      return { kind: 'signal', names, typeRef, initExpr, span };
    }

    if (this.match('constant')) {
      const names = this.parseIdentList();
      this.expect(':');
      const typeRef = this.parseTypeRef();
      this.expect(':=');
      const initExpr = this.parseExpr();
      this.expect(';');
      return { kind: 'constant', names, typeRef, initExpr, span };
    }

    if (this.match('variable') || this.match('shared')) {
      this.match('variable');
      const names = this.parseIdentList();
      this.expect(':');
      const typeRef = this.parseTypeRef();
      let initExpr: Expr | undefined;
      if (this.match(':=')) {
        initExpr = this.parseExpr();
      }
      this.expect(';');
      return { kind: 'variable', names, typeRef, initExpr, span };
    }

    if (this.match('component')) {
      const name = this.advance().text;
      this.match('is');
      let generics: GenericDecl[] = [];
      let ports: PortDecl[] = [];
      while (!this.atEof() && !this.check('end')) {
        if (this.match('generic')) {
          generics = this.parseGenericList();
          this.expect(';');
        } else if (this.match('port')) {
          ports = this.parsePortList();
          this.expect(';');
        } else {
          this.advance();
        }
      }
      this.expect('end');
      this.match('component');
      if (this.peek().kind === 'ident') this.advance();
      this.expect(';');
      return { kind: 'component', name, generics, ports, span };
    }

    // Unknown declaration (attribute, function, etc.): skip safely
    this.errorAt(tok, `Unsupported declaration starting with '${tok.text}'`);
    this.synchronizeToSemicolon();
    return null;
  }

  private parseConcurrentStmt(): ConcurrentStmt | null {
    const startTok = this.peek();
    const span = this.spanOf(startTok);

    // Optional label: `lbl : ...`
    let label: string | undefined;
    if (
      (startTok.kind === 'ident' || startTok.kind === 'keyword') &&
      this.peek(1).text === ':' &&
      !this.check('process') &&
      !this.check('with')
    ) {
      label = this.advance().text;
      this.advance(); // consume :
    }

    // `with <sel> select <target> <= ...`
    if (this.match('with')) {
      const selector = this.parseExpr();
      this.expect('select');
      const target = this.parseAssignTarget();
      this.expect('<=');
      const branches: { value: Expr; choices: (Expr | 'others')[] }[] = [];
      while (!this.atEof()) {
        const value = this.parseExpr();
        this.expect('when');
        const choices: (Expr | 'others')[] = [];
        do {
          if (this.match('others')) choices.push('others');
          else choices.push(this.parseExpr());
        } while (this.match('|'));
        branches.push({ value, choices });
        if (!this.match(',')) break;
      }
      this.expect(';');
      return { kind: 'select_assign', label, selector, target, branches, span };
    }

    // `process ...`
    if (this.match('process')) {
      return this.parseProcess(label, span);
    }

    // `for <param> in <range> generate ...`
    if (this.match('for')) {
      const param = this.advance().text;
      this.expect('in');
      const left = this.parseExpr();
      const dir: RangeDir = this.match('downto') ? 'downto' : (this.expect('to'), 'to');
      const right = this.parseExpr();
      this.expect('generate');
      const decls: DeclItem[] = [];
      if (!this.check('begin')) {
        // Optional declarations before begin in VHDL generate
        while (
          !this.atEof() &&
          !this.check('begin') &&
          (this.check('signal') || this.check('constant') || this.check('type'))
        ) {
          const d = this.parseDeclItem();
          if (d) decls.push(d);
        }
      }
      this.match('begin');
      const stmts: ConcurrentStmt[] = [];
      while (!this.atEof() && !this.check('end')) {
        const s = this.parseConcurrentStmt();
        if (s) stmts.push(s);
      }
      this.expect('end');
      this.expect('generate');
      if (this.peek().kind === 'ident') this.advance();
      this.expect(';');
      return {
        kind: 'for_generate',
        label: label ?? 'gen_for',
        param,
        left,
        dir,
        right,
        decls,
        stmts,
        span,
      };
    }

    // `if <cond> generate ...`
    if (this.match('if')) {
      const cond = this.parseExpr();
      this.expect('generate');
      this.match('begin');
      const stmts: ConcurrentStmt[] = [];
      while (!this.atEof() && !this.check('end')) {
        const s = this.parseConcurrentStmt();
        if (s) stmts.push(s);
      }
      this.expect('end');
      this.expect('generate');
      if (this.peek().kind === 'ident') this.advance();
      this.expect(';');
      return {
        kind: 'if_generate',
        label: label ?? 'gen_if',
        cond,
        decls: [],
        stmts,
        span,
      };
    }

    // Instantiation (only when labeled):
    // `u1: entity work.my_ent(rtl) generic map (...) port map (...);`
    // or `u1: my_comp generic map (...) port map (...);`
    if (label && (this.check('entity') || this.isInstantiationStart())) {
      return this.parseInstantiation(label, span);
    }

    // Otherwise, concurrent signal assignment (unconditional or conditional `when ... else ...`)
    const target = this.parseAssignTarget();
    if (!this.match('<=')) {
      this.errorAt(this.peek(), `Expected '<=' in signal assignment`);
      this.synchronizeToSemicolon();
      return null;
    }

    const firstVal = this.parseExpr();
    this.skipAfterDelay();
    if (this.match('when')) {
      const branches: { value: Expr; cond?: Expr }[] = [];
      const firstCond = this.parseExpr();
      branches.push({ value: firstVal, cond: firstCond });
      while (this.match('else')) {
        const val = this.parseExpr();
        this.skipAfterDelay();
        if (this.match('when')) {
          const cond = this.parseExpr();
          branches.push({ value: val, cond });
        } else {
          branches.push({ value: val });
          break;
        }
      }
      this.expect(';');
      return { kind: 'cond_assign', label, target, branches, span };
    }

    this.expect(';');
    return { kind: 'signal_assign', label, target, value: firstVal, span };
  }

  private isInstantiationStart(): boolean {
    if (this.peek().kind !== 'ident') return false;
    // Look ahead past optional `.` and `(...)` for `generic` or `port`
    let idx = 1;
    if (this.peek(idx).text === '(') {
      let depth = 1;
      idx++;
      while (depth > 0 && this.peek(idx).kind !== 'eof') {
        if (this.peek(idx).text === '(') depth++;
        else if (this.peek(idx).text === ')') depth--;
        idx++;
      }
    }
    const next = this.peek(idx).lower;
    return next === 'generic' || next === 'port';
  }

  private parseInstantiation(label: string, span: SourceSpan): ConcurrentStmt {
    let targetKind: 'component' | 'entity' = 'component';
    let targetName = '';
    let archName: string | undefined;

    if (this.match('entity')) {
      targetKind = 'entity';
      // work.entity_name or just entity_name
      targetName = this.advance().text;
      while (this.match('.')) {
        targetName = this.advance().text;
      }
      if (this.match('(')) {
        archName = this.advance().text;
        this.expect(')');
      }
    } else {
      targetName = this.advance().text;
    }

    let genericMap: AssocItem[] = [];
    let portMap: AssocItem[] = [];

    if (this.match('generic')) {
      this.expect('map');
      genericMap = this.parseAssocList();
    }
    if (this.match('port')) {
      this.expect('map');
      portMap = this.parseAssocList();
    }
    this.expect(';');

    return {
      kind: 'instantiation',
      label,
      targetKind,
      targetName,
      archName,
      genericMap,
      portMap,
      span,
    };
  }

  private parseAssocList(): AssocItem[] {
    const items: AssocItem[] = [];
    this.expect('(');
    while (!this.atEof() && !this.check(')')) {
      const span = this.spanOf();
      // Detect `formal => actual` (where formal can be `id` or `id(0)` or `id(3 downto 0)`)
      let hasArrow = false;
      let depth = 0;
      let look = 0;
      while (this.peek(look).kind !== 'eof') {
        const t = this.peek(look);
        if (t.text === '(') depth++;
        else if (t.text === ')') {
          if (depth === 0) break;
          depth--;
        } else if (depth === 0 && t.text === ',') {
          break;
        } else if (depth === 0 && t.text === '=>') {
          hasArrow = true;
          break;
        }
        look++;
      }

      if (hasArrow) {
        const formal = this.advance().text;
        // Skip optional slice/index on formal if any before =>
        while (!this.atEof() && !this.check('=>')) {
          this.advance();
        }
        this.expect('=>');
        const actual = this.match('open') ? ('open' as const) : this.parseExpr();
        items.push({ formal, actual, span });
      } else {
        const actual = this.match('open') ? ('open' as const) : this.parseExpr();
        items.push({ actual, span });
      }

      if (!this.match(',')) break;
    }
    this.expect(')');
    return items;
  }

  private parseProcess(label: string | undefined, span: SourceSpan): ConcurrentStmt {
    let sensitivity: string[] | 'all' = [];
    if (this.match('(')) {
      if (this.match('all')) {
        sensitivity = 'all';
      } else {
        while (!this.atEof() && !this.check(')')) {
          sensitivity.push(this.advance().text);
          if (!this.match(',')) break;
        }
      }
      this.expect(')');
    }

    this.match('is');
    const vars: { names: string[]; typeRef: TypeRef; initExpr?: Expr; span: SourceSpan }[] = [];
    while (!this.atEof() && !this.check('begin')) {
      if (this.match('variable')) {
        const vSpan = this.spanOf();
        const names = this.parseIdentList();
        this.expect(':');
        const typeRef = this.parseTypeRef();
        let initExpr: Expr | undefined;
        if (this.match(':=')) initExpr = this.parseExpr();
        this.expect(';');
        vars.push({ names, typeRef, initExpr, span: vSpan });
      } else if (this.check('constant') || this.check('type')) {
        this.parseDeclItem();
      } else {
        this.advance();
      }
    }

    this.expect('begin');
    const stmts = this.parseSeqBlock(() => this.check('end'));
    this.expect('end');
    this.match('process');
    if (this.peek().kind === 'ident') this.advance();
    this.expect(';');

    return { kind: 'process', label, sensitivity, vars, stmts, span };
  }

  private parseSeqBlock(stopCond: () => boolean): SequentialStmt[] {
    const stmts: SequentialStmt[] = [];
    while (!this.atEof() && !stopCond()) {
      const s = this.parseSeqStmt();
      if (s) stmts.push(s);
    }
    return stmts;
  }

  private parseSeqStmt(): SequentialStmt | null {
    const tok = this.peek();
    const span = this.spanOf(tok);

    if (this.match('null')) {
      this.expect(';');
      return { kind: 'null', span };
    }

    if (this.match('if')) {
      const branches: IfBranch[] = [];
      const cond = this.parseExpr();
      this.expect('then');
      const body = this.parseSeqBlock(() => this.check('elsif') || this.check('else') || this.check('end'));
      branches.push({ cond, stmts: body });

      while (this.match('elsif')) {
        const c = this.parseExpr();
        this.expect('then');
        const b = this.parseSeqBlock(() => this.check('elsif') || this.check('else') || this.check('end'));
        branches.push({ cond: c, stmts: b });
      }

      let elseStmts: SequentialStmt[] = [];
      if (this.match('else')) {
        elseStmts = this.parseSeqBlock(() => this.check('end'));
      }

      this.expect('end');
      this.expect('if');
      this.expect(';');
      return { kind: 'if', branches, elseStmts, span };
    }

    if (this.match('case')) {
      const expr = this.parseExpr();
      this.expect('is');
      const alternatives: CaseAlternative[] = [];
      while (this.match('when')) {
        const choices: (Expr | 'others')[] = [];
        do {
          if (this.match('others')) choices.push('others');
          else choices.push(this.parseExpr());
        } while (this.match('|'));
        this.expect('=>');
        const body = this.parseSeqBlock(() => this.check('when') || this.check('end'));
        alternatives.push({ choices, stmts: body });
      }
      this.expect('end');
      this.expect('case');
      this.expect(';');
      return { kind: 'case', expr, alternatives, span };
    }

    if (this.match('for')) {
      const param = this.advance().text;
      this.expect('in');
      const left = this.parseExpr();
      const dir: RangeDir = this.match('downto') ? 'downto' : (this.expect('to'), 'to');
      const right = this.parseExpr();
      this.expect('loop');
      const stmts = this.parseSeqBlock(() => this.check('end'));
      this.expect('end');
      this.expect('loop');
      this.expect(';');
      return { kind: 'for_loop', param, left, dir, right, stmts, span };
    }

    if (this.match('while')) {
      const cond = this.parseExpr();
      this.expect('loop');
      const stmts = this.parseSeqBlock(() => this.check('end'));
      this.expect('end');
      this.expect('loop');
      this.expect(';');
      return { kind: 'while_loop', cond, stmts, span };
    }

    if (this.match('report')) {
      const message = this.parseExpr();
      let severity: string | undefined;
      if (this.match('severity')) severity = this.advance().lower;
      this.expect(';');
      return { kind: 'report', message, severity, span };
    }

    if (this.match('assert')) {
      const cond = this.parseExpr();
      let message: Expr | undefined;
      let severity: string | undefined;
      if (this.match('report')) message = this.parseExpr();
      if (this.match('severity')) severity = this.advance().lower;
      this.expect(';');
      return { kind: 'assert', cond, message, severity, span };
    }

    if (this.match('wait')) {
      const parseTimeNs = (): number | undefined => {
        const valTok = this.peek();
        if (valTok.kind !== 'int') return undefined;
        this.advance();
        const unitTok = this.peek();
        let mult = 1;
        if (unitTok.kind === 'ident') {
          const u = unitTok.lower;
          if (u === 'ps') mult = 0.001;
          else if (u === 'ns') mult = 1;
          else if (u === 'us') mult = 1000;
          else if (u === 'ms') mult = 1000000;
          this.advance();
        }
        return (valTok.intVal ?? 10) * mult;
      };

      let waitForNs: number | undefined;
      if (this.match('for')) {
        waitForNs = parseTimeNs();
        if (waitForNs === undefined) {
          this.errorAt(this.peek(), "Zeitangabe nach 'wait for' erwartet (z.B. 'wait for 10 ns;')");
        }
      } else if (this.peek().kind === 'int') {
        const numTok = this.peek();
        waitForNs = parseTimeNs();
        this.warningAt(
          numTok,
          `Fehlendes 'for' nach 'wait' (korrektes VHDL: 'wait for ${numTok.text} ns;')`
        );
      } else if (!this.check(';') && !this.check('on') && !this.check('until')) {
        this.warningAt(this.peek(), `Unerwartetes Token '${this.peek().text}' nach 'wait'`);
      }

      this.synchronizeToSemicolon();
      return { kind: 'wait', waitForNs, span };
    }

    // Signal or variable assignment
    const target = this.parseAssignTarget();
    if (this.match('<=')) {
      const value = this.parseExpr();
      this.skipAfterDelay();
      this.expect(';');
      return { kind: 'seq_signal_assign', target, value, span };
    }
    if (this.match(':=')) {
      const value = this.parseExpr();
      this.expect(';');
      return { kind: 'seq_var_assign', target, value, span };
    }

    this.errorAt(this.peek(), `Unexpected sequential statement near '${tok.text}'`);
    this.synchronizeToSemicolon();
    return null;
  }

  private skipAfterDelay() {
    if (this.match('after')) {
      // Skip `<num> <unit>`
      while (!this.atEof() && !this.check(';') && !this.check('when') && !this.check('else')) {
        this.advance();
      }
    }
  }

  private parseAssignTarget(): AssignTarget {
    const tok = this.advance();
    const span = this.spanOf(tok);
    let target: AssignTarget = { kind: 'id', name: tok.text, span };
    while (this.match('(')) {
      const left = this.parseExpr();
      if (this.match('downto')) {
        const right = this.parseExpr();
        this.expect(')');
        target = { kind: 'slice', target, left, dir: 'downto', right, span };
      } else if (this.match('to')) {
        const right = this.parseExpr();
        this.expect(')');
        target = { kind: 'slice', target, left, dir: 'to', right, span };
      } else {
        this.expect(')');
        target = { kind: 'index', target, index: left, span };
      }
    }
    return target;
  }

  // ---------- Expression Parsing (Precedence Climbing) ----------

  private parseExpr(): Expr {
    return this.parseLogical();
  }

  private parseLogical(): Expr {
    let left = this.parseRelation();
    while (
      this.check('and') ||
      this.check('or') ||
      this.check('xor') ||
      this.check('nand') ||
      this.check('nor') ||
      this.check('xnor')
    ) {
      const op = this.advance().lower as 'and' | 'or' | 'xor' | 'nand' | 'nor' | 'xnor';
      const right = this.parseRelation();
      left = { kind: 'binary', op, left, right, span: left.span };
    }
    return left;
  }

  private parseRelation(): Expr {
    let left = this.parseAdd();
    while (
      this.check('=') ||
      this.check('/=') ||
      this.check('<') ||
      this.check('<=') ||
      this.check('>') ||
      this.check('>=')
    ) {
      const op = this.advance().text as '=' | '/=' | '<' | '<=' | '>' | '>=';
      const right = this.parseAdd();
      left = { kind: 'binary', op, left, right, span: left.span };
    }
    return left;
  }

  private parseAdd(): Expr {
    let left = this.parseMul();
    while (this.check('+') || this.check('-') || this.check('&')) {
      const op = this.advance().text as '+' | '-' | '&';
      const right = this.parseMul();
      left = { kind: 'binary', op, left, right, span: left.span };
    }
    return left;
  }

  private parseMul(): Expr {
    let left = this.parsePower();
    while (this.check('*') || this.check('/') || this.check('mod') || this.check('rem')) {
      const op = this.advance().lower as '*' | '/' | 'mod' | 'rem';
      const right = this.parsePower();
      left = { kind: 'binary', op, left, right, span: left.span };
    }
    return left;
  }

  private parsePower(): Expr {
    let left = this.parseUnary();
    while (this.match('**')) {
      const right = this.parseUnary();
      left = { kind: 'binary', op: '**', left, right, span: left.span };
    }
    return left;
  }

  private parseUnary(): Expr {
    const tok = this.peek();
    if (this.match('not')) {
      return { kind: 'unary', op: 'not', expr: this.parseUnary(), span: this.spanOf(tok) };
    }
    if (this.match('-')) {
      return { kind: 'unary', op: '-', expr: this.parseUnary(), span: this.spanOf(tok) };
    }
    if (this.match('+')) {
      return { kind: 'unary', op: '+', expr: this.parseUnary(), span: this.spanOf(tok) };
    }
    return this.parsePostfix();
  }

  private parsePostfix(): Expr {
    let expr = this.parsePrimary();
    while (true) {
      if (this.match('(')) {
        // Call, index, or slice
        if (expr.kind === 'id') {
          // Could be function call `foo(a, b)` OR array/vector index/slice `vec(7 downto 4)`
          const first = this.parseExpr();
          if (this.match('downto')) {
            const right = this.parseExpr();
            this.expect(')');
            expr = { kind: 'slice', target: expr, left: first, dir: 'downto', right, span: expr.span };
          } else if (this.match('to')) {
            const right = this.parseExpr();
            this.expect(')');
            expr = { kind: 'slice', target: expr, left: first, dir: 'to', right, span: expr.span };
          } else if (this.match(',')) {
            const args = [first];
            do {
              args.push(this.parseExpr());
            } while (this.match(','));
            this.expect(')');
            expr = { kind: 'call', name: expr.name, args, span: expr.span };
          } else {
            this.expect(')');
            // Keep as `call` if known built-in/conversion function, or `index` if array/vector;
            // the evaluator handles single-arg `index` vs `call` seamlessly by checking scope!
            expr = { kind: 'index', target: expr, index: first, span: expr.span };
          }
        } else {
          const first = this.parseExpr();
          if (this.match('downto')) {
            const right = this.parseExpr();
            this.expect(')');
            expr = { kind: 'slice', target: expr, left: first, dir: 'downto', right, span: expr.span };
          } else if (this.match('to')) {
            const right = this.parseExpr();
            this.expect(')');
            expr = { kind: 'slice', target: expr, left: first, dir: 'to', right, span: expr.span };
          } else {
            this.expect(')');
            expr = { kind: 'index', target: expr, index: first, span: expr.span };
          }
        }
        continue;
      }

      if (this.match("'")) {
        const attrTok = this.advance();
        let arg: Expr | undefined;
        if (this.match('(')) {
          arg = this.parseExpr();
          this.expect(')');
        }
        expr = { kind: 'attr', target: expr, attr: attrTok.lower, arg, span: expr.span };
        continue;
      }

      break;
    }
    return expr;
  }

  private parsePrimary(): Expr {
    const tok = this.peek();
    const span = this.spanOf(tok);

    if (tok.kind === 'int') {
      this.advance();
      return { kind: 'int_lit', val: tok.intVal ?? 0, span };
    }

    if (tok.kind === 'char') {
      this.advance();
      return { kind: 'bit_lit', val: tok.bits?.[0] ?? '0', span };
    }

    if (tok.kind === 'bit_string') {
      this.advance();
      return { kind: 'string_lit', bits: tok.bits ?? [], raw: tok.text, span };
    }

    if (tok.kind === 'string') {
      this.advance();
      return { kind: 'string_lit', bits: [], raw: tok.text, span };
    }

    if (tok.kind === 'ident') {
      this.advance();
      if (tok.lower === 'true') return { kind: 'bool_lit', val: true, span };
      if (tok.lower === 'false') return { kind: 'bool_lit', val: false, span };
      return { kind: 'id', name: tok.text, span };
    }

    if (this.match('(')) {
      // Either parenthesized expression or aggregate `(others => '0')` / `(7 downto 4 => '1', others => '0')`
      if (this.isAggregateAhead()) {
        const assocs: AggregateAssoc[] = [];
        while (!this.atEof() && !this.check(')')) {
          const choices: AggregateAssoc['choices'] = [];
          let hasArrow = false;
          // Check if this element has `=>` at paren depth 0
          let depth = 0;
          let look = 0;
          while (this.peek(look).kind !== 'eof') {
            const t = this.peek(look);
            if (t.text === '(') depth++;
            else if (t.text === ')') {
              if (depth === 0) break;
              depth--;
            } else if (depth === 0 && t.text === ',') break;
            else if (depth === 0 && t.text === '=>') {
              hasArrow = true;
              break;
            }
            look++;
          }

          if (hasArrow) {
            do {
              if (this.match('others')) {
                choices.push('others');
              } else {
                const e = this.parseExpr();
                if (this.match('downto')) {
                  const r = this.parseExpr();
                  choices.push({ kind: 'range', left: e, dir: 'downto', right: r });
                } else if (this.match('to')) {
                  const r = this.parseExpr();
                  choices.push({ kind: 'range', left: e, dir: 'to', right: r });
                } else {
                  choices.push(e);
                }
              }
            } while (this.match('|'));
            this.expect('=>');
          }
          const value = this.parseExpr();
          assocs.push({ choices, value });
          if (!this.match(',')) break;
        }
        this.expect(')');
        return { kind: 'aggregate', assocs, span };
      }

      const inner = this.parseExpr();
      this.expect(')');
      return inner;
    }

    this.errorAt(tok, `Expected expression, found '${tok.text || 'EOF'}'`);
    this.advance();
    return { kind: 'int_lit', val: 0, span };
  }

  private isAggregateAhead(): boolean {
    let depth = 0;
    let look = 0;
    while (this.peek(look).kind !== 'eof') {
      const t = this.peek(look);
      if (t.text === '(') depth++;
      else if (t.text === ')') {
        if (depth === 0) return false;
        depth--;
      } else if (depth === 0 && (t.text === '=>' || t.text === ',')) {
        return true;
      }
      look++;
    }
    return false;
  }
}

export function parseVhdlFile(content: string, fileName: string): ParseResult {
  const { tokens, diagnostics } = tokenizeVhdl(content, fileName);
  const parser = new Parser(tokens, fileName, diagnostics);
  const ast = parser.parseDesignFile();
  return { ast, diagnostics: parser.diagnostics };
}
