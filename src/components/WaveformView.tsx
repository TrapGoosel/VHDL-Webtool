import React, { useRef, useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Plus,
  Radio,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { ElaboratedProject, VhdlValue, WaveformHistory } from '../vhdl/types';
import { formatShortValue, isLogicHigh, isLogicUnknown } from '../vhdl/values';

interface WaveformViewProps {
  project: ElaboratedProject;
  history: WaveformHistory;
  watchedSignals: string[];
  onToggleWatch: (signalPath: string) => void;
  selectedSampleIndex: number | null;
  onSelectSample: (index: number | null) => void;
  onClearHistory: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  height?: number;
}

export const WaveformView: React.FC<WaveformViewProps> = ({
  project,
  history,
  watchedSignals,
  onToggleWatch,
  selectedSampleIndex,
  onSelectSample,
  onClearHistory,
  collapsed,
  onToggleCollapse,
  height = 220,
}) => {
  const [stepWidth, setStepWidth] = useState(26);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);

  const sampleCount = history.times.length;
  const activeIdx = selectedSampleIndex !== null ? selectedSampleIndex : Math.max(0, sampleCount - 1);
  const rowHeight = 28;
  const totalWidth = Math.max(400, sampleCount * stepWidth + 40);

  const allSigEntries = Array.from(project.allSignals.values()).filter((s) =>
    s.path.toLowerCase().includes(pickerQuery.toLowerCase())
  );

  const handleTimelineClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (sampleCount === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const idx = Math.max(0, Math.min(sampleCount - 1, Math.floor(x / stepWidth)));
    onSelectSample(idx === sampleCount - 1 ? null : idx);
  };

  return (
    <div
      style={{ height: collapsed ? 32 : height }}
      className="relative flex shrink-0 flex-col border-t border-[#22262e] bg-[#0c0e12] select-none"
    >
      {/* Header Toolbar */}
      <div className="flex h-8 shrink-0 items-center justify-between border-b border-[#22262e] bg-[#12151b] px-3 text-xs">
        <div className="flex items-center gap-2">
          <button
            onClick={onToggleCollapse}
            className="flex items-center gap-1.5 font-semibold text-zinc-200 hover:text-white"
          >
            {collapsed ? (
              <ChevronUp className="h-3.5 w-3.5 text-zinc-400" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
            )}
            <Activity className="h-3.5 w-3.5 text-[#e0a43b]" />
            <span>Waveform-Analysator</span>
          </button>

          <span className="font-mono text-[10px] text-zinc-500">
            {sampleCount} Samples, {watchedSignals.length} Signale
          </span>

          {selectedSampleIndex !== null && (
            <button
              onClick={() => onSelectSample(null)}
              className="flex items-center gap-1 rounded bg-amber-500/20 border border-amber-500/40 px-2 py-0.5 text-[10px] font-medium text-amber-300 hover:bg-amber-500/30"
              title="Zur aktuellen Live-Zeit zurückspringen"
            >
              <Radio className="h-3 w-3" />
              <span>Cursor @ {history.times[selectedSampleIndex]}ns (Live?)</span>
            </button>
          )}
        </div>

        {!collapsed && (
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setPickerOpen((v) => !v)}
              className="flex items-center gap-1 rounded border border-[#2a2f3a] bg-[#181c24] px-2 py-0.5 text-[11px] text-zinc-200 hover:border-[#e0a43b]/60"
            >
              <Plus className="h-3 w-3 text-[#e0a43b]" />
              <span>Signale</span>
            </button>

            <button
              onClick={() => setStepWidth((w) => Math.max(8, w - 6))}
              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              title="Herauszoomen"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => setStepWidth((w) => Math.min(72, w + 6))}
              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              title="Hineinzoomen"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={onClearHistory}
              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-rose-300"
              title="Waveform-Verlauf leeren"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Signal Picker Popover */}
      {pickerOpen && !collapsed && (
        <div className="absolute right-4 bottom-48 z-50 w-72 rounded-lg border border-slate-700 bg-[#0f172a] shadow-2xl">
          <div className="flex items-center justify-between border-b border-slate-800 px-3 py-2 text-xs">
            <span className="font-semibold text-slate-200">Signale zur Waveform</span>
            <button onClick={() => setPickerOpen(false)} className="text-slate-400 hover:text-white">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="p-2 border-b border-slate-800">
            <input
              value={pickerQuery}
              onChange={(e) => setPickerQuery(e.target.value)}
              placeholder="Suchen..."
              className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
            />
          </div>
          <div className="max-h-52 overflow-y-auto p-1.5 space-y-0.5 text-[11px] font-mono">
            {allSigEntries.map((sig) => {
              const checked = watchedSignals.includes(sig.path);
              return (
                <label
                  key={sig.path}
                  className="flex items-center gap-2 rounded px-2 py-1 cursor-pointer hover:bg-slate-800/70"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => onToggleWatch(sig.path)}
                    className="accent-emerald-500"
                  />
                  <span className="truncate text-slate-300">{sig.path}</span>
                </label>
              );
            })}
          </div>
        </div>
      )}

      {/* Main Split Waveform Grid */}
      {!collapsed && (
        <div className="flex flex-1 overflow-hidden">
          {/* Left Signal Labels Column */}
          <div className="w-56 shrink-0 border-r border-slate-800 bg-[#0f1623] overflow-y-auto">
            <div className="h-6 border-b border-slate-800 px-2.5 flex items-center text-[10px] font-mono text-slate-500">
              SIGNAL / WERT @{history.times[activeIdx] ?? 0}ns
            </div>
            {watchedSignals.map((sigPath) => {
              const arr = history.signals.get(sigPath);
              const val = arr?.[activeIdx];
              const shortName = sigPath.split('.').slice(-2).join('.');
              return (
                <div
                  key={sigPath}
                  className="group flex h-7 items-center justify-between border-b border-slate-800/50 px-2.5 font-mono text-[11px]"
                >
                  <span className="truncate text-slate-300" title={sigPath}>
                    {shortName}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-emerald-300 text-[10px]">
                      {formatShortValue(val, 'hex')}
                    </span>
                    <button
                      onClick={() => onToggleWatch(sigPath)}
                      className="opacity-0 group-hover:opacity-100 text-slate-500 hover:text-rose-400"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right Scrollable Timing SVG */}
          <div ref={scrollRef} className="flex-1 overflow-auto bg-[#070b12]">
            <svg
              width={totalWidth}
              height={Math.max(150, 24 + watchedSignals.length * rowHeight)}
              onClick={handleTimelineClick}
              className="cursor-crosshair block"
            >
              {/* Time Ruler */}
              <rect x={0} y={0} width={totalWidth} height={24} fill="#0f1623" />
              <line x1={0} y1={24} x2={totalWidth} y2={24} stroke="#1e293b" />
              {history.times.map((t, idx) => (
                <g key={idx}>
                  <line
                    x1={idx * stepWidth}
                    y1={16}
                    x2={idx * stepWidth}
                    y2={24}
                    stroke="#334155"
                  />
                  <line
                    x1={idx * stepWidth}
                    y1={24}
                    x2={idx * stepWidth}
                    y2={24 + watchedSignals.length * rowHeight}
                    stroke="#1e293b"
                    strokeOpacity={0.35}
                  />
                  {(stepWidth >= 22 || idx % 2 === 0) && (
                    <text
                      x={idx * stepWidth + 3}
                      y={14}
                      fontSize={9}
                      fontFamily="monospace"
                      fill="#64748b"
                    >
                      {t}ns
                    </text>
                  )}
                </g>
              ))}

              {/* Signal Rows */}
              {watchedSignals.map((sigPath, rIdx) => {
                const yTop = 24 + rIdx * rowHeight;
                const yHigh = yTop + 5;
                const yLow = yTop + rowHeight - 5;
                const yMid = yTop + rowHeight / 2;
                const samples = history.signals.get(sigPath) ?? [];
                const firstSample = samples[0];
                const isSingleBit =
                  !firstSample || firstSample.kind === 'bit' || firstSample.kind === 'boolean';

                return (
                  <g key={sigPath}>
                    <line
                      x1={0}
                      y1={yTop + rowHeight}
                      x2={totalWidth}
                      y2={yTop + rowHeight}
                      stroke="#1e293b"
                      strokeOpacity={0.45}
                    />

                    {isSingleBit
                      ? (() => {
                          // Build square wave path
                          let d = '';
                          let prevY = yLow;
                          samples.forEach((v: VhdlValue, idx: number) => {
                            const x = idx * stepWidth;
                            const isHigh =
                              (v.kind === 'bit' && isLogicHigh(v.val)) ||
                              (v.kind === 'boolean' && v.val);
                            const y = isHigh ? yHigh : yLow;
                            if (idx === 0) {
                              d += `M ${x} ${y} L ${x + stepWidth} ${y}`;
                            } else {
                              if (y !== prevY) d += ` L ${x} ${y}`;
                              d += ` L ${x + stepWidth} ${y}`;
                            }
                            prevY = y;
                          });
                          const hasUnk = samples.some(
                            (v) => v.kind === 'bit' && isLogicUnknown(v.val)
                          );
                          return (
                            <path
                              d={d}
                              fill="none"
                              stroke={hasUnk ? '#f59e0b' : '#10b981'}
                              strokeWidth={1.6}
                            />
                          );
                        })()
                      : samples.map((v: VhdlValue, idx: number) => {
                          const x = idx * stepWidth;
                          const label = formatShortValue(v, 'hex');
                          const prevLabel =
                            idx > 0 ? formatShortValue(samples[idx - 1], 'hex') : null;
                          const changed = prevLabel !== label;

                          return (
                            <g key={idx}>
                              <polygon
                                points={`${x},${yMid} ${x + 4},${yHigh} ${x + stepWidth - 2},${yHigh} ${
                                  x + stepWidth
                                },${yMid} ${x + stepWidth - 2},${yLow} ${x + 4},${yLow}`}
                                fill={v.kind === 'enum' ? '#312e81' : '#0c4a6e'}
                                fillOpacity={0.5}
                                stroke={v.kind === 'enum' ? '#a855f7' : '#38bdf8'}
                                strokeWidth={1.1}
                              />
                              {changed && stepWidth >= 18 && (
                                <text
                                  x={x + 6}
                                  y={yMid + 3}
                                  fontSize={8.5}
                                  fontFamily="monospace"
                                  fill="#e0f2fe"
                                >
                                  {label.slice(0, Math.max(3, Math.floor((stepWidth - 6) / 5)))}
                                </text>
                              )}
                            </g>
                          );
                        })}
                  </g>
                );
              })}

              {/* Active Time-Travel Cursor Line */}
              {sampleCount > 0 && (
                <line
                  x1={activeIdx * stepWidth + stepWidth / 2}
                  y1={0}
                  x2={activeIdx * stepWidth + stepWidth / 2}
                  y2={24 + watchedSignals.length * rowHeight}
                  stroke={selectedSampleIndex !== null ? '#f59e0b' : '#38bdf8'}
                  strokeWidth={1.5}
                  strokeDasharray="4 2"
                />
              )}
            </svg>
          </div>
        </div>
      )}
    </div>
  );
};
