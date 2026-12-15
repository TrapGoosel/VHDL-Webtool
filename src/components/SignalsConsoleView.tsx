import React, { useMemo, useState } from 'react';
import { Search, Terminal } from 'lucide-react';
import {
  ConsoleLogEntry,
  ElaboratedInstance,
  ElaboratedProject,
  VhdlValue,
} from '../vhdl/types';
import { formatValue, formatVhdlType } from '../vhdl/values';

interface SignalsConsoleViewProps {
  project: ElaboratedProject;
  selectedInstance: ElaboratedInstance | null;
  signalValues: Map<string, VhdlValue>;
  logs: ConsoleLogEntry[];
  onJumpToTime?: (timeNs: number) => void;
}

export const SignalsConsoleView: React.FC<SignalsConsoleViewProps> = ({
  project,
  selectedInstance,
  signalValues,
  logs,
  onJumpToTime,
}) => {
  const [filter, setFilter] = useState('');
  const [scopeMode, setScopeMode] = useState<'instance' | 'all'>('instance');

  const signalsList = useMemo(() => {
    const base =
      scopeMode === 'instance' && selectedInstance
        ? Array.from(selectedInstance.signals.values())
        : Array.from(project.allSignals.values());
    const q = filter.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (s) => s.name.toLowerCase().includes(q) || s.path.toLowerCase().includes(q)
    );
  }, [project, selectedInstance, scopeMode, filter]);

  return (
    <div className="flex h-full flex-col bg-[#0c0e12]">
      {/* Filter Header */}
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-[#22262e] bg-[#12151b] px-3 text-xs">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setScopeMode('instance')}
            className={`rounded px-2 py-0.5 text-[11px] transition ${
              scopeMode === 'instance'
                ? 'bg-[#1a1e27] border border-[#e0a43b]/60 text-zinc-100 font-medium'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            Aktuelles Modul ({selectedInstance?.instanceName ?? '-'})
          </button>
          <button
            onClick={() => setScopeMode('all')}
            className={`rounded px-2 py-0.5 text-[11px] transition ${
              scopeMode === 'all'
                ? 'bg-[#1a1e27] border border-[#e0a43b]/60 text-zinc-100 font-medium'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            Alle Signale ({project.allSignals.size})
          </button>
        </div>

        <div className="relative flex items-center">
          <Search className="absolute left-2 h-3 w-3 text-zinc-500" />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Signal filtern..."
            className="h-6 w-48 rounded border border-[#2a2f3a] bg-[#0c0e12] pl-6 pr-2 text-[11px] text-zinc-200 focus:border-[#e0a43b] focus:outline-none"
          />
        </div>
      </div>

      {/* Signal Table */}
      <div className="flex-1 overflow-auto">
        <table className="w-full text-left font-mono text-[11px]">
          <thead className="sticky top-0 bg-[#12151b] text-zinc-400 border-b border-[#22262e]">
            <tr>
              <th className="px-3 py-1.5 font-medium">Signal</th>
              <th className="px-3 py-1.5 font-medium">Richtung</th>
              <th className="px-3 py-1.5 font-medium">Typ</th>
              <th className="px-3 py-1.5 font-medium">Binär</th>
              <th className="px-3 py-1.5 font-medium">Hex</th>
              <th className="px-3 py-1.5 font-medium">Dez / Enum</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1a1e26]">
            {signalsList.map((sig) => {
              const val = signalValues.get(sig.path.toLowerCase());
              return (
                <tr key={sig.path} className="hover:bg-[#161a22]">
                  <td className="px-3 py-1 text-zinc-200">
                    {scopeMode === 'all' ? sig.path : sig.name}
                  </td>
                  <td className="px-3 py-1">
                    {sig.isPort ? (
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] ${
                          sig.direction === 'in'
                            ? 'bg-[#e0a43b]/15 text-[#e0a43b]'
                            : 'bg-emerald-500/15 text-emerald-300'
                        }`}
                      >
                        {sig.direction}
                      </span>
                    ) : (
                      <span className="text-zinc-500">signal</span>
                    )}
                  </td>
                  <td className="px-3 py-1 text-zinc-400">{formatVhdlType(sig.type)}</td>
                  <td className="px-3 py-1 text-zinc-300">{formatValue(val, 'bin')}</td>
                  <td className="px-3 py-1 text-[#e0a43b]">{formatValue(val, 'hex')}</td>
                  <td className="px-3 py-1 text-emerald-400">{formatValue(val, 'dec')}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Simulation Report / Assert Console */}
      <div className="h-36 shrink-0 border-t border-[#22262e] bg-[#12151b] flex flex-col">
        <div className="flex items-center justify-between border-b border-[#22262e] px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
          <div className="flex items-center gap-1.5">
            <Terminal className="h-3.5 w-3.5 text-[#e0a43b]" />
            <span>Simulations-Konsole ({logs.length})</span>
            {onJumpToTime && logs.length > 0 && (
              <span className="ml-1 text-[10px] font-normal normal-case text-zinc-500">
                (Klick springt in Waveform)
              </span>
            )}
          </div>
          {(() => {
            const errCount = logs.filter((l) => l.severity === 'error').length;
            const warnCount = logs.filter((l) => l.severity === 'warning').length;
            if (errCount > 0) {
              return (
                <span className="rounded border border-rose-500/40 bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-medium normal-case text-rose-300">
                  {errCount} Fehler
                </span>
              );
            }
            if (warnCount > 0) {
              return (
                <span className="rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium normal-case text-amber-300">
                  {warnCount} Warnung(en)
                </span>
              );
            }
            if (logs.length > 0) {
              return (
                <span className="rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium normal-case text-emerald-300">
                  OK
                </span>
              );
            }
            return null;
          })()}
        </div>
        <div className="flex-1 overflow-y-auto bg-[#0c0e12] p-2 font-mono text-[11px] space-y-1">
          {logs.length === 0 ? (
            <div className="text-zinc-500">
              Keine VHDL report/assert Meldungen.
            </div>
          ) : (
            logs.map((l) => (
              <div
                key={l.id}
                onClick={() => onJumpToTime?.(l.timeNs)}
                title={onJumpToTime ? `Waveform-Cursor auf ${l.timeNs}ns setzen` : undefined}
                className={`group flex items-center gap-2 rounded px-1.5 py-0.5 ${
                  onJumpToTime ? 'cursor-pointer hover:bg-[#181c24]' : ''
                }`}
              >
                <span className="text-zinc-500 shrink-0">[{l.timeNs}ns]</span>
                <span className="text-[#e0a43b] shrink-0">{l.source}:</span>
                <span
                  className={
                    l.severity === 'error'
                      ? 'text-rose-300'
                      : l.severity === 'warning'
                        ? 'text-amber-300'
                        : 'text-zinc-200'
                  }
                >
                  {l.message}
                </span>
                {onJumpToTime && (
                  <span className="ml-auto hidden text-[10px] text-zinc-500 group-hover:inline">
                    -&gt; Waveform
                  </span>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
