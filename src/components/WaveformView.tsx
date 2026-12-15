import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Download,
  Plus,
  Radio,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { exportSvgElement } from '../vhdl/exportUtils';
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

type DisplayRow =
  | {
      kind: 'signal';
      sigPath: string;
      label: string;
      samples: VhdlValue[];
      isVector: boolean;
      width: number;
      high: number;
      low: number;
      dir: 'downto' | 'to';
    }
  | {
      kind: 'bit';
      sigPath: string;
      parentPath: string;
      label: string;
      samples: VhdlValue[];
    };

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
  const [stepWidth, setStepWidth] = useState(28);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [expandedBuses, setExpandedBuses] = useState<Set<string>>(new Set());
  const [signalRadix, setSignalRadix] = useState<Record<string, 'hex' | 'bin' | 'dec'>>({});
  const [markerIndex, setMarkerIndex] = useState<number | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const sampleCount = history.times.length;
  const activeIdx = selectedSampleIndex !== null ? selectedSampleIndex : Math.max(0, sampleCount - 1);
  const validMarkerIdx = markerIndex !== null && markerIndex < sampleCount ? markerIndex : null;
  const rowHeight = 28;
  const totalWidth = Math.max(420, sampleCount * stepWidth + 40);

  // Auto-scroll timeline when cursor index changes externally
  useEffect(() => {
    if (selectedSampleIndex === null || !scrollRef.current) return;
    const container = scrollRef.current;
    const targetX = selectedSampleIndex * stepWidth;
    if (targetX < container.scrollLeft || targetX > container.scrollLeft + container.clientWidth - 60) {
      container.scrollTo({ left: Math.max(0, targetX - container.clientWidth / 3), behavior: 'smooth' });
    }
  }, [selectedSampleIndex, stepWidth]);

  const allSigEntries = Array.from(project.allSignals.values()).filter((s) =>
    s.path.toLowerCase().includes(pickerQuery.toLowerCase())
  );

  const displayRows: DisplayRow[] = [];
  for (const sigPath of watchedSignals) {
    const samples = history.signals.get(sigPath) ?? [];
    const first = samples[0];
    const sigMeta = project.allSignals.get(sigPath.toLowerCase());
    const isVector =
      first?.kind === 'vector' || sigMeta?.type.kind === 'vector';
    const high =
      first?.kind === 'vector'
        ? first.high
        : sigMeta?.type.kind === 'vector'
          ? sigMeta.type.high
          : 0;
    const low =
      first?.kind === 'vector'
        ? first.low
        : sigMeta?.type.kind === 'vector'
          ? sigMeta.type.low
          : 0;
    const dir =
      first?.kind === 'vector'
        ? first.dir
        : sigMeta?.type.kind === 'vector'
          ? sigMeta.type.dir
          : 'downto';
    const width = isVector ? Math.max(1, high - low + 1) : 1;
    const shortName = sigPath.split('.').slice(-2).join('.');

    displayRows.push({
      kind: 'signal',
      sigPath,
      label: shortName,
      samples,
      isVector: Boolean(isVector && width > 1),
      width,
      high,
      low,
      dir,
    });

    if (isVector && width > 1 && expandedBuses.has(sigPath)) {
      for (let i = 0; i < width; i++) {
        const bitNum = dir === 'downto' ? high - i : low + i;
        const bitSamples: VhdlValue[] = samples.map((v) =>
          v.kind === 'vector'
            ? { kind: 'bit', val: v.bits[i] ?? 'U' }
            : { kind: 'bit', val: 'U' }
        );
        displayRows.push({
          kind: 'bit',
          sigPath: `${sigPath}(${bitNum})`,
          parentPath: sigPath,
          label: `${shortName.split('.').pop()}(${bitNum})`,
          samples: bitSamples,
        });
      }
    }
  }

  const toggleBusExpand = (sigPath: string) => {
    setExpandedBuses((prev) => {
      const next = new Set(prev);
      if (next.has(sigPath)) next.delete(sigPath);
      else next.add(sigPath);
      return next;
    });
  };

  const cycleSignalRadix = (sigPath: string) => {
    setSignalRadix((prev) => {
      const cur = prev[sigPath] ?? 'hex';
      const next = cur === 'hex' ? 'bin' : cur === 'bin' ? 'dec' : 'hex';
      return { ...prev, [sigPath]: next };
    });
  };

  const handleTimelineClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (sampleCount === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const idx = Math.max(0, Math.min(sampleCount - 1, Math.floor(x / stepWidth)));
    if (e.shiftKey) {
      setMarkerIndex((prev) => (prev === idx ? null : idx));
      return;
    }
    onSelectSample(idx === sampleCount - 1 ? null : idx);
  };

  const handleExportWaveform = (format: 'svg' | 'png') => {
    if (!svgRef.current) return;
    const labelColW = 190;
    const h = Math.max(150, 24 + displayRows.length * rowHeight);
    const w = labelColW + totalWidth;
    const ns = 'http://www.w3.org/2000/svg';
    const combined = document.createElementNS(ns, 'svg');
    combined.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const leftBg = document.createElementNS(ns, 'rect');
    leftBg.setAttribute('x', '0');
    leftBg.setAttribute('y', '0');
    leftBg.setAttribute('width', String(labelColW));
    leftBg.setAttribute('height', String(h));
    leftBg.setAttribute('fill', '#12151b');
    combined.appendChild(leftBg);

    displayRows.forEach((row, idx) => {
      const yMid = 24 + idx * rowHeight + rowHeight / 2 + 4;
      const txt = document.createElementNS(ns, 'text');
      txt.setAttribute('x', row.kind === 'bit' ? '22' : '10');
      txt.setAttribute('y', String(yMid));
      txt.setAttribute('font-size', '11');
      txt.setAttribute('font-family', 'monospace');
      txt.setAttribute('fill', row.kind === 'bit' ? '#a1a1aa' : '#e4e4e7');
      txt.textContent = row.label;
      combined.appendChild(txt);
    });

    const traceGroup = document.createElementNS(ns, 'g');
    traceGroup.setAttribute('transform', `translate(${labelColW}, 0)`);
    Array.from(svgRef.current.childNodes).forEach((child) => {
      traceGroup.appendChild(child.cloneNode(true));
    });
    combined.appendChild(traceGroup);

    exportSvgElement(combined, `${project.topEntity || 'design'}_waveform`, format, {
      bgColor: '#0c0e12',
      width: w,
      height: h,
    });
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
              className="flex items-center gap-1 rounded border border-[#e0a43b]/50 bg-[#e0a43b]/15 px-2 py-0.5 text-[10px] font-medium text-[#e0a43b] hover:bg-[#e0a43b]/25"
              title="Zur aktuellen Live-Zeit zurückspringen"
            >
              <Radio className="h-3 w-3" />
              <span>Cursor @ {history.times[selectedSampleIndex]}ns (Live)</span>
            </button>
          )}

          {validMarkerIdx !== null && sampleCount > 0 ? (
            <div className="flex items-center gap-1.5 rounded border border-sky-500/40 bg-sky-500/10 px-2 py-0.5 font-mono text-[10px] text-sky-300">
              <span>
                T1 {history.times[activeIdx]}ns | T2 {history.times[validMarkerIdx]}ns | Δt{' '}
                {Math.abs(history.times[validMarkerIdx] - history.times[activeIdx])}ns (
                {Math.abs((history.cycles[validMarkerIdx] ?? 0) - (history.cycles[activeIdx] ?? 0))}{' '}
                Takte)
              </span>
              <button
                onClick={() => setMarkerIndex(null)}
                title="Messcursor T2 entfernen"
                className="rounded p-0.5 text-sky-300 hover:bg-sky-500/20 hover:text-white"
              >
                <X className="h-2.5 w-2.5" />
              </button>
            </div>
          ) : (
            sampleCount > 1 && (
              <span className="hidden lg:inline font-mono text-[10px] text-zinc-500">
                Shift+Klick: Δt
              </span>
            )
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
              onClick={() => handleExportWaveform('svg')}
              className="flex items-center gap-1 rounded border border-[#2a2f3a] bg-[#181c24] px-1.5 py-0.5 text-[10px] text-zinc-300 hover:border-[#e0a43b]/60 hover:text-white"
              title="Waveform als SVG exportieren"
            >
              <Download className="h-3 w-3" />
              <span>SVG</span>
            </button>

            <button
              onClick={() => handleExportWaveform('png')}
              className="flex items-center gap-1 rounded border border-[#2a2f3a] bg-[#181c24] px-1.5 py-0.5 text-[10px] text-zinc-300 hover:border-[#e0a43b]/60 hover:text-white"
              title="Waveform als PNG exportieren"
            >
              <Download className="h-3 w-3" />
              <span>PNG</span>
            </button>

            <button
              onClick={() => setStepWidth((w) => Math.max(10, w - 6))}
              className="rounded p-1 text-zinc-400 hover:bg-[#1a1e27] hover:text-white"
              title="Herauszoomen"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => setStepWidth((w) => Math.min(72, w + 6))}
              className="rounded p-1 text-zinc-400 hover:bg-[#1a1e27] hover:text-white"
              title="Hineinzoomen"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => {
                setMarkerIndex(null);
                onClearHistory();
              }}
              className="rounded p-1 text-zinc-400 hover:bg-[#1a1e27] hover:text-rose-300"
              title="Waveform-Verlauf leeren"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Signal Picker Popover */}
      {pickerOpen && !collapsed && (
        <div className="absolute right-4 bottom-48 z-50 w-72 rounded-lg border border-[#2a2f3a] bg-[#12151b] shadow-2xl">
          <div className="flex items-center justify-between border-b border-[#22262e] px-3 py-2 text-xs">
            <span className="font-semibold text-zinc-200">Signale zur Waveform</span>
            <button onClick={() => setPickerOpen(false)} className="text-zinc-400 hover:text-white">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="p-2 border-b border-[#22262e]">
            <input
              value={pickerQuery}
              onChange={(e) => setPickerQuery(e.target.value)}
              placeholder="Suchen..."
              className="w-full rounded border border-[#2a2f3a] bg-[#0c0e12] px-2 py-1 text-xs text-zinc-200 focus:border-[#e0a43b] focus:outline-none"
            />
          </div>
          <div className="max-h-52 overflow-y-auto p-1.5 space-y-0.5 text-[11px] font-mono">
            {allSigEntries.map((sig) => {
              const checked = watchedSignals.includes(sig.path);
              return (
                <label
                  key={sig.path}
                  className="flex items-center gap-2 rounded px-2 py-1 cursor-pointer hover:bg-[#181c24]"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => onToggleWatch(sig.path)}
                    className="accent-[#e0a43b]"
                  />
                  <span className="truncate text-zinc-300">{sig.path}</span>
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
          <div className="w-64 shrink-0 border-r border-[#22262e] bg-[#12151b] overflow-y-auto">
            <div className="h-6 border-b border-[#22262e] px-2.5 flex items-center text-[10px] font-mono text-zinc-500">
              SIGNAL / WERT @{history.times[activeIdx] ?? 0}ns
            </div>
            {displayRows.map((row) => {
              const val = row.samples[activeIdx];
              const radix = row.kind === 'signal' ? (signalRadix[row.sigPath] ?? 'hex') : 'bin';
              const isExpanded =
                row.kind === 'signal' && row.isVector && expandedBuses.has(row.sigPath);

              return (
                <div
                  key={row.sigPath}
                  className={`group flex h-7 items-center justify-between border-b border-[#1b1f27] px-2 font-mono text-[11px] ${
                    row.kind === 'bit' ? 'bg-[#0e1116] pl-5' : ''
                  }`}
                >
                  <div className="flex items-center gap-1 min-w-0">
                    {row.kind === 'signal' && row.isVector ? (
                      <button
                        onClick={() => toggleBusExpand(row.sigPath)}
                        className="rounded p-0.5 text-zinc-400 hover:bg-[#1c212b] hover:text-white shrink-0"
                        title="Bus-Bits auf-/zuklappen"
                      >
                        {isExpanded ? (
                          <ChevronDown className="h-3 w-3" />
                        ) : (
                          <ChevronRight className="h-3 w-3" />
                        )}
                      </button>
                    ) : (
                      <span className="w-3 shrink-0" />
                    )}
                    <span
                      className={`truncate ${
                        row.kind === 'bit' ? 'text-zinc-400 text-[10px]' : 'text-zinc-200'
                      }`}
                      title={row.sigPath}
                    >
                      {row.label}
                    </span>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {row.kind === 'signal' && row.isVector && (
                      <button
                        onClick={() => cycleSignalRadix(row.sigPath)}
                        className="rounded border border-[#2a2f3a] bg-[#0c0e12] px-1 text-[9px] text-zinc-400 hover:border-[#e0a43b]/60 hover:text-zinc-200"
                        title="Zahlenformat umschalten (HEX / BIN / DEC)"
                      >
                        {radix.toUpperCase()}
                      </button>
                    )}
                    <span className="text-emerald-400 text-[10px] min-w-[24px] text-right">
                      {formatShortValue(val, radix)}
                    </span>
                    {row.kind === 'signal' && (
                      <button
                        onClick={() => onToggleWatch(row.sigPath)}
                        className="opacity-0 group-hover:opacity-100 text-zinc-500 hover:text-rose-400"
                        title="Signal entfernen"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right Scrollable Timing SVG */}
          <div ref={scrollRef} className="flex-1 overflow-auto bg-[#0c0e12]">
            <svg
              ref={svgRef}
              width={totalWidth}
              height={Math.max(150, 24 + displayRows.length * rowHeight)}
              onClick={handleTimelineClick}
              className="cursor-crosshair block"
            >
              {/* Time Ruler */}
              <rect x={0} y={0} width={totalWidth} height={24} fill="#12151b" />
              <line x1={0} y1={24} x2={totalWidth} y2={24} stroke="#22262e" />
              {history.times.map((t, idx) => (
                <g key={idx}>
                  <line
                    x1={idx * stepWidth}
                    y1={16}
                    x2={idx * stepWidth}
                    y2={24}
                    stroke="#3f4654"
                  />
                  <line
                    x1={idx * stepWidth}
                    y1={24}
                    x2={idx * stepWidth}
                    y2={24 + displayRows.length * rowHeight}
                    stroke="#22262e"
                    strokeOpacity={0.45}
                  />
                  {(stepWidth >= 22 || idx % 2 === 0) && (
                    <text
                      x={idx * stepWidth + 3}
                      y={14}
                      fontSize={9}
                      fontFamily="monospace"
                      fill="#71717a"
                    >
                      {t}ns
                    </text>
                  )}
                </g>
              ))}

              {/* Signal Rows */}
              {displayRows.map((row, rIdx) => {
                const yTop = 24 + rIdx * rowHeight;
                const yHigh = yTop + 5;
                const yLow = yTop + rowHeight - 5;
                const yMid = yTop + rowHeight / 2;
                const samples = row.samples;
                const firstSample = samples[0];
                const isSingleBit =
                  row.kind === 'bit' ||
                  !firstSample ||
                  firstSample.kind === 'bit' ||
                  firstSample.kind === 'boolean';
                const radix =
                  row.kind === 'signal' ? (signalRadix[row.sigPath] ?? 'hex') : 'bin';

                return (
                  <g key={row.sigPath}>
                    <line
                      x1={0}
                      y1={yTop + rowHeight}
                      x2={totalWidth}
                      y2={yTop + rowHeight}
                      stroke="#1b1f27"
                      strokeOpacity={0.8}
                    />

                    {isSingleBit
                      ? (() => {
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
                              stroke={
                                hasUnk
                                  ? '#f59e0b'
                                  : row.kind === 'bit'
                                    ? '#34d399'
                                    : '#10b981'
                              }
                              strokeWidth={row.kind === 'bit' ? 1.3 : 1.7}
                            />
                          );
                        })()
                      : samples.map((v: VhdlValue, idx: number) => {
                          const x = idx * stepWidth;
                          const label = formatShortValue(v, radix);
                          const prevLabel =
                            idx > 0 ? formatShortValue(samples[idx - 1], radix) : null;
                          const changed = prevLabel !== label;

                          return (
                            <g key={idx}>
                              <polygon
                                points={`${x},${yMid} ${x + 4},${yHigh} ${x + stepWidth - 2},${yHigh} ${
                                  x + stepWidth
                                },${yMid} ${x + stepWidth - 2},${yLow} ${x + 4},${yLow}`}
                                fill={v.kind === 'enum' ? '#2c2214' : '#181c24'}
                                fillOpacity={0.9}
                                stroke={v.kind === 'enum' ? '#e0a43b' : '#525b6e'}
                                strokeWidth={1.1}
                              />
                              {changed && stepWidth >= 18 && (
                                <text
                                  x={x + 6}
                                  y={yMid + 3}
                                  fontSize={8.5}
                                  fontFamily="monospace"
                                  fill="#e4e4e7"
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

              {/* Optional Delta-Time Band & T2 Measurement Marker */}
              {sampleCount > 0 && validMarkerIdx !== null && (() => {
                const x1 = activeIdx * stepWidth + stepWidth / 2;
                const x2 = validMarkerIdx * stepWidth + stepWidth / 2;
                const bandX = Math.min(x1, x2);
                const bandW = Math.max(1, Math.abs(x2 - x1));
                const totalH = 24 + displayRows.length * rowHeight;
                return (
                  <g>
                    <rect
                      x={bandX}
                      y={24}
                      width={bandW}
                      height={displayRows.length * rowHeight}
                      fill="rgba(56, 189, 248, 0.08)"
                    />
                    <line
                      x1={x2}
                      y1={0}
                      x2={x2}
                      y2={totalH}
                      stroke="#38bdf8"
                      strokeWidth={1.5}
                      strokeDasharray="3 2"
                    />
                    <text x={x1 + 3} y={22} fontSize={8.5} fontFamily="monospace" fill="#e0a43b">
                      T1
                    </text>
                    <text x={x2 + 3} y={22} fontSize={8.5} fontFamily="monospace" fill="#38bdf8">
                      T2
                    </text>
                  </g>
                );
              })()}

              {/* Active Time-Travel Cursor Line */}
              {sampleCount > 0 && (
                <line
                  x1={activeIdx * stepWidth + stepWidth / 2}
                  y1={0}
                  x2={activeIdx * stepWidth + stepWidth / 2}
                  y2={24 + displayRows.length * rowHeight}
                  stroke="#e0a43b"
                  strokeWidth={1.6}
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
