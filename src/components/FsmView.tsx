import React, { useEffect, useRef, useState } from 'react';
import { Download, GitBranch } from 'lucide-react';
import { exportSvgElement } from '../vhdl/exportUtils';
import { ExtractedFsm, VhdlValue } from '../vhdl/types';

interface FsmViewProps {
  fsms: ExtractedFsm[];
  signalValues: Map<string, VhdlValue>;
  selectedInstancePath: string;
}

export const FsmView: React.FC<FsmViewProps> = ({
  fsms,
  signalValues,
  selectedInstancePath,
}) => {
  const [selectedFsmId, setSelectedFsmId] = useState<string>('');
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const matchInInstance = fsms.find((f) => f.instancePath === selectedInstancePath);
    if (matchInInstance) {
      setSelectedFsmId(matchInInstance.id);
    } else if (fsms.length > 0 && !fsms.some((f) => f.id === selectedFsmId)) {
      setSelectedFsmId(fsms[0].id);
    }
  }, [fsms, selectedInstancePath, selectedFsmId]);

  if (fsms.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 bg-[#0c0e12] text-zinc-500 p-6 text-center">
        <GitBranch className="h-8 w-8 text-zinc-600" />
        <div className="text-sm font-medium text-zinc-300">
          Keine Finite State Machine (Enum-Zustandsautomat) im Design erkannt.
        </div>
        <div className="text-xs max-w-md text-zinc-500">
          Definiere einen Enum-Typ wie <code className="text-[#e0a43b]">type t_state is (IDLE, RUN, DONE);</code> und verwende ihn in einem <code className="text-[#e0a43b]">case state is</code> Block, um das Live-Zustandsdiagramm zu sehen.
        </div>
      </div>
    );
  }

  const fsm = fsms.find((f) => f.id === selectedFsmId) ?? fsms[0];
  const curVal = signalValues.get(fsm.stateSignalPath.toLowerCase());
  const activeStateName = curVal?.kind === 'enum' ? curVal.literal : '';

  return (
    <div className="flex h-full flex-col bg-[#0a0c10] select-none">
      {/* Toolbar */}
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-[#22262e] bg-[#12151b] px-3 text-xs">
        <div className="flex items-center gap-2">
          <GitBranch className="h-3.5 w-3.5 text-[#e0a43b]" />
          <span className="font-semibold text-zinc-200">FSM Zustandsdiagramm</span>
          {fsms.length > 1 && (
            <select
              value={fsm.id}
              onChange={(e) => setSelectedFsmId(e.target.value)}
              className="rounded border border-[#2a2f3a] bg-[#0c0e12] px-2 py-0.5 font-mono text-[11px] text-zinc-200"
            >
              {fsms.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.instancePath}.{f.stateSignalName}
                </option>
              ))}
            </select>
          )}
          <span className="font-mono text-[11px] text-zinc-400">
            ({fsm.entityName}, {fsm.typeName})
          </span>
        </div>

        <div className="flex items-center gap-2 font-mono text-[11px]">
          <span className="text-zinc-400">Aktiver Zustand:</span>
          <span className="rounded bg-emerald-500/15 border border-emerald-500/40 px-2 py-0.5 font-bold text-emerald-300">
            {activeStateName || '-'}
          </span>
          <button
            onClick={() =>
              svgRef.current &&
              exportSvgElement(svgRef.current, `${fsm.entityName}_fsm`, 'svg', {
                bgColor: '#0a0c10',
                width: fsm.width,
                height: fsm.height,
              })
            }
            className="flex items-center gap-1 rounded border border-[#2a2f3a] bg-[#181c24] px-1.5 py-0.5 text-[10px] font-sans text-zinc-300 hover:border-[#e0a43b]/60 hover:text-white"
            title="FSM als SVG exportieren"
          >
            <Download className="h-3 w-3" />
            <span>SVG</span>
          </button>
          <button
            onClick={() =>
              svgRef.current &&
              exportSvgElement(svgRef.current, `${fsm.entityName}_fsm`, 'png', {
                bgColor: '#0a0c10',
                width: fsm.width,
                height: fsm.height,
              })
            }
            className="flex items-center gap-1 rounded border border-[#2a2f3a] bg-[#181c24] px-1.5 py-0.5 text-[10px] font-sans text-zinc-300 hover:border-[#e0a43b]/60 hover:text-white"
            title="FSM als PNG exportieren"
          >
            <Download className="h-3 w-3" />
            <span>PNG</span>
          </button>
        </div>
      </div>

      <div className="flex flex-1 overflow-hidden">
        {/* Graph SVG */}
        <div
          className="flex-1 overflow-auto flex items-center justify-center p-4"
          style={{
            backgroundImage:
              'radial-gradient(circle, rgba(51, 65, 85, 0.35) 1px, transparent 1px)',
            backgroundSize: '20px 20px',
          }}
        >
          <svg
            ref={svgRef}
            viewBox={`0 0 ${fsm.width} ${fsm.height}`}
            className="w-full h-full max-h-full"
          >
            <defs>
              <marker
                id="fsm-arrow"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#94a3b8" />
              </marker>
              <marker
                id="fsm-arrow-active"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#10b981" />
              </marker>
            </defs>

            {/* Transitions */}
            {fsm.transitions.map((tr) => {
              const isOutgoingFromActive =
                tr.from.toLowerCase() === activeStateName.toLowerCase();
              const [p0, p1, p2] = tr.points;
              const d = tr.isSelfLoop
                ? `M ${p0.x} ${p0.y} Q ${p1.x} ${p1.y} ${p2.x} ${p2.y}`
                : `M ${p0.x} ${p0.y} Q ${p1.x} ${p1.y} ${p2.x} ${p2.y}`;

              return (
                <g key={tr.id}>
                  <path
                    d={d}
                    fill="none"
                    stroke={isOutgoingFromActive ? '#10b981' : '#64748b'}
                    strokeWidth={isOutgoingFromActive ? 2.2 : 1.5}
                    markerEnd={isOutgoingFromActive ? 'url(#fsm-arrow-active)' : 'url(#fsm-arrow)'}
                  />
                  <g transform={`translate(${tr.labelX}, ${tr.labelY})`}>
                    <rect
                      x={-Math.min(75, Math.max(26, tr.condition.length * 3.3))}
                      y={-9}
                      width={Math.min(150, Math.max(52, tr.condition.length * 6.6))}
                      height={15}
                      rx={3}
                      fill="#0b0f17"
                      fillOpacity={0.9}
                      stroke={isOutgoingFromActive ? '#10b981' : '#334155'}
                      strokeWidth={0.8}
                    />
                    <text
                      textAnchor="middle"
                      y={2}
                      fontSize={9}
                      fontFamily="monospace"
                      fill={isOutgoingFromActive ? '#6ee7b7' : '#cbd5e1'}
                    >
                      {tr.condition.length > 24 ? tr.condition.slice(0, 22) + '…' : tr.condition}
                    </text>
                  </g>
                </g>
              );
            })}

            {/* State Circles */}
            {fsm.states.map((st) => {
              const isActive = st.name.toLowerCase() === activeStateName.toLowerCase();
              return (
                <g key={st.name} transform={`translate(${st.x}, ${st.y})`}>
                  {st.isReset && (
                    <g>
                      <line
                        x1={-st.r - 26}
                        y1={0}
                        x2={-st.r - 3}
                        y2={0}
                        stroke="#38bdf8"
                        strokeWidth={2}
                        markerEnd="url(#fsm-arrow)"
                      />
                      <text x={-st.r - 32} y={-6} textAnchor="end" fontSize={9} fill="#38bdf8">
                        RST
                      </text>
                    </g>
                  )}

                  {isActive && (
                    <circle
                      r={st.r + 7}
                      fill="none"
                      stroke="#10b981"
                      strokeWidth={2.5}
                      className="fsm-active-ring"
                    />
                  )}

                  <circle
                    r={st.r}
                    fill={isActive ? '#064e3b' : '#111827'}
                    stroke={isActive ? '#10b981' : st.isReset ? '#38bdf8' : '#6366f1'}
                    strokeWidth={isActive ? 2.5 : 1.8}
                  />

                  <text
                    textAnchor="middle"
                    y={4}
                    fontSize={10.5}
                    fontWeight="700"
                    fontFamily="monospace"
                    fill={isActive ? '#ecfdf5' : '#e2e8f0'}
                  >
                    {st.name}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Right Side State Info Table */}
        <div className="w-64 shrink-0 border-l border-slate-800 bg-[#0f1623] overflow-y-auto p-3 text-xs">
          <div className="font-semibold uppercase tracking-wider text-[10px] text-slate-400 mb-2">
            Zustände &amp; Ausgänge
          </div>
          <div className="space-y-2">
            {fsm.states.map((st) => {
              const isActive = st.name.toLowerCase() === activeStateName.toLowerCase();
              return (
                <div
                  key={st.name}
                  className={`rounded-md border p-2 transition ${
                    isActive
                      ? 'border-emerald-500/60 bg-emerald-500/10'
                      : 'border-slate-800 bg-slate-900/60'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-slate-100">{st.name}</span>
                    <div className="flex gap-1">
                      {st.isReset && (
                        <span className="rounded bg-cyan-500/20 px-1.5 py-0.5 text-[9px] text-cyan-300">
                          RESET
                        </span>
                      )}
                      {isActive && (
                        <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] text-emerald-300">
                          AKTIV
                        </span>
                      )}
                    </div>
                  </div>
                  {st.outputsSummary.length > 0 && (
                    <div className="mt-1.5 space-y-0.5 font-mono text-[10px] text-slate-400">
                      {st.outputsSummary.map((o, i) => (
                        <div key={i} className="truncate">
                          {o}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
