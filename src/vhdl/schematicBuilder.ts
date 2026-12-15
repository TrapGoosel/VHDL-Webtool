import dagre from '@dagrejs/dagre';
import { evalExpr, EvalScope } from './eval';
import {
  AssignTarget,
  CriticalPathResult,
  ElaboratedInstance,
  Expr,
  LutTruthTable,
  SchematicEdge,
  SchematicGraph,
  SchematicNode,
  SchematicNodeKind,
  SchematicPin,
  SequentialStmt,
  SynthTarget,
  UtilizationSummary,
  VhdlValue,
} from './types';
import { isLogicHigh, toBinaryBits, typeBitWidth } from './values';

function rootTargetName(t: AssignTarget): string {
  return t.kind === 'id' ? t.name.toLowerCase() : rootTargetName(t.target);
}

function evalSimpleConstInt(e: Expr | undefined): number | undefined {
  if (!e) return undefined;
  if (e.kind === 'int_lit') return e.val;
  if (e.kind === 'unary' && e.op === '-') {
    const v = evalSimpleConstInt(e.expr);
    return v !== undefined ? -v : undefined;
  }
  if (e.kind === 'unary' && e.op === '+') {
    return evalSimpleConstInt(e.expr);
  }
  if (e.kind === 'binary') {
    const l = evalSimpleConstInt(e.left);
    const r = evalSimpleConstInt(e.right);
    if (l === undefined || r === undefined) return undefined;
    if (e.op === '+') return l + r;
    if (e.op === '-') return l - r;
    if (e.op === '*') return l * r;
  }
  return undefined;
}

function extractConstBitIndexFromTarget(t: AssignTarget): number | undefined {
  if (t.kind === 'index' && t.target.kind === 'id') {
    return evalSimpleConstInt(t.index);
  }
  return undefined;
}

function extractConstBitIndexFromExpr(e: Expr | undefined): number | undefined {
  if (!e) return undefined;
  if (e.kind === 'index' && e.target.kind === 'id') {
    return evalSimpleConstInt(e.index);
  }
  return undefined;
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

function exprHasClock(e: Expr): boolean {
  if (e.kind === 'call') {
    const fn = e.name.toLowerCase();
    if (fn === 'rising_edge' || fn === 'falling_edge') return true;
  }
  if (e.kind === 'index' && e.target.kind === 'id') {
    const fn = e.target.name.toLowerCase();
    if (fn === 'rising_edge' || fn === 'falling_edge') return true;
  }
  if (e.kind === 'attr' && e.attr === 'event') return true;
  if (e.kind === 'binary') return exprHasClock(e.left) || exprHasClock(e.right);
  return false;
}

function analyzeSeqStmts(
  stmts: SequentialStmt[],
  driven: Set<string>,
  reads: Set<string>,
  inst: ElaboratedInstance
): { hasClock: boolean; hasFsm: boolean; hasAlu: boolean } {
  let hasClock = false;
  let hasFsm = false;
  let hasAlu = false;

  const walkExpr = (e: Expr) => {
    collectExprIds(e, reads);
    if (e.kind === 'binary' && ['+', '-', '*', '/', '<', '<=', '>', '>='].includes(e.op)) {
      hasAlu = true;
    }
  };

  const walk = (s: SequentialStmt) => {
    switch (s.kind) {
      case 'seq_signal_assign': {
        const d = rootTargetName(s.target);
        driven.add(d);
        const sig = inst.signals.get(d);
        if (sig?.type.kind === 'enum') hasFsm = true;
        walkExpr(s.value);
        break;
      }
      case 'seq_var_assign':
        walkExpr(s.value);
        break;
      case 'if':
        s.branches.forEach((b) => {
          if (exprHasClock(b.cond)) hasClock = true;
          walkExpr(b.cond);
          b.stmts.forEach(walk);
        });
        s.elseStmts.forEach(walk);
        break;
      case 'case':
        if (s.expr.kind === 'id') {
          const sig = inst.signals.get(s.expr.name.toLowerCase());
          if (sig?.type.kind === 'enum') hasFsm = true;
        }
        walkExpr(s.expr);
        s.alternatives.forEach((a) => a.stmts.forEach(walk));
        break;
      case 'for_loop':
      case 'while_loop':
        s.stmts.forEach(walk);
        break;
    }
  };

  stmts.forEach(walk);
  return { hasClock, hasFsm, hasAlu };
}

function classifyAssignExpr(expr: Expr): { kind: SchematicNodeKind; sublabel: string } {
  if (expr.kind === 'unary' && expr.op === 'not') {
    return { kind: 'gate', sublabel: 'NOT' };
  }
  if (expr.kind === 'binary') {
    if (['and', 'or', 'xor', 'nand', 'nor', 'xnor'].includes(expr.op)) {
      return { kind: 'gate', sublabel: expr.op.toUpperCase() };
    }
    if (['+', '-', '*', '/', '=', '/=', '<', '<=', '>', '>='].includes(expr.op)) {
      return { kind: 'alu_op', sublabel: `OP (${expr.op})` };
    }
    if (expr.op === '&') {
      return { kind: 'comb_block', sublabel: 'CONCAT (&)' };
    }
  }
  return { kind: 'comb_block', sublabel: 'ASSIGN' };
}

function exprReferencesName(e: Expr, targetLower: string): boolean {
  const ids = new Set<string>();
  collectExprIds(e, ids);
  return ids.has(targetLower);
}

function makeLutPins(inputNames: string[]): SchematicPin[] {
  const count = Math.max(1, Math.min(6, inputNames.length));
  return Array.from({ length: count }, (_, idx) => ({
    name: `I${idx}`,
  }));
}

function makeSyntheticScope(
  instance: ElaboratedInstance,
  bitAssignments: Map<string, 0 | 1>
): EvalScope {
  return {
    getIdentifier: (name: string): VhdlValue | undefined => {
      const key = name.toLowerCase();
      if (bitAssignments.has(key)) {
        const bit = bitAssignments.get(key)!;
        const sig = instance.signals.get(key);
        if (sig?.type.kind === 'vector') {
          const width = Math.max(1, sig.type.high - sig.type.low + 1);
          return {
            kind: 'vector',
            bits: toBinaryBits(bit, width),
            high: sig.type.high,
            low: sig.type.low,
            dir: sig.type.dir,
            signed: sig.type.signed,
          };
        }
        return { kind: 'bit', val: bit === 1 ? '1' : '0' };
      }
      return instance.generics.get(key) ?? instance.constants.get(key);
    },
    getType: (name: string) => instance.types.get(name.toLowerCase()),
    getEnumLiteral: (name: string) => instance.enumLiteralToType.get(name.toLowerCase()),
  };
}

function extractOutputBit(val: VhdlValue): 0 | 1 {
  if (val.kind === 'bit') return isLogicHigh(val.val) ? 1 : 0;
  if (val.kind === 'boolean') return val.val ? 1 : 0;
  if (val.kind === 'integer') return val.val !== 0 ? 1 : 0;
  if (val.kind === 'vector' && val.bits.length > 0) {
    return isLogicHigh(val.bits[val.bits.length - 1]) ? 1 : 0;
  }
  return 0;
}

function computeTruthTableForExpr(
  expr: Expr,
  inputNames: string[],
  instance: ElaboratedInstance
): LutTruthTable | undefined {
  if (inputNames.length === 0 || inputNames.length > 5) return undefined;
  const k = inputNames.length;
  const rowCount = 1 << k;
  const rows: { inputs: (0 | 1)[]; output: 0 | 1 }[] = [];
  let initVal = 0n;

  try {
    for (let r = 0; r < rowCount; r++) {
      const bitMap = new Map<string, 0 | 1>();
      const rowInputs: (0 | 1)[] = [];
      for (let j = 0; j < k; j++) {
        const b: 0 | 1 = ((r >> j) & 1) === 1 ? 1 : 0;
        rowInputs.push(b);
        bitMap.set(inputNames[j].toLowerCase(), b);
      }
      const res = evalExpr(expr, makeSyntheticScope(instance, bitMap));
      const outBit = extractOutputBit(res);
      rows.push({ inputs: rowInputs, output: outBit });
      if (outBit === 1) {
        initVal |= 1n << BigInt(r);
      }
    }
  } catch {
    return undefined;
  }

  const hexDigits = Math.max(1, Math.ceil(rowCount / 4));
  return {
    inputNames: inputNames.map((n) => instance.signals.get(n.toLowerCase())?.name ?? n),
    inputSignalPaths: inputNames.map((n) => instance.signals.get(n.toLowerCase())?.path),
    rows,
    initHex: `0x${initVal.toString(16).toUpperCase().padStart(hexDigits, '0')}`,
    initDec: Number(initVal),
  };
}

function computeTruthTableForCond(
  branches: { value: Expr; cond?: Expr }[],
  inputNames: string[],
  instance: ElaboratedInstance
): LutTruthTable | undefined {
  if (inputNames.length === 0 || inputNames.length > 5) return undefined;
  const k = inputNames.length;
  const rowCount = 1 << k;
  const rows: { inputs: (0 | 1)[]; output: 0 | 1 }[] = [];
  let initVal = 0n;

  try {
    for (let r = 0; r < rowCount; r++) {
      const bitMap = new Map<string, 0 | 1>();
      const rowInputs: (0 | 1)[] = [];
      for (let j = 0; j < k; j++) {
        const b: 0 | 1 = ((r >> j) & 1) === 1 ? 1 : 0;
        rowInputs.push(b);
        bitMap.set(inputNames[j].toLowerCase(), b);
      }
      const scope = makeSyntheticScope(instance, bitMap);
      let outBit: 0 | 1 = 0;
      for (const br of branches) {
        if (!br.cond) {
          outBit = extractOutputBit(evalExpr(br.value, scope));
          break;
        }
        const condRes = evalExpr(br.cond, scope);
        if (extractOutputBit(condRes) === 1) {
          outBit = extractOutputBit(evalExpr(br.value, scope));
          break;
        }
      }
      rows.push({ inputs: rowInputs, output: outBit });
      if (outBit === 1) {
        initVal |= 1n << BigInt(r);
      }
    }
  } catch {
    return undefined;
  }

  const hexDigits = Math.max(1, Math.ceil(rowCount / 4));
  return {
    inputNames: inputNames.map((n) => instance.signals.get(n.toLowerCase())?.name ?? n),
    inputSignalPaths: inputNames.map((n) => instance.signals.get(n.toLowerCase())?.path),
    rows,
    initHex: `0x${initVal.toString(16).toUpperCase().padStart(hexDigits, '0')}`,
    initDec: Number(initVal),
  };
}

function getPrimitiveDescription(kind: SchematicNodeKind, inputCount = 2): string {
  switch (kind) {
    case 'lut':
      return `Eine Lookup-Tabelle (${inputCount}-Input LUT) realisiert beliebige kombinatorische Logik, indem sie die vollständige Wahrheitstabelle im Konfigurationsspeicher (INIT) ablegt.`;
    case 'inv':
      return 'Ein Inverter (INV) negiert ein einzelnes Logiksignal (Ausgang Y = not I).';
    case 'fdre':
      return 'Xilinx 7-Series D-Flip-Flop (FDRE) mit Takteingang (C), Clock-Enable (CE) und synchronem Reset (R).';
    case 'ldce':
      return 'Xilinx 7-Series Transparent-Latch (LDCE) mit Gate-Enable (G), Gate-Enable-Active (GE) und Clear (CLR).';
    case 'carry4':
      return 'Xilinx 7-Series Fast Carry Logic (CARRY4) für schnelle 4-Bit-Addition, Subtraktion und Zählerketten.';
    default:
      return 'RTL-Logikblock des synthetisierten VHDL-Entwurfs.';
  }
}

export function buildSchematic(
  instance: ElaboratedInstance,
  target: SynthTarget = 'generic'
): SchematicGraph {
  const isXilinx = target === 'xilinx-7';
  const nodes: SchematicNode[] = [];
  const edges: SchematicEdge[] = [];

  // Map local signal name (lowercase) -> driving node IDs (supports multi-driver bit-sliced signals)
  const signalDriver = new Map<string, Set<string>>();
  // Map `${sigName}[${bitIndex}]` -> exact node ID driving that bit
  const indexedDriver = new Map<string, string>();
  // Pending connections: [fromSignalLocalName, toNodeId, optional bitIndex]
  const pendingReads: { sigName: string; toNodeId: string; bitIndex?: number }[] = [];

  const addDriver = (sigName: string, nodeId: string, bitIndex?: number) => {
    let set = signalDriver.get(sigName);
    if (!set) {
      set = new Set();
      signalDriver.set(sigName, set);
    }
    set.add(nodeId);
    if (bitIndex !== undefined) {
      indexedDriver.set(`${sigName}[${bitIndex}]`, nodeId);
    }
  };

  // 1. Create Port Nodes
  for (const sig of instance.signals.values()) {
    if (!sig.isPort) continue;
    const width = typeBitWidth(sig.type);
    if (sig.direction === 'in' || sig.direction === 'inout') {
      const nodeId = `port_in_${sig.name.toLowerCase()}`;
      nodes.push({
        id: nodeId,
        kind: 'input_port',
        label: sig.name,
        sublabel: sig.isClock ? 'CLK' : sig.isReset ? 'RST' : width > 1 ? `[${width - 1}:0]` : '1-bit',
        signalPath: sig.path,
        width,
        x: 0,
        y: 0,
        w: isXilinx ? 88 : 108,
        h: isXilinx ? 26 : 34,
        inputs: [],
        outputs: [sig.name],
      });
      addDriver(sig.name.toLowerCase(), nodeId);
    }
    if (sig.direction === 'out' || sig.direction === 'buffer' || sig.direction === 'inout') {
      const nodeId = `port_out_${sig.name.toLowerCase()}`;
      nodes.push({
        id: nodeId,
        kind: 'output_port',
        label: sig.name,
        sublabel: width > 1 ? `[${width - 1}:0]` : '1-bit',
        signalPath: sig.path,
        width,
        x: 0,
        y: 0,
        w: isXilinx ? 92 : 110,
        h: isXilinx ? 26 : 34,
        inputs: [sig.name],
        outputs: [],
      });
      pendingReads.push({ sigName: sig.name.toLowerCase(), toNodeId: nodeId });
    }
  }

  // 2. Create Child Submodule Nodes
  for (const child of instance.children) {
    const nodeId = `sub_${child.instanceName.toLowerCase()}`;
    const inPorts: string[] = [];
    const outPorts: string[] = [];

    for (const sig of child.signals.values()) {
      if (!sig.isPort) continue;
      if (sig.direction === 'in') inPorts.push(sig.name);
      else outPorts.push(sig.name);
    }

    const rowCount = Math.max(inPorts.length, outPorts.length, 2);
    nodes.push({
      id: nodeId,
      kind: 'submodule',
      label: child.instanceName,
      sublabel: child.entityName,
      childInstancePath: child.path,
      x: 0,
      y: 0,
      w: 185,
      h: Math.max(72, 38 + rowCount * 15),
      inputs: inPorts,
      outputs: outPorts,
    });

    // Connect parent signals via portBindings
    for (const pb of instance.portBindings) {
      if (!pb.childSignalPath.toLowerCase().startsWith(child.path.toLowerCase() + '.')) continue;
      if (pb.direction === 'in' || pb.direction === 'inout') {
        if (pb.parentExpr !== 'open') {
          const bitIdx = extractConstBitIndexFromExpr(pb.parentExpr);
          const ids = new Set<string>();
          collectExprIds(pb.parentExpr, ids);
          for (const id of ids) {
            if (instance.signals.has(id)) {
              pendingReads.push({
                sigName: id,
                toNodeId: nodeId,
                bitIndex:
                  pb.parentExpr.kind === 'index' &&
                    pb.parentExpr.target.kind === 'id' &&
                    pb.parentExpr.target.name.toLowerCase() === id
                    ? bitIdx
                    : undefined,
              });
            }
          }
        }
      }
      if (pb.direction === 'out' || pb.direction === 'buffer' || pb.direction === 'inout') {
        if (pb.parentTarget) {
          const root = rootTargetName(pb.parentTarget);
          const bitIdx = extractConstBitIndexFromTarget(pb.parentTarget);
          if (instance.signals.has(root)) {
            addDriver(root, nodeId, bitIdx);
          }
        }
      }
    }
  }

  // 3. Create RTL Logic Nodes from Concurrent Statements
  let stmtCounter = 0;
  for (const st of instance.stmts) {
    if (st.kind === 'instantiation') continue;
    stmtCounter++;

    if (st.kind === 'signal_assign') {
      const targetName = rootTargetName(st.target);
      const reads = new Set<string>();
      collectExprIds(st.value, reads);
      const { kind: baseKind, sublabel } = classifyAssignExpr(st.value);
      const targetSig = instance.signals.get(targetName);
      const sigWidth = targetSig ? typeBitWidth(targetSig.type) : 1;
      const nodeId = `rtl_${stmtCounter}_${targetName}`;
      const localInputs = Array.from(reads).filter((r) => instance.signals.has(r));

      if (isXilinx) {
        let xKind: SchematicNodeKind = 'lut';
        let inPins = makeLutPins(localInputs);
        let xLabel = `LUT${inPins.length}`;
        let outPins = ['O'];
        let mult: number | undefined = sigWidth > 1 ? sigWidth : undefined;
        let w = 104;
        let h = Math.max(54, 24 + inPins.length * 18);
        let truthTable: LutTruthTable | undefined;

        if (st.value.kind === 'unary' && st.value.op === 'not') {
          xKind = 'inv';
          xLabel = 'INV';
          inPins = [{ name: 'I' }];
          w = 84;
          h = 46;
          truthTable = computeTruthTableForExpr(st.value, localInputs, instance);
        } else if (baseKind === 'alu_op') {
          xKind = 'carry4';
          xLabel = 'CARRY4';
          inPins = [
            { name: 'CI', constVal: '0' },
            { name: 'CYINIT', constVal: '0' },
            { name: 'DI', constVal: '0x1' },
            { name: 'S' },
          ];
          outPins = ['CO', 'O'];
          mult = undefined;
          w = 130;
          h = 94;
        } else {
          truthTable = computeTruthTableForExpr(st.value, localInputs, instance);
        }

        nodes.push({
          id: nodeId,
          kind: xKind,
          label: xLabel,
          sublabel: targetName,
          description: getPrimitiveDescription(xKind, inPins.length),
          signalPath: targetSig?.path,
          width: sigWidth,
          multiplier: mult,
          inPins,
          outPins,
          truthTable,
          x: 0,
          y: 0,
          w,
          h,
          inputs: localInputs,
          outputs: [targetName],
        });
      } else {
        nodes.push({
          id: nodeId,
          kind: baseKind,
          label: st.label ?? targetName,
          sublabel,
          description: getPrimitiveDescription(baseKind, localInputs.length),
          signalPath: targetSig?.path,
          truthTable: computeTruthTableForExpr(st.value, localInputs, instance),
          x: 0,
          y: 0,
          w: 146,
          h: 54,
          inputs: localInputs,
          outputs: [targetName],
        });
      }
      addDriver(targetName, nodeId, extractConstBitIndexFromTarget(st.target));
      const rhsBitIdx = extractConstBitIndexFromExpr(st.value);
      reads.forEach((r) => {
        if (instance.signals.has(r)) {
          pendingReads.push({
            sigName: r,
            toNodeId: nodeId,
            bitIndex:
              st.value.kind === 'index' &&
                st.value.target.kind === 'id' &&
                st.value.target.name.toLowerCase() === r
                ? rhsBitIdx
                : undefined,
          });
        }
      });
    } else if (st.kind === 'cond_assign' || st.kind === 'select_assign') {
      const targetName = rootTargetName(st.target);
      const reads = new Set<string>();
      if (st.kind === 'cond_assign') {
        st.branches.forEach((b) => {
          collectExprIds(b.value, reads);
          if (b.cond) collectExprIds(b.cond, reads);
        });
      } else {
        collectExprIds(st.selector, reads);
        st.branches.forEach((b) => collectExprIds(b.value, reads));
      }
      const targetSig = instance.signals.get(targetName);
      const sigWidth = targetSig ? typeBitWidth(targetSig.type) : 1;
      const localInputs = Array.from(reads).filter((r) => instance.signals.has(r) && r !== targetName);
      const nodeId = `mux_${stmtCounter}_${targetName}`;

      const isLatch =
        st.kind === 'cond_assign' &&
        st.branches.some((b) => !b.cond && exprReferencesName(b.value, targetName));

      if (isXilinx) {
        if (isLatch) {
          nodes.push({
            id: nodeId,
            kind: 'ldce',
            label: `${targetName} : LDCE`,
            sublabel: 'Xilinx Latch',
            description: getPrimitiveDescription('ldce'),
            signalPath: targetSig?.path,
            width: sigWidth,
            multiplier: sigWidth > 1 ? sigWidth : undefined,
            inPins: [
              { name: 'G' },
              { name: 'GE', constVal: '1' },
              { name: 'D' },
              { name: 'CLR', constVal: '0' },
            ],
            outPins: ['Q'],
            x: 0,
            y: 0,
            w: 132,
            h: 94,
            inputs: localInputs,
            outputs: [targetName],
          });
        } else {
          const inPins = makeLutPins(localInputs);
          const tt =
            st.kind === 'cond_assign'
              ? computeTruthTableForCond(st.branches, localInputs, instance)
              : undefined;
          nodes.push({
            id: nodeId,
            kind: 'lut',
            label: `LUT${inPins.length}`,
            sublabel: targetName,
            description: getPrimitiveDescription('lut', inPins.length),
            signalPath: targetSig?.path,
            width: sigWidth,
            multiplier: sigWidth > 1 ? sigWidth : undefined,
            inPins,
            outPins: ['O'],
            truthTable: tt,
            x: 0,
            y: 0,
            w: 104,
            h: Math.max(54, 24 + inPins.length * 18),
            inputs: localInputs,
            outputs: [targetName],
          });
        }
      } else {
        nodes.push({
          id: nodeId,
          kind: 'mux',
          label: st.label ?? `${targetName}_mux`,
          sublabel: st.kind === 'select_assign' ? 'SELECT MUX' : 'COND MUX',
          signalPath: targetSig?.path,
          x: 0,
          y: 0,
          w: 150,
          h: 58,
          inputs: Array.from(reads).filter((r) => instance.signals.has(r)),
          outputs: [targetName],
        });
      }
      addDriver(targetName, nodeId, extractConstBitIndexFromTarget(st.target));
      reads.forEach((r) => {
        if (instance.signals.has(r)) pendingReads.push({ sigName: r, toNodeId: nodeId });
      });
    } else if (st.kind === 'process') {
      const driven = new Set<string>();
      const reads = new Set<string>();
      const { hasClock, hasFsm, hasAlu } = analyzeSeqStmts(st.stmts, driven, reads, instance);
      if (Array.isArray(st.sensitivity)) {
        st.sensitivity.forEach((s) => reads.add(s.toLowerCase()));
      }
      const drivenArr = Array.from(driven);
      const primaryOut = drivenArr[0];
      const primarySig = primaryOut ? instance.signals.get(primaryOut) : undefined;
      const sigWidth = primarySig ? typeBitWidth(primarySig.type) : 1;
      const localInputs = Array.from(reads).filter((r) => instance.signals.has(r) && !driven.has(r));
      const nodeId = `proc_${stmtCounter}_${st.label ?? primaryOut ?? 'proc'}`;

      if (isXilinx && hasClock) {
        nodes.push({
          id: nodeId,
          kind: 'fdre',
          label: `${primaryOut ?? 'reg'} : FDRE`,
          sublabel: hasFsm ? 'FSM Reg' : 'Flip-Flop',
          description: getPrimitiveDescription('fdre'),
          signalPath: primarySig?.path,
          width: sigWidth,
          multiplier: sigWidth > 1 ? sigWidth : undefined,
          inPins: [
            { name: 'C' },
            { name: 'CE', constVal: '1' },
            { name: 'D' },
            { name: 'R' },
          ],
          outPins: ['Q'],
          x: 0,
          y: 0,
          w: 136,
          h: 96,
          inputs: localInputs,
          outputs: drivenArr,
        });
      } else if (isXilinx && !hasClock) {
        if (hasAlu) {
          nodes.push({
            id: nodeId,
            kind: 'carry4',
            label: 'CARRY4',
            sublabel: primaryOut ?? 'ALU',
            description: getPrimitiveDescription('carry4'),
            signalPath: primarySig?.path,
            width: sigWidth,
            inPins: [
              { name: 'CI', constVal: '0' },
              { name: 'CYINIT', constVal: '0' },
              { name: 'DI', constVal: '0x1' },
              { name: 'S' },
            ],
            outPins: ['CO', 'O'],
            x: 0,
            y: 0,
            w: 130,
            h: 94,
            inputs: localInputs,
            outputs: drivenArr,
          });
        } else {
          const inPins = makeLutPins(localInputs);
          nodes.push({
            id: nodeId,
            kind: 'lut',
            label: `LUT${inPins.length}`,
            sublabel: primaryOut ?? 'COMB',
            description: getPrimitiveDescription('lut', inPins.length),
            signalPath: primarySig?.path,
            width: sigWidth,
            multiplier: sigWidth > 1 ? sigWidth : undefined,
            inPins,
            outPins: ['O'],
            x: 0,
            y: 0,
            w: 108,
            h: Math.max(58, 24 + inPins.length * 18),
            inputs: localInputs,
            outputs: drivenArr,
          });
        }
      } else {
        const kind: SchematicNodeKind = hasFsm
          ? 'fsm_block'
          : hasClock
            ? 'dff'
            : hasAlu
              ? 'alu_op'
              : 'comb_block';
        const label = st.label ?? (hasFsm ? 'FSM_PROC' : hasClock ? `REG_${primaryOut ?? stmtCounter}` : `COMB_${primaryOut ?? stmtCounter}`);
        const sublabel = hasFsm
          ? hasClock
            ? 'SYNC FSM'
            : 'COMB FSM'
          : hasClock
            ? `DFF (${drivenArr.length} sig)`
            : hasAlu
              ? 'ALU / LOGIC'
              : 'COMB PROC';

        nodes.push({
          id: nodeId,
          kind,
          label,
          sublabel,
          signalPath: primarySig?.path,
          x: 0,
          y: 0,
          w: 168,
          h: Math.max(60, 40 + Math.min(4, drivenArr.length) * 14),
          inputs: localInputs,
          outputs: drivenArr,
        });
      }

      for (const d of driven) {
        addDriver(d, nodeId);
      }
      for (const r of reads) {
        if (instance.signals.has(r)) {
          pendingReads.push({ sigName: r, toNodeId: nodeId });
        }
      }
    }
  }

  // 4. Build Deduplicated Edges
  const seenEdges = new Set<string>();
  for (const req of pendingReads) {
    const exactDriver =
      req.bitIndex !== undefined ? indexedDriver.get(`${req.sigName}[${req.bitIndex}]`) : undefined;
    const drivers = exactDriver
      ? [exactDriver]
      : Array.from(signalDriver.get(req.sigName) ?? []);
    if (drivers.length === 0) continue;

    const sig = instance.signals.get(req.sigName);
    const width = req.bitIndex !== undefined ? 1 : sig ? typeBitWidth(sig.type) : 1;
    const baseName = sig?.name ?? req.sigName;
    const label = req.bitIndex !== undefined ? `${baseName}(${req.bitIndex})` : baseName;

    for (const fromNode of drivers) {
      if (fromNode === req.toNodeId) continue;
      const edgeKey = `${fromNode}::${req.toNodeId}::${req.sigName}::${req.bitIndex ?? 'all'}`;
      if (seenEdges.has(edgeKey)) continue;
      seenEdges.add(edgeKey);

      edges.push({
        id: `e_${edges.length}_${req.sigName}`,
        fromNode,
        toNode: req.toNodeId,
        signalPath: sig?.path,
        label,
        width,
        points: [],
      });
    }
  }

  // 5. Dagre LR Layout + Pin-Anchored Orthogonal Channel Routing
  const g = new dagre.graphlib.Graph({ multigraph: true });
  g.setGraph({
    rankdir: 'LR',
    nodesep: 64,
    ranksep: 155,
    marginx: 60,
    marginy: 50,
  });
  g.setDefaultEdgeLabel(() => ({}));

  for (const n of nodes) {
    g.setNode(n.id, { width: n.w, height: n.h });
  }
  for (const e of edges) {
    g.setEdge(e.fromNode, e.toNode, { label: e.label }, e.id);
  }

  dagre.layout(g);

  for (const n of nodes) {
    const pos = g.node(n.id);
    if (pos) {
      n.x = pos.x - n.w / 2;
      n.y = pos.y - n.h / 2;
    }
  }

  const routedBounds = routeSchematicEdges(nodes, edges);

  const criticalPath = computeCriticalPath(nodes, edges);
  const utilization = computeUtilization(instance, nodes);

  return {
    instancePath: instance.path,
    entityName: instance.entityName,
    target,
    utilization,
    nodes,
    edges,
    width: routedBounds.width,
    height: routedBounds.height,
    criticalPath,
  };
}

function getPinY(node: SchematicNode, pinIdx: number, totalPins: number): number {
  return node.y + ((pinIdx + 1) * node.h) / (totalPins + 1);
}

function getNetKey(e: SchematicEdge): string {
  return `${e.fromNode}::${e.fromPin ?? 'OUT'}::${e.label}`;
}

interface PlacedSeg {
  netKey: string;
  fromPinKey: string;
  toPinKey: string;
  isPortExitStem: boolean;
  isPortEntryStem: boolean;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  isHoriz: boolean;
}

function simplifyOrthogonal(pts: { x: number; y: number }[]): { x: number; y: number }[] {
  if (pts.length <= 2) return pts;
  const deduped: { x: number; y: number }[] = [];
  for (const p of pts) {
    const prev = deduped[deduped.length - 1];
    if (!prev || Math.abs(prev.x - p.x) > 0.25 || Math.abs(prev.y - p.y) > 0.25) {
      deduped.push({ x: p.x, y: p.y });
    }
  }
  const out: { x: number; y: number }[] = [];
  for (const p of deduped) {
    if (out.length >= 2) {
      const a = out[out.length - 2];
      const b = out[out.length - 1];
      const sameX = Math.abs(a.x - b.x) < 0.5 && Math.abs(b.x - p.x) < 0.5;
      const sameY = Math.abs(a.y - b.y) < 0.5 && Math.abs(b.y - p.y) < 0.5;
      if (sameX || sameY) {
        out[out.length - 1] = p;
        continue;
      }
    }
    out.push(p);
  }
  return out;
}

function toSegments(
  netKey: string,
  pts: { x: number; y: number }[],
  fromPinKey: string,
  toPinKey: string,
  x0: number,
  y0: number,
  x1: number,
  y1: number
): PlacedSeg[] {
  const segs: PlacedSeg[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = Math.abs(b.x - a.x);
    const dy = Math.abs(b.y - a.y);
    if (dx < 0.5 && dy < 0.5) continue;
    const isHoriz = dy <= dx;
    const yMid = (a.y + b.y) / 2;
    const minXSeg = Math.min(a.x, b.x);
    const maxXSeg = Math.max(a.x, b.x);
    const isPortExitStem = isHoriz && Math.abs(yMid - y0) < 1 && minXSeg <= x0 + 1;
    const isPortEntryStem = isHoriz && Math.abs(yMid - y1) < 1 && maxXSeg >= x1 - 1;
    segs.push({
      netKey,
      fromPinKey,
      toPinKey,
      isPortExitStem,
      isPortEntryStem,
      x1: a.x,
      y1: a.y,
      x2: b.x,
      y2: b.y,
      isHoriz,
    });
  }
  return segs;
}

function hasCollinearOverlap(
  seg: PlacedSeg,
  placed: PlacedSeg[],
  horizTol = 7,
  vertTol = 12
): boolean {
  const sMin = seg.isHoriz ? Math.min(seg.x1, seg.x2) : Math.min(seg.y1, seg.y2);
  const sMax = seg.isHoriz ? Math.max(seg.x1, seg.x2) : Math.max(seg.y1, seg.y2);
  const sConst = seg.isHoriz ? (seg.y1 + seg.y2) / 2 : (seg.x1 + seg.x2) / 2;
  const tol = seg.isHoriz ? horizTol : vertTol;

  for (const o of placed) {
    if (o.netKey === seg.netKey || o.isHoriz !== seg.isHoriz) continue;
    if (seg.isHoriz && o.isHoriz) {
      if (seg.isPortExitStem && o.isPortExitStem && seg.fromPinKey === o.fromPinKey) continue;
      if (seg.isPortEntryStem && o.isPortEntryStem && seg.toPinKey === o.toPinKey) continue;
    }
    const oConst = o.isHoriz ? (o.y1 + o.y2) / 2 : (o.x1 + o.x2) / 2;
    if (Math.abs(sConst - oConst) >= tol) continue;
    const oMin = o.isHoriz ? Math.min(o.x1, o.x2) : Math.min(o.y1, o.y2);
    const oMax = o.isHoriz ? Math.max(o.x1, o.x2) : Math.max(o.y1, o.y2);
    if (Math.min(sMax, oMax) - Math.max(sMin, oMin) > -4) {
      return true;
    }
  }
  return false;
}

function countCrossings(seg: PlacedSeg, placed: PlacedSeg[]): number {
  let count = 0;
  const hMinX = Math.min(seg.x1, seg.x2);
  const hMaxX = Math.max(seg.x1, seg.x2);
  const hMinY = Math.min(seg.y1, seg.y2);
  const hMaxY = Math.max(seg.y1, seg.y2);

  for (const o of placed) {
    if (o.netKey === seg.netKey || o.isHoriz === seg.isHoriz) continue;
    if (seg.isHoriz) {
      const hy = (seg.y1 + seg.y2) / 2;
      const vx = (o.x1 + o.x2) / 2;
      const vyMin = Math.min(o.y1, o.y2);
      const vyMax = Math.max(o.y1, o.y2);
      if (vx > hMinX + 2 && vx < hMaxX - 2 && hy > vyMin + 2 && hy < vyMax - 2) {
        count++;
      }
    } else {
      const vx = (seg.x1 + seg.x2) / 2;
      const hy = (o.y1 + o.y2) / 2;
      const hxMin = Math.min(o.x1, o.x2);
      const hxMax = Math.max(o.x1, o.x2);
      if (vx > hxMin + 2 && vx < hxMax - 2 && hy > hMinY + 2 && hy < hMaxY - 2) {
        count++;
      }
    }
  }
  return count;
}

function nearVerticalTrunk(
  x: number,
  yMin: number,
  yMax: number,
  placed: PlacedSeg[],
  minDist = 14
): boolean {
  for (const o of placed) {
    if (o.isHoriz) continue;
    const ox = (o.x1 + o.x2) / 2;
    if (Math.abs(ox - x) >= minDist) continue;
    const oMin = Math.min(o.y1, o.y2);
    const oMax = Math.max(o.y1, o.y2);
    if (Math.min(yMax, oMax) - Math.max(yMin, oMin) > -4) {
      return true;
    }
  }
  return false;
}

function rectIntersectsSegment(
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  pad = 10
): boolean {
  const minX = Math.min(x1, x2);
  const maxX = Math.max(x1, x2);
  const minY = Math.min(y1, y2);
  const maxY = Math.max(y1, y2);
  return (
    maxX > rx - pad &&
    minX < rx + rw + pad &&
    maxY > ry - pad &&
    minY < ry + rh + pad
  );
}

function pathHitsAnyNode(
  pts: { x: number; y: number }[],
  nodes: SchematicNode[],
  fromId: string,
  toId: string
): boolean {
  for (const n of nodes) {
    if (n.id === fromId || n.id === toId) continue;
    for (let i = 0; i < pts.length - 1; i++) {
      if (
        rectIntersectsSegment(
          n.x,
          n.y,
          n.w,
          n.h,
          pts[i].x,
          pts[i].y,
          pts[i + 1].x,
          pts[i + 1].y,
          9
        )
      ) {
        return true;
      }
    }
  }
  return false;
}

function routeSchematicEdges(
  nodes: SchematicNode[],
  edges: SchematicEdge[]
): { width: number; height: number } {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const inEdgesByNode = new Map<string, SchematicEdge[]>();
  const outEdgesByNode = new Map<string, SchematicEdge[]>();

  for (const e of edges) {
    const inArr = inEdgesByNode.get(e.toNode) ?? [];
    inArr.push(e);
    inEdgesByNode.set(e.toNode, inArr);

    const outArr = outEdgesByNode.get(e.fromNode) ?? [];
    outArr.push(e);
    outEdgesByNode.set(e.fromNode, outArr);
  }

  // Sort edges by partner Y coordinate so wires don't unnecessarily cross
  for (const [, arr] of inEdgesByNode) {
    arr.sort((a, b) => {
      const na = nodeMap.get(a.fromNode);
      const nb = nodeMap.get(b.fromNode);
      return (na?.y ?? 0) - (nb?.y ?? 0);
    });
  }
  for (const [, arr] of outEdgesByNode) {
    arr.sort((a, b) => {
      const na = nodeMap.get(a.toNode);
      const nb = nodeMap.get(b.toNode);
      return (na?.y ?? 0) - (nb?.y ?? 0);
    });
  }

  // Assign exact input & output pin anchors
  const edgeAnchors = new Map<string, { x0: number; y0: number; x1: number; y1: number }>();

  const computeAnchors = () => {
    edgeAnchors.clear();
    for (const n of nodes) {
      const outArr = outEdgesByNode.get(n.id) ?? [];
      const inArr = inEdgesByNode.get(n.id) ?? [];
      const pinConns: NonNullable<SchematicNode['pinConnections']> = [];

      // Outgoing anchor coordinates
      outArr.forEach((e, idx) => {
        let x0 = n.x + n.w;
        let y0 = n.y + n.h / 2;
        let pinName = 'OUT';

        if (n.kind === 'input_port') {
          x0 = n.x + n.w;
          y0 = n.y + n.h / 2;
          pinName = n.label;
        } else if (n.outPins && n.outPins.length > 0) {
          const pIdx =
            n.outPins.length === 1
              ? 0
              : /carry|co/i.test(e.label)
                ? 0
                : Math.min(idx, n.outPins.length - 1);
          x0 = n.x + n.w + 6;
          y0 = getPinY(n, pIdx, n.outPins.length);
          pinName = n.outPins[pIdx];
        } else if (outArr.length > 1) {
          const usableTop = n.kind === 'submodule' ? 24 : 10;
          const spanH = Math.max(12, n.h - usableTop - 8);
          y0 = n.y + usableTop + ((idx + 0.5) * spanH) / outArr.length;
          pinName = e.label;
        }
        e.fromPin = pinName;
        const cur = edgeAnchors.get(e.id) ?? { x0: 0, y0: 0, x1: 0, y1: 0 };
        cur.x0 = x0;
        cur.y0 = y0;
        edgeAnchors.set(e.id, cur);
        pinConns.push({ pin: pinName, net: e.label, dir: 'out', signalPath: e.signalPath });
      });

      // Incoming anchor coordinates
      const usedPrimPins = new Set<number>();
      inArr.forEach((e, idx) => {
        let x1 = n.x;
        let y1 = n.y + n.h / 2;
        let pinName = 'IN';

        if (n.kind === 'output_port') {
          x1 = n.x;
          y1 = n.y + n.h / 2;
          pinName = n.label;
        } else if (n.inPins && n.inPins.length > 0) {
          let pIdx = -1;
          if (n.kind === 'fdre') {
            if (/clk|clock/i.test(e.label) && !usedPrimPins.has(0)) pIdx = 0;
            else if (/rst|reset/i.test(e.label) && !usedPrimPins.has(3)) pIdx = 3;
            else if (!usedPrimPins.has(2)) pIdx = 2;
          } else if (n.kind === 'ldce') {
            if (/gate|btn|en|clk/i.test(e.label) && !usedPrimPins.has(0)) pIdx = 0;
            else if (!usedPrimPins.has(2)) pIdx = 2;
          } else if (n.kind === 'carry4') {
            if (!usedPrimPins.has(3)) pIdx = 3;
          } else {
            // LUT / INV: match input index if available
            const base = e.label.replace(/\(.*\)$/, '').toLowerCase();
            const matchIdx = n.inputs.indexOf(base);
            if (matchIdx >= 0 && matchIdx < n.inPins.length && !usedPrimPins.has(matchIdx)) {
              pIdx = matchIdx;
            }
          }
          if (pIdx === -1) {
            pIdx = n.inPins.findIndex((p, i) => p.constVal === undefined && !usedPrimPins.has(i));
          }
          if (pIdx === -1) {
            pIdx = Math.min(idx, n.inPins.length - 1);
          }
          usedPrimPins.add(pIdx);
          x1 = n.x - 6;
          y1 = getPinY(n, pIdx, n.inPins.length);
          pinName = n.inPins[pIdx].name;
        } else if (inArr.length > 1) {
          const usableTop = n.kind === 'submodule' ? 24 : 10;
          const spanH = Math.max(12, n.h - usableTop - 8);
          y1 = n.y + usableTop + ((idx + 0.5) * spanH) / inArr.length;
          pinName = e.label;
        }

        e.toPin = pinName;
        const cur = edgeAnchors.get(e.id) ?? { x0: 0, y0: 0, x1: 0, y1: 0 };
        cur.x1 = x1;
        cur.y1 = y1;
        edgeAnchors.set(e.id, cur);
        pinConns.push({ pin: pinName, net: e.label, dir: 'in', signalPath: e.signalPath });
      });

      if (pinConns.length > 0) {
        n.pinConnections = pinConns;
      } else {
        delete n.pinConnections;
      }
    }
  };

  // First pass to compute target pin Y positions for port alignment
  computeAnchors();

  // Align input ports with their destination pin Ys while preserving minimum gaps & avoiding accidental collinearity
  const inputPorts = nodes
    .filter((n) => n.kind === 'input_port')
    .sort((a, b) => a.y - b.y);
  if (inputPorts.length > 0) {
    inputPorts.forEach((p, idx) => {
      const outs = outEdgesByNode.get(p.id) ?? [];
      const y1s = outs
        .map((e) => edgeAnchors.get(e.id)?.y1)
        .filter((y): y is number => y !== undefined)
        .sort((a, b) => a - b);
      if (y1s.length === 0) return;
      const curCenter = p.y + p.h / 2;
      let targetCenter = y1s[Math.floor(y1s.length / 2)];
      if (idx === 0) {
        targetCenter = y1s[0];
      } else if (idx === inputPorts.length - 1) {
        targetCenter = y1s[y1s.length - 1];
      } else {
        targetCenter = y1s.reduce(
          (best, cand) => (Math.abs(cand - curCenter) < Math.abs(best - curCenter) ? cand : best),
          y1s[0]
        );
      }
      p.y = targetCenter - p.h / 2;
    });

    for (let i = 1; i < inputPorts.length; i++) {
      const prev = inputPorts[i - 1];
      const cur = inputPorts[i];
      if (cur.y < prev.y + prev.h + 20) {
        cur.y = prev.y + prev.h + 20;
      }
    }

    // Anti-accidental-collinearity pass against unrelated target pin Ys
    for (let i = 0; i < inputPorts.length; i++) {
      const p = inputPorts[i];
      const unrelatedY1s: number[] = [];
      for (const e of edges) {
        if (e.fromNode === p.id) continue;
        const a = edgeAnchors.get(e.id);
        if (a) unrelatedY1s.push(a.y1);
      }
      const center = p.y + p.h / 2;
      if (unrelatedY1s.some((uy) => Math.abs(center - uy) < 6)) {
        const prev = i > 0 ? inputPorts[i - 1] : null;
        const next = i + 1 < inputPorts.length ? inputPorts[i + 1] : null;
        for (const offset of [10, -10, 14, -14]) {
          const candY = p.y + offset;
          const candCenter = candY + p.h / 2;
          const okPrev = !prev || candY >= prev.y + prev.h + 14;
          const okNext = !next || candY + p.h + 14 <= next.y;
          const okUnrel = unrelatedY1s.every((uy) => Math.abs(candCenter - uy) >= 6);
          if (okPrev && okNext && okUnrel) {
            p.y = candY;
            break;
          }
        }
      }
    }
  }

  // Align output ports with the average y0 of their driving pins
  const outputPorts = nodes
    .filter((n) => n.kind === 'output_port')
    .sort((a, b) => a.y - b.y);
  if (outputPorts.length > 0) {
    for (const p of outputPorts) {
      const ins = inEdgesByNode.get(p.id) ?? [];
      const y0s = ins
        .map((e) => edgeAnchors.get(e.id)?.y0)
        .filter((y): y is number => y !== undefined);
      if (y0s.length > 0) {
        const avgY0 = y0s.reduce((s, v) => s + v, 0) / y0s.length;
        p.y = avgY0 - p.h / 2;
      }
    }
    for (let i = 1; i < outputPorts.length; i++) {
      const prev = outputPorts[i - 1];
      const cur = outputPorts[i];
      if (cur.y < prev.y + prev.h + 20) {
        cur.y = prev.y + prev.h + 20;
      }
    }
  }

  // Second pass so all anchors reflect the aligned port positions
  computeAnchors();

  // Global node bounds for clean bypass lanes
  let globalMinY = Infinity;
  let globalMaxY = -Infinity;
  let globalMaxX = 480;
  for (const n of nodes) {
    globalMinY = Math.min(globalMinY, n.y);
    globalMaxY = Math.max(globalMaxY, n.y + n.h);
    globalMaxX = Math.max(globalMaxX, n.x + n.w + 60);
  }
  if (!Number.isFinite(globalMinY)) globalMinY = 40;
  if (!Number.isFinite(globalMaxY)) globalMaxY = 300;

  let topLaneCounter = 0;
  let bottomLaneCounter = 0;

  // Group all edges by netKey so fan-out branches share one exit wire and one vertical trunk
  const netGroupsMap = new Map<string, SchematicEdge[]>();
  for (const e of edges) {
    const key = getNetKey(e);
    const list = netGroupsMap.get(key) ?? [];
    list.push(e);
    netGroupsMap.set(key, list);
  }

  const netGroups = Array.from(netGroupsMap.entries()).sort(([, arrA], [, arrB]) => {
    const a0 = edgeAnchors.get(arrA[0].id);
    const b0 = edgeAnchors.get(arrB[0].id);
    const dx = (a0?.x0 ?? 0) - (b0?.x0 ?? 0);
    if (Math.abs(dx) > 1) return dx;
    return (a0?.y0 ?? 0) - (b0?.y0 ?? 0);
  });

  const placed: PlacedSeg[] = [];

  const getPinKeys = (e: SchematicEdge) => ({
    fromPinKey: `${e.fromNode}::${e.fromPin ?? 'OUT'}`,
    toPinKey: `${e.toNode}::${e.toPin ?? 'IN'}`,
  });

  const canRouteCleanly = (
    pts: { x: number; y: number }[],
    e: SchematicEdge,
    netKey: string
  ): boolean => {
    const a = edgeAnchors.get(e.id);
    if (!a) return false;
    const simp = simplifyOrthogonal(pts);
    if (pathHitsAnyNode(simp, nodes, e.fromNode, e.toNode)) return false;
    const { fromPinKey, toPinKey } = getPinKeys(e);
    const segs = toSegments(netKey, simp, fromPinKey, toPinKey, a.x0, a.y0, a.x1, a.y1);
    return segs.every((s) => !hasCollinearOverlap(s, placed));
  };

  const commitEdgePoints = (
    e: SchematicEdge,
    netKey: string,
    pts: { x: number; y: number }[]
  ) => {
    const a = edgeAnchors.get(e.id);
    const simp = simplifyOrthogonal(pts);
    e.points = simp;
    if (!a) return;
    const { fromPinKey, toPinKey } = getPinKeys(e);
    placed.push(...toSegments(netKey, simp, fromPinKey, toPinKey, a.x0, a.y0, a.x1, a.y1));
  };

  netGroups.forEach(([netKey, groupEdges], netIdx) => {
    const forwardEdges: SchematicEdge[] = [];
    const otherEdges: SchematicEdge[] = [];

    for (const e of groupEdges) {
      const a = edgeAnchors.get(e.id);
      if (!a) continue;
      if (a.x1 > a.x0 + 26) {
        forwardEdges.push(e);
      } else {
        otherEdges.push(e);
      }
    }

    if (forwardEdges.length > 0) {
      const refA = edgeAnchors.get(forwardEdges[0].id)!;
      const x0 = refA.x0;
      const y0 = refA.y0;

      const allCollinearStraight = forwardEdges.every((e) => {
        const a = edgeAnchors.get(e.id)!;
        if (Math.abs(a.y1 - y0) >= 0.5) return false;
        const straight = [
          { x: x0, y: y0 },
          { x: a.x1, y: a.y1 },
        ];
        return canRouteCleanly(straight, e, netKey);
      });

      if (allCollinearStraight) {
        for (const e of forwardEdges) {
          const a = edgeAnchors.get(e.id)!;
          commitEdgePoints(e, netKey, [
            { x: x0, y: y0 },
            { x: a.x1, y: a.y1 },
          ]);
        }
      } else {
        const minX1 = Math.min(...forwardEdges.map((e) => edgeAnchors.get(e.id)!.x1));
        const chanStart = x0 + 20;
        const chanEnd = minX1 - 20;
        const candidates: number[] = [];

        if (chanEnd >= chanStart) {
          for (let tx = chanStart; tx <= chanEnd; tx += 14) {
            candidates.push(Math.round(tx));
          }
          const mid = Math.round((x0 + minX1) / 2);
          if (!candidates.includes(mid)) candidates.push(mid);
        }
        for (const f of [0.25, 0.4, 0.55, 0.7, 0.82]) {
          const tx = Math.round(x0 + (minX1 - x0) * f);
          if (tx > x0 + 6 && tx < minX1 - 6 && !candidates.includes(tx)) {
            candidates.push(tx);
          }
        }
        if (candidates.length === 0) {
          candidates.push(Math.round((x0 + minX1) / 2));
        }

        const preferredFrac = 0.28 + (netIdx % 5) * 0.11;
        const preferredX = x0 + (minX1 - x0) * preferredFrac;

        const ysAll = [y0, ...forwardEdges.map((e) => edgeAnchors.get(e.id)!.y1)];
        const minY = Math.min(...ysAll);
        const maxY = Math.max(...ysAll);

        let bestTrunkX = candidates[0];
        let bestScore = Infinity;

        for (const candX of candidates) {
          let score = 0;
          const groupFromPinKey = `${forwardEdges[0].fromNode}::${forwardEdges[0].fromPin ?? 'OUT'}`;
          const trunkSegs: PlacedSeg[] = [
            {
              netKey,
              fromPinKey: groupFromPinKey,
              toPinKey: '',
              isPortExitStem: true,
              isPortEntryStem: false,
              x1: x0,
              y1: y0,
              x2: candX,
              y2: y0,
              isHoriz: true,
            },
          ];
          if (Math.abs(maxY - minY) >= 0.5) {
            trunkSegs.push({
              netKey,
              fromPinKey: groupFromPinKey,
              toPinKey: '',
              isPortExitStem: false,
              isPortEntryStem: false,
              x1: candX,
              y1: minY,
              x2: candX,
              y2: maxY,
              isHoriz: false,
            });
          }

          for (const e of forwardEdges) {
            const a = edgeAnchors.get(e.id)!;
            const zPts =
              Math.abs(a.y1 - y0) < 0.5
                ? [
                    { x: x0, y: y0 },
                    { x: a.x1, y: a.y1 },
                  ]
                : [
                    { x: x0, y: y0 },
                    { x: candX, y: y0 },
                    { x: candX, y: a.y1 },
                    { x: a.x1, y: a.y1 },
                  ];
            if (pathHitsAnyNode(zPts, nodes, e.fromNode, e.toNode)) {
              score += 1_000_000;
            }
            if (Math.abs(a.x1 - candX) >= 0.5) {
              trunkSegs.push({
                netKey,
                fromPinKey: groupFromPinKey,
                toPinKey: `${e.toNode}::${e.toPin ?? 'IN'}`,
                isPortExitStem: Math.abs(a.y1 - y0) < 0.5,
                isPortEntryStem: true,
                x1: candX,
                y1: a.y1,
                x2: a.x1,
                y2: a.y1,
                isHoriz: true,
              });
            }
          }

          for (const seg of trunkSegs) {
            if (hasCollinearOverlap(seg, placed)) score += 100_000;
            score += 500 * countCrossings(seg, placed);
          }
          if (nearVerticalTrunk(candX, minY, maxY, placed, 14)) {
            score += 40;
          }
          score += 0.1 * Math.abs(candX - preferredX);

          if (score < bestScore) {
            bestScore = score;
            bestTrunkX = candX;
          }
        }

        for (const e of forwardEdges) {
          const a = edgeAnchors.get(e.id)!;
          const zPts =
            Math.abs(a.y1 - y0) < 0.5
              ? [
                  { x: x0, y: y0 },
                  { x: a.x1, y: a.y1 },
                ]
              : [
                  { x: x0, y: y0 },
                  { x: bestTrunkX, y: y0 },
                  { x: bestTrunkX, y: a.y1 },
                  { x: a.x1, y: a.y1 },
                ];

          if (pathHitsAnyNode(zPts, nodes, e.fromNode, e.toNode)) {
            otherEdges.push(e);
            continue;
          }

          if (canRouteCleanly(zPts, e, netKey)) {
            commitEdgePoints(e, netKey, zPts);
            continue;
          }

          // Collinear detour safety net if a Z-segment collides horizontally/vertically
          let foundDetour = false;
          const entryXs: number[] = [];
          for (let ex = a.x1 - 12; ex > bestTrunkX + 10; ex -= 10) {
            entryXs.push(Math.round(ex));
          }
          if (entryXs.length === 0 && a.x1 - 8 > x0 + 8) {
            entryXs.push(Math.round((bestTrunkX + a.x1) / 2));
          }

          outerDetour: for (const dy of [12, -12, 24, -24, 36, -36, 48, -48, 60, -60]) {
            const yDetour = a.y1 + dy;
            for (const entryX of entryXs) {
              const detourPts = [
                { x: x0, y: y0 },
                { x: bestTrunkX, y: y0 },
                { x: bestTrunkX, y: yDetour },
                { x: entryX, y: yDetour },
                { x: entryX, y: a.y1 },
                { x: a.x1, y: a.y1 },
              ];
              if (canRouteCleanly(detourPts, e, netKey)) {
                commitEdgePoints(e, netKey, detourPts);
                foundDetour = true;
                break outerDetour;
              }
            }
          }

          if (!foundDetour) {
            otherEdges.push(e);
          }
        }
      }
    }

    // Individual routing for blocked forward edges or feedback loops (x1 <= x0 + 26)
    otherEdges.forEach((e, oIdx) => {
      const a = edgeAnchors.get(e.id);
      if (!a) return;
      const { x0, y0, x1, y1 } = a;

      if (x1 > x0 + 26) {
        const candMidXs: number[] = [];
        for (let mx = x0 + 18; mx <= x1 - 18; mx += 14) {
          candMidXs.push(Math.round(mx));
        }
        for (const f of [0.5, 0.25, 0.75, 0.35, 0.65]) {
          const mx = Math.round(x0 + (x1 - x0) * f);
          if (!candMidXs.includes(mx)) candMidXs.push(mx);
        }
        for (const midX of candMidXs) {
          const zRoute = [
            { x: x0, y: y0 },
            { x: midX, y: y0 },
            { x: midX, y: y1 },
            { x: x1, y: y1 },
          ];
          if (canRouteCleanly(zRoute, e, netKey)) {
            commitEdgePoints(e, netKey, zRoute);
            return;
          }
        }
      }

      // Bypass route around obstacles or feedback loop using clean top/bottom channel
      const useBottom = x1 <= x0 + 26 || (y0 + y1) / 2 > (globalMinY + globalMaxY) / 2;
      const laneY = useBottom
        ? globalMaxY + 28 + bottomLaneCounter++ * 16
        : globalMinY - 24 - topLaneCounter++ * 16;

      const exitXBase = x0 + 16 + ((netIdx + oIdx) % 4) * 14;
      const entryXBase = x1 - 16 - ((netIdx + oIdx) % 4) * 14;
      let chosenPts = [
        { x: x0, y: y0 },
        { x: exitXBase, y: y0 },
        { x: exitXBase, y: laneY },
        { x: entryXBase, y: laneY },
        { x: entryXBase, y: y1 },
        { x: x1, y: y1 },
      ];

      const { fromPinKey, toPinKey } = getPinKeys(e);
      outerBypass: for (let s = 0; s < 11; s++) {
        const exitX = x0 + 16 + s * 14;
        for (let t = 0; t < 11; t++) {
          const entryX = x1 - 16 - t * 14;
          const candPts = [
            { x: x0, y: y0 },
            { x: exitX, y: y0 },
            { x: exitX, y: laneY },
            { x: entryX, y: laneY },
            { x: entryX, y: y1 },
            { x: x1, y: y1 },
          ];
          const simp = simplifyOrthogonal(candPts);
          if (
            toSegments(netKey, simp, fromPinKey, toPinKey, x0, y0, x1, y1).every(
              (seg) => !hasCollinearOverlap(seg, placed)
            )
          ) {
            chosenPts = candPts;
            break outerBypass;
          }
        }
      }

      commitEdgePoints(e, netKey, chosenPts);
    });
  });

  // Shift downward if any top bypass lane went negative
  let minRoutedY = globalMinY;
  let maxRoutedY = globalMaxY;
  for (const e of edges) {
    for (const p of e.points) {
      minRoutedY = Math.min(minRoutedY, p.y);
      maxRoutedY = Math.max(maxRoutedY, p.y);
    }
  }
  if (minRoutedY < 24) {
    const shiftY = 24 - minRoutedY;
    for (const n of nodes) n.y += shiftY;
    for (const e of edges) {
      for (const p of e.points) p.y += shiftY;
    }
    maxRoutedY += shiftY;
  }

  return {
    width: Math.max(480, globalMaxX),
    height: Math.max(300, maxRoutedY + 45),
  };
}

function computeUtilization(
  instance: ElaboratedInstance,
  localNodes: SchematicNode[]
): UtilizationSummary {
  const sum: UtilizationSummary = { luts: 0, ffs: 0, latches: 0, carry4: 0, ios: 0 };

  for (const sig of instance.signals.values()) {
    if (sig.isPort) sum.ios += typeBitWidth(sig.type);
  }

  const countFromNodes = (inst: ElaboratedInstance, nodesList: SchematicNode[]) => {
    for (const n of nodesList) {
      const mult = n.multiplier ?? 1;
      if (n.kind === 'lut' || n.kind === 'inv' || n.kind === 'gate' || n.kind === 'mux' || n.kind === 'comb_block') {
        sum.luts += mult;
      } else if (n.kind === 'fdre' || n.kind === 'dff' || n.kind === 'fsm_block') {
        sum.ffs += mult;
      } else if (n.kind === 'ldce') {
        sum.latches += mult;
      } else if (n.kind === 'carry4' || n.kind === 'alu_op') {
        sum.carry4 += 1;
      }
    }
    for (const ch of inst.children) {
      const subGraph = buildSchematic(ch, 'xilinx-7');
      sum.luts += subGraph.utilization?.luts ?? 0;
      sum.ffs += subGraph.utilization?.ffs ?? 0;
      sum.latches += subGraph.utilization?.latches ?? 0;
      sum.carry4 += subGraph.utilization?.carry4 ?? 0;
    }
  };

  countFromNodes(instance, localNodes);
  return sum;
}

function computeCriticalPath(
  nodes: SchematicNode[],
  edges: SchematicEdge[]
): CriticalPathResult {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const adj = new Map<string, SchematicEdge[]>();
  for (const e of edges) {
    const arr = adj.get(e.fromNode) ?? [];
    arr.push(e);
    adj.set(e.fromNode, arr);
  }

  // Memoized DAG longest combinational path (registers/DFFs terminate path segment)
  const memo = new Map<
    string,
    { depth: number; nodes: string[]; edges: string[] }
  >();
  const visiting = new Set<string>();

  const dfs = (id: string, isStart: boolean): { depth: number; nodes: string[]; edges: string[] } => {
    const node = nodeMap.get(id);
    if (!node) return { depth: 0, nodes: [], edges: [] };

    // Stop at DFF/FSM/FDRE/LDCE boundary if not the starting node
    if (
      !isStart &&
      (node.kind === 'dff' || node.kind === 'fsm_block' || node.kind === 'fdre' || node.kind === 'ldce')
    ) {
      return { depth: 1, nodes: [id], edges: [] };
    }

    const cacheKey = `${id}:${isStart ? '1' : '0'}`;
    if (memo.has(cacheKey)) return memo.get(cacheKey)!;
    if (visiting.has(id)) return { depth: 0, nodes: [], edges: [] };

    visiting.add(id);
    let best: { depth: number; nodes: string[]; edges: string[] } = {
      depth: node.kind === 'input_port' || node.kind === 'output_port' ? 0 : 1,
      nodes: [id],
      edges: [],
    };

    const weight =
      node.kind === 'input_port' || node.kind === 'output_port'
        ? 0
        : node.kind === 'submodule'
          ? 2
          : 1;

    for (const e of adj.get(id) ?? []) {
      const sub = dfs(e.toNode, false);
      const candDepth = weight + sub.depth;
      if (candDepth > best.depth || (candDepth === best.depth && sub.edges.length + 1 > best.edges.length)) {
        best = {
          depth: candDepth,
          nodes: [id, ...sub.nodes],
          edges: [e.id, ...sub.edges],
        };
      }
    }

    visiting.delete(id);
    memo.set(cacheKey, best);
    return best;
  };

  let globalBest = { depth: 0, nodes: [] as string[], edges: [] as string[] };
  for (const n of nodes) {
    if (
      n.kind === 'input_port' ||
      n.kind === 'dff' ||
      n.kind === 'fsm_block' ||
      n.kind === 'fdre' ||
      n.kind === 'ldce'
    ) {
      const res = dfs(n.id, true);
      if (res.depth > globalBest.depth || (res.depth === globalBest.depth && res.edges.length > globalBest.edges.length)) {
        globalBest = res;
      }
    }
  }

  return {
    depth: globalBest.depth,
    nodeIds: new Set(globalBest.nodes),
    edgeIds: new Set(globalBest.edges),
    pathLabels: globalBest.nodes
      .map((id) => nodeMap.get(id)?.label)
      .filter((x): x is string => Boolean(x)),
  };
}
