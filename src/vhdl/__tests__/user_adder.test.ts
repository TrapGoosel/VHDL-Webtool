import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { elaborateProject } from '../elaborator';
import { buildSchematic } from '../schematicBuilder';
import { VhdlSimulator } from '../simulator';
import { VhdlFile } from '../types';
import { bitsToUnsignedInt, toBinaryBits } from '../values';

const USER_DIR = 'c:\\Users\\l00ps\\Downloads\\Neuer Ordner';
const FILE_NAMES = [
  'latch_4bit.vhd',
  'adder_4bit.vhd',
  'halfadder.vhd',
  'fulladder.vhd',
  'top_level.vhd',
];

function loadUserFiles(): VhdlFile[] {
  return FILE_NAMES.map((name, idx) => ({
    id: `user_${idx}`,
    name,
    content: fs.readFileSync(path.join(USER_DIR, name), 'utf8'),
  }));
}

describe('User 4-Bit Latch + Ripple-Carry Adder Project', () => {
  it('elaborates all 5 files with zero errors and detects top_level + full hierarchy', () => {
    const files = loadUserFiles();
    const project = elaborateProject(files);

    const errors = project.diagnostics.filter((d) => d.severity === 'error');
    expect(errors).toHaveLength(0);
    expect(project.topEntity).toBe('top_level');
    expect(project.rootInstance).not.toBeNull();

    const root = project.rootInstance!;
    expect(root.children.map((c) => c.instanceName)).toEqual([
      'summand_a_latch_instance',
      'summand_b_latch_instance',
      'adder_instance',
    ]);

    const adder = root.children.find((c) => c.instanceName === 'adder_instance')!;
    expect(adder.children.map((c) => c.instanceName)).toEqual([
      'firsthalfadder',
      'addergen_1_fulladder_x',
      'addergen_2_fulladder_x',
      'addergen_3_fulladder_x',
    ]);
  });

  it('simulates latching A and B via btn0/btn1 + switch and computes exact 5-bit sum on led', () => {
    const files = loadUserFiles();
    const project = elaborateProject(files);
    const sim = new VhdlSimulator(project, 'zero');

    const setSwitch = (val: number) => {
      sim.setInput('switch', {
        kind: 'vector',
        bits: toBinaryBits(val, 4),
        high: 3,
        low: 0,
        dir: 'downto',
      });
    };

    const readLed = (): number => {
      const v = sim.getSignalValue('top_level.led');
      expect(v?.kind).toBe('vector');
      return v?.kind === 'vector' ? (bitsToUnsignedInt(v.bits) ?? -1) : -1;
    };

    const latchAndAdd = (a: number, b: number) => {
      // Latch operand A with btn0
      setSwitch(a);
      sim.setInput('btn0', { kind: 'bit', val: '1' });
      sim.setInput('btn0', { kind: 'bit', val: '0' });

      // Latch operand B with btn1
      setSwitch(b);
      sim.setInput('btn1', { kind: 'bit', val: '1' });
      sim.setInput('btn1', { kind: 'bit', val: '0' });

      // Change switch while both gates are 0 -> latches must retain A and B!
      setSwitch(0);
      return readLed();
    };

    expect(latchAndAdd(0, 0)).toBe(0);
    expect(latchAndAdd(5, 7)).toBe(12);
    expect(latchAndAdd(9, 6)).toBe(15);
    expect(latchAndAdd(15, 1)).toBe(16); // led(4) carry = 1, led(3 downto 0) = 0000
    expect(latchAndAdd(8, 8)).toBe(16);
    expect(latchAndAdd(15, 15)).toBe(30); // max 4-bit + 4-bit = 30 ("11110")

    // Verify latch retention explicitly: switch changed to 15 with btn0=0, btn1=0 keeps 30
    setSwitch(15);
    expect(readLed()).toBe(30);
    setSwitch(3);
    expect(readLed()).toBe(30);

    // Check zero simulation warnings (no combinational loop delta overflow!)
    expect(sim.logs.filter((l) => l.severity === 'warning')).toHaveLength(0);
  });

  it('builds connected RTL schematics for top_level and adder_4bit ripple-carry chain', () => {
    const files = loadUserFiles();
    const project = elaborateProject(files);
    const root = project.rootInstance!;
    const topGraph = buildSchematic(root);

    expect(topGraph.nodes.map((n) => n.label)).toEqual(
      expect.arrayContaining([
        'btn0',
        'btn1',
        'switch',
        'led',
        'summand_a_latch_instance',
        'summand_b_latch_instance',
        'adder_instance',
      ])
    );
    expect(topGraph.edges.length).toBeGreaterThanOrEqual(6);

    const adderInst = root.children.find((c) => c.instanceName === 'adder_instance')!;
    const adderGraph = buildSchematic(adderInst);

    expect(adderGraph.nodes.map((n) => n.label)).toEqual(
      expect.arrayContaining([
        'a',
        'b',
        'summand',
        'carry',
        'firsthalfadder',
        'addergen_1_fulladder_x',
        'addergen_2_fulladder_x',
        'addergen_3_fulladder_x',
      ])
    );

    // Verify ripple-carry chain edges exist:
    // firsthalfadder -> addergen_1_fulladder_x -> addergen_2_fulladder_x -> addergen_3_fulladder_x -> rtl_*_carry -> port_out_carry
    const edgePairs = adderGraph.edges.map((e) => `${e.fromNode}->${e.toNode}:${e.label}`);
    expect(edgePairs).toContain('sub_firsthalfadder->sub_addergen_1_fulladder_x:carry_output(0)');
    expect(edgePairs).toContain(
      'sub_addergen_1_fulladder_x->sub_addergen_2_fulladder_x:carry_output(1)'
    );
    expect(edgePairs).toContain(
      'sub_addergen_2_fulladder_x->sub_addergen_3_fulladder_x:carry_output(2)'
    );
    expect(
      edgePairs.some((p) => p.startsWith('sub_addergen_3_fulladder_x->rtl_') && p.endsWith(':carry_output(3)'))
    ).toBe(true);
    expect(
      edgePairs.some((p) => p.includes('->port_out_carry:carry'))
    ).toBe(true);
  });
});
