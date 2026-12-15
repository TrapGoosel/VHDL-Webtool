import { evalExpr, evalIntConst, EvalScope } from './eval';
import {
  AssignTarget,
  ConcurrentStmt,
  ConsoleLogEntry,
  ElaboratedInstance,
  ElaboratedProject,
  Expr,
  LogicBit,
  SequentialStmt,
  VhdlType,
  VhdlValue,
  WaveformHistory,
} from './types';
import {
  cloneValue,
  coerceValueToType,
  defaultValueForType,
  isLogicHigh,
  isLogicLow,
  resolveBitArrayOffset,
  valuesEqual,
} from './values';

const MAX_DELTAS = 64;
const MAX_WAVEFORM_SAMPLES = 500;
const MAX_LOOP_ITERS = 1000;

interface ProcessRuntime {
  instance: ElaboratedInstance;
  stmt: Extract<ConcurrentStmt, { kind: 'process' }>;
  variables: Map<string, VhdlValue>;
}

export class VhdlSimulator {
  private project: ElaboratedProject;
  private initMode: 'zero' | 'unknown';
  private currentValues = new Map<string, VhdlValue>();
  private prevValues = new Map<string, VhdlValue>();
  private nextValues = new Map<string, VhdlValue>();
  private processRuntimes: ProcessRuntime[] = [];

  public simTimeNs = 0;
  public cycleCount = 0;
  public logs: ConsoleLogEntry[] = [];
  private logSeq = 1;
  public history: WaveformHistory = {
    times: [],
    cycles: [],
    signals: new Map(),
  };

  constructor(project: ElaboratedProject, initMode: 'zero' | 'unknown' = 'zero') {
    this.project = project;
    this.initMode = initMode;
    this.reset(initMode);
  }

  public getInitMode(): 'zero' | 'unknown' {
    return this.initMode;
  }

  public reset(initMode: 'zero' | 'unknown' = this.initMode) {
    this.initMode = initMode;
    this.currentValues.clear();
    this.prevValues.clear();
    this.nextValues.clear();
    this.processRuntimes = [];
    this.simTimeNs = 0;
    this.cycleCount = 0;
    this.logs = [];
    this.history = {
      times: [],
      cycles: [],
      signals: new Map(),
    };

    // Initialize all signals across all instances
    for (const inst of this.project.allInstances) {
      const initScope = this.makeInstanceScope(inst);
      for (const sig of inst.signals.values()) {
        const key = sig.path.toLowerCase();
        let val: VhdlValue;
        if (sig.initExpr) {
          val = coerceValueToType(evalExpr(sig.initExpr, initScope, sig.type), sig.type);
        } else {
          val = defaultValueForType(sig.type, initMode);
        }
        this.currentValues.set(key, cloneValue(val));
        this.prevValues.set(key, cloneValue(val));
        this.history.signals.set(sig.path, []);
      }

      // Initialize process variables
      for (const st of inst.stmts) {
        if (st.kind === 'process') {
          const vars = new Map<string, VhdlValue>();
          for (const v of st.vars) {
            const vType = this.resolveSimpleType(v.typeRef.name, v.typeRef.range, inst);
            for (const n of v.names) {
              const initV = v.initExpr
                ? coerceValueToType(evalExpr(v.initExpr, initScope, vType), vType)
                : defaultValueForType(vType, initMode);
              vars.set(n.toLowerCase(), initV);
            }
          }
          this.processRuntimes.push({ instance: inst, stmt: st, variables: vars });
        }
      }
    }

    // Initial delta stabilization (evaluate all combinational logic & processes)
    this.stabilizeDeltas(new Set(this.project.allSignals.keys()), true);
    this.recordSnapshot();
  }

  private resolveSimpleType(
    name: string,
    range: { left: Expr; dir: 'downto' | 'to'; right: Expr } | undefined,
    inst: ElaboratedInstance
  ): VhdlType {
    const lower = name.toLowerCase();
    if (lower === 'integer' || lower === 'natural') {
      return { kind: 'integer', low: 0, high: 2147483647 };
    }
    if (lower === 'boolean') return { kind: 'boolean' };
    if (lower === 'std_logic' || lower === 'bit') return { kind: 'std_logic' };
    if (lower === 'std_logic_vector' || lower === 'unsigned' || lower === 'signed') {
      const scope = this.makeInstanceScope(inst);
      const l = range ? evalIntConst(range.left, scope) : 7;
      const r = range ? evalIntConst(range.right, scope) : 0;
      return {
        kind: 'vector',
        high: Math.max(l, r),
        low: Math.min(l, r),
        dir: range?.dir ?? 'downto',
        signed: lower === 'signed',
      };
    }
    return inst.types.get(lower) ?? { kind: 'std_logic' };
  }

  public getSignalValue(signalPath: string): VhdlValue | undefined {
    return this.currentValues.get(signalPath.toLowerCase());
  }

  public getAllCurrentValues(): Map<string, VhdlValue> {
    return new Map(this.currentValues);
  }

  public getSnapshotAt(sampleIndex: number): Map<string, VhdlValue> {
    const snap = new Map<string, VhdlValue>();
    if (sampleIndex < 0 || sampleIndex >= this.history.times.length) {
      return this.getAllCurrentValues();
    }
    for (const [path, arr] of this.history.signals) {
      const val = arr[sampleIndex];
      if (val) snap.set(path.toLowerCase(), val);
    }
    return snap;
  }

  public setInput(portName: string, newVal: VhdlValue) {
    const root = this.project.rootInstance;
    if (!root) return;
    const sig = root.signals.get(portName.toLowerCase());
    if (!sig) return;
    const key = sig.path.toLowerCase();
    const coerced = coerceValueToType(newVal, sig.type);
    const old = this.currentValues.get(key);
    this.prevValues.set(key, old ? cloneValue(old) : cloneValue(coerced));
    this.currentValues.set(key, coerced);

    const changed = new Set<string>([key]);
    this.stabilizeDeltas(changed, false);

    // Update current snapshot or append new point if time > 0
    if (this.history.times.length === 0) {
      this.recordSnapshot();
    } else {
      this.simTimeNs += 1;
      this.recordSnapshot();
    }
  }

  public toggleInputBit(portName: string) {
    const root = this.project.rootInstance;
    if (!root) return;
    const sig = root.signals.get(portName.toLowerCase());
    if (!sig) return;
    const cur = this.currentValues.get(sig.path.toLowerCase());
    if (cur?.kind === 'bit') {
      this.setInput(portName, { kind: 'bit', val: isLogicHigh(cur.val) ? '0' : '1' });
    } else if (cur?.kind === 'boolean') {
      this.setInput(portName, { kind: 'boolean', val: !cur.val });
    }
  }

  public stepHalfClock() {
    const root = this.project.rootInstance;
    if (!root) return;

    const topClocks = Array.from(root.signals.values()).filter(
      (s) => s.isPort && s.direction === 'in' && s.isClock
    );
    const changed = new Set<string>();

    let rose = false;
    for (const clk of topClocks) {
      const key = clk.path.toLowerCase();
      const cur = this.currentValues.get(key);
      const nextBit: LogicBit = cur?.kind === 'bit' && isLogicHigh(cur.val) ? '0' : '1';
      if (nextBit === '1') rose = true;
      this.prevValues.set(key, cur ? cloneValue(cur) : { kind: 'bit', val: '0' });
      this.currentValues.set(key, { kind: 'bit', val: nextBit });
      changed.add(key);
    }

    this.simTimeNs += 5;
    if (rose) {
      this.cycleCount += 1;
    }

    if (changed.size > 0) {
      this.stabilizeDeltas(changed, false);
    }
    this.recordSnapshot();
  }

  public stepClock() {
    const root = this.project.rootInstance;
    if (!root) return;

    const topClocks = Array.from(root.signals.values()).filter(
      (s) => s.isPort && s.direction === 'in' && s.isClock
    );

    if (topClocks.length === 0) {
      // Pure combinational design: just re-stabilize and advance cycle counter
      this.simTimeNs += 10;
      this.cycleCount += 1;
      this.stabilizeDeltas(new Set(this.project.allSignals.keys()), true);
      this.recordSnapshot();
      return;
    }

    // Ensure a full rising + falling cycle:
    // If clock is currently '1', step half to '0' first, then '0' -> '1' -> '0'
    const firstClk = this.currentValues.get(topClocks[0].path.toLowerCase());
    if (firstClk?.kind === 'bit' && isLogicHigh(firstClk.val)) {
      this.stepHalfClock(); // to 0
    }
    this.stepHalfClock(); // 0 -> 1 (rising edge)
    this.stepHalfClock(); // 1 -> 0 (falling edge)
  }

  public runCycles(count: number) {
    for (let i = 0; i < count; i++) {
      this.stepClock();
    }
  }

  public executeExternalSeqStatements(
    inst: ElaboratedInstance,
    stmts: SequentialStmt[],
    variables: Map<string, VhdlValue>
  ) {
    this.nextValues.clear();
    this.executeSeqBlock(stmts, inst, variables);
    const changed = new Set<string>();
    for (const [key, nextVal] of this.nextValues) {
      const sigInfo = this.project.allSignals.get(key);
      const cur = this.currentValues.get(key);
      if (cur) this.prevValues.set(key, cloneValue(cur));
      const coerced = sigInfo ? coerceValueToType(nextVal, sigInfo.type) : nextVal;
      if (!cur || !valuesEqual(cur, coerced)) {
        this.currentValues.set(key, coerced);
        changed.add(key);
      }
    }
    this.nextValues.clear();
    if (changed.size > 0) {
      this.stabilizeDeltas(changed, false);
    }
  }

  public toggleTestbenchSignal(inst: ElaboratedInstance, sigName: string, deltaNs: number) {
    const sig = inst.signals.get(sigName.toLowerCase());
    if (!sig) return;
    const key = sig.path.toLowerCase();
    const cur = this.currentValues.get(key);
    const nextBit: LogicBit = cur?.kind === 'bit' && isLogicHigh(cur.val) ? '0' : '1';
    this.prevValues.set(key, cur ? cloneValue(cur) : { kind: 'bit', val: '0' });
    this.currentValues.set(key, { kind: 'bit', val: nextBit });
    this.simTimeNs += deltaNs;
    if (nextBit === '1') this.cycleCount += 1;
    this.stabilizeDeltas(new Set([key]), false);
    this.recordSnapshot();
  }

  public advanceTimeAndSnapshot(deltaNs: number) {
    this.simTimeNs += deltaNs;
    this.recordSnapshot();
  }

  public addLog(severity: ConsoleLogEntry['severity'], source: string, message: string) {
    this.pushLog(severity, source, message);
  }

  public evalIntInInstance(
    inst: ElaboratedInstance,
    expr: Expr,
    vars?: Map<string, VhdlValue>
  ): number {
    return evalIntConst(expr, this.makeInstanceScope(inst, vars));
  }

  public evalBoolInInstance(
    inst: ElaboratedInstance,
    expr: Expr,
    vars?: Map<string, VhdlValue>
  ): boolean {
    return this.isTruthy(evalExpr(expr, this.makeInstanceScope(inst, vars)));
  }

  public loadExternalRun(
    times: number[],
    cycles: number[],
    signalHistories: Map<string, VhdlValue[]>,
    logs: ConsoleLogEntry[],
    finalTimeNs: number,
    finalCycle: number
  ) {
    this.logs = [...logs];
    this.simTimeNs = finalTimeNs;
    this.cycleCount = finalCycle;
    this.history.times = [...times];
    this.history.cycles = [...cycles];
    for (const [path, arr] of signalHistories) {
      this.history.signals.set(path, arr.map((v) => cloneValue(v)));
      const last = arr[arr.length - 1];
      if (last) {
        this.currentValues.set(path.toLowerCase(), cloneValue(last));
      }
    }
  }

  private makeInstanceScope(
    inst: ElaboratedInstance,
    extraLocals?: Map<string, VhdlValue>
  ): EvalScope {
    return {
      getIdentifier: (name: string) => {
        const key = name.toLowerCase();
        if (extraLocals?.has(key)) return extraLocals.get(key);
        const sig = inst.signals.get(key);
        if (sig) return this.currentValues.get(sig.path.toLowerCase());
        return inst.generics.get(key) ?? inst.constants.get(key);
      },
      getPrevIdentifier: (name: string) => {
        const key = name.toLowerCase();
        const sig = inst.signals.get(key);
        if (sig) return this.prevValues.get(sig.path.toLowerCase());
        return undefined;
      },
      getType: (name: string) => inst.types.get(name.toLowerCase()),
      getEnumLiteral: (name: string) => inst.enumLiteralToType.get(name.toLowerCase()),
    };
  }

  private stageSignalWrite(
    inst: ElaboratedInstance,
    target: AssignTarget,
    val: VhdlValue,
    scope: EvalScope
  ) {
    const rootId = this.getRootTargetName(target);
    const sig = inst.signals.get(rootId.toLowerCase());
    if (!sig) return;

    const key = sig.path.toLowerCase();
    const baseVal = cloneValue(
      this.nextValues.get(key) ??
        this.currentValues.get(key) ??
        defaultValueForType(sig.type, this.initMode)
    );

    const updated = this.applyTargetWrite(baseVal, sig.type, target, val, scope);
    this.nextValues.set(key, updated);
  }

  private getRootTargetName(t: AssignTarget): string {
    if (t.kind === 'id') return t.name;
    return this.getRootTargetName(t.target);
  }

  private applyTargetWrite(
    current: VhdlValue,
    sigType: VhdlType,
    target: AssignTarget,
    newVal: VhdlValue,
    scope: EvalScope
  ): VhdlValue {
    if (target.kind === 'id') {
      return coerceValueToType(newVal, sigType);
    }

    if (target.kind === 'index') {
      const idx = evalIntConst(target.index, scope);
      if (target.target.kind === 'id') {
        if (current.kind === 'vector') {
          const off = resolveBitArrayOffset(current.high, current.low, current.dir, idx);
          if (off >= 0 && off < current.bits.length) {
            const bit: LogicBit =
              newVal.kind === 'bit'
                ? newVal.val
                : newVal.kind === 'integer'
                  ? newVal.val !== 0
                    ? '1'
                    : '0'
                  : '0';
            current.bits[off] = bit;
          }
          return current;
        }
        if (current.kind === 'array' && sigType.kind === 'array') {
          const off = resolveBitArrayOffset(current.high, current.low, current.dir, idx);
          if (off >= 0 && off < current.elements.length) {
            current.elements[off] = coerceValueToType(newVal, sigType.elementType);
          }
          return current;
        }
      } else if (current.kind === 'array' && sigType.kind === 'array') {
        // Nested array element bit/slice write e.g. mem(addr)(0)
        const outerIdx = evalIntConst(
          target.target.kind === 'index' ? target.target.index : target.index,
          scope
        );
        const off = resolveBitArrayOffset(current.high, current.low, current.dir, outerIdx);
        if (off >= 0 && off < current.elements.length) {
          current.elements[off] = this.applyTargetWrite(
            current.elements[off],
            sigType.elementType,
            { ...target, target: { kind: 'id', name: '_', span: target.span } },
            newVal,
            scope
          );
        }
      }
      return current;
    }

    if (target.kind === 'slice' && current.kind === 'vector') {
      const l = evalIntConst(target.left, scope);
      const r = evalIntConst(target.right, scope);
      const startOff = resolveBitArrayOffset(current.high, current.low, current.dir, l);
      const endOff = resolveBitArrayOffset(current.high, current.low, current.dir, r);
      const loOff = Math.max(0, Math.min(startOff, endOff));
      const hiOff = Math.min(current.bits.length - 1, Math.max(startOff, endOff));
      const sliceLen = Math.max(0, hiOff - loOff + 1);
      const coerced = coerceValueToType(newVal, {
        kind: 'vector',
        high: sliceLen - 1,
        low: 0,
        dir: target.dir,
      });
      if (coerced.kind === 'vector') {
        for (let k = 0; k < sliceLen; k++) {
          current.bits[loOff + k] = coerced.bits[k] ?? '0';
        }
      }
      return current;
    }

    return current;
  }

  private stabilizeDeltas(initialChanged: Set<string>, forceAll: boolean) {
    let changed = new Set(initialChanged);
    let delta = 0;

    while ((changed.size > 0 || (forceAll && delta === 0)) && delta < MAX_DELTAS) {
      this.nextValues.clear();

      // 1. Propagate parent -> child IN/INOUT port bindings
      for (const inst of this.project.allInstances) {
        const parentScope = this.makeInstanceScope(inst);
        for (const pb of inst.portBindings) {
          if (pb.direction === 'in' || pb.direction === 'inout') {
            if (pb.parentExpr === 'open') continue;
            const childSig = this.project.allSignals.get(pb.childSignalPath.toLowerCase());
            if (!childSig) continue;
            const val = coerceValueToType(
              evalExpr(pb.parentExpr, parentScope, childSig.type),
              childSig.type
            );
            const childKey = pb.childSignalPath.toLowerCase();
            const curChild = this.currentValues.get(childKey);
            if (!curChild || !valuesEqual(curChild, val)) {
              // Immediately reflect port wire propagation and mark changed so child sees edge in this delta
              this.prevValues.set(childKey, curChild ? cloneValue(curChild) : cloneValue(val));
              this.currentValues.set(childKey, val);
              changed.add(childKey);
            }
          }
        }
      }

      // 2. Evaluate concurrent statements (excluding processes, handled below)
      for (const inst of this.project.allInstances) {
        const scope = this.makeInstanceScope(inst);
        for (const st of inst.stmts) {
          if (st.kind === 'signal_assign') {
            const sig = inst.signals.get(this.getRootTargetName(st.target).toLowerCase());
            const val = evalExpr(st.value, scope, sig?.type);
            this.stageSignalWrite(inst, st.target, val, scope);
          } else if (st.kind === 'cond_assign') {
            const sig = inst.signals.get(this.getRootTargetName(st.target).toLowerCase());
            for (const br of st.branches) {
              if (!br.cond || this.isTruthy(evalExpr(br.cond, scope))) {
                const val = evalExpr(br.value, scope, sig?.type);
                this.stageSignalWrite(inst, st.target, val, scope);
                break;
              }
            }
          } else if (st.kind === 'select_assign') {
            const sig = inst.signals.get(this.getRootTargetName(st.target).toLowerCase());
            const selVal = evalExpr(st.selector, scope);
            for (const br of st.branches) {
              const matched = br.choices.some((ch) =>
                ch === 'others' ? true : valuesEqual(selVal, evalExpr(ch, scope))
              );
              if (matched) {
                const val = evalExpr(br.value, scope, sig?.type);
                this.stageSignalWrite(inst, st.target, val, scope);
                break;
              }
            }
          }
        }
      }

      // 3. Evaluate triggered processes (skip testbench `wait`-driven processes)
      for (const proc of this.processRuntimes) {
        const hasWait = proc.stmt.stmts.some((s) => s.kind === 'wait');
        if (hasWait) continue;

        const shouldRun =
          forceAll && delta === 0
            ? true
            : proc.stmt.sensitivity === 'all' ||
              proc.stmt.sensitivity.length === 0 ||
              proc.stmt.sensitivity.some((sName) => {
                const sig = proc.instance.signals.get(sName.toLowerCase());
                return sig ? changed.has(sig.path.toLowerCase()) : false;
              });

        if (shouldRun) {
          this.executeSeqBlock(proc.stmt.stmts, proc.instance, proc.variables);
        }
      }

      // 4. Propagate child -> parent OUT/BUFFER/INOUT port bindings
      for (const inst of this.project.allInstances) {
        const parentScope = this.makeInstanceScope(inst);
        for (const pb of inst.portBindings) {
          if (pb.direction === 'out' || pb.direction === 'buffer' || pb.direction === 'inout') {
            if (!pb.parentTarget) continue;
            const childKey = pb.childSignalPath.toLowerCase();
            const childVal = this.nextValues.get(childKey) ?? this.currentValues.get(childKey);
            if (childVal) {
              this.stageSignalWrite(inst, pb.parentTarget, childVal, parentScope);
            }
          }
        }
      }

      // 5. Commit nextValues -> currentValues and compute next changed set
      const nextChanged = new Set<string>();
      for (const [key, sigInfo] of this.project.allSignals) {
        const cur = this.currentValues.get(key);
        if (cur) {
          this.prevValues.set(key, cloneValue(cur));
        }
        const nextVal = this.nextValues.get(key);
        if (nextVal && (!cur || !valuesEqual(cur, nextVal))) {
          this.currentValues.set(key, coerceValueToType(nextVal, sigInfo.type));
          nextChanged.add(key);
        }
      }

      changed = nextChanged;
      delta++;
    }

    if (delta >= MAX_DELTAS) {
      this.pushLog('warning', 'Simulator', `Delta-cycle limit (${MAX_DELTAS}) reached — possible combinational loop.`);
    }
  }

  private executeSeqBlock(
    stmts: SequentialStmt[],
    inst: ElaboratedInstance,
    variables: Map<string, VhdlValue>
  ) {
    const scope = this.makeInstanceScope(inst, variables);

    for (const st of stmts) {
      switch (st.kind) {
        case 'null':
        case 'wait':
          break;
        case 'seq_signal_assign': {
          const sig = inst.signals.get(this.getRootTargetName(st.target).toLowerCase());
          const val = evalExpr(st.value, scope, sig?.type);
          this.stageSignalWrite(inst, st.target, val, scope);
          break;
        }
        case 'seq_var_assign': {
          const varName = this.getRootTargetName(st.target).toLowerCase();
          const curVar = variables.get(varName);
          const val = evalExpr(st.value, scope);
          if (st.target.kind === 'id') {
            variables.set(varName, val);
          } else if (curVar) {
            const dummyType: VhdlType =
              curVar.kind === 'vector'
                ? { kind: 'vector', high: curVar.high, low: curVar.low, dir: curVar.dir, signed: curVar.signed }
                : { kind: 'std_logic' };
            variables.set(varName, this.applyTargetWrite(cloneValue(curVar), dummyType, st.target, val, scope));
          }
          break;
        }
        case 'if': {
          let taken = false;
          for (const br of st.branches) {
            if (this.isTruthy(evalExpr(br.cond, scope))) {
              this.executeSeqBlock(br.stmts, inst, variables);
              taken = true;
              break;
            }
          }
          if (!taken && st.elseStmts.length > 0) {
            this.executeSeqBlock(st.elseStmts, inst, variables);
          }
          break;
        }
        case 'case': {
          const selVal = evalExpr(st.expr, scope);
          for (const alt of st.alternatives) {
            const matched = alt.choices.some((ch) =>
              ch === 'others' ? true : valuesEqual(selVal, evalExpr(ch, scope))
            );
            if (matched) {
              this.executeSeqBlock(alt.stmts, inst, variables);
              break;
            }
          }
          break;
        }
        case 'for_loop': {
          const l = evalIntConst(st.left, scope);
          const r = evalIntConst(st.right, scope);
          const step = st.dir === 'downto' ? -1 : 1;
          let count = 0;
          for (let v = l; (st.dir === 'downto' ? v >= r : v <= r) && count < MAX_LOOP_ITERS; v += step) {
            variables.set(st.param.toLowerCase(), { kind: 'integer', val: v });
            this.executeSeqBlock(st.stmts, inst, variables);
            count++;
          }
          variables.delete(st.param.toLowerCase());
          break;
        }
        case 'while_loop': {
          let count = 0;
          while (this.isTruthy(evalExpr(st.cond, scope)) && count < MAX_LOOP_ITERS) {
            this.executeSeqBlock(st.stmts, inst, variables);
            count++;
          }
          break;
        }
        case 'report': {
          const msg = st.message.kind === 'string_lit' ? st.message.raw : String(evalExpr(st.message, scope));
          const sev = st.severity === 'error' || st.severity === 'failure' ? 'error' : st.severity === 'warning' ? 'warning' : 'info';
          this.pushLog(sev, inst.path, msg);
          break;
        }
        case 'assert': {
          if (!this.isTruthy(evalExpr(st.cond, scope))) {
            const msg = st.message
              ? st.message.kind === 'string_lit'
                ? st.message.raw
                : 'Assertion failed'
              : 'Assertion failed';
            const sev = st.severity === 'warning' ? 'warning' : 'error';
            this.pushLog(sev, inst.path, msg);
          }
          break;
        }
      }
    }
  }

  private isTruthy(v: VhdlValue): boolean {
    if (v.kind === 'boolean') return v.val;
    if (v.kind === 'bit') return isLogicHigh(v.val);
    if (v.kind === 'integer') return v.val !== 0;
    return false;
  }

  private pushLog(severity: ConsoleLogEntry['severity'], source: string, message: string) {
    this.logs.push({
      id: this.logSeq++,
      timeNs: this.simTimeNs,
      cycle: this.cycleCount,
      severity,
      source,
      message,
    });
    if (this.logs.length > 200) {
      this.logs.shift();
    }
  }

  private recordSnapshot() {
    this.history.times.push(this.simTimeNs);
    this.history.cycles.push(this.cycleCount);

    for (const sig of this.project.allSignals.values()) {
      let arr = this.history.signals.get(sig.path);
      if (!arr) {
        arr = [];
        this.history.signals.set(sig.path, arr);
      }
      const val = this.currentValues.get(sig.path.toLowerCase()) ?? defaultValueForType(sig.type, this.initMode);
      arr.push(cloneValue(val));
    }

    // Keep bounded history
    if (this.history.times.length > MAX_WAVEFORM_SAMPLES) {
      this.history.times.shift();
      this.history.cycles.shift();
      for (const arr of this.history.signals.values()) {
        arr.shift();
      }
    }
  }
}

function vcdBit(b: LogicBit): string {
  if (b === '0' || b === 'L') return '0';
  if (b === '1' || b === 'H') return '1';
  if (b === 'Z') return 'z';
  return 'x';
}

function formatVcdValue(val: VhdlValue, idCode: string): string {
  switch (val.kind) {
    case 'bit':
      return `${vcdBit(val.val)}${idCode}`;
    case 'boolean':
      return `${val.val ? '1' : '0'}${idCode}`;
    case 'vector':
      return `b${val.bits.map(vcdBit).join('')} ${idCode}`;
    case 'integer':
      return `b${(val.val >>> 0).toString(2).padStart(32, '0')} ${idCode}`;
    case 'enum':
      return `b${val.index.toString(2).padStart(8, '0')} ${idCode}`;
    case 'array':
      return `b0 ${idCode}`;
  }
}

export function exportToVcd(project: ElaboratedProject, history: WaveformHistory): string {
  const lines: string[] = [];
  lines.push(`$date\n  ${new Date().toISOString()}\n$end`);
  lines.push(`$version\n  RapidVHDL Studio Simulator\n$end`);
  lines.push(`$timescale 1ns $end`);

  const idCodes = new Map<string, string>();
  let codeCounter = 33;
  const nextIdCode = (): string => {
    let n = codeCounter++;
    let s = '';
    do {
      s = String.fromCharCode(33 + (n % 94)) + s;
      n = Math.floor(n / 94);
    } while (n > 0);
    return s;
  };

  const emitScope = (inst: ElaboratedInstance) => {
    lines.push(`$scope module ${inst.instanceName} $end`);
    for (const sig of inst.signals.values()) {
      const code = nextIdCode();
      idCodes.set(sig.path, code);
      let width = 1;
      if (sig.type.kind === 'vector') width = Math.max(1, sig.type.high - sig.type.low + 1);
      else if (sig.type.kind === 'integer') width = 32;
      else if (sig.type.kind === 'enum') width = 8;
      lines.push(`$var wire ${width} ${code} ${sig.name} $end`);
    }
    for (const child of inst.children) {
      emitScope(child);
    }
    lines.push(`$upscope $end`);
  };

  if (project.rootInstance) {
    emitScope(project.rootInstance);
  }
  lines.push(`$enddefinitions $end`);

  const lastEncoded = new Map<string, string>();
  for (let i = 0; i < history.times.length; i++) {
    lines.push(`#${history.times[i]}`);
    for (const [sigPath, arr] of history.signals) {
      const code = idCodes.get(sigPath);
      const val = arr[i];
      if (!code || !val) continue;
      const enc = formatVcdValue(val, code);
      if (lastEncoded.get(sigPath) !== enc) {
        lines.push(enc);
        lastEncoded.set(sigPath, enc);
      }
    }
  }

  return lines.join('\n') + '\n';
}

// Re-export isLogicLow so consumers can check falling clock levels cleanly
export { isLogicLow };
