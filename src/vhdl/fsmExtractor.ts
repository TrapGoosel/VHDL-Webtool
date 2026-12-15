import dagre from '@dagrejs/dagre';
import {
  AssignTarget,
  ElaboratedInstance,
  ElaboratedProject,
  Expr,
  ExtractedFsm,
  FsmStateNode,
  FsmTransition,
  SequentialStmt,
} from './types';

function formatExprShort(e: Expr): string {
  switch (e.kind) {
    case 'id':
      return e.name;
    case 'int_lit':
      return String(e.val);
    case 'bit_lit':
      return `'${e.val}'`;
    case 'bool_lit':
      return e.val ? 'TRUE' : 'FALSE';
    case 'string_lit':
      return `"${e.raw}"`;
    case 'unary':
      return e.op === 'not' ? `not ${formatExprShort(e.expr)}` : `${e.op}${formatExprShort(e.expr)}`;
    case 'binary':
      return `${formatExprShort(e.left)} ${e.op} ${formatExprShort(e.right)}`;
    case 'call':
      return `${e.name}(${e.args.map(formatExprShort).join(', ')})`;
    case 'index':
      return `${formatExprShort(e.target)}(${formatExprShort(e.index)})`;
    case 'slice':
      return `${formatExprShort(e.target)}(${formatExprShort(e.left)} ${e.dir} ${formatExprShort(e.right)})`;
    case 'attr':
      return `${formatExprShort(e.target)}'${e.attr}`;
    case 'aggregate':
      return '(...)';
  }
}

function targetName(t: AssignTarget): string {
  return t.kind === 'id' ? t.name : targetName(t.target);
}

interface RawTransition {
  from: string;
  to: string;
  conds: string[];
  outputs: string[];
}

export function extractFsms(project: ElaboratedProject): ExtractedFsm[] {
  const fsms: ExtractedFsm[] = [];

  for (const inst of project.allInstances) {
    extractInstanceFsms(inst, fsms);
  }

  return fsms;
}

function extractInstanceFsms(inst: ElaboratedInstance, out: ExtractedFsm[]) {
  // Find all enum-typed signals in this instance
  const enumSignals = Array.from(inst.signals.values()).filter(
    (s) => s.type.kind === 'enum' && s.type.literals.length >= 2
  );
  if (enumSignals.length === 0) return;

  // Group enum signals that share the same enum type (e.g., `state` and `next_state`)
  const byType = new Map<string, typeof enumSignals>();
  for (const sig of enumSignals) {
    if (sig.type.kind !== 'enum') continue;
    const key = sig.type.name.toLowerCase();
    const arr = byType.get(key) ?? [];
    arr.push(sig);
    byType.set(key, arr);
  }

  for (const [, sigGroup] of byType) {
    const primaryType = sigGroup[0].type;
    if (primaryType.kind !== 'enum') continue;

    // Pick the registered state signal (prefer one named `state`, `current_state`, or first driven in clocked proc)
    let stateSig =
      sigGroup.find((s) => /^(state|curr_state|current_state|fsm_state)$/i.test(s.name)) ??
      sigGroup[0];

    const stateSigSet = new Set(sigGroup.map((s) => s.name.toLowerCase()));
    const litMap = new Map(primaryType.literals.map((l) => [l.toLowerCase(), l]));

    let resetState = primaryType.literals[0];
    const rawTransitions: RawTransition[] = [];
    const stateOutputs = new Map<string, Set<string>>();
    for (const l of primaryType.literals) stateOutputs.set(l, new Set());

    const isClockCond = (e: Expr): boolean => {
      if (e.kind === 'call' && (e.name.toLowerCase() === 'rising_edge' || e.name.toLowerCase() === 'falling_edge')) {
        return true;
      }
      if (e.kind === 'index' && e.target.kind === 'id' && (e.target.name.toLowerCase() === 'rising_edge' || e.target.name.toLowerCase() === 'falling_edge')) {
        return true;
      }
      if (e.kind === 'attr' && e.attr === 'event') return true;
      if (e.kind === 'binary') return isClockCond(e.left) || isClockCond(e.right);
      return false;
    };

    const walkSeqForFsm = (
      stmts: SequentialStmt[],
      currentFromState: string | null,
      condStack: string[],
      inResetBranch: boolean
    ) => {
      for (const st of stmts) {
        if (st.kind === 'seq_signal_assign') {
          const tName = targetName(st.target).toLowerCase();
          if (stateSigSet.has(tName) && st.value.kind === 'id') {
            const targetLit = litMap.get(st.value.name.toLowerCase());
            if (targetLit) {
              if (inResetBranch) {
                resetState = targetLit;
              } else if (currentFromState) {
                rawTransitions.push({
                  from: currentFromState,
                  to: targetLit,
                  conds: [...condStack],
                  outputs: [],
                });
              }
            }
          } else if (currentFromState && !stateSigSet.has(tName)) {
            stateOutputs.get(currentFromState)?.add(`${targetName(st.target)} <= ${formatExprShort(st.value)}`);
          }
        } else if (st.kind === 'if') {
          const hasClk = st.branches.some((b) => isClockCond(b.cond));
          st.branches.forEach((b, idx) => {
            if (isClockCond(b.cond)) {
              // Clock edge branch: check if this assigns state <= next_state (2-process FSM)
              for (const inner of b.stmts) {
                if (
                  inner.kind === 'seq_signal_assign' &&
                  stateSigSet.has(targetName(inner.target).toLowerCase()) &&
                  inner.value.kind === 'id' &&
                  stateSigSet.has(inner.value.name.toLowerCase())
                ) {
                  const driven = sigGroup.find((s) => s.name.toLowerCase() === targetName(inner.target).toLowerCase());
                  if (driven) stateSig = driven;
                }
              }
              walkSeqForFsm(b.stmts, currentFromState, condStack, false);
            } else if (hasClk && idx === 0) {
              // Reset branch
              walkSeqForFsm(b.stmts, currentFromState, condStack, true);
            } else {
              const condStr = formatExprShort(b.cond);
              walkSeqForFsm(b.stmts, currentFromState, [...condStack, condStr], inResetBranch);
            }
          });
          if (st.elseStmts.length > 0) {
            const prevConds = st.branches
              .filter((b) => !isClockCond(b.cond))
              .map((b) => `not (${formatExprShort(b.cond)})`);
            walkSeqForFsm(st.elseStmts, currentFromState, [...condStack, ...prevConds], inResetBranch);
          }
        } else if (st.kind === 'case') {
          const isCaseOnState = st.expr.kind === 'id' && stateSigSet.has(st.expr.name.toLowerCase());
          if (isCaseOnState) {
            for (const alt of st.alternatives) {
              for (const ch of alt.choices) {
                if (ch === 'others') continue;
                if (ch.kind === 'id') {
                  const fromLit = litMap.get(ch.name.toLowerCase());
                  if (fromLit) {
                    walkSeqForFsm(alt.stmts, fromLit, [], inResetBranch);
                  }
                }
              }
            }
          } else {
            const selStr = formatExprShort(st.expr);
            for (const alt of st.alternatives) {
              const chLabel = alt.choices
                .map((c) => (c === 'others' ? 'others' : formatExprShort(c)))
                .join(' | ');
              walkSeqForFsm(
                alt.stmts,
                currentFromState,
                [...condStack, `${selStr} = ${chLabel}`],
                inResetBranch
              );
            }
          }
        }
      }
    };

    for (const st of inst.stmts) {
      if (st.kind === 'process') {
        walkSeqForFsm(st.stmts, null, [], false);
      } else if (st.kind === 'cond_assign' && stateSigSet.has(targetName(st.target).toLowerCase())) {
        // Also support concurrent output/next-state assignments referencing state
      } else if (st.kind === 'select_assign') {
        if (st.selector.kind === 'id' && stateSigSet.has(st.selector.name.toLowerCase())) {
          for (const br of st.branches) {
            for (const ch of br.choices) {
              if (ch !== 'others' && ch.kind === 'id') {
                const fromLit = litMap.get(ch.name.toLowerCase());
                if (fromLit) {
                  stateOutputs.get(fromLit)?.add(`${targetName(st.target)} <= ${formatExprShort(br.value)}`);
                }
              }
            }
          }
        }
      }
    }

    if (rawTransitions.length === 0) continue;

    // Deduplicate and merge conditions between same (from, to)
    const edgeMerge = new Map<string, { from: string; to: string; conds: string[] }>();
    for (const rt of rawTransitions) {
      const condText = rt.conds.length > 0 ? rt.conds.join(' & ') : 'always';
      const key = `${rt.from}->${rt.to}`;
      const existing = edgeMerge.get(key);
      if (existing) {
        if (!existing.conds.includes(condText)) existing.conds.push(condText);
      } else {
        edgeMerge.set(key, { from: rt.from, to: rt.to, conds: [condText] });
      }
    }

    // Dagre layout for states
    const g = new dagre.graphlib.Graph({ multigraph: true });
    g.setGraph({ rankdir: 'LR', nodesep: 65, ranksep: 110, marginx: 60, marginy: 60 });
    g.setDefaultEdgeLabel(() => ({}));

    const radius = 44;
    for (const lit of primaryType.literals) {
      g.setNode(lit, { width: radius * 2, height: radius * 2 });
    }

    const mergedList = Array.from(edgeMerge.values());
    mergedList.forEach((tr, idx) => {
      if (tr.from !== tr.to) {
        g.setEdge(tr.from, tr.to, { label: tr.conds.join(' | ') }, `tr_${idx}`);
      }
    });

    dagre.layout(g);

    let maxX = 480;
    let maxY = 320;
    const states: FsmStateNode[] = primaryType.literals.map((lit) => {
      const pos = g.node(lit);
      const x = pos?.x ?? 100;
      const y = pos?.y ?? 100;
      maxX = Math.max(maxX, x + radius + 80);
      maxY = Math.max(maxY, y + radius + 80);
      return {
        name: lit,
        isReset: lit === resetState,
        outputsSummary: Array.from(stateOutputs.get(lit) ?? []).slice(0, 4),
        x,
        y,
        r: radius,
      };
    });

    const stateMap = new Map(states.map((s) => [s.name, s]));
    const transitions: FsmTransition[] = mergedList.map((tr, idx) => {
      const fromNode = stateMap.get(tr.from)!;
      const toNode = stateMap.get(tr.to)!;
      const condLabel = tr.conds.join(' | ');
      if (tr.from === tr.to) {
        return {
          id: `fsm_tr_${idx}`,
          from: tr.from,
          to: tr.to,
          condition: condLabel,
          isSelfLoop: true,
          points: [
            { x: fromNode.x - 16, y: fromNode.y - radius + 4 },
            { x: fromNode.x, y: fromNode.y - radius - 42 },
            { x: fromNode.x + 16, y: fromNode.y - radius + 4 },
          ],
          labelX: fromNode.x,
          labelY: fromNode.y - radius - 34,
        };
      }

      // Check if reverse edge exists so we curve them apart cleanly
      const hasReverse = mergedList.some((other) => other.from === tr.to && other.to === tr.from);
      const dx = toNode.x - fromNode.x;
      const dy = toNode.y - fromNode.y;
      const dist = Math.hypot(dx, dy) || 1;
      const ux = dx / dist;
      const uy = dy / dist;
      const nx = -uy;
      const ny = ux;
      const curveOffset = hasReverse ? 30 : 12;

      const startPt = { x: fromNode.x + ux * radius, y: fromNode.y + uy * radius };
      const endPt = { x: toNode.x - ux * radius, y: toNode.y - uy * radius };
      const midPt = {
        x: (fromNode.x + toNode.x) / 2 + nx * curveOffset,
        y: (fromNode.y + toNode.y) / 2 + ny * curveOffset,
      };

      return {
        id: `fsm_tr_${idx}`,
        from: tr.from,
        to: tr.to,
        condition: condLabel,
        isSelfLoop: false,
        points: [startPt, midPt, endPt],
        labelX: midPt.x,
        labelY: midPt.y - 6,
      };
    });

    out.push({
      id: `${inst.path}.${stateSig.name}`,
      instancePath: inst.path,
      entityName: inst.entityName,
      stateSignalName: stateSig.name,
      stateSignalPath: stateSig.path,
      typeName: primaryType.name,
      states,
      transitions,
      width: maxX,
      height: maxY,
    });
  }
}
