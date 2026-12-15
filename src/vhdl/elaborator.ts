import { evalExpr, evalIntConst, EvalScope } from './eval';
import { parseVhdlFile } from './parser';
import {
  ArchitectureDecl,
  AssignTarget,
  ConcurrentStmt,
  DeclItem,
  DesignFile,
  Diagnostic,
  ElaboratedInstance,
  ElaboratedProject,
  EntityDecl,
  Expr,
  PackageDecl,
  PortBinding,
  ResolvedSignalInfo,
  SequentialStmt,
  TypeRef,
  VhdlFile,
  VhdlType,
  VhdlValue,
} from './types';
import { coerceValueToType } from './values';

function resolveTypeRef(
  typeRef: TypeRef,
  scope: EvalScope,
  typesMap: Map<string, VhdlType>
): VhdlType {
  const lower = typeRef.name.toLowerCase();
  if (lower === 'std_logic' || lower === 'std_ulogic' || lower === 'bit') {
    return { kind: 'std_logic' };
  }
  if (lower === 'boolean') {
    return { kind: 'boolean' };
  }
  if (lower === 'integer' || lower === 'natural' || lower === 'positive') {
    if (typeRef.range) {
      const l = evalIntConst(typeRef.range.left, scope);
      const r = evalIntConst(typeRef.range.right, scope);
      return { kind: 'integer', low: Math.min(l, r), high: Math.max(l, r) };
    }
    return { kind: 'integer', low: lower === 'natural' ? 0 : lower === 'positive' ? 1 : -2147483648, high: 2147483647 };
  }
  if (
    lower === 'std_logic_vector' ||
    lower === 'std_ulogic_vector' ||
    lower === 'bit_vector' ||
    lower === 'unsigned' ||
    lower === 'signed'
  ) {
    const signed = lower === 'signed';
    if (typeRef.range) {
      const l = evalIntConst(typeRef.range.left, scope);
      const r = evalIntConst(typeRef.range.right, scope);
      return {
        kind: 'vector',
        high: Math.max(l, r),
        low: Math.min(l, r),
        dir: typeRef.range.dir,
        signed,
      };
    }
    return { kind: 'vector', high: 7, low: 0, dir: 'downto', signed };
  }
  const custom = typesMap.get(lower);
  if (custom) return custom;
  return { kind: 'std_logic' };
}

function substituteParamInExpr(expr: Expr, paramLower: string, val: number): Expr {
  switch (expr.kind) {
    case 'id':
      return expr.name.toLowerCase() === paramLower
        ? { kind: 'int_lit', val, span: expr.span }
        : expr;
    case 'index':
      return {
        ...expr,
        target: substituteParamInExpr(expr.target, paramLower, val),
        index: substituteParamInExpr(expr.index, paramLower, val),
      };
    case 'slice':
      return {
        ...expr,
        target: substituteParamInExpr(expr.target, paramLower, val),
        left: substituteParamInExpr(expr.left, paramLower, val),
        right: substituteParamInExpr(expr.right, paramLower, val),
      };
    case 'attr':
      return {
        ...expr,
        target: substituteParamInExpr(expr.target, paramLower, val),
        arg: expr.arg ? substituteParamInExpr(expr.arg, paramLower, val) : undefined,
      };
    case 'unary':
      return { ...expr, expr: substituteParamInExpr(expr.expr, paramLower, val) };
    case 'binary':
      return {
        ...expr,
        left: substituteParamInExpr(expr.left, paramLower, val),
        right: substituteParamInExpr(expr.right, paramLower, val),
      };
    case 'call':
      return {
        ...expr,
        args: expr.args.map((a) => substituteParamInExpr(a, paramLower, val)),
      };
    case 'aggregate':
      return {
        ...expr,
        assocs: expr.assocs.map((assoc) => ({
          choices: assoc.choices.map((ch) => {
            if (ch === 'others') return ch;
            if (typeof ch === 'object' && ch.kind === 'range') {
              return {
                ...ch,
                left: substituteParamInExpr(ch.left, paramLower, val),
                right: substituteParamInExpr(ch.right, paramLower, val),
              };
            }
            return substituteParamInExpr(ch, paramLower, val);
          }),
          value: substituteParamInExpr(assoc.value, paramLower, val),
        })),
      };
    default:
      return expr;
  }
}

function substituteParamInTarget(target: AssignTarget, paramLower: string, val: number): AssignTarget {
  switch (target.kind) {
    case 'id':
      return target;
    case 'index':
      return {
        ...target,
        target: substituteParamInTarget(target.target, paramLower, val),
        index: substituteParamInExpr(target.index, paramLower, val),
      };
    case 'slice':
      return {
        ...target,
        target: substituteParamInTarget(target.target, paramLower, val),
        left: substituteParamInExpr(target.left, paramLower, val),
        right: substituteParamInExpr(target.right, paramLower, val),
      };
  }
}

function substituteParamInSeqStmt(
  stmt: SequentialStmt,
  paramLower: string,
  val: number
): SequentialStmt {
  switch (stmt.kind) {
    case 'seq_signal_assign':
      return {
        ...stmt,
        target: substituteParamInTarget(stmt.target, paramLower, val),
        value: substituteParamInExpr(stmt.value, paramLower, val),
      };
    case 'seq_var_assign':
      return {
        ...stmt,
        target: substituteParamInTarget(stmt.target, paramLower, val),
        value: substituteParamInExpr(stmt.value, paramLower, val),
      };
    case 'if':
      return {
        ...stmt,
        branches: stmt.branches.map((b) => ({
          cond: substituteParamInExpr(b.cond, paramLower, val),
          stmts: b.stmts.map((s) => substituteParamInSeqStmt(s, paramLower, val)),
        })),
        elseStmts: stmt.elseStmts.map((s) => substituteParamInSeqStmt(s, paramLower, val)),
      };
    case 'case':
      return {
        ...stmt,
        expr: substituteParamInExpr(stmt.expr, paramLower, val),
        alternatives: stmt.alternatives.map((alt) => ({
          choices: alt.choices.map((ch) =>
            ch === 'others' ? ch : substituteParamInExpr(ch, paramLower, val)
          ),
          stmts: alt.stmts.map((s) => substituteParamInSeqStmt(s, paramLower, val)),
        })),
      };
    case 'for_loop':
      if (stmt.param.toLowerCase() === paramLower) return stmt;
      return {
        ...stmt,
        left: substituteParamInExpr(stmt.left, paramLower, val),
        right: substituteParamInExpr(stmt.right, paramLower, val),
        stmts: stmt.stmts.map((s) => substituteParamInSeqStmt(s, paramLower, val)),
      };
    case 'while_loop':
      return {
        ...stmt,
        cond: substituteParamInExpr(stmt.cond, paramLower, val),
        stmts: stmt.stmts.map((s) => substituteParamInSeqStmt(s, paramLower, val)),
      };
    case 'report':
      return {
        ...stmt,
        message: substituteParamInExpr(stmt.message, paramLower, val),
      };
    case 'assert':
      return {
        ...stmt,
        cond: substituteParamInExpr(stmt.cond, paramLower, val),
        message: stmt.message ? substituteParamInExpr(stmt.message, paramLower, val) : undefined,
      };
    default:
      return stmt;
  }
}

function substituteParamInStmt(
  stmt: ConcurrentStmt,
  paramLower: string,
  val: number
): ConcurrentStmt {
  switch (stmt.kind) {
    case 'signal_assign':
      return {
        ...stmt,
        target: substituteParamInTarget(stmt.target, paramLower, val),
        value: substituteParamInExpr(stmt.value, paramLower, val),
      };
    case 'cond_assign':
      return {
        ...stmt,
        target: substituteParamInTarget(stmt.target, paramLower, val),
        branches: stmt.branches.map((b) => ({
          value: substituteParamInExpr(b.value, paramLower, val),
          cond: b.cond ? substituteParamInExpr(b.cond, paramLower, val) : undefined,
        })),
      };
    case 'select_assign':
      return {
        ...stmt,
        selector: substituteParamInExpr(stmt.selector, paramLower, val),
        target: substituteParamInTarget(stmt.target, paramLower, val),
        branches: stmt.branches.map((b) => ({
          value: substituteParamInExpr(b.value, paramLower, val),
          choices: b.choices.map((ch) =>
            ch === 'others' ? ch : substituteParamInExpr(ch, paramLower, val)
          ),
        })),
      };
    case 'process':
      return {
        ...stmt,
        stmts: stmt.stmts.map((s) => substituteParamInSeqStmt(s, paramLower, val)),
      };
    case 'instantiation':
      return {
        ...stmt,
        genericMap: stmt.genericMap.map((g) => ({
          ...g,
          actual: g.actual === 'open' ? 'open' : substituteParamInExpr(g.actual, paramLower, val),
        })),
        portMap: stmt.portMap.map((p) => ({
          ...p,
          actual: p.actual === 'open' ? 'open' : substituteParamInExpr(p.actual, paramLower, val),
        })),
      };
    case 'for_generate':
      if (stmt.param.toLowerCase() === paramLower) return stmt;
      return {
        ...stmt,
        left: substituteParamInExpr(stmt.left, paramLower, val),
        right: substituteParamInExpr(stmt.right, paramLower, val),
        stmts: stmt.stmts.map((s) => substituteParamInStmt(s, paramLower, val)),
      };
    case 'if_generate':
      return {
        ...stmt,
        cond: substituteParamInExpr(stmt.cond, paramLower, val),
        stmts: stmt.stmts.map((s) => substituteParamInStmt(s, paramLower, val)),
      };
  }
}

function targetToExpr(t: AssignTarget): Expr {
  switch (t.kind) {
    case 'id':
      return { kind: 'id', name: t.name, span: t.span };
    case 'index':
      return { kind: 'index', target: targetToExpr(t.target), index: t.index, span: t.span };
    case 'slice':
      return { kind: 'slice', target: targetToExpr(t.target), left: t.left, dir: t.dir, right: t.right, span: t.span };
  }
}

function exprToAssignTarget(e: Expr): AssignTarget | undefined {
  switch (e.kind) {
    case 'id':
      return { kind: 'id', name: e.name, span: e.span };
    case 'index': {
      const inner = exprToAssignTarget(e.target);
      return inner ? { kind: 'index', target: inner, index: e.index, span: e.span } : undefined;
    }
    case 'slice': {
      const inner = exprToAssignTarget(e.target);
      return inner
        ? { kind: 'slice', target: inner, left: e.left, dir: e.dir, right: e.right, span: e.span }
        : undefined;
    }
    default:
      return undefined;
  }
}

function findClocksAndResetsInStmts(
  stmts: ConcurrentStmt[],
  clocks: Set<string>,
  resets: Set<string>
) {
  const scanExpr = (e: Expr) => {
    if (e.kind === 'call') {
      const fn = e.name.toLowerCase();
      if ((fn === 'rising_edge' || fn === 'falling_edge') && e.args[0]?.kind === 'id') {
        clocks.add(e.args[0].name.toLowerCase());
      }
      e.args.forEach(scanExpr);
    } else if (e.kind === 'attr') {
      if (e.attr === 'event' && e.target.kind === 'id') {
        clocks.add(e.target.name.toLowerCase());
      }
      scanExpr(e.target);
    } else if (e.kind === 'unary') {
      scanExpr(e.expr);
    } else if (e.kind === 'binary') {
      scanExpr(e.left);
      scanExpr(e.right);
    } else if (e.kind === 'index') {
      scanExpr(e.target);
      scanExpr(e.index);
    } else if (e.kind === 'slice') {
      scanExpr(e.target);
    }
  };

  const isClockExpr = (e: Expr): boolean => {
    if (e.kind === 'call' && (e.name.toLowerCase() === 'rising_edge' || e.name.toLowerCase() === 'falling_edge')) {
      return true;
    }
    if (e.kind === 'attr' && e.attr === 'event') return true;
    if (e.kind === 'binary') return isClockExpr(e.left) || isClockExpr(e.right);
    return false;
  };

  const scanSeq = (s: SequentialStmt) => {
    if (s.kind === 'if') {
      const hasClockBranch = s.branches.some((b) => isClockExpr(b.cond));
      s.branches.forEach((b, idx) => {
        scanExpr(b.cond);
        // Heuristic: first branch before rising_edge in a clocked process is async reset
        if (hasClockBranch && idx === 0 && !isClockExpr(b.cond)) {
          if (b.cond.kind === 'binary' && b.cond.left.kind === 'id') {
            resets.add(b.cond.left.name.toLowerCase());
          } else if (b.cond.kind === 'id') {
            resets.add(b.cond.name.toLowerCase());
          }
        }
        b.stmts.forEach(scanSeq);
      });
      s.elseStmts.forEach(scanSeq);
    } else if (s.kind === 'case') {
      scanExpr(s.expr);
      s.alternatives.forEach((a) => a.stmts.forEach(scanSeq));
    } else if (s.kind === 'for_loop' || s.kind === 'while_loop') {
      s.stmts.forEach(scanSeq);
    }
  };

  for (const st of stmts) {
    if (st.kind === 'process') {
      st.stmts.forEach(scanSeq);
    }
  }
}

export function elaborateProject(
  files: VhdlFile[],
  preferredTopEntity?: string,
  includeSimulation = false
): ElaboratedProject {
  const diagnostics: Diagnostic[] = [];
  const parsedFiles = new Map<string, DesignFile>();

  const packages = new Map<string, PackageDecl>();
  const entities = new Map<string, EntityDecl & { fileName: string }>();
  const architecturesByEntity = new Map<string, (ArchitectureDecl & { fileName: string })[]>();

  // Pass 1: parse all eligible VHDL design files (skip .xdc constraints and optionally simulation testbenches)
  for (const f of files) {
    const isXdc = f.category === 'constraint' || f.name.toLowerCase().endsWith('.xdc');
    if (isXdc) continue;
    const isSim = f.category === 'simulation';
    if (isSim && !includeSimulation) continue;

    const { ast, diagnostics: fileDiags } = parseVhdlFile(f.content, f.name);
    parsedFiles.set(f.name, ast);
    diagnostics.push(...fileDiags);

    for (const pkg of ast.packages) {
      packages.set(pkg.name.toLowerCase(), pkg);
    }
    for (const ent of ast.entities) {
      entities.set(ent.name.toLowerCase(), { ...ent, fileName: f.name });
    }
    for (const arch of ast.architectures) {
      const key = arch.entityName.toLowerCase();
      const arr = architecturesByEntity.get(key) ?? [];
      arr.push({ ...arch, fileName: f.name });
      architecturesByEntity.set(key, arr);
    }
  }

  // Collect package-level types & constants globally (accessible via `use work.<pkg>.all`)
  const globalTypes = new Map<string, VhdlType>();
  const globalConstants = new Map<string, VhdlValue>();
  const globalEnumLits = new Map<string, { typeName: string; index: number }>();

  const pkgScope: EvalScope = {
    getIdentifier: (name) => globalConstants.get(name.toLowerCase()),
    getType: (name) => globalTypes.get(name.toLowerCase()),
    getEnumLiteral: (name) => globalEnumLits.get(name.toLowerCase()),
  };

  const registerDecl = (
    decl: DeclItem,
    scope: EvalScope,
    typesMap: Map<string, VhdlType>,
    constantsMap: Map<string, VhdlValue>,
    enumMap: Map<string, { typeName: string; index: number }>
  ) => {
    if (decl.kind === 'type_enum') {
      const t: VhdlType = { kind: 'enum', name: decl.name, literals: decl.literals };
      typesMap.set(decl.name.toLowerCase(), t);
      decl.literals.forEach((lit, idx) => {
        enumMap.set(lit.toLowerCase(), { typeName: decl.name, index: idx });
      });
    } else if (decl.kind === 'type_array') {
      const l = evalIntConst(decl.left, scope);
      const r = evalIntConst(decl.right, scope);
      const elemType = resolveTypeRef(decl.elementTypeRef, scope, typesMap);
      typesMap.set(decl.name.toLowerCase(), {
        kind: 'array',
        low: Math.min(l, r),
        high: Math.max(l, r),
        dir: decl.dir,
        elementType: elemType,
      });
    } else if (decl.kind === 'subtype') {
      const base = resolveTypeRef(decl.baseTypeRef, scope, typesMap);
      typesMap.set(decl.name.toLowerCase(), base);
    } else if (decl.kind === 'constant') {
      const t = resolveTypeRef(decl.typeRef, scope, typesMap);
      const v = coerceValueToType(evalExpr(decl.initExpr, scope, t), t);
      for (const n of decl.names) {
        constantsMap.set(n.toLowerCase(), v);
      }
    }
  };

  for (const pkg of packages.values()) {
    for (const d of pkg.decls) {
      registerDecl(d, pkgScope, globalTypes, globalConstants, globalEnumLits);
    }
  }

  // Determine instantiated entities to find root candidates
  const instantiatedEntities = new Set<string>();
  const scanInst = (stmts: ConcurrentStmt[]) => {
    for (const s of stmts) {
      if (s.kind === 'instantiation') {
        instantiatedEntities.add(s.targetName.toLowerCase());
      } else if (s.kind === 'for_generate' || s.kind === 'if_generate') {
        scanInst(s.stmts);
      }
    }
  };
  for (const archList of architecturesByEntity.values()) {
    for (const arch of archList) {
      scanInst(arch.stmts);
    }
  }

  const allEntityNames = Array.from(entities.values()).map((e) => e.name);
  const topCandidates = allEntityNames.filter((n) => !instantiatedEntities.has(n.toLowerCase()));
  const effectiveCandidates = topCandidates.length > 0 ? topCandidates : allEntityNames;

  let topEntityName = effectiveCandidates[effectiveCandidates.length - 1] ?? '';
  if (preferredTopEntity && entities.has(preferredTopEntity.toLowerCase())) {
    topEntityName = entities.get(preferredTopEntity.toLowerCase())!.name;
  }

  const allInstances: ElaboratedInstance[] = [];
  const allSignals = new Map<string, ResolvedSignalInfo>();
  const detectedClocks = new Set<string>();
  const detectedResets = new Set<string>();

  const elaborateInstance = (
    entityName: string,
    instanceName: string,
    path: string,
    genericOverrides: Map<string, VhdlValue>,
    preferredArchName?: string,
    depth = 0
  ): ElaboratedInstance | null => {
    if (depth > 20) {
      diagnostics.push({
        file: files[0]?.name ?? '',
        line: 1,
        col: 1,
        severity: 'error',
        message: `Maximum hierarchy depth exceeded instantiating '${entityName}'`,
      });
      return null;
    }

    const ent = entities.get(entityName.toLowerCase());
    if (!ent) {
      diagnostics.push({
        file: files[0]?.name ?? '',
        line: 1,
        col: 1,
        severity: 'error',
        message: `Entity '${entityName}' not found in project`,
      });
      return null;
    }

    const archList = architecturesByEntity.get(ent.name.toLowerCase()) ?? [];
    const arch =
      (preferredArchName
        ? archList.find((a) => a.name.toLowerCase() === preferredArchName.toLowerCase())
        : undefined) ?? archList[0];

    if (!arch) {
      diagnostics.push({
        file: ent.fileName,
        line: ent.span.line,
        col: ent.span.col,
        severity: 'warning',
        message: `No architecture found for entity '${ent.name}'`,
      });
    }

    const types = new Map<string, VhdlType>(globalTypes);
    const constants = new Map<string, VhdlValue>(globalConstants);
    const enumLiteralToType = new Map<string, { typeName: string; index: number }>(globalEnumLits);
    const generics = new Map<string, VhdlValue>();
    const signals = new Map<string, ResolvedSignalInfo>();

    const localScope: EvalScope = {
      getIdentifier: (name) => {
        const key = name.toLowerCase();
        return generics.get(key) ?? constants.get(key);
      },
      getType: (name) => types.get(name.toLowerCase()),
      getEnumLiteral: (name) => enumLiteralToType.get(name.toLowerCase()),
    };

    // Resolve generics
    for (const g of ent.generics) {
      const t = resolveTypeRef(g.typeRef, localScope, types);
      const override = genericOverrides.get(g.name.toLowerCase());
      if (override !== undefined) {
        generics.set(g.name.toLowerCase(), coerceValueToType(override, t));
      } else if (g.defaultExpr) {
        generics.set(
          g.name.toLowerCase(),
          coerceValueToType(evalExpr(g.defaultExpr, localScope, t), t)
        );
      } else {
        generics.set(g.name.toLowerCase(), { kind: 'integer', val: 0 });
      }
    }

    // Resolve ports
    for (const p of ent.ports) {
      const t = resolveTypeRef(p.typeRef, localScope, types);
      const sigPath = `${path}.${p.name}`;
      const info: ResolvedSignalInfo = {
        name: p.name,
        path: sigPath,
        type: t,
        direction: p.direction,
        isPort: true,
        initExpr: p.defaultExpr,
        span: p.span,
      };
      signals.set(p.name.toLowerCase(), info);
      allSignals.set(sigPath.toLowerCase(), info);
    }

    // Register architecture declarations
    const rawStmts: ConcurrentStmt[] = arch ? [...arch.stmts] : [];
    if (arch) {
      for (const d of arch.decls) {
        if (d.kind === 'signal') {
          const t = resolveTypeRef(d.typeRef, localScope, types);
          for (const n of d.names) {
            const sigPath = `${path}.${n}`;
            const info: ResolvedSignalInfo = {
              name: n,
              path: sigPath,
              type: t,
              isPort: false,
              initExpr: d.initExpr,
              span: d.span,
            };
            signals.set(n.toLowerCase(), info);
            allSignals.set(sigPath.toLowerCase(), info);
          }
        } else {
          registerDecl(d, localScope, types, constants, enumLiteralToType);
        }
      }
    }

    // Expand generate statements & collect child instantiations
    const expandedStmts: ConcurrentStmt[] = [];
    const children: ElaboratedInstance[] = [];
    const portBindings: PortBinding[] = [];

    const expandList = (stmts: ConcurrentStmt[], genScope: EvalScope) => {
      for (const st of stmts) {
        if (st.kind === 'for_generate') {
          const l = evalIntConst(st.left, genScope);
          const r = evalIntConst(st.right, genScope);
          const step = st.dir === 'downto' ? -1 : 1;
          for (let v = l; st.dir === 'downto' ? v >= r : v <= r; v += step) {
            const loopScope: EvalScope = {
              ...genScope,
              getIdentifier: (name) =>
                name.toLowerCase() === st.param.toLowerCase()
                  ? { kind: 'integer', val: v }
                  : genScope.getIdentifier(name),
            };
            const paramLower = st.param.toLowerCase();
            // Substitute generate parameter and rewrite label for uniqueness
            const substStmts = st.stmts.map((sub) => {
              const substituted = substituteParamInStmt(sub, paramLower, v);
              return substituted.kind === 'instantiation'
                ? { ...substituted, label: `${st.label}_${v}_${substituted.label}` }
                : substituted;
            });
            expandList(substStmts, loopScope);
          }
        } else if (st.kind === 'if_generate') {
          const cond = evalExpr(st.cond, genScope);
          if (cond.kind === 'boolean' && cond.val) {
            expandList(st.stmts, genScope);
          }
        } else if (st.kind === 'instantiation') {
          const childGenOverrides = new Map<string, VhdlValue>();
          const targetEnt = entities.get(st.targetName.toLowerCase());
          st.genericMap.forEach((gm, idx) => {
            const formalName =
              gm.formal ?? targetEnt?.generics[idx]?.name ?? `g_${idx}`;
            if (gm.actual !== 'open') {
              childGenOverrides.set(formalName.toLowerCase(), evalExpr(gm.actual, genScope));
            }
          });

          const childPath = `${path}.${st.label}`;
          const childInst = elaborateInstance(
            st.targetName,
            st.label,
            childPath,
            childGenOverrides,
            st.archName,
            depth + 1
          );
          if (childInst) {
            children.push(childInst);
            // Build port bindings
            const childPorts = Array.from(childInst.signals.values()).filter((s) => s.isPort);
            st.portMap.forEach((pm, idx) => {
              const formalName = pm.formal ?? childPorts[idx]?.name;
              if (!formalName) return;
              const childPort = childInst.signals.get(formalName.toLowerCase());
              if (!childPort) {
                diagnostics.push({
                  file: arch?.fileName ?? ent.fileName,
                  line: pm.span.line,
                  col: pm.span.col,
                  severity: 'error',
                  message: `Port '${formalName}' does not exist on entity '${childInst.entityName}'`,
                });
                return;
              }
              const dir = childPort.direction ?? 'in';
              portBindings.push({
                childPortName: childPort.name,
                childSignalPath: childPort.path,
                direction: dir,
                parentExpr: pm.actual,
                parentTarget: pm.actual !== 'open' ? exprToAssignTarget(pm.actual) : undefined,
              });
            });
          }
          expandedStmts.push(st);
        } else {
          expandedStmts.push(st);
        }
      }
    };

    expandList(rawStmts, localScope);

    // Detect clocks & resets in this instance
    const localClocks = new Set<string>();
    const localResets = new Set<string>();
    findClocksAndResetsInStmts(expandedStmts, localClocks, localResets);

    for (const [key, sig] of signals) {
      if (localClocks.has(key)) {
        sig.isClock = true;
        detectedClocks.add(sig.path);
      }
      if (
        localResets.has(key) ||
        key === 'rst' ||
        key === 'reset' ||
        key === 'rst_n' ||
        key === 'reset_n'
      ) {
        sig.isReset = true;
        detectedResets.add(sig.path);
      }
    }

    // Also propagate top-level clock/reset roles if connected directly to a child clock/reset port
    for (const pb of portBindings) {
      const childSig = allSignals.get(pb.childSignalPath.toLowerCase());
      if (childSig?.isClock && pb.parentExpr !== 'open' && pb.parentExpr.kind === 'id') {
        const parentSig = signals.get(pb.parentExpr.name.toLowerCase());
        if (parentSig) {
          parentSig.isClock = true;
          detectedClocks.add(parentSig.path);
        }
      }
      if (childSig?.isReset && pb.parentExpr !== 'open' && pb.parentExpr.kind === 'id') {
        const parentSig = signals.get(pb.parentExpr.name.toLowerCase());
        if (parentSig) {
          parentSig.isReset = true;
          detectedResets.add(parentSig.path);
        }
      }
    }

    const instance: ElaboratedInstance = {
      instanceName,
      path,
      entityName: ent.name,
      archName: arch?.name ?? 'rtl',
      fileName: arch?.fileName ?? ent.fileName,
      generics,
      constants,
      types,
      enumLiteralToType,
      signals,
      stmts: expandedStmts,
      children,
      portBindings,
    };

    allInstances.push(instance);
    return instance;
  };

  let rootInstance: ElaboratedInstance | null = null;
  if (topEntityName) {
    rootInstance = elaborateInstance(
      topEntityName,
      topEntityName,
      topEntityName,
      new Map()
    );
  }

  // Fallback clock detection if top-level has a port named clk/clock that wasn't caught
  if (rootInstance) {
    for (const [key, sig] of rootInstance.signals) {
      if (sig.isPort && sig.direction === 'in' && (key === 'clk' || key === 'clock' || key === 'clk_i')) {
        sig.isClock = true;
        detectedClocks.add(sig.path);
      }
    }
  }

  return {
    topEntity: topEntityName,
    topCandidates: effectiveCandidates,
    rootInstance,
    allInstances,
    allSignals,
    clocks: Array.from(detectedClocks),
    resets: Array.from(detectedResets),
    diagnostics,
    parsedFiles,
  };
}

export { targetToExpr };
