import {
  Diagnostic,
  ResolvedSignalInfo,
  VhdlFile,
  XdcClockConstraint,
  XdcPinConstraint,
} from './types';

export interface XdcParseResult {
  pinConstraints: XdcPinConstraint[];
  clockConstraints: XdcClockConstraint[];
  diagnostics: Diagnostic[];
}

function parsePortSelector(raw: string): { portName: string; bitIndex?: number } | null {
  const cleaned = raw.trim().replace(/^\{|\}$/g, '').trim();
  const match = /^([a-zA-Z_][a-zA-Z0-9_]*)(?:\[(\d+)\])?$/.exec(cleaned);
  if (!match) return null;
  return {
    portName: match[1],
    bitIndex: match[2] !== undefined ? parseInt(match[2], 10) : undefined,
  };
}

export function parseXdcFiles(files: VhdlFile[]): XdcParseResult {
  const pinConstraints: XdcPinConstraint[] = [];
  const clockConstraints: XdcClockConstraint[] = [];
  const diagnostics: Diagnostic[] = [];

  const upsertPin = (entry: Partial<XdcPinConstraint> & { portName: string; line: number; file: string }) => {
    const existing = pinConstraints.find(
      (p) =>
        p.portName.toLowerCase() === entry.portName.toLowerCase() &&
        p.bitIndex === entry.bitIndex
    );
    if (existing) {
      if (entry.packagePin) existing.packagePin = entry.packagePin;
      if (entry.ioStandard) existing.ioStandard = entry.ioStandard;
    } else {
      pinConstraints.push({
        portName: entry.portName,
        bitIndex: entry.bitIndex,
        packagePin: entry.packagePin ?? '',
        ioStandard: entry.ioStandard,
        line: entry.line,
        file: entry.file,
      });
    }
  };

  for (const f of files) {
    const isXdc = f.category === 'constraint' || f.name.toLowerCase().endsWith('.xdc');
    if (!isXdc) continue;

    const lines = f.content.split(/\r?\n/);
    lines.forEach((rawLine, idx) => {
      const lineNum = idx + 1;
      const line = rawLine.replace(/#.*$/, '').trim();
      if (!line) return;

      // 1. set_property -dict { PACKAGE_PIN W5 IOSTANDARD LVCMOS33 } [get_ports { clk }]
      const dictMatch =
        /^set_property\s+-dict\s*\{([^}]+)\}\s*\[get_ports\s+(.+)\]\s*$/i.exec(line);
      if (dictMatch) {
        const dictBody = dictMatch[1];
        const portSel = parsePortSelector(dictMatch[2]);
        if (!portSel) {
          diagnostics.push({
            file: f.name,
            line: lineNum,
            col: 1,
            severity: 'warning',
            message: `Ungültiger get_ports-Ausdruck in '${dictMatch[2]}'`,
          });
          return;
        }
        const pinM = /PACKAGE_PIN\s+([A-Za-z0-9_]+)/i.exec(dictBody);
        const ioM = /IOSTANDARD\s+([A-Za-z0-9_]+)/i.exec(dictBody);
        upsertPin({
          portName: portSel.portName,
          bitIndex: portSel.bitIndex,
          packagePin: pinM?.[1],
          ioStandard: ioM?.[1],
          line: lineNum,
          file: f.name,
        });
        return;
      }

      // 2. set_property PACKAGE_PIN V17 [get_ports {sw[0]}]
      const singleMatch =
        /^set_property\s+(PACKAGE_PIN|IOSTANDARD)\s+([A-Za-z0-9_]+)\s+\[get_ports\s+(.+)\]\s*$/i.exec(
          line
        );
      if (singleMatch) {
        const prop = singleMatch[1].toUpperCase();
        const val = singleMatch[2];
        const portSel = parsePortSelector(singleMatch[3]);
        if (!portSel) return;
        upsertPin({
          portName: portSel.portName,
          bitIndex: portSel.bitIndex,
          packagePin: prop === 'PACKAGE_PIN' ? val : undefined,
          ioStandard: prop === 'IOSTANDARD' ? val : undefined,
          line: lineNum,
          file: f.name,
        });
        return;
      }

      // 3. create_clock -add -name sys_clk_pin -period 10.00 -waveform {0 5} [get_ports clk]
      if (/^create_clock\b/i.test(line)) {
        const periodM = /-period\s+([0-9]+(?:\.[0-9]+)?)/i.exec(line);
        const nameM = /-name\s+([A-Za-z0-9_]+)/i.exec(line);
        const portM = /\[get_ports\s+(.+)\]\s*$/i.exec(line);
        if (periodM && portM) {
          const portSel = parsePortSelector(portM[1]);
          if (portSel) {
            clockConstraints.push({
              name: nameM?.[1],
              portName: portSel.portName,
              periodNs: parseFloat(periodM[1]),
              line: lineNum,
              file: f.name,
            });
          }
        }
      }
    });
  }

  return { pinConstraints, clockConstraints, diagnostics };
}

const BASYS3_SW = ['V17', 'V16', 'W16', 'W17', 'W15', 'V15', 'W14', 'W13', 'V2', 'T3', 'T2', 'R3', 'W2', 'U1', 'T1', 'R2'];
const BASYS3_LED = ['U16', 'E19', 'U19', 'V19', 'W18', 'U15', 'U14', 'V14', 'V13', 'V3', 'W3', 'U3', 'P3', 'N3', 'P1', 'L1'];
const BASYS3_BTN = ['U18', 'T18', 'W19', 'T17', 'U17'];
const BASYS3_SEG = ['W7', 'W6', 'U8', 'V8', 'U5', 'V5', 'U7'];

const NEXYS_SW = ['J15', 'L16', 'M13', 'R15', 'R17', 'T18', 'U18', 'R13', 'T8', 'U8', 'R16', 'T13', 'H6', 'U12', 'U11', 'V10'];
const NEXYS_LED = ['H17', 'K15', 'J13', 'N14', 'R18', 'V17', 'U17', 'U16', 'V16', 'T15', 'U14', 'T16', 'V15', 'V14', 'V12', 'V11'];
const NEXYS_BTN = ['N17', 'M18', 'P17', 'M17', 'P18'];
const NEXYS_SEG = ['T10', 'R10', 'K16', 'K13', 'P15', 'T11', 'L18'];

export function generateXdcTemplate(
  entityName: string,
  ports: ResolvedSignalInfo[],
  board: 'basys3' | 'nexys-a7' = 'basys3'
): string {
  const swPins = board === 'basys3' ? BASYS3_SW : NEXYS_SW;
  const ledPins = board === 'basys3' ? BASYS3_LED : NEXYS_LED;
  const btnPins = board === 'basys3' ? BASYS3_BTN : NEXYS_BTN;
  const segPins = board === 'basys3' ? BASYS3_SEG : NEXYS_SEG;
  const clkPin = board === 'basys3' ? 'W5' : 'E3';
  const part = board === 'basys3' ? 'xc7a35tcpg236-1' : 'xc7a100tcsg324-1';
  const boardName = board === 'basys3' ? 'Digilent Basys 3' : 'Digilent Nexys A7-100T';

  const lines: string[] = [
    `## Xilinx 7-Series Constraints (${boardName} - ${part})`,
    `## Top-Level Entity: ${entityName || 'top_level'} - Labor Digitaltechnik HKA`,
    '',
  ];

  let swIdx = 0;
  let ledIdx = 0;
  let btnIdx = 0;

  for (const p of ports) {
    if (!p.isPort) continue;
    const lower = p.name.toLowerCase();

    if (p.isClock || lower === 'clk' || lower === 'clock') {
      lines.push(`## Clock (${p.name})`);
      lines.push(`set_property -dict { PACKAGE_PIN ${clkPin} IOSTANDARD LVCMOS33 } [get_ports { ${p.name} }]`);
      lines.push(`create_clock -add -name sys_clk_pin -period 10.00 -waveform {0 5} [get_ports { ${p.name} }]`);
      lines.push('');
      continue;
    }

    if (p.type.kind === 'vector') {
      const lo = p.type.low;
      const hi = p.type.high;
      lines.push(`## Bus ${p.name}(${hi} ${p.type.dir} ${lo})`);
      for (let b = lo; b <= hi; b++) {
        let pin = 'A14';
        if (/seg|disp/i.test(lower)) {
          pin = segPins[(b - lo) % segPins.length];
        } else if (p.direction === 'out' || p.direction === 'buffer' || /led|out|res/i.test(lower)) {
          pin = ledPins[ledIdx++ % ledPins.length];
        } else {
          pin = swPins[swIdx++ % swPins.length];
        }
        lines.push(`set_property -dict { PACKAGE_PIN ${pin} IOSTANDARD LVCMOS33 } [get_ports { ${p.name}[${b}] }]`);
      }
      lines.push('');
    } else {
      let pin = 'V17';
      if (/btn|rst|reset|req|key|step|load/i.test(lower)) {
        pin = btnPins[btnIdx++ % btnPins.length];
      } else if (p.direction === 'out' || p.direction === 'buffer') {
        pin = ledPins[ledIdx++ % ledPins.length];
      } else {
        pin = swPins[swIdx++ % swPins.length];
      }
      lines.push(`set_property -dict { PACKAGE_PIN ${pin} IOSTANDARD LVCMOS33 } [get_ports { ${p.name} }]`);
    }
  }

  return lines.join('\n') + '\n';
}
