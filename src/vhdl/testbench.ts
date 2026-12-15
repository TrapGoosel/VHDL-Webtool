import { elaborateProject } from './elaborator';
import { VhdlSimulator } from './simulator';
import {
  ConcurrentStmt,
  ConsoleLogEntry,
  ElaboratedProject,
  Expr,
  PortDirection,
  RangeDir,
  SequentialStmt,
  VhdlFile,
  VhdlStandard,
  VhdlValue,
} from './types';

export interface DesignPortDraft {
  name: string;
  direction: PortDirection;
  isBus: boolean;
  msb: number;
  lsb: number;
}

export function generateDesignVhdl(opts: {
  entityName: string;
  archName: string;
  standard: VhdlStandard;
  ports: DesignPortDraft[];
}): string {
  const ent = opts.entityName.trim() || 'my_module';
  const arch = opts.archName.trim() || 'Behavioral';
  const validPorts = opts.ports.filter((p) => p.name.trim().length > 0);

  const portLines = validPorts.map((p, idx) => {
    const dir = p.direction.padEnd(6, ' ');
    const typeStr = p.isBus
      ? `std_logic_vector(${p.msb} ${p.msb >= p.lsb ? 'downto' : 'to'} ${p.lsb})`
      : 'std_logic';
    const semi = idx < validPorts.length - 1 ? ';' : '';
    return `    ${p.name.trim().padEnd(10, ' ')} : ${dir} ${typeStr}${semi}`;
  });

  const endArch = opts.standard === 'vhdl-2008' ? `end architecture ${arch};` : `end ${arch};`;
  const endEnt = opts.standard === 'vhdl-2008' ? `end entity ${ent};` : `end ${ent};`;

  return [
    `-- Labor Digitaltechnik HKA, ${opts.standard.toUpperCase()}, Target: Xilinx 7-Series`,
    `library IEEE;`,
    `use IEEE.STD_LOGIC_1164.ALL;`,
    `use IEEE.NUMERIC_STD.ALL;`,
    ``,
    `entity ${ent} is`,
    ...(portLines.length > 0 ? [`  port (`, ...portLines, `  );`] : []),
    endEnt,
    ``,
    `architecture ${arch} of ${ent} is`,
    `begin`,
    `  -- Implementierung hier ergänzen`,
    endArch,
    ``,
  ].join('\n');
}

export interface TbPortSpec {
  name: string;
  direction: PortDirection;
  width: number;
  high: number;
  low: number;
  dir: RangeDir;
  isClock?: boolean;
}

export function generateTestbenchVhdl(opts: {
  tbName: string;
  dutEntityName: string;
  ports: TbPortSpec[];
}): string {
  const tb = opts.tbName.trim() || `tb_${opts.dutEntityName}`;
  const dut = opts.dutEntityName.trim() || 'top_level';
  const clkPort = opts.ports.find(
    (p) => p.isClock || /^(clk|clock)$/i.test(p.name)
  );
  const rstPort = opts.ports.find((p) => /^(rst|reset|rst_n)$/i.test(p.name));

  const sigDecls = opts.ports.map((p) => {
    const typeStr =
      p.width > 1
        ? `std_logic_vector(${p.high} ${p.dir} ${p.low})`
        : 'std_logic';
    const initStr =
      p.direction === 'in'
        ? p.width > 1
          ? ` := (others => '0')`
          : ` := '0'`
        : '';
    return `  signal s_${p.name.padEnd(12, ' ')} : ${typeStr}${initStr};`;
  });

  const portMapLines = opts.ports.map((p, idx) => {
    const comma = idx < opts.ports.length - 1 ? ',' : '';
    return `      ${p.name.padEnd(12, ' ')} => s_${p.name}${comma}`;
  });

  const stimLines: string[] = [];
  if (rstPort) {
    const activeVal = rstPort.name.toLowerCase().endsWith('_n') ? "'0'" : "'1'";
    const idleVal = rstPort.name.toLowerCase().endsWith('_n') ? "'1'" : "'0'";
    stimLines.push(`    s_${rstPort.name} <= ${activeVal};`);
    stimLines.push(`    wait for 20 ns;`);
    stimLines.push(`    s_${rstPort.name} <= ${idleVal};`);
    stimLines.push(`    wait for 10 ns;`);
  } else {
    stimLines.push(`    wait for 10 ns;`);
  }

  // Toggle first few non-clock, non-reset inputs as sample stimulus
  const stimInputs = opts.ports.filter(
    (p) => p.direction === 'in' && p !== clkPort && p !== rstPort
  );
  for (const inp of stimInputs.slice(0, 3)) {
    if (inp.width === 1) {
      stimLines.push(`    s_${inp.name} <= '1';`);
      stimLines.push(`    wait for 20 ns;`);
      stimLines.push(`    s_${inp.name} <= '0';`);
      stimLines.push(`    wait for 10 ns;`);
    } else {
      const ones = `"${'1'.repeat(Math.min(inp.width, 4)).padStart(inp.width, '0')}"`;
      stimLines.push(`    s_${inp.name} <= ${ones};`);
      stimLines.push(`    wait for 20 ns;`);
    }
  }

  stimLines.push(`    report "Testbench ${tb} abgeschlossen" severity note;`);
  stimLines.push(`    wait;`);

  return [
    `-- VHDL-2008 Testbench - Labor Digitaltechnik HKA`,
    `library IEEE;`,
    `use IEEE.STD_LOGIC_1164.ALL;`,
    `use IEEE.NUMERIC_STD.ALL;`,
    ``,
    `entity ${tb} is`,
    `end entity ${tb};`,
    ``,
    `architecture sim of ${tb} is`,
    ...sigDecls,
    `begin`,
    `  uut : entity work.${dut}`,
    ...(portMapLines.length > 0 ? [`    port map (`, ...portMapLines, `    );`] : []),
    ``,
    ...(clkPort
      ? [
          `  -- Taktgenerator (100 MHz -> 10 ns Periode)`,
          `  clk_proc : process`,
          `  begin`,
          `    s_${clkPort.name} <= '0';`,
          `    wait for 5 ns;`,
          `    s_${clkPort.name} <= '1';`,
          `    wait for 5 ns;`,
          `  end process clk_proc;`,
          ``,
        ]
      : []),
    `  stim_proc : process`,
    `  begin`,
    ...stimLines,
    `  end process stim_proc;`,
    `end architecture sim;`,
    ``,
  ].join('\n');
}

export interface TestbenchRunResult {
  project: ElaboratedProject;
  simulator: VhdlSimulator;
  stepsExecuted: number;
  assertionErrors: number;
  logs: ConsoleLogEntry[];
}

/**
 * Executes a VHDL-2008 testbench against design files by stepping through
 * `wait for <T> ns` stimulus blocks and toggling any clock generator process.
 */
export function runTestbenchSimulation(
  designFiles: VhdlFile[],
  tbFile: VhdlFile,
  initMode: 'zero' | 'unknown' = 'zero'
): TestbenchRunResult {
  // Parse TB to find its entity name
  const allFiles = [...designFiles.filter((f) => f.id !== tbFile.id), tbFile];
  const initialElab = elaborateProject(allFiles, undefined, true);
  const tbAst = initialElab.parsedFiles.get(tbFile.name);
  const tbEntityName = tbAst?.entities[0]?.name ?? initialElab.topEntity;

  const project = elaborateProject(allFiles, tbEntityName, true);
  const sim = new VhdlSimulator(project, initMode);

  const root = project.rootInstance;
  if (!root) {
    for (const d of project.diagnostics) {
      sim.addLog(d.severity, d.file, `Zeile ${d.line}: ${d.message}`);
    }
    return {
      project,
      simulator: sim,
      stepsExecuted: 0,
      assertionErrors: project.diagnostics.filter((d) => d.severity === 'error').length,
      logs: sim.logs,
    };
  }

  for (const d of project.diagnostics) {
    sim.addLog(d.severity, d.file, `Zeile ${d.line}: ${d.message}`);
  }

  // Separate clock generator processes (infinite loop toggling a single signal with wait for)
  // vs stimulus processes (finite sequential steps separated by `wait for`)
  const procs = root.stmts.filter(
    (st): st is Extract<ConcurrentStmt, { kind: 'process' }> => st.kind === 'process'
  );

  // Detect driven clock signal in testbench if any process looks like a clock generator
  let tbClockSignal: string | null = null;
  let tbHalfPeriodNs = 5;
  const stimProcs: Extract<ConcurrentStmt, { kind: 'process' }>[] = [];

  const containsWait = (stmts: SequentialStmt[]): boolean =>
    stmts.some((s) => {
      if (s.kind === 'wait') return true;
      if (s.kind === 'for_loop' || s.kind === 'while_loop') return containsWait(s.stmts);
      if (s.kind === 'if') {
        return s.branches.some((b) => containsWait(b.stmts)) || containsWait(s.elseStmts);
      }
      if (s.kind === 'case') return s.alternatives.some((a) => containsWait(a.stmts));
      return false;
    });

  for (const p of procs) {
    const hasWaitFor = containsWait(p.stmts);
    const assigns = p.stmts.filter((s) => s.kind === 'seq_signal_assign');
    const waits = p.stmts.filter((s) => s.kind === 'wait');
    if (
      waits.length === 2 &&
      assigns.length === 2 &&
      assigns[0].kind === 'seq_signal_assign' &&
      assigns[0].target.kind === 'id' &&
      assigns[1].kind === 'seq_signal_assign' &&
      assigns[1].target.kind === 'id' &&
      assigns[0].target.name.toLowerCase() === assigns[1].target.name.toLowerCase() &&
      waits[0].kind === 'wait' &&
      waits[0].waitForNs
    ) {
      tbClockSignal = assigns[0].target.name;
      tbHalfPeriodNs = waits[0].waitForNs;
    } else if (hasWaitFor || p.stmts.some((s) => s.kind === 'report' || s.kind === 'assert')) {
      stimProcs.push(p);
    }
  }

  // Detect undeclared signal/identifier references inside stimulus processes (e.g. `summand` instead of `s_summand`)
  const builtinNames = new Set([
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
  const reportedUndeclared = new Set<string>();

  const checkExprIds = (expr: Expr, locals: Set<string>) => {
    switch (expr.kind) {
      case 'id': {
        const lower = expr.name.toLowerCase();
        if (
          !locals.has(lower) &&
          !builtinNames.has(lower) &&
          !root.signals.has(lower) &&
          !root.constants.has(lower) &&
          !root.generics.has(lower) &&
          !root.enumLiteralToType.has(lower) &&
          !reportedUndeclared.has(lower)
        ) {
          reportedUndeclared.add(lower);
          const suggested = `s_${lower}`;
          const msg = root.signals.has(suggested)
            ? `Unbekanntes Signal '${expr.name}' in Testbench (meintest du '${suggested}'?)`
            : `Unbekanntes Signal '${expr.name}' in Testbench`;
          sim.addLog('warning', tbFile.name, msg);
          project.diagnostics.push({
            file: tbFile.name,
            line: expr.span.line,
            col: expr.span.col,
            severity: 'warning',
            message: msg,
          });
        }
        break;
      }
      case 'index':
        checkExprIds(expr.target, locals);
        checkExprIds(expr.index, locals);
        break;
      case 'slice':
        checkExprIds(expr.target, locals);
        checkExprIds(expr.left, locals);
        checkExprIds(expr.right, locals);
        break;
      case 'attr':
        checkExprIds(expr.target, locals);
        if (expr.arg) checkExprIds(expr.arg, locals);
        break;
      case 'unary':
        checkExprIds(expr.expr, locals);
        break;
      case 'binary':
        checkExprIds(expr.left, locals);
        checkExprIds(expr.right, locals);
        break;
      case 'call':
        expr.args.forEach((a) => checkExprIds(a, locals));
        break;
      case 'aggregate':
        for (const assoc of expr.assocs) {
          checkExprIds(assoc.value, locals);
          for (const ch of assoc.choices) {
            if (ch !== 'others' && typeof ch === 'object') {
              if (ch.kind === 'range') {
                checkExprIds(ch.left, locals);
                checkExprIds(ch.right, locals);
              } else {
                checkExprIds(ch, locals);
              }
            }
          }
        }
        break;
    }
  };

  const checkSeqIds = (stmts: SequentialStmt[], locals: Set<string>) => {
    for (const s of stmts) {
      switch (s.kind) {
        case 'seq_signal_assign':
        case 'seq_var_assign':
          checkExprIds(s.value, locals);
          break;
        case 'if':
          s.branches.forEach((b) => {
            checkExprIds(b.cond, locals);
            checkSeqIds(b.stmts, locals);
          });
          checkSeqIds(s.elseStmts, locals);
          break;
        case 'case':
          checkExprIds(s.expr, locals);
          s.alternatives.forEach((a) => {
            a.choices.forEach((c) => {
              if (c !== 'others') checkExprIds(c, locals);
            });
            checkSeqIds(a.stmts, locals);
          });
          break;
        case 'for_loop': {
          checkExprIds(s.left, locals);
          checkExprIds(s.right, locals);
          const nextLocals = new Set(locals);
          nextLocals.add(s.param.toLowerCase());
          checkSeqIds(s.stmts, nextLocals);
          break;
        }
        case 'while_loop':
          checkExprIds(s.cond, locals);
          checkSeqIds(s.stmts, locals);
          break;
        case 'assert':
          checkExprIds(s.cond, locals);
          if (s.message) checkExprIds(s.message, locals);
          break;
        case 'report':
          checkExprIds(s.message, locals);
          break;
      }
    }
  };

  for (const p of stimProcs) {
    const locals = new Set<string>();
    for (const v of p.vars) {
      for (const n of v.names) locals.add(n.toLowerCase());
    }
    checkSeqIds(p.stmts, locals);
  }

  // Recursive runtime stepper supporting `wait for` inside `for`, `while`, `if`, and `case`
  let stepsExecuted = 0;
  const maxSteps = 256;

  const advanceTime = (waitNs: number) => {
    if (waitNs <= 0) return;
    if (tbClockSignal) {
      const halfSteps = Math.max(1, Math.min(20, Math.round(waitNs / tbHalfPeriodNs)));
      for (let h = 0; h < halfSteps; h++) {
        sim.toggleTestbenchSignal(root, tbClockSignal, tbHalfPeriodNs);
      }
    } else {
      sim.advanceTimeAndSnapshot(waitNs);
    }
  };

  const runStimBlock = (stmts: SequentialStmt[], vars: Map<string, VhdlValue>): boolean => {
    let pending: SequentialStmt[] = [];

    const flushPending = () => {
      if (pending.length > 0) {
        sim.executeExternalSeqStatements(root, pending, vars);
        pending = [];
      }
    };

    for (const st of stmts) {
      if (stepsExecuted >= maxSteps) {
        flushPending();
        return true;
      }

      if (st.kind === 'wait') {
        flushPending();
        stepsExecuted++;
        if (st.waitForNs === undefined) {
          return true;
        }
        advanceTime(st.waitForNs);
      } else if (st.kind === 'for_loop' && containsWait(st.stmts)) {
        flushPending();
        const l = sim.evalIntInInstance(root, st.left, vars);
        const r = sim.evalIntInInstance(root, st.right, vars);
        const step = st.dir === 'downto' ? -1 : 1;
        const paramKey = st.param.toLowerCase();
        let iter = 0;
        for (
          let v = l;
          (st.dir === 'downto' ? v >= r : v <= r) && iter < 256 && stepsExecuted < maxSteps;
          v += step
        ) {
          vars.set(paramKey, { kind: 'integer', val: v });
          const halted = runStimBlock(st.stmts, vars);
          iter++;
          if (halted) {
            vars.delete(paramKey);
            return true;
          }
        }
        vars.delete(paramKey);
      } else if (st.kind === 'while_loop' && containsWait(st.stmts)) {
        flushPending();
        let iter = 0;
        while (
          sim.evalBoolInInstance(root, st.cond, vars) &&
          iter < 256 &&
          stepsExecuted < maxSteps
        ) {
          const halted = runStimBlock(st.stmts, vars);
          iter++;
          if (halted) return true;
        }
      } else if (
        st.kind === 'if' &&
        (st.branches.some((b) => containsWait(b.stmts)) || containsWait(st.elseStmts))
      ) {
        flushPending();
        let taken = false;
        for (const br of st.branches) {
          if (sim.evalBoolInInstance(root, br.cond, vars)) {
            taken = true;
            if (runStimBlock(br.stmts, vars)) return true;
            break;
          }
        }
        if (!taken && st.elseStmts.length > 0) {
          if (runStimBlock(st.elseStmts, vars)) return true;
        }
      } else {
        pending.push(st);
      }
    }

    if (pending.length > 0) {
      flushPending();
      stepsExecuted++;
    }
    return false;
  };

  for (const proc of stimProcs) {
    const vars = new Map<string, VhdlValue>();
    for (const v of proc.vars) {
      for (const n of v.names) {
        vars.set(n.toLowerCase(), { kind: 'integer', val: 0 });
      }
    }
    runStimBlock(proc.stmts, vars);
  }

  const assertionErrors = sim.logs.filter((l) => l.severity === 'error').length;
  if (assertionErrors > 0) {
    sim.addLog(
      'error',
      tbEntityName ?? tbFile.name,
      `Testbench beendet: ${assertionErrors} Fehler in ${stepsExecuted} Schritten.`
    );
  } else {
    sim.addLog(
      'info',
      tbEntityName ?? tbFile.name,
      `Testbench bestanden (${stepsExecuted} Schritte, 0 Fehler).`
    );
  }

  return {
    project,
    simulator: sim,
    stepsExecuted,
    assertionErrors,
    logs: sim.logs,
  };
}
