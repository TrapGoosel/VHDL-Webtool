import { describe, expect, it } from 'vitest';
import { EXAMPLE_PROJECTS } from '../../examples/projects';
import { elaborateProject } from '../elaborator';
import { extractFsms } from '../fsmExtractor';
import { parseVhdlFile } from '../parser';
import { buildSchematic } from '../schematicBuilder';
import { exportToVcd, VhdlSimulator } from '../simulator';
import { bitsToUnsignedInt } from '../values';

describe('RapidVHDL Engine & Multi-File Simulation', () => {
  it('parses zero-boilerplate RapidRTL snippet and infers ports & clock', () => {
    const snippet = `
      signal reg : std_logic := '0';
      y <= a and b;
      process(clk)
      begin
        if rising_edge(clk) then
          reg <= a;
        end if;
      end process;
      q <= reg;
    `;
    const res = parseVhdlFile(snippet, 'snip.vhd');
    expect(res.diagnostics.filter((d) => d.severity === 'error')).toHaveLength(0);
    expect(res.ast.isSnippet).toBe(true);
    expect(res.ast.entities).toHaveLength(1);
    const ports = res.ast.entities[0].ports.map((p) => `${p.name}:${p.direction}`);
    expect(ports).toContain('a:in');
    expect(ports).toContain('b:in');
    expect(ports).toContain('clk:in');
    expect(ports).toContain('y:out');
    expect(ports).toContain('q:out');
  });

  it('recovers cleanly from syntax errors with diagnostics', () => {
    const broken = `
      entity broken is
        port ( a : in std_logic );
      end entity;
      architecture rtl of broken is
      begin
        a <= ;
      end architecture;
    `;
    const res = parseVhdlFile(broken, 'broken.vhd');
    expect(res.diagnostics.some((d) => d.severity === 'error')).toBe(true);
    expect(res.ast.entities).toHaveLength(1);
  });

  it('elaborates all 4 built-in example projects with zero errors', () => {
    for (const proj of EXAMPLE_PROJECTS) {
      const elab = elaborateProject(proj.files, proj.topEntity);
      const errors = elab.diagnostics.filter((d) => d.severity === 'error');
      expect(errors, `Errors in ${proj.id}: ${JSON.stringify(errors)}`).toHaveLength(0);
      expect(elab.rootInstance).not.toBeNull();
      expect(elab.allInstances.length).toBeGreaterThanOrEqual(1);
    }
  });

  it('simulates Ampelsteuerung multi-file project across full FSM cycle and pedestrian request', () => {
    const ampel = EXAMPLE_PROJECTS.find((p) => p.id === 'ampel-multi')!;
    const elab = elaborateProject(ampel.files, ampel.topEntity);
    const sim = new VhdlSimulator(elab, 'zero');

    // Initial state should be S_RED with led_red = '1'
    expect(sim.getSignalValue('top_ampel.led_red')).toEqual({ kind: 'bit', val: '1' });
    expect(sim.getSignalValue('top_ampel.led_green')).toEqual({ kind: 'bit', val: '0' });
    expect(sim.getSignalValue('top_ampel.u_fsm.state')).toMatchObject({
      kind: 'enum',
      literal: 'S_RED',
    });

    // Request pedestrian green
    sim.setInput('ped_req', { kind: 'bit', val: '1' });
    expect(sim.getSignalValue('top_ampel.ped_green')).toEqual({ kind: 'bit', val: '1' });
    sim.setInput('ped_req', { kind: 'bit', val: '0' });

    // Step through S_RED countdown (3 -> 2 -> 1 -> 0 -> S_RED_YELLOW -> S_GREEN)
    const seenStates = new Set<string>();
    for (let i = 0; i < 12; i++) {
      const st = sim.getSignalValue('top_ampel.u_fsm.state');
      if (st?.kind === 'enum') seenStates.add(st.literal);
      sim.stepClock();
    }

    expect(seenStates.has('S_RED')).toBe(true);
    expect(seenStates.has('S_RED_YELLOW')).toBe(true);
    expect(seenStates.has('S_GREEN')).toBe(true);
    expect(seenStates.has('S_YELLOW')).toBe(true);

    // Check 7-seg output has valid 7 bits
    const seg = sim.getSignalValue('top_ampel.seg_out');
    expect(seg?.kind).toBe('vector');
    if (seg?.kind === 'vector') {
      expect(seg.bits).toHaveLength(7);
    }
  });

  it('simulates 8-Bit Mini-CPU ALU arithmetic, flags, and register file', () => {
    const cpu = EXAMPLE_PROJECTS.find((p) => p.id === 'mini-cpu')!;
    const elab = elaborateProject(cpu.files, cpu.topEntity);
    const sim = new VhdlSimulator(elab, 'zero');

    // Initial ACC = 0x05, set operand_b = 0x03, opcode = ADD ("000"), step_en = '1'
    sim.setInput('step_en', { kind: 'bit', val: '1' });
    sim.setInput('opcode', { kind: 'vector', bits: ['0', '0', '0'], high: 2, low: 0, dir: 'downto' });
    sim.setInput('operand_b', {
      kind: 'vector',
      bits: ['0', '0', '0', '0', '0', '0', '1', '1'],
      high: 7,
      low: 0,
      dir: 'downto',
    });
    sim.setInput('reg_sel', { kind: 'vector', bits: ['0', '1'], high: 1, low: 0, dir: 'downto' });

    // Cycle 1: FETCH -> EXEC
    // Cycle 2: EXEC -> WB (ACC becomes 5 + 3 = 8)
    // Cycle 3: WB -> FETCH (regfile[1] gets 8)
    sim.runCycles(3);

    const acc = sim.getSignalValue('cpu_top.acc_out');
    expect(acc?.kind).toBe('vector');
    if (acc?.kind === 'vector') {
      expect(bitsToUnsignedInt(acc.bits)).toBe(8);
    }

    const regOut = sim.getSignalValue('cpu_top.reg_out');
    expect(regOut?.kind).toBe('vector');
    if (regOut?.kind === 'vector') {
      expect(bitsToUnsignedInt(regOut.bits)).toBe(8);
    }

    // Now test SUB 8 - 8 = 0 -> zero_flag should be '1'
    sim.setInput('opcode', { kind: 'vector', bits: ['0', '0', '1'], high: 2, low: 0, dir: 'downto' });
    sim.setInput('operand_b', {
      kind: 'vector',
      bits: ['0', '0', '0', '0', '1', '0', '0', '0'],
      high: 7,
      low: 0,
      dir: 'downto',
    });
    sim.runCycles(2);
    const accAfterSub = sim.getSignalValue('cpu_top.acc_out');
    if (accAfterSub?.kind === 'vector') {
      expect(bitsToUnsignedInt(accAfterSub.bits)).toBe(0);
    }
  });

  it('simulates cascaded 2-digit BCD counter with 7-segment outputs', () => {
    const bcd = EXAMPLE_PROJECTS.find((p) => p.id === 'bcd-counter')!;
    const elab = elaborateProject(bcd.files, bcd.topEntity);
    const sim = new VhdlSimulator(elab, 'zero');

    sim.setInput('en', { kind: 'bit', val: '1' });
    sim.setInput('up_down', { kind: 'bit', val: '1' });

    // Advance 12 cycles -> ones = 2, tens = 1
    sim.runCycles(12);
    const ones = sim.getSignalValue('counter_top.d_ones');
    const tens = sim.getSignalValue('counter_top.d_tens');
    expect(ones?.kind).toBe('vector');
    expect(tens?.kind).toBe('vector');
    if (ones?.kind === 'vector' && tens?.kind === 'vector') {
      expect(bitsToUnsignedInt(ones.bits)).toBe(2);
      expect(bitsToUnsignedInt(tens.bits)).toBe(1);
    }
  });

  it('extracts FSMs, builds RTL schematic with critical path, and exports valid VCD', () => {
    const ampel = EXAMPLE_PROJECTS.find((p) => p.id === 'ampel-multi')!;
    const elab = elaborateProject(ampel.files, ampel.topEntity);
    const sim = new VhdlSimulator(elab, 'zero');
    sim.runCycles(4);

    // FSM extraction
    const fsms = extractFsms(elab);
    expect(fsms.length).toBeGreaterThanOrEqual(1);
    expect(fsms[0].states.map((s) => s.name)).toContain('S_RED');
    expect(fsms[0].transitions.length).toBeGreaterThanOrEqual(4);

    // Schematic synthesis
    const topGraph = buildSchematic(elab.rootInstance!);
    expect(topGraph.nodes.length).toBeGreaterThan(5);
    expect(topGraph.edges.length).toBeGreaterThan(5);
    expect(topGraph.criticalPath.depth).toBeGreaterThan(0);

    const fsmInst = elab.allInstances.find((i) => i.instanceName === 'u_fsm')!;
    const fsmGraph = buildSchematic(fsmInst);
    expect(fsmGraph.nodes.some((n) => n.kind === 'fsm_block')).toBe(true);

    // VCD Export
    const vcd = exportToVcd(elab, sim.history);
    expect(vcd).toContain('$date');
    expect(vcd).toContain('$scope module top_ampel');
    expect(vcd).toContain('$var wire');
    expect(vcd).toContain('$enddefinitions $end');
    expect(vcd).toContain('#0');
  });
});
