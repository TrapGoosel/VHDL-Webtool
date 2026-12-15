import React, { useMemo, useState } from 'react';
import { AlertTriangle, Check, Copy, TableProperties } from 'lucide-react';
import { ElaboratedProject, VhdlValue } from '../vhdl/types';
import {
  generateCombinationalTruthTable,
  truthTableToMarkdown,
} from '../vhdl/truthTableTester';

interface TruthTableViewProps {
  project: ElaboratedProject;
  onApplyInputs: (inputs: { portName: string; value: VhdlValue }[]) => void;
}

export const TruthTableView: React.FC<TruthTableViewProps> = ({
  project,
  onApplyInputs,
}) => {
  const [copied, setCopied] = useState(false);
  const [activeRowIdx, setActiveRowIdx] = useState<number | null>(null);

  const report = useMemo(() => generateCombinationalTruthTable(project, 8), [project]);

  const handleCopyMarkdown = async () => {
    try {
      await navigator.clipboard.writeText(truthTableToMarkdown(report));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="flex h-full flex-col bg-[#0c0e12] select-none">
      {/* Toolbar */}
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-[#22262e] bg-[#12151b] px-3 text-xs">
        <div className="flex items-center gap-2">
          <TableProperties className="h-3.5 w-3.5 text-[#e0a43b]" />
          <span className="font-semibold text-zinc-200">
            Automatischer Wahrheitstabellen-Tester
          </span>
          <span className="font-mono text-[11px] text-zinc-400">
            ({report.entityName}, {report.totalInputBits} Eingangsbit)
          </span>
        </div>

        {report.supported && (
          <div className="flex items-center gap-2">
            <span className="font-mono text-[11px] text-zinc-500">
              {report.rows.length} Kombinationen
            </span>
            <button
              onClick={handleCopyMarkdown}
              className="flex items-center gap-1 rounded border border-[#2a2f3a] bg-[#181c24] px-2 py-0.5 text-[11px] text-zinc-200 hover:border-[#e0a43b]/60 transition"
            >
              {copied ? (
                <Check className="h-3 w-3 text-emerald-400" />
              ) : (
                <Copy className="h-3 w-3 text-[#e0a43b]" />
              )}
              <span>{copied ? 'Kopiert' : 'Markdown'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Warning for Clocked Designs */}
      {report.isClocked && report.supported && (
        <div className="flex items-center gap-2 border-b border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-200">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span>
            Hinweis: Diese Schaltung enthält einen Takt (Flip-Flops/FSM). Die Tabelle zeigt nur das kombinatorische Verhalten ohne Taktflanken.
          </span>
        </div>
      )}

      {/* Content */}
      {!report.supported ? (
        <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-sm text-zinc-400">
          <TableProperties className="mb-2 h-8 w-8 text-zinc-600" />
          <div>{report.reason}</div>
        </div>
      ) : (
        <div className="flex-1 overflow-auto p-3">
          <div className="mb-2 text-[11px] text-zinc-500">
            Klicke eine Zeile an, um genau diese Eingangskombination live im Schaltplan &amp; Board zu testen.
          </div>
          <div className="overflow-hidden rounded-lg border border-[#22262e]">
            <table className="w-full text-left font-mono text-[11px]">
              <thead className="sticky top-0 border-b border-[#22262e] bg-[#12151b] text-zinc-300">
                <tr>
                  <th className="w-10 px-2.5 py-1.5 text-zinc-500">#</th>
                  {report.inputCols.map((c) => (
                    <th key={`in_${c.name}`} className="px-3 py-1.5 text-zinc-200">
                      {c.name}
                      {c.width > 1 ? `[${c.width - 1}:0]` : ''}
                    </th>
                  ))}
                  <th className="w-px bg-[#22262e] p-0" />
                  {report.outputCols.map((c) => (
                    <th key={`out_${c.name}`} className="px-3 py-1.5 text-[#e0a43b]">
                      {c.name}
                      {c.width > 1 ? `[${c.width - 1}:0]` : ''}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1a1e26]">
                {report.rows.map((row, idx) => {
                  const isActive = activeRowIdx === idx;
                  return (
                    <tr
                      key={idx}
                      onClick={() => {
                        setActiveRowIdx(idx);
                        onApplyInputs(row.rawInputs);
                      }}
                      className={`cursor-pointer transition ${
                        isActive
                          ? 'bg-[#e0a43b]/15 text-white'
                          : 'hover:bg-[#161a22] text-zinc-300'
                      }`}
                    >
                      <td className="px-2.5 py-1 text-zinc-500">{idx}</td>
                      {row.inputs.map((v, i) => (
                        <td key={i} className="px-3 py-1">
                          {v}
                        </td>
                      ))}
                      <td className="w-px bg-[#22262e] p-0" />
                      {row.outputs.map((v, i) => (
                        <td
                          key={i}
                          className={`px-3 py-1 font-semibold ${
                            v === '1' ? 'text-emerald-400' : 'text-zinc-200'
                          }`}
                        >
                          {v}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
