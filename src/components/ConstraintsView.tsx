import React from 'react';
import { CheckCircle2, Clock, MapPin, PlusCircle, AlertCircle } from 'lucide-react';
import {
  ElaboratedInstance,
  XdcClockConstraint,
  XdcPinConstraint,
} from '../vhdl/types';
import { FpgaBoardId } from '../vhdl/xdc';

interface ConstraintsViewProps {
  rootInstance: ElaboratedInstance | null;
  pinConstraints: XdcPinConstraint[];
  clockConstraints: XdcClockConstraint[];
  onGenerateXdc: (board: FpgaBoardId) => void;
}

export const ConstraintsView: React.FC<ConstraintsViewProps> = ({
  rootInstance,
  pinConstraints,
  clockConstraints,
  onGenerateXdc,
}) => {
  const topPorts = rootInstance
    ? Array.from(rootInstance.signals.values()).filter((s) => s.isPort)
    : [];

  // Expand top-level ports per bit for exact pin mapping overview
  const portPinRows: {
    displayName: string;
    direction: string;
    constraint?: XdcPinConstraint;
  }[] = [];

  for (const p of topPorts) {
    if (p.type.kind === 'vector') {
      for (let b = p.type.low; b <= p.type.high; b++) {
        const match = pinConstraints.find(
          (c) => c.portName.toLowerCase() === p.name.toLowerCase() && c.bitIndex === b
        );
        portPinRows.push({
          displayName: `${p.name}[${b}]`,
          direction: p.direction ?? 'in',
          constraint: match,
        });
      }
    } else {
      const match = pinConstraints.find(
        (c) => c.portName.toLowerCase() === p.name.toLowerCase() && c.bitIndex === undefined
      );
      portPinRows.push({
        displayName: p.name,
        direction: p.direction ?? 'in',
        constraint: match,
      });
    }
  }

  const mappedCount = portPinRows.filter((r) => r.constraint?.packagePin).length;

  return (
    <div className="flex h-full flex-col bg-[#0c0e12] overflow-hidden">
      {/* Header */}
      <div className="flex min-h-9 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#22262e] bg-[#12151b] px-3 py-1.5 text-xs">
        <div className="flex items-center gap-2">
          <MapPin className="h-3.5 w-3.5 text-[#e0a43b]" />
          <span className="font-semibold text-zinc-200">
            Xilinx 7-Series (Cmod A7-15T / xc7a15tcpg236-1) Constraints (.xdc)
          </span>
          <span className="rounded border border-[#272c38] bg-[#181c24] px-2 py-0.5 font-mono text-[10px] text-zinc-300">
            {mappedCount} / {portPinRows.length} Pins gemappt
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={() => onGenerateXdc('cmod-a7-15t')}
            className="flex items-center gap-1 rounded border border-[#e0a43b]/60 bg-[#181c24] px-2.5 py-1 text-[11px] font-medium text-[#e0a43b] hover:bg-[#e0a43b]/10"
          >
            <PlusCircle className="h-3 w-3" />
            <span>Cmod A7-15T XDC</span>
          </button>
          <button
            onClick={() => onGenerateXdc('basys3')}
            className="flex items-center gap-1 rounded border border-[#2a2f3a] bg-[#181c24] px-2.5 py-1 text-[11px] text-zinc-300 hover:text-white"
          >
            <PlusCircle className="h-3 w-3" />
            <span>Basys 3</span>
          </button>
          <button
            onClick={() => onGenerateXdc('nexys-a7')}
            className="flex items-center gap-1 rounded border border-[#2a2f3a] bg-[#181c24] px-2.5 py-1 text-[11px] text-zinc-300 hover:text-white"
          >
            <PlusCircle className="h-3 w-3" />
            <span>Nexys A7</span>
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {/* Clock Constraints */}
        {clockConstraints.length > 0 && (
          <div className="rounded-lg border border-[#22262e] bg-[#12151b] p-3">
            <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-300">
              <Clock className="h-3.5 w-3.5 text-[#e0a43b]" />
              <span>Takt-Constraints (create_clock)</span>
            </div>
            <div className="space-y-1 font-mono text-[11px]">
              {clockConstraints.map((c, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between rounded bg-slate-900/70 px-2.5 py-1.5"
                >
                  <span className="text-slate-200">
                    Port: <strong className="text-cyan-300">{c.portName}</strong>{' '}
                    {c.name ? `(${c.name})` : ''}
                  </span>
                  <span className="text-emerald-300">
                    {c.periodNs} ns ({(1000 / Math.max(0.01, c.periodNs)).toFixed(1)} MHz)
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Pin Table */}
        <div className="rounded-lg border border-slate-800 overflow-hidden">
          <table className="w-full text-left font-mono text-[11px]">
            <thead className="bg-[#0f1623] text-slate-400 border-b border-slate-800">
              <tr>
                <th className="px-3 py-1.5">Top-Level Port</th>
                <th className="px-3 py-1.5">Richtung</th>
                <th className="px-3 py-1.5">Package Pin</th>
                <th className="px-3 py-1.5">I/O Standard</th>
                <th className="px-3 py-1.5">Quelle</th>
                <th className="px-3 py-1.5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {portPinRows.map((row) => (
                <tr key={row.displayName} className="hover:bg-slate-900/50">
                  <td className="px-3 py-1.5 text-slate-100 font-semibold">{row.displayName}</td>
                  <td className="px-3 py-1.5 text-slate-400">{row.direction}</td>
                  <td className="px-3 py-1.5 text-amber-300 font-bold">
                    {row.constraint?.packagePin || '—'}
                  </td>
                  <td className="px-3 py-1.5 text-cyan-300">
                    {row.constraint?.ioStandard || '—'}
                  </td>
                  <td className="px-3 py-1.5 text-slate-500">
                    {row.constraint ? `${row.constraint.file}:${row.constraint.line}` : '—'}
                  </td>
                  <td className="px-3 py-1.5">
                    {row.constraint?.packagePin ? (
                      <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
                        <CheckCircle2 className="h-3 w-3" />
                        Gemappt
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                        <AlertCircle className="h-3 w-3" />
                        Offen
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
