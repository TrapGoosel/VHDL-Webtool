import {
  Completion,
  CompletionContext,
  CompletionResult,
  snippetCompletion,
} from '@codemirror/autocomplete';
import { ElaboratedProject } from './types';
import { formatVhdlType } from './values';

const VHDL_KEYWORD_COMPLETIONS: Completion[] = [
  'library', 'use', 'entity', 'is', 'generic', 'port', 'end', 'architecture', 'of',
  'begin', 'package', 'body', 'component', 'signal', 'variable', 'constant', 'type',
  'subtype', 'array', 'record', 'process', 'if', 'then', 'elsif', 'else', 'case',
  'when', 'others', 'for', 'in', 'out', 'inout', 'buffer', 'to', 'downto', 'loop',
  'while', 'generate', 'map', 'with', 'select', 'wait', 'wait for', 'report', 'assert',
  'severity', 'null', 'after', 'all', 'open', 'and', 'or', 'xor', 'nand', 'nor', 'xnor',
  'not', 'mod', 'rem', 'abs', 'work',
].map((kw) => ({ label: kw, type: 'keyword' }));

const VHDL_TYPE_COMPLETIONS: Completion[] = [
  { label: 'std_logic', type: 'type', detail: 'IEEE 1164' },
  { label: 'std_logic_vector', type: 'type', detail: '(MSB downto LSB)' },
  { label: 'unsigned', type: 'type', detail: 'numeric_std' },
  { label: 'signed', type: 'type', detail: 'numeric_std' },
  { label: 'integer', type: 'type', detail: 'range' },
  { label: 'natural', type: 'type', detail: '0..' },
  { label: 'positive', type: 'type', detail: '1..' },
  { label: 'boolean', type: 'type', detail: 'true/false' },
  { label: 'rising_edge', type: 'function', detail: '(clk)' },
  { label: 'falling_edge', type: 'function', detail: '(clk)' },
  { label: 'to_unsigned', type: 'function', detail: '(val, width)' },
  { label: 'to_signed', type: 'function', detail: '(val, width)' },
  { label: 'to_integer', type: 'function', detail: '(vec)' },
  { label: 'resize', type: 'function', detail: '(vec, width)' },
  { label: 'shift_left', type: 'function', detail: '(vec, count)' },
  { label: 'shift_right', type: 'function', detail: '(vec, count)' },
  { label: 'IEEE.STD_LOGIC_1164.ALL', type: 'namespace', detail: 'package' },
  { label: 'IEEE.NUMERIC_STD.ALL', type: 'namespace', detail: 'package' },
];

const VHDL_SNIPPETS: Completion[] = [
  snippetCompletion(
    `library IEEE;\nuse IEEE.STD_LOGIC_1164.ALL;\nuse IEEE.NUMERIC_STD.ALL;\n\nentity \${name} is\n  port (\n    clk : in  std_logic;\n    rst : in  std_logic;\n    \${out_sig} : out std_logic\n  );\nend entity \${name};\n\narchitecture Behavioral of \${name} is\nbegin\n  \${}\nend architecture Behavioral;\n`,
    { label: 'entity_tpl', type: 'keyword', detail: 'VHDL-2008 Entity + Architecture' }
  ),
  snippetCompletion(
    `process(\${clk}, \${rst})\nbegin\n  if \${rst} = '1' then\n    \${reg} <= '0';\n  elsif rising_edge(\${clk}) then\n    \${}\n  end if;\nend process;`,
    { label: 'proc_clk', type: 'keyword', detail: 'Getakteter Prozess (clk, rst)' }
  ),
  snippetCompletion(
    `process(all)\nbegin\n  \${}\nend process;`,
    { label: 'proc_comb', type: 'keyword', detail: 'Kombinatorischer Prozess (VHDL-2008)' }
  ),
  snippetCompletion(
    `if rising_edge(\${clk}) then\n  \${}\nend if;`,
    { label: 'if_re', type: 'keyword', detail: 'if rising_edge(clk)' }
  ),
  snippetCompletion(
    `case \${state} is\n  when \${S_IDLE} =>\n    \${}\n  when others =>\n    null;\nend case;`,
    { label: 'case_tpl', type: 'keyword', detail: 'case ... is' }
  ),
  snippetCompletion(
    `\${gen_lbl} : for \${i} in \${0} to \${3} generate\n  \${}\nend generate;`,
    { label: 'for_gen', type: 'keyword', detail: 'for ... generate' }
  ),
  snippetCompletion(
    `\${u_inst} : entity work.\${modul}\n  port map (\n    \${port} => \${sig}\n  );`,
    { label: 'inst_ent', type: 'keyword', detail: 'Entity-Instanziierung' }
  ),
];

const XDC_COMPLETIONS: Completion[] = [
  { label: 'set_property', type: 'keyword', detail: 'XDC property' },
  { label: 'create_clock', type: 'keyword', detail: 'Timing constraint' },
  { label: 'get_ports', type: 'function', detail: '[get_ports { ... }]' },
  { label: 'get_pins', type: 'function', detail: '[get_pins { ... }]' },
  { label: 'PACKAGE_PIN', type: 'property', detail: 'FPGA Pin' },
  { label: 'IOSTANDARD', type: 'property', detail: 'I/O Standard' },
  { label: 'LVCMOS33', type: 'constant', detail: '3.3V CMOS (Basys 3 / Nexys)' },
  { label: 'LVCMOS18', type: 'constant', detail: '1.8V CMOS' },
  snippetCompletion(
    `set_property -dict { PACKAGE_PIN \${V17} IOSTANDARD LVCMOS33 } [get_ports { \${port} }]`,
    { label: 'pin_xdc', type: 'keyword', detail: 'Basys 3 Pin-Constraint' }
  ),
  snippetCompletion(
    `create_clock -add -name \${sys_clk_pin} -period \${10.00} -waveform {0 5} [get_ports { \${clk} }]`,
    { label: 'clk_xdc', type: 'keyword', detail: 'Clock-Constraint (100 MHz)' }
  ),
];

export function createVhdlCompletionSource(getProject: () => ElaboratedProject | null) {
  return (context: CompletionContext): CompletionResult | null => {
    const word = context.matchBefore(/[a-zA-Z_][a-zA-Z0-9_.]*/);
    if (!word && !context.explicit) return null;
    const from = word ? word.from : context.pos;

    const project = getProject();
    const projectSymbols: Completion[] = [];
    const seen = new Set<string>();

    if (project) {
      for (const inst of project.allInstances) {
        if (!seen.has(inst.entityName.toLowerCase())) {
          seen.add(inst.entityName.toLowerCase());
          projectSymbols.push({
            label: inst.entityName,
            type: 'class',
            detail: 'entity',
          });
        }
        for (const sig of inst.signals.values()) {
          const key = sig.name.toLowerCase();
          if (!seen.has(key)) {
            seen.add(key);
            projectSymbols.push({
              label: sig.name,
              type: sig.isPort ? 'variable' : 'property',
              detail: `${sig.direction ? sig.direction + ' ' : ''}${formatVhdlType(sig.type)}`,
              boost: 2,
            });
          }
        }
        for (const [cName] of inst.constants) {
          if (!seen.has(cName.toLowerCase())) {
            seen.add(cName.toLowerCase());
            projectSymbols.push({ label: cName, type: 'constant', detail: 'constant' });
          }
        }
        for (const [gName] of inst.generics) {
          if (!seen.has(gName.toLowerCase())) {
            seen.add(gName.toLowerCase());
            projectSymbols.push({ label: gName, type: 'constant', detail: 'generic' });
          }
        }
        for (const [lit, info] of inst.enumLiteralToType) {
          if (!seen.has(lit.toLowerCase())) {
            seen.add(lit.toLowerCase());
            projectSymbols.push({ label: lit, type: 'enum', detail: info.typeName });
          }
        }
      }
    }

    return {
      from,
      options: [
        ...projectSymbols,
        ...VHDL_SNIPPETS,
        ...VHDL_TYPE_COMPLETIONS,
        ...VHDL_KEYWORD_COMPLETIONS,
      ],
      validFor: /^[a-zA-Z0-9_.]*$/,
    };
  };
}

export function createXdcCompletionSource(getProject: () => ElaboratedProject | null) {
  return (context: CompletionContext): CompletionResult | null => {
    const word = context.matchBefore(/[a-zA-Z_][a-zA-Z0-9_\[\]]*/);
    if (!word && !context.explicit) return null;
    const from = word ? word.from : context.pos;

    const portCompletions: Completion[] = [];
    const project = getProject();
    if (project?.rootInstance) {
      for (const sig of project.rootInstance.signals.values()) {
        if (!sig.isPort) continue;
        if (sig.type.kind === 'vector') {
          for (let b = sig.type.low; b <= sig.type.high; b++) {
            portCompletions.push({
              label: `${sig.name}[${b}]`,
              type: 'variable',
              detail: `${sig.direction ?? 'port'} bit`,
              boost: 2,
            });
          }
        } else {
          portCompletions.push({
            label: sig.name,
            type: 'variable',
            detail: sig.direction ?? 'port',
            boost: 2,
          });
        }
      }
    }

    return {
      from,
      options: [...portCompletions, ...XDC_COMPLETIONS],
      validFor: /^[a-zA-Z0-9_\[\]]*$/,
    };
  };
}
