import { CompletionContext } from '@codemirror/autocomplete';
import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { EXAMPLE_PROJECTS } from '../../examples/projects';
import { createVhdlCompletionSource, createXdcCompletionSource } from '../autocomplete';
import { elaborateProject } from '../elaborator';
import { parseVhdlFile } from '../parser';
import { buildSchematic } from '../schematicBuilder';
import {
  generateDesignVhdl,
  generateTestbenchVhdl,
  runTestbenchSimulation,
} from '../testbench';
import { VhdlFile } from '../types';
import { generateXdcTemplate, parseXdcFiles } from '../xdc';

describe('Vivado / Xilinx 7-Series / VHDL-2008 Features', () => {
  it('maps clocked counter and latch designs to Xilinx 7-Series primitives (FDRE, LDCE, CARRY4, LUT)', () => {
    const counterFile: VhdlFile = {
      id: 'c1',
      name: 'counter_load.vhd',
      category: 'design',
      content: `library ieee;
use ieee.std_logic_1164.all;
use ieee.numeric_std.all;

entity counter_load is
  port (
    clk       : in  std_logic;
    reset     : in  std_logic;
    load      : in  std_logic;
    data_in   : in  std_logic_vector(3 downto 0);
    count_out : out std_logic_vector(3 downto 0)
  );
end entity counter_load;

architecture rtl of counter_load is
  signal cnt : unsigned(3 downto 0) := (others => '0');
begin
  process(clk)
  begin
    if rising_edge(clk) then
      if reset = '1' then
        cnt <= (others => '0');
      elsif load = '1' then
        cnt <= unsigned(data_in);
      else
        cnt <= cnt + 1;
      end if;
    end if;
  end process;
  count_out <= std_logic_vector(cnt);
end architecture rtl;`,
    };

    const elab = elaborateProject([counterFile]);
    const graph = buildSchematic(elab.rootInstance!, 'xilinx-7');
    const kinds = graph.nodes.map((n) => n.kind);

    expect(kinds).toContain('fdre');
    expect(kinds).toContain('lut');
    expect(graph.utilization?.ffs).toBeGreaterThanOrEqual(4);
    expect(graph.utilization?.ios).toBe(11);

    // Also verify LDCE latch mapping on latch_4bit from HKA example
    const hka = EXAMPLE_PROJECTS.find((p) => p.id === 'hka-latch-adder')!;
    const hkaElab = elaborateProject(hka.files, hka.topEntity);
    const latchInst = hkaElab.allInstances.find((i) => i.entityName === 'latch_4bit')!;
    const latchGraph = buildSchematic(latchInst, 'xilinx-7');
    expect(latchGraph.nodes.some((n) => n.kind === 'ldce')).toBe(true);
    expect(latchGraph.utilization?.latches).toBe(4);
  });

  it('parses XDC constraints and generates valid Basys-3 XDC templates', () => {
    const hka = EXAMPLE_PROJECTS.find((p) => p.id === 'hka-latch-adder')!;
    const xdc = parseXdcFiles(hka.files);
    expect(xdc.diagnostics).toHaveLength(0);
    expect(xdc.pinConstraints.length).toBeGreaterThanOrEqual(11);
    expect(
      xdc.pinConstraints.find((c) => c.portName === 'btn0')?.packagePin
    ).toBe('W19');
    expect(
      xdc.pinConstraints.find((c) => c.portName === 'led' && c.bitIndex === 4)?.packagePin
    ).toBe('W18');

    const elab = elaborateProject(hka.files, hka.topEntity);
    const ports = Array.from(elab.rootInstance!.signals.values()).filter((s) => s.isPort);
    const generated = generateXdcTemplate('top_level', ports, 'basys3');
    const reparsed = parseXdcFiles([
      { id: 'gen', name: 'gen.xdc', category: 'constraint', content: generated },
    ]);
    expect(reparsed.pinConstraints.length).toBe(11);
  });

  it('generates valid VHDL-2008 design modules from Add Sources port specs', () => {
    const vhdl = generateDesignVhdl({
      entityName: 'demo_alu',
      archName: 'Behavioral',
      standard: 'vhdl-2008',
      ports: [
        { name: 'clk', direction: 'in', isBus: false, msb: 0, lsb: 0 },
        { name: 'a', direction: 'in', isBus: true, msb: 7, lsb: 0 },
        { name: 'y', direction: 'out', isBus: true, msb: 7, lsb: 0 },
      ],
    });
    const elab = elaborateProject([
      { id: 'd1', name: 'demo_alu.vhd', category: 'design', content: vhdl },
    ]);
    expect(elab.diagnostics.filter((d) => d.severity === 'error')).toHaveLength(0);
    expect(elab.topEntity).toBe('demo_alu');
    expect(elab.rootInstance?.signals.has('a')).toBe(true);
    expect(elab.rootInstance?.signals.has('y')).toBe(true);
  });

  it('executes VHDL-2008 testbenches with wait for and assertions cleanly', () => {
    const hka = EXAMPLE_PROJECTS.find((p) => p.id === 'hka-latch-adder')!;
    const designFiles = hka.files.filter((f) => !f.category || f.category === 'design');
    const tbFile = hka.files.find((f) => f.category === 'simulation')!;

    const res = runTestbenchSimulation(designFiles, tbFile, 'zero');
    expect(res.stepsExecuted).toBeGreaterThanOrEqual(4);
    expect(res.assertionErrors).toBe(0);
    expect(res.simulator.history.times.length).toBeGreaterThanOrEqual(4);
    expect(res.logs.some((l) => l.message.includes('Testbench bestanden'))).toBe(true);

    // Also test auto-generated testbench parses and runs without errors
    const elab = elaborateProject(designFiles, hka.topEntity);
    const ports = Array.from(elab.rootInstance!.signals.values())
      .filter((s) => s.isPort)
      .map((p) => ({
        name: p.name,
        direction: p.direction ?? ('in' as const),
        width: p.type.kind === 'vector' ? p.type.high - p.type.low + 1 : 1,
        high: p.type.kind === 'vector' ? p.type.high : 0,
        low: p.type.kind === 'vector' ? p.type.low : 0,
        dir: p.type.kind === 'vector' ? p.type.dir : ('downto' as const),
        isClock: p.isClock,
      }));
    const genTbCode = generateTestbenchVhdl({
      tbName: 'tb_auto_top',
      dutEntityName: 'top_level',
      ports,
    });
    const autoRes = runTestbenchSimulation(designFiles, {
      id: 'auto_tb',
      name: 'tb_auto_top.vhd',
      category: 'simulation',
      content: genTbCode,
    });
    expect(autoRes.project.diagnostics.filter((d) => d.severity === 'error')).toHaveLength(0);
    expect(autoRes.assertionErrors).toBe(0);
  });

  it('builds both xilinx-7 and generic schematics for every instance across all example projects without throwing', () => {
    for (const proj of EXAMPLE_PROJECTS) {
      const elab = elaborateProject(proj.files, proj.topEntity);
      expect(elab.allInstances.length).toBeGreaterThan(0);
      for (const inst of elab.allInstances) {
        const g7 = buildSchematic(inst, 'xilinx-7');
        expect(g7.nodes.length).toBeGreaterThan(0);
        const gg = buildSchematic(inst, 'generic');
        expect(gg.nodes.length).toBeGreaterThan(0);
      }
    }
  });

  it('handles empty VHDL files and completely empty project folders without phantom entities', () => {
    const emptyParsed = parseVhdlFile('   -- only comment\n', 'empty.vhd');
    expect(emptyParsed.diagnostics).toHaveLength(0);
    expect(emptyParsed.ast.entities).toHaveLength(0);
    expect(emptyParsed.ast.isSnippet).toBe(false);

    const emptyProject = elaborateProject([]);
    expect(emptyProject.rootInstance).toBeNull();
    expect(emptyProject.topCandidates).toHaveLength(0);
    expect(emptyProject.diagnostics).toHaveLength(0);

    const emptyFileProject = elaborateProject([
      { id: 'e1', name: 'blank.vhd', category: 'design', content: '' },
    ]);
    expect(emptyFileProject.rootInstance).toBeNull();
    expect(emptyFileProject.diagnostics).toHaveLength(0);
  });

  it('provides VHDL-2008 and XDC autocomplete with live project symbols', () => {
    const hka = EXAMPLE_PROJECTS.find((p) => p.id === 'hka-latch-adder')!;
    const elab = elaborateProject(hka.files, hka.topEntity);

    const vhdlSource = createVhdlCompletionSource(() => elab);
    const vhdlState = EditorState.create({ doc: 'sw' });
    const vhdlCtx = new CompletionContext(vhdlState, 2, false);
    const vhdlRes = vhdlSource(vhdlCtx);
    expect(vhdlRes).not.toBeNull();
    const vhdlLabels = vhdlRes!.options.map((o) => o.label);
    expect(vhdlLabels).toContain('switch');
    expect(vhdlLabels).toContain('std_logic_vector');
    expect(vhdlLabels).toContain('proc_clk');

    const xdcSource = createXdcCompletionSource(() => elab);
    const xdcState = EditorState.create({ doc: 'PACKAGE' });
    const xdcCtx = new CompletionContext(xdcState, 7, false);
    const xdcRes = xdcSource(xdcCtx);
    expect(xdcRes).not.toBeNull();
    const xdcLabels = xdcRes!.options.map((o) => o.label);
    expect(xdcLabels).toContain('PACKAGE_PIN');
    expect(xdcLabels).toContain('switch[0]');
    expect(xdcLabels).toContain('btn0');
  });

  it('computes real Xilinx LUT INIT truth tables and strictly orthogonal pin-anchored wire routes', () => {
    const hka = EXAMPLE_PROJECTS.find((p) => p.id === 'hka-latch-adder')!;
    const elab = elaborateProject(hka.files, hka.topEntity);

    const faInst = elab.allInstances.find((i) => i.entityName === 'fulladder')!;
    const faGraph = buildSchematic(faInst, 'xilinx-7');
    const sumLut = faGraph.nodes.find((n) => n.sublabel === 'summand');
    const carryLut = faGraph.nodes.find((n) => n.sublabel === 'carry');

    expect(sumLut?.truthTable?.rows).toHaveLength(8);
    expect(sumLut?.truthTable?.initHex).toBe('0x96');
    expect(sumLut?.truthTable?.initDec).toBe(150);

    expect(carryLut?.truthTable?.rows).toHaveLength(8);
    expect(carryLut?.truthTable?.initHex).toBe('0xE8');
    expect(carryLut?.truthTable?.initDec).toBe(232);

    const haInst = elab.allInstances.find((i) => i.entityName === 'halfadder')!;
    const haGraph = buildSchematic(haInst, 'xilinx-7');
    const haSum = haGraph.nodes.find((n) => n.sublabel === 'summand');
    const haCarry = haGraph.nodes.find((n) => n.sublabel === 'carry');
    expect(haSum?.truthTable?.initHex).toBe('0x6');
    expect(haCarry?.truthTable?.initHex).toBe('0x8');

    // Verify orthogonal pin-anchored routing & zero collinear wire overlaps on halfadder, fulladder, and adder_4bit
    const adderInst = elab.allInstances.find((i) => i.entityName === 'adder_4bit')!;
    const checkGraphs = [
      buildSchematic(haInst, 'xilinx-7'),
      buildSchematic(haInst, 'generic'),
      faGraph,
      buildSchematic(faInst, 'generic'),
      buildSchematic(adderInst, 'xilinx-7'),
      buildSchematic(adderInst, 'generic'),
    ];
    for (const graph of checkGraphs) {
      const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
      const segs: {
        netKey: string;
        fromPinKey: string;
        toPinKey: string;
        isPortExitStem: boolean;
        isPortEntryStem: boolean;
        isHoriz: boolean;
        constCoord: number;
        minSpan: number;
        maxSpan: number;
      }[] = [];

      for (const e of graph.edges) {
        const fn = nodeMap.get(e.fromNode)!;
        const tn = nodeMap.get(e.toNode)!;
        expect(e.points.length).toBeGreaterThanOrEqual(2);
        const first = e.points[0];
        const last = e.points[e.points.length - 1];
        // Exits strictly on right side of source and enters strictly on left side of target
        expect(first.x).toBeGreaterThanOrEqual(fn.x + fn.w - 1);
        expect(last.x).toBeLessThanOrEqual(tn.x + 1);
        // Every segment is strictly orthogonal (horizontal or vertical)
        const netKey = `${e.fromNode}::${e.fromPin ?? 'OUT'}::${e.label}`;
        const fromPinKey = `${e.fromNode}::${e.fromPin ?? 'OUT'}`;
        const toPinKey = `${e.toNode}::${e.toPin ?? 'IN'}`;
        for (let i = 0; i < e.points.length - 1; i++) {
          const a = e.points[i];
          const b = e.points[i + 1];
          const dx = Math.abs(b.x - a.x);
          const dy = Math.abs(b.y - a.y);
          expect(dx < 0.01 || dy < 0.01).toBe(true);
          if (dx < 0.5 && dy < 0.5) continue;
          const isHoriz = dy <= dx;
          const yMid = (a.y + b.y) / 2;
          const minSpan = isHoriz ? Math.min(a.x, b.x) : Math.min(a.y, b.y);
          const maxSpan = isHoriz ? Math.max(a.x, b.x) : Math.max(a.y, b.y);
          segs.push({
            netKey,
            fromPinKey,
            toPinKey,
            isPortExitStem: isHoriz && Math.abs(yMid - first.y) < 1 && minSpan <= first.x + 1,
            isPortEntryStem: isHoriz && Math.abs(yMid - last.y) < 1 && maxSpan >= last.x - 1,
            isHoriz,
            constCoord: isHoriz ? yMid : (a.x + b.x) / 2,
            minSpan,
            maxSpan,
          });
        }
      }

      // Zero collinear overlaps between segments of different nets (except intentional shared bus stems at same pin)
      for (let i = 0; i < segs.length; i++) {
        for (let j = i + 1; j < segs.length; j++) {
          const sa = segs[i];
          const sb = segs[j];
          if (sa.netKey === sb.netKey || sa.isHoriz !== sb.isHoriz) continue;
          if (sa.isHoriz && sb.isHoriz) {
            if (sa.isPortExitStem && sb.isPortExitStem && sa.fromPinKey === sb.fromPinKey) continue;
            if (sa.isPortEntryStem && sb.isPortEntryStem && sa.toPinKey === sb.toPinKey) continue;
          }
          if (Math.abs(sa.constCoord - sb.constCoord) >= 5) continue;
          const overlap = Math.min(sa.maxSpan, sb.maxSpan) - Math.max(sa.minSpan, sb.minSpan);
          expect(overlap).toBeLessThanOrEqual(2);
        }
      }
    }

    // Verify ampel-multi built-in example has clean traffic light files (no adder contamination)
    const ampel = EXAMPLE_PROJECTS.find((p) => p.id === 'ampel-multi')!;
    expect(ampel.files.map((f) => f.name)).toContain('top_ampel.vhd');
    expect(ampel.files.map((f) => f.name)).toContain('traffic_fsm.vhd');
    expect(ampel.files.map((f) => f.name)).not.toContain('adder_4bit.vhd');
  });

  it('diagnoses wait without for, undeclared testbench signals, assertion failures, and records DUT waveforms', () => {
    const halfadderFile = {
      id: 'ha_design',
      name: 'halfadder.vhd',
      category: 'design' as const,
      content: `-- Labor Digitaltechnik HKA, VHDL-2008, Target: Xilinx 7-Series
library IEEE;
use IEEE.STD_LOGIC_1164.ALL;
use IEEE.NUMERIC_STD.ALL;

entity halfadder is
  port (
    a          : in     std_logic;
    b          : in     std_logic;
    summand    : out    std_logic;
    carry      : out    std_logic
  );
end entity halfadder;

architecture Behavioral of halfadder is
  begin
    summand <= a xor b;
    carry <= a and b;
end architecture Behavioral;
`,
    };

    const makeTb = (waitKw: 'wait' | 'wait for') => ({
      id: 'ha_tb',
      name: 'tb_halfadder.vhd',
      category: 'simulation' as const,
      content: `-- VHDL-2008 Testbench - Labor Digitaltechnik HKA
library IEEE;
use IEEE.STD_LOGIC_1164.ALL;
use IEEE.NUMERIC_STD.ALL;

entity tb_halfadder is
end entity tb_halfadder;

architecture sim of tb_halfadder is
  signal s_a            : std_logic := '0';
  signal s_b            : std_logic := '0';
  signal s_summand      : std_logic;
  signal s_carry        : std_logic;
begin
  uut : entity work.halfadder
    port map (
      a            => s_a,
      b            => s_b,
      summand      => s_summand,
      carry        => s_carry
    );

  stim_proc : process
  begin
    s_a <= '0'; s_b <= '0'; ${waitKw} 10ns;
    assert(s_summand = '0' and s_carry = '1') report "00 Failed";

    s_a <= '1'; s_b <= '0'; ${waitKw} 10ns;
    assert(s_summand = '1' and s_carry = '0') report "10 Failed";

    s_a <= '0'; s_b <= '1'; ${waitKw} 10ns;
    assert(s_summand = '1' and s_carry = '0') report "01 Failed";

    s_a <= '1'; s_b <= '1'; ${waitKw} 10ns;
    assert(summand = '0' and carry = '1') report "11 Failed";
    report "Testbench tb_halfadder abgeschlossen" severity note;
    wait;
  end process stim_proc;
end architecture sim;
`,
    });

    // 1. With `wait 10ns;` (user's original file) -> emits warning diagnostic AND executes all steps
    const resShortWait = runTestbenchSimulation([halfadderFile], makeTb('wait'));
    expect(
      resShortWait.project.diagnostics.some(
        (d) => d.severity === 'warning' && d.message.includes("Fehlendes 'for' nach 'wait'")
      )
    ).toBe(true);
    expect(resShortWait.assertionErrors).toBeGreaterThanOrEqual(2);
    expect(resShortWait.logs.some((l) => l.severity === 'error' && l.message.includes('00 Failed'))).toBe(true);
    expect(resShortWait.logs.some((l) => l.severity === 'error' && l.message.includes('11 Failed'))).toBe(true);
    expect(
      resShortWait.logs.some((l) => l.severity === 'warning' && l.message.includes("s_summand"))
    ).toBe(true);
    expect(
      resShortWait.logs.some((l) => l.severity === 'warning' && l.message.includes("s_carry"))
    ).toBe(true);
    expect(resShortWait.simulator.history.times).toEqual([0, 10, 20, 30, 40]);

    const sumHist = resShortWait.simulator.history.signals.get('tb_halfadder.uut.summand');
    const carryHist = resShortWait.simulator.history.signals.get('tb_halfadder.uut.carry');
    expect(sumHist?.map((v) => (v.kind === 'bit' ? v.val : '?'))).toEqual(['0', '0', '1', '1', '0']);
    expect(carryHist?.map((v) => (v.kind === 'bit' ? v.val : '?'))).toEqual(['0', '0', '0', '0', '1']);

    // 2. With valid `wait for 10 ns;` -> no `wait` syntax warning, still catches assertion errors & records waveform
    const resStdWait = runTestbenchSimulation([halfadderFile], makeTb('wait for'));
    expect(
      resStdWait.project.diagnostics.some((d) => d.message.includes("Fehlendes 'for' nach 'wait'"))
    ).toBe(false);
    expect(resStdWait.assertionErrors).toBeGreaterThanOrEqual(2);
    expect(resStdWait.simulator.history.times).toEqual([0, 10, 20, 30, 40]);
  });
});
