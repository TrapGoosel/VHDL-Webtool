import {
  AssignTarget,
  Diagnostic,
  ElaboratedInstance,
  ElaboratedProject,
  Expr,
  SequentialStmt,
  SourceSpan,
} from './types';
import { typeBitWidth } from './values';

const LINT_BUILTINS = new Set([
  'true',
  'false',
  'rising_edge',
  'falling_edge',
  'unsigned',
  'signed',
  'std_logic_vector',
  'to_unsigned',
  'to_signed',
  'to_integer',
  'conv_integer',
  'conv_std_logic_vector',
  'resize',
  'shift_left',
  'shift_right',
  'not',
  'others',
  'now',
]);

function exprHasClockEdge(e: Expr): boolean {
  if (e.kind === 'call') {
    const fn = e.name.toLowerCase();
    if (fn === 'rising_edge' || fn === 'falling_edge') return true;
  }
  if (e.kind === 'index' && e.target.kind === 'id') {
    const fn = e.target.name.toLowerCase();
    if (fn === 'rising_edge' || fn === 'falling_edge') return true;
  }
  if (e.kind === 'attr' && e.attr === 'event') return true;
  if (e.kind === 'binary') return exprHasClockEdge(e.left) || exprHasClockEdge(e.right);
  return false;
}

function stmtsHaveClockOrWait(stmts: SequentialStmt[]): boolean {
  for (const s of stmts) {
    if (s.kind === 'wait') return true;
    if (s.kind === 'if') {
      if (s.branches.some((b) => exprHasClockEdge(b.cond) || stmtsHaveClockOrWait(b.stmts))) {
        return true;
      }
      if (stmtsHaveClockOrWait(s.elseStmts)) return true;
    } else if (s.kind === 'case') {
      if (s.alternatives.some((a) => stmtsHaveClockOrWait(a.stmts))) return true;
    } else if (s.kind === 'for_loop' || s.kind === 'while_loop') {
      if (stmtsHaveClockOrWait(s.stmts)) return true;
    }
  }
  return false;
}

function collectExprIds(e: Expr, out: Set<string>) {
  switch (e.kind) {
    case 'id':
      out.add(e.name.toLowerCase());
      break;
    case 'index':
      collectExprIds(e.target, out);
      collectExprIds(e.index, out);
      break;
    case 'slice':
      collectExprIds(e.target, out);
      collectExprIds(e.left, out);
      collectExprIds(e.right, out);
      break;
    case 'attr':
      collectExprIds(e.target, out);
      if (e.arg) collectExprIds(e.arg, out);
      break;
    case 'unary':
      collectExprIds(e.expr, out);
      break;
    case 'binary':
      collectExprIds(e.left, out);
      collectExprIds(e.right, out);
      break;
    case 'call':
      e.args.forEach((a) => collectExprIds(a, out));
      break;
    case 'aggregate':
      e.assocs.forEach((a) => collectExprIds(a.value, out));
      break;
  }
}

function rootTargetName(t: AssignTarget): string {
  return t.kind === 'id' ? t.name.toLowerCase() : rootTargetName(t.target);
}

function collectSeqDrivenSignals(stmts: SequentialStmt[], out: Set<string>) {
  for (const s of stmts) {
    if (s.kind === 'seq_signal_assign') {
      out.add(rootTargetName(s.target));
    } else if (s.kind === 'if') {
      s.branches.forEach((b) => collectSeqDrivenSignals(b.stmts, out));
      collectSeqDrivenSignals(s.elseStmts, out);
    } else if (s.kind === 'case') {
      s.alternatives.forEach((a) => collectSeqDrivenSignals(a.stmts, out));
    } else if (s.kind === 'for_loop' || s.kind === 'while_loop') {
      collectSeqDrivenSignals(s.stmts, out);
    }
  }
}

function collectSeqReadSignals(
  stmts: SequentialStmt[],
  locals: Set<string>,
  out: Set<string>
) {
  for (const s of stmts) {
    switch (s.kind) {
      case 'seq_signal_assign':
      case 'seq_var_assign': {
        const ids = new Set<string>();
        collectExprIds(s.value, ids);
        ids.forEach((id) => {
          if (!locals.has(id)) out.add(id);
        });
        break;
      }
      case 'if':
        s.branches.forEach((b) => {
          const ids = new Set<string>();
          collectExprIds(b.cond, ids);
          ids.forEach((id) => {
            if (!locals.has(id)) out.add(id);
          });
          collectSeqReadSignals(b.stmts, locals, out);
        });
        collectSeqReadSignals(s.elseStmts, locals, out);
        break;
      case 'case': {
        const ids = new Set<string>();
        collectExprIds(s.expr, ids);
        ids.forEach((id) => {
          if (!locals.has(id)) out.add(id);
        });
        s.alternatives.forEach((a) => collectSeqReadSignals(a.stmts, locals, out));
        break;
      }
      case 'for_loop': {
        const nextLocals = new Set(locals);
        nextLocals.add(s.param.toLowerCase());
        collectSeqReadSignals(s.stmts, nextLocals, out);
        break;
      }
      case 'while_loop': {
        const ids = new Set<string>();
        collectExprIds(s.cond, ids);
        ids.forEach((id) => {
          if (!locals.has(id)) out.add(id);
        });
        collectSeqReadSignals(s.stmts, locals, out);
        break;
      }
    }
  }
}

/**
 * Runs beginner-friendly Vivado-style checks on an elaborated project:
 * 1. Unintentional latches in combinational `if`/`case` and `when ... else`
 * 2. Missing signals in explicit combinational `process(...)` sensitivity lists
 * 3. Bit-width mismatches on multi-bit vector assignments
 */
export function lintElaboratedProject(project: ElaboratedProject): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const seen = new Set<string>();

  const pushWarn = (span: SourceSpan, message: string) => {
    const key = `${span.file}:${span.line}:${message}`;
    if (seen.has(key)) return;
    seen.add(key);
    diagnostics.push({
      file: span.file,
      line: span.line,
      col: span.col,
      severity: 'warning',
      message,
    });
  };

  const checkBitWidth = (inst: ElaboratedInstance, target: AssignTarget, value: Expr, span: SourceSpan) => {
    if (target.kind !== 'id') return;
    const targetSig = inst.signals.get(target.name.toLowerCase());
    if (!targetSig || targetSig.type.kind !== 'vector') return;
    const targetW = typeBitWidth(targetSig.type);
    if (targetW <= 1) return;

    if (value.kind === 'string_lit' && value.bits.length !== targetW) {
      pushWarn(
        span,
        `Bitbreiten-Konflikt bei '${targetSig.name}': Ziel hat ${targetW} Bit, Literal hat ${value.bits.length} Bit.`
      );
    } else if (value.kind === 'id') {
      const srcSig = inst.signals.get(value.name.toLowerCase());
      if (srcSig && srcSig.type.kind === 'vector') {
        const srcW = typeBitWidth(srcSig.type);
        if (srcW !== targetW) {
          pushWarn(
            span,
            `Bitbreiten-Konflikt: '${targetSig.name}' (${targetW} Bit) <- '${srcSig.name}' (${srcW} Bit).`
          );
        }
      }
    } else if (value.kind === 'bit_lit') {
      pushWarn(
        span,
        `Bitbreiten-Konflikt bei '${targetSig.name}' (${targetW} Bit): Einzelbit '${value.val}' zugewiesen (Tipp: (others => '${value.val}') verwenden).`
      );
    }
  };

  const walkSeqForLint = (
    inst: ElaboratedInstance,
    stmts: SequentialStmt[],
    isCombProcess: boolean,
    defaultDriven: Set<string>
  ) => {
    for (const s of stmts) {
      if (s.kind === 'seq_signal_assign') {
        checkBitWidth(inst, s.target, s.value, s.span);
      } else if (s.kind === 'if') {
        if (isCombProcess && s.elseStmts.length === 0) {
          const driven = new Set<string>();
          s.branches.forEach((b) => collectSeqDrivenSignals(b.stmts, driven));
          for (const sigKey of driven) {
            if (!defaultDriven.has(sigKey)) {
              const disp = inst.signals.get(sigKey)?.name ?? sigKey;
              pushWarn(
                s.span,
                `Unbeabsichtigter Latch für Signal '${disp}': 'if' ohne 'else'-Zweig im kombinatorischen Prozess.`
              );
            }
          }
        }
        s.branches.forEach((b) => walkSeqForLint(inst, b.stmts, isCombProcess, defaultDriven));
        walkSeqForLint(inst, s.elseStmts, isCombProcess, defaultDriven);
      } else if (s.kind === 'case') {
        if (isCombProcess) {
          const hasOthers = s.alternatives.some((a) => a.choices.includes('others'));
          if (!hasOthers) {
            const driven = new Set<string>();
            s.alternatives.forEach((a) => collectSeqDrivenSignals(a.stmts, driven));
            for (const sigKey of driven) {
              if (!defaultDriven.has(sigKey)) {
                const disp = inst.signals.get(sigKey)?.name ?? sigKey;
                pushWarn(
                  s.span,
                  `Unbeabsichtigter Latch für Signal '${disp}': 'case' ohne 'when others =>'-Zweig im kombinatorischen Prozess.`
                );
              }
            }
          }
        }
        s.alternatives.forEach((a) => walkSeqForLint(inst, a.stmts, isCombProcess, defaultDriven));
      } else if (s.kind === 'for_loop' || s.kind === 'while_loop') {
        walkSeqForLint(inst, s.stmts, isCombProcess, defaultDriven);
      }
    }
  };

  for (const inst of project.allInstances) {
    for (const st of inst.stmts) {
      if (st.kind === 'signal_assign') {
        checkBitWidth(inst, st.target, st.value, st.span);
      } else if (st.kind === 'cond_assign') {
        const missingElse = st.branches.every((b) => Boolean(b.cond));
        if (missingElse && st.target.kind === 'id') {
          const targetName = inst.signals.get(st.target.name.toLowerCase())?.name ?? st.target.name;
          pushWarn(
            st.span,
            `Unbeabsichtigter Latch für Signal '${targetName}': bedingte Zuweisung ohne abschließendes 'else'.`
          );
        }
        st.branches.forEach((b) => checkBitWidth(inst, st.target, b.value, st.span));
      } else if (st.kind === 'select_assign') {
        st.branches.forEach((b) => checkBitWidth(inst, st.target, b.value, st.span));
      } else if (st.kind === 'process') {
        const isClockedOrWait = stmtsHaveClockOrWait(st.stmts);
        const isCombProcess = !isClockedOrWait;

        // Collect signals assigned unconditionally before conditionals at top-level of process
        const defaultDriven = new Set<string>();
        for (const s of st.stmts) {
          if (s.kind === 'seq_signal_assign') {
            defaultDriven.add(rootTargetName(s.target));
          }
        }

        walkSeqForLint(inst, st.stmts, isCombProcess, defaultDriven);

        // Sensitivity list check for combinational processes with explicit signal list
        if (isCombProcess && Array.isArray(st.sensitivity) && st.sensitivity.length > 0) {
          const sensSet = new Set(st.sensitivity.map((s) => s.toLowerCase()));
          const locals = new Set<string>();
          for (const v of st.vars) {
            for (const n of v.names) locals.add(n.toLowerCase());
          }
          const readIds = new Set<string>();
          collectSeqReadSignals(st.stmts, locals, readIds);

          const missing: string[] = [];
          for (const id of readIds) {
            if (LINT_BUILTINS.has(id)) continue;
            if (!inst.signals.has(id)) continue;
            if (!sensSet.has(id)) {
              missing.push(inst.signals.get(id)?.name ?? id);
            }
          }
          if (missing.length > 0) {
            pushWarn(
              st.span,
              `Fehlende Signale in der Sensitivitätsliste: ${missing.join(', ')} (Tipp: in VHDL-2008 'process(all)' verwenden).`
            );
          }
        }
      }
    }
  }

  return diagnostics;
}
