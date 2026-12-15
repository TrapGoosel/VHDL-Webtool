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

  for (const p of procs) {
    const hasWaitFor = p.stmts.some((s) => s.kind === 'wait' && s.waitForNs !== undefined);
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

  // Flatten stimulus statements into chunks separated by `wait`
  interface StimChunk {
    stmts: SequentialStmt[];
    waitNs: number;
    stopAfter: boolean;
  }

  const flattenStim = (stmts: SequentialStmt[]): StimChunk[] => {
    const chunks: StimChunk[] = [];
    let cur: SequentialStmt[] = [];

    for (const st of stmts) {
      if (st.kind === 'wait') {
        chunks.push({
          stmts: cur,
          waitNs: st.waitForNs ?? 0,
          stopAfter: st.waitForNs === undefined,
        });
        cur = [];
        if (st.waitForNs === undefined) break;
      } else {
        cur.push(st);
      }
    }
    if (cur.length > 0) {
      chunks.push({ stmts: cur, waitNs: 0, stopAfter: true });
    }
    return chunks;
  };

  let stepsExecuted = 0;
  const maxSteps = 120;

  for (const proc of stimProcs) {
    const chunks = flattenStim(proc.stmts);
    const vars = new Map<string, VhdlValue>();

    for (const chunk of chunks) {
      if (stepsExecuted >= maxSteps) break;
      if (chunk.stmts.length > 0) {
        sim.executeExternalSeqStatements(root, chunk.stmts, vars);
      }
      stepsExecuted++;

      if (chunk.waitNs > 0) {
        if (tbClockSignal) {
          const halfSteps = Math.max(1, Math.min(20, Math.round(chunk.waitNs / tbHalfPeriodNs)));
          for (let h = 0; h < halfSteps; h++) {
            sim.toggleTestbenchSignal(root, tbClockSignal, tbHalfPeriodNs);
          }
        } else {
          sim.advanceTimeAndSnapshot(chunk.waitNs);
        }
      }
      if (chunk.stopAfter) break;
    }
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
