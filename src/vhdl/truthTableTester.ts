import { VhdlSimulator } from './simulator';
import { ElaboratedProject, LogicBit, VhdlValue } from './types';
import { formatShortValue, toBinaryBits, typeBitWidth } from './values';

export interface TruthTablePortCol {
  name: string;
  width: number;
}

export interface TruthTableRow {
  inputs: string[];
  outputs: string[];
  rawInputs: { portName: string; value: VhdlValue }[];
}

export interface TruthTableReport {
  supported: boolean;
  reason?: string;
  entityName: string;
  totalInputBits: number;
  isClocked: boolean;
  inputCols: TruthTablePortCol[];
  outputCols: TruthTablePortCol[];
  rows: TruthTableRow[];
}

export function generateCombinationalTruthTable(
  project: ElaboratedProject,
  maxInputBits = 8
): TruthTableReport {
  const root = project.rootInstance;
  if (!root) {
    return {
      supported: false,
      reason: 'Kein Top-Level Modul elaboriert.',
      entityName: '-',
      totalInputBits: 0,
      isClocked: false,
      inputCols: [],
      outputCols: [],
      rows: [],
    };
  }

  const allPorts = Array.from(root.signals.values()).filter((s) => s.isPort);
  const inputPorts = allPorts.filter(
    (p) => (p.direction === 'in' || p.direction === 'inout') && !p.isClock
  );
  const outputPorts = allPorts.filter(
    (p) => p.direction === 'out' || p.direction === 'buffer' || p.direction === 'inout'
  );

  const isClocked = project.clocks.length > 0;
  const totalInputBits = inputPorts.reduce((sum, p) => sum + typeBitWidth(p.type), 0);

  const inputCols: TruthTablePortCol[] = inputPorts.map((p) => ({
    name: p.name,
    width: typeBitWidth(p.type),
  }));
  const outputCols: TruthTablePortCol[] = outputPorts.map((p) => ({
    name: p.name,
    width: typeBitWidth(p.type),
  }));

  if (inputPorts.length === 0 || outputPorts.length === 0) {
    return {
      supported: false,
      reason: 'Mindestens ein Eingangs- und ein Ausgangsport wird benötigt.',
      entityName: root.entityName,
      totalInputBits,
      isClocked,
      inputCols,
      outputCols,
      rows: [],
    };
  }

  if (totalInputBits > maxInputBits) {
    return {
      supported: false,
      reason: `Zu viele Eingangsbits (${totalInputBits} Bit). Der automatische Tester unterstützt bis zu ${maxInputBits} Bit (max. ${1 << maxInputBits} Kombinationen).`,
      entityName: root.entityName,
      totalInputBits,
      isClocked,
      inputCols,
      outputCols,
      rows: [],
    };
  }

  const rowCount = 1 << totalInputBits;
  const sim = new VhdlSimulator(project, 'zero');
  const rows: TruthTableRow[] = [];

  for (let combo = 0; combo < rowCount; combo++) {
    let bitShift = totalInputBits;
    const rawInputs: { portName: string; value: VhdlValue }[] = [];
    const inputStrings: string[] = [];

    for (const inp of inputPorts) {
      const w = typeBitWidth(inp.type);
      bitShift -= w;
      const sliceVal = (combo >> bitShift) & ((1 << w) - 1);

      let val: VhdlValue;
      if (inp.type.kind === 'boolean') {
        val = { kind: 'boolean', val: sliceVal !== 0 };
        inputStrings.push(sliceVal !== 0 ? 'true' : 'false');
      } else if (inp.type.kind === 'vector') {
        const bits: LogicBit[] = toBinaryBits(sliceVal, w, inp.type.signed);
        val = {
          kind: 'vector',
          bits,
          high: inp.type.high,
          low: inp.type.low,
          dir: inp.type.dir,
          signed: inp.type.signed,
        };
        inputStrings.push(bits.join(''));
      } else {
        val = { kind: 'bit', val: sliceVal !== 0 ? '1' : '0' };
        inputStrings.push(sliceVal !== 0 ? '1' : '0');
      }

      sim.setInput(inp.name, val);
      rawInputs.push({ portName: inp.name, value: val });
    }

    const outputStrings = outputPorts.map((outP) => {
      const val = sim.getSignalValue(outP.path);
      if (!val) return '?';
      if (val.kind === 'vector') return val.bits.join('');
      return formatShortValue(val, 'bin');
    });

    rows.push({
      inputs: inputStrings,
      outputs: outputStrings,
      rawInputs,
    });
  }

  return {
    supported: true,
    entityName: root.entityName,
    totalInputBits,
    isClocked,
    inputCols,
    outputCols,
    rows,
  };
}

export function truthTableToMarkdown(report: TruthTableReport): string {
  const headers = [
    ...report.inputCols.map((c) => (c.width > 1 ? `${c.name}[${c.width - 1}:0]` : c.name)),
    ...report.outputCols.map((c) => (c.width > 1 ? `${c.name}[${c.width - 1}:0]` : c.name)),
  ];
  const sep = headers.map(() => '---');
  const lines = [
    `| ${headers.join(' | ')} |`,
    `| ${sep.join(' | ')} |`,
    ...report.rows.map((r) => `| ${[...r.inputs, ...r.outputs].join(' | ')} |`),
  ];
  return lines.join('\n');
}
