import { describe, expect, it } from 'vitest';
import { EXAMPLE_PROJECTS } from '../../examples/projects';
import { elaborateProject } from '../elaborator';
import {
  buildProjectZip,
  decodeProjectShareHash,
  encodeProjectShareHash,
} from '../exportUtils';
import { lintElaboratedProject } from '../linter';
import { formatVhdlCode } from '../formatter';
import { runTestbenchSimulation } from '../testbench';
import { generateCombinationalTruthTable } from '../truthTableTester';
import { VhdlFile } from '../types';
import { generateXdcTemplate } from '../xdc';

describe('Advanced Labor Features (Loop Wait, Linter, Export, Truth Table)', () => {
  it('executes wait for inside for-loop testbenches across all iterations', () => {
    const fulladder: VhdlFile = {
      id: 'fa',
      name: 'fulladder.vhd',
      category: 'design',
      content: `library IEEE;
use IEEE.STD_LOGIC_1164.ALL;
entity fulladder is
  port (a, b, cin : in std_logic; sum, cout : out std_logic);
end entity fulladder;
architecture rtl of fulladder is
begin
  sum  <= a xor b xor cin;
  cout <= (a and b) or (cin and (a xor b));
end architecture rtl;`,
    };

    const loopTb: VhdlFile = {
      id: 'tb_loop',
      name: 'tb_loop.vhd',
      category: 'simulation',
      content: `library IEEE;
use IEEE.STD_LOGIC_1164.ALL;
use IEEE.NUMERIC_STD.ALL;

entity tb_loop is
end entity tb_loop;

architecture sim of tb_loop is
  signal s_vec  : std_logic_vector(2 downto 0) := "000";
  signal s_sum  : std_logic;
  signal s_cout : std_logic;
begin
  uut : entity work.fulladder
    port map (a => s_vec(2), b => s_vec(1), cin => s_vec(0), sum => s_sum, cout => s_cout);

  stim : process
  begin
    for i in 0 to 7 loop
      s_vec <= std_logic_vector(to_unsigned(i, 3));
      wait for 10 ns;
      assert (s_sum = (s_vec(2) xor s_vec(1) xor s_vec(0)))
        report "Sum mismatch in loop" severity error;
    end loop;
    wait;
  end process stim;
end architecture sim;`,
    };

    const res = runTestbenchSimulation([fulladder], loopTb, 'zero');
    expect(res.assertionErrors).toBe(0);
    expect(res.stepsExecuted).toBeGreaterThanOrEqual(8);
    expect(res.simulator.history.times).toEqual([0, 10, 20, 30, 40, 50, 60, 70, 80]);
  });

  it('detects latches, missing sensitivity signals, and bit-width mismatches cleanly', () => {
    const buggyFile: VhdlFile = {
      id: 'buggy',
      name: 'buggy.vhd',
      category: 'design',
      content: `library IEEE;
use IEEE.STD_LOGIC_1164.ALL;
entity buggy is
  port (
    a, b, sel : in std_logic;
    bus_in    : in std_logic_vector(2 downto 0);
    y_latch   : out std_logic;
    y_case    : out std_logic;
    y_sens    : out std_logic;
    bus_out   : out std_logic_vector(3 downto 0)
  );
end entity buggy;
architecture rtl of buggy is
begin
  -- 1. Unintentional if latch + missing sensitivity signal b
  process(a)
  begin
    if sel = '1' then
      y_latch <= a;
    end if;
    y_sens <= a and b;
  end process;

  -- 2. Case latch (missing when others)
  process(all)
  begin
    case sel is
      when '1' => y_case <= '1';
    end case;
  end process;

  -- 3. Bit-width mismatch (3-bit literal and 3-bit signal assigned to 4-bit target)
  bus_out <= bus_in;
end architecture rtl;`,
    };

    const elab = elaborateProject([buggyFile], 'buggy');
    const warns = lintElaboratedProject(elab);
    const msgs = warns.map((w) => w.message);

    expect(msgs.some((m) => m.includes("Unbeabsichtigter Latch für Signal 'y_latch'"))).toBe(true);
    expect(msgs.some((m) => m.includes("Unbeabsichtigter Latch für Signal 'y_case'"))).toBe(true);
    expect(msgs.some((m) => m.includes('Sensitivitätsliste') && m.includes('sel'))).toBe(true);
    expect(msgs.some((m) => m.includes('Bitbreiten-Konflikt'))).toBe(true);
  });

  it('builds valid PKZIP Vivado archives and round-trips project share URL hashes', () => {
    const files: VhdlFile[] = [
      { id: '1', name: 'top.vhd', category: 'design', content: '-- design code' },
      { id: '2', name: 'pins.xdc', category: 'constraint', content: '# xdc' },
      { id: '3', name: 'tb_top.vhd', category: 'simulation', content: '-- tb' },
    ];

    const zipBytes = buildProjectZip(files);
    expect(zipBytes[0]).toBe(0x50); // 'P'
    expect(zipBytes[1]).toBe(0x4b); // 'K'
    const zipText = new TextDecoder().decode(zipBytes);
    expect(zipText).toContain('src/top.vhd');
    expect(zipText).toContain('constraints/pins.xdc');
    expect(zipText).toContain('sim/tb_top.vhd');

    const hash = encodeProjectShareHash('top', files);
    expect(hash.startsWith('#project=')).toBe(true);
    const decoded = decodeProjectShareHash(hash);
    expect(decoded).not.toBeNull();
    expect(decoded!.topEntity).toBe('top');
    expect(decoded!.files).toHaveLength(3);
    expect(decoded!.files[0].name).toBe('top.vhd');
    expect(decoded!.files[1].category).toBe('constraint');
  });

  it('generates complete combinational truth tables for halfadder and fulladder', () => {
    const hka = EXAMPLE_PROJECTS.find((p) => p.id === 'hka-latch-adder')!;
    const haElab = elaborateProject(hka.files, 'halfadder');
    const haTable = generateCombinationalTruthTable(haElab);
    expect(haTable.supported).toBe(true);
    expect(haTable.rows).toHaveLength(4);
    expect(haTable.rows.map((r) => r.outputs)).toEqual([
      ['0', '0'],
      ['1', '0'],
      ['1', '0'],
      ['0', '1'],
    ]);

    const faElab = elaborateProject(hka.files, 'fulladder');
    const faTable = generateCombinationalTruthTable(faElab);
    expect(faTable.supported).toBe(true);
    expect(faTable.rows).toHaveLength(8);
    expect(faTable.rows[7].inputs).toEqual(['1', '1', '1']);
    expect(faTable.rows[7].outputs).toEqual(['1', '1']);
  });

  it('formats entity, port, process, if/elsif/else and case/when indentation cleanly', () => {
    const messy = [
      'library ieee;',
      'use ieee.std_logic_1164.all;',
      '',
      '',
      '',
      'entity demo is',
      'port (',
      'clk : in std_logic;',
      'sel : in std_logic_vector(1 downto 0);',
      'y : out std_logic',
      ');',
      'end entity demo;',
      'architecture rtl of demo is',
      'begin',
      'process (all)',
      'begin',
      'if clk = \'1\' then',
      'case sel is',
      'when "00" =>',
      'y <= \'0\';',
      'when others =>',
      'y <= \'1\';',
      'end case;',
      'elsif clk = \'0\' then',
      'y <= \'0\';',
      'else',
      'y <= \'0\';',
      'end if;',
      'end process;',
      'end architecture rtl;',
    ].join('\n');

    const formatted = formatVhdlCode(messy);
    expect(formatted).toBe(
      [
        'library ieee;',
        'use ieee.std_logic_1164.all;',
        '',
        'entity demo is',
        '  port (',
        '    clk : in std_logic;',
        '    sel : in std_logic_vector(1 downto 0);',
        '    y : out std_logic',
        '  );',
        'end entity demo;',
        'architecture rtl of demo is',
        'begin',
        '  process (all)',
        '  begin',
        '    if clk = \'1\' then',
        '      case sel is',
        '        when "00" =>',
        '          y <= \'0\';',
        '        when others =>',
        '          y <= \'1\';',
        '      end case;',
        '    elsif clk = \'0\' then',
        '      y <= \'0\';',
        '    else',
        '      y <= \'0\';',
        '    end if;',
        '  end process;',
        'end architecture rtl;',
      ].join('\n')
    );
  });

  it('generates valid Cmod A7-15T (xc7a15tcpg236-1) XDC constraints with unique pins', () => {
    const hka = EXAMPLE_PROJECTS.find((p) => p.id === 'hka-latch-adder')!;
    const elab = elaborateProject(hka.files, 'top_level');
    const ports = Array.from(elab.rootInstance!.signals.values()).filter((s) => s.isPort);
    const xdc = generateXdcTemplate('top_level', ports, 'cmod-a7-15t');

    expect(xdc).toContain('Digilent Cmod A7-15T - xc7a15tcpg236-1');
    expect(xdc).toContain('PACKAGE_PIN A18');
    expect(xdc).toContain('PACKAGE_PIN B18');
    expect(xdc).toContain('PACKAGE_PIN M3');
    expect(xdc).toContain('PACKAGE_PIN A17');
    expect(xdc).toContain('PACKAGE_PIN C16');

    const pins = Array.from(xdc.matchAll(/PACKAGE_PIN\s+([A-Z0-9]+)/g)).map((m) => m[1]);
    expect(new Set(pins).size).toBe(pins.length);
  });
});
