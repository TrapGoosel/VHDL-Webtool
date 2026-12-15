import React, { useState } from 'react';
import { Cpu, Gauge, Lightbulb, Power, ToggleLeft } from 'lucide-react';
import { ElaboratedInstance, ResolvedSignalInfo, VhdlValue, XdcPinConstraint } from '../vhdl/types';
import {
  bitsToUnsignedInt,
  formatShortValue,
  isLogicHigh,
  toBinaryBits,
} from '../vhdl/values';

interface VirtualBoardViewProps {
  rootInstance: ElaboratedInstance | null;
  signalValues: Map<string, VhdlValue>;
  cycleCount: number;
  pinConstraints?: XdcPinConstraint[];
  onToggleInputBit: (portName: string) => void;
  onSetInputValue: (portName: string, val: VhdlValue) => void;
  onStepClock: () => void;
}

/**
 * Renders a realistic SVG 7-segment display driven by a 7-bit std_logic_vector (6 downto 0) = a b c d e f g.
 */
const SevenSegmentDisplay: React.FC<{ bits: string[]; label: string }> = ({ bits, label }) => {
  // Support bits[0..6] = a,b,c,d,e,f,g (standard MSB-first "abcdefg")
  const on = (idx: number) => bits[idx] === '1' || bits[idx] === 'H';

  const segColor = (active: boolean) => (active ? '#10b981' : '#1e293b');
  const segGlow = (active: boolean) =>
    active ? 'drop-shadow(0 0 6px rgba(16,185,129,0.85))' : 'none';

  return (
    <div className="flex flex-col items-center rounded-lg border border-slate-800 bg-slate-950 p-2.5">
      <svg width="64" height="104" viewBox="0 0 70 110">
        {/* a (top) */}
        <polygon
          points="15,8 55,8 49,15 21,15"
          fill={segColor(on(0))}
          style={{ filter: segGlow(on(0)) }}
        />
        {/* b (top-right) */}
        <polygon
          points="57,10 57,51 50,46 50,17"
          fill={segColor(on(1))}
          style={{ filter: segGlow(on(1)) }}
        />
        {/* c (bottom-right) */}
        <polygon
          points="57,57 57,98 50,91 50,62"
          fill={segColor(on(2))}
          style={{ filter: segGlow(on(2)) }}
        />
        {/* d (bottom) */}
        <polygon
          points="15,100 55,100 49,93 21,93"
          fill={segColor(on(3))}
          style={{ filter: segGlow(on(3)) }}
        />
        {/* e (bottom-left) */}
        <polygon
          points="13,57 13,98 20,91 20,62"
          fill={segColor(on(4))}
          style={{ filter: segGlow(on(4)) }}
        />
        {/* f (top-left) */}
        <polygon
          points="13,10 13,51 20,46 20,17"
          fill={segColor(on(5))}
          style={{ filter: segGlow(on(5)) }}
        />
        {/* g (middle) */}
        <polygon
          points="16,54 22,49 48,49 54,54 48,59 22,59"
          fill={segColor(on(6))}
          style={{ filter: segGlow(on(6)) }}
        />
      </svg>
      <div className="mt-1 font-mono text-[10px] text-slate-400">{label}</div>
    </div>
  );
};

function getLedColorClass(name: string, active: boolean): string {
  const lower = name.toLowerCase();
  if (!active) return 'bg-slate-900 border-slate-700 text-slate-600';
  if (lower.includes('red') || lower.includes('rot') || lower.includes('err')) {
    return 'bg-rose-500 border-rose-300 shadow-[0_0_16px_rgba(244,63,94,0.85)] text-white';
  }
  if (lower.includes('yellow') || lower.includes('amber') || lower.includes('gelb') || lower.includes('warn')) {
    return 'bg-amber-400 border-amber-200 shadow-[0_0_16px_rgba(251,191,36,0.85)] text-slate-950';
  }
  if (lower.includes('green') || lower.includes('gruen') || lower.includes('ok')) {
    return 'bg-emerald-400 border-emerald-200 shadow-[0_0_16px_rgba(52,211,153,0.85)] text-slate-950';
  }
  return 'bg-cyan-400 border-cyan-200 shadow-[0_0_14px_rgba(34,211,238,0.8)] text-slate-950';
}

export const VirtualBoardView: React.FC<VirtualBoardViewProps> = ({
  rootInstance,
  signalValues,
  cycleCount,
  pinConstraints = [],
  onToggleInputBit,
  onSetInputValue,
  onStepClock,
}) => {
  const [forceLedPorts, setForceLedPorts] = useState<Set<string>>(new Set());

  const findPinBadge = (portName: string, bitIndex?: number): string | undefined => {
    const match = pinConstraints.find(
      (c) => c.portName.toLowerCase() === portName.toLowerCase() && c.bitIndex === bitIndex
    );
    return match?.packagePin;
  };

  if (!rootInstance) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-slate-500">
        Kein Top-Level Modul elaboriert.
      </div>
    );
  }

  const ports = Array.from(rootInstance.signals.values()).filter((s) => s.isPort);
  const inputPorts = ports.filter((p) => p.direction === 'in' || p.direction === 'inout');
  const outputPorts = ports.filter(
    (p) => p.direction === 'out' || p.direction === 'buffer' || p.direction === 'inout'
  );

  const clockInputs = inputPorts.filter((p) => p.isClock);
  const bitInputs = inputPorts.filter(
    (p) => !p.isClock && (p.type.kind === 'std_logic' || p.type.kind === 'boolean')
  );
  const vectorInputs = inputPorts.filter((p) => p.type.kind === 'vector');

  const bitOutputs = outputPorts.filter(
    (p) => p.type.kind === 'std_logic' || p.type.kind === 'boolean'
  );
  const vectorOutputs = outputPorts.filter((p) => p.type.kind === 'vector');

  const isSevenSegPort = (p: ResolvedSignalInfo) =>
    p.type.kind === 'vector' &&
    p.type.high - p.type.low + 1 === 7 &&
    !forceLedPorts.has(p.name) &&
    (/seg|disp|digit|7/i.test(p.name) || true);

  return (
    <div className="h-full overflow-y-auto bg-[#080c13] p-4 select-none">
      {/* PCB Header */}
      <div className="mx-auto max-w-5xl rounded-xl border border-slate-800 bg-gradient-to-b from-[#0f172a] to-[#0b1120] p-4 shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-400">
              <Cpu className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-slate-100">
                Virtuelles FPGA-Board — <span className="font-mono text-cyan-300">{rootInstance.entityName}</span>
              </div>
              <div className="text-[11px] text-slate-400">
                Hardware-Emulation aller Top-Level Ports in Echtzeit · Zyklus {cycleCount}
              </div>
            </div>
          </div>

          {clockInputs.length > 0 && (
            <button
              onClick={onStepClock}
              className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 active:scale-95 transition"
            >
              <Gauge className="h-4 w-4" />
              <span>Takt-Puls ({clockInputs.map((c) => c.name).join(', ')})</span>
            </button>
          )}
        </div>

        {/* Outputs Section: LEDs & 7-Segment & Displays */}
        <div className="mt-4 space-y-4">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
            <Lightbulb className="h-3.5 w-3.5 text-amber-400" />
            <span>Ausgänge (LEDs, 7-Segment &amp; Bus-Anzeigen)</span>
          </div>

          {/* 1-Bit LEDs */}
          {bitOutputs.length > 0 && (
            <div className="flex flex-wrap gap-3 rounded-lg border border-slate-800/80 bg-[#080d17] p-3">
              {bitOutputs.map((p) => {
                const val = signalValues.get(p.path.toLowerCase());
                const active =
                  (val?.kind === 'bit' && isLogicHigh(val.val)) ||
                  (val?.kind === 'boolean' && val.val);

                return (
                  <div key={p.name} className="flex flex-col items-center gap-1.5 min-w-[68px]">
                    <div
                      className={`h-7 w-7 rounded-full border-2 transition-all duration-150 ${getLedColorClass(
                        p.name,
                        active
                      )}`}
                    />
                    <span className="font-mono text-[11px] text-slate-300">{p.name}</span>
                    {findPinBadge(p.name) && (
                      <span className="rounded bg-amber-500/15 px-1 text-[9px] font-mono text-amber-300">
                        {findPinBadge(p.name)}
                      </span>
                    )}
                    <span className="font-mono text-[10px] text-slate-500">
                      {active ? "'1'" : "'0'"}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {/* Vector Outputs: 7-Segment or LED Bar + Hex Readout */}
          {vectorOutputs.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {vectorOutputs.map((p) => {
                const val = signalValues.get(p.path.toLowerCase());
                const bits = val?.kind === 'vector' ? val.bits : [];
                const width = p.type.kind === 'vector' ? p.type.high - p.type.low + 1 : bits.length;
                const canBe7Seg = width === 7;
                const showAs7Seg = canBe7Seg && isSevenSegPort(p);
                const unsignedVal = bitsToUnsignedInt(bits);

                return (
                  <div
                    key={p.name}
                    className="rounded-lg border border-slate-800/80 bg-[#080d17] p-3 flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-cyan-300">
                          {p.name}
                        </span>
                        <span className="font-mono text-[10px] text-slate-500">
                          [{width - 1}:0]
                        </span>
                        {canBe7Seg && (
                          <button
                            onClick={() => {
                              setForceLedPorts((prev) => {
                                const next = new Set(prev);
                                if (next.has(p.name)) next.delete(p.name);
                                else next.add(p.name);
                                return next;
                              });
                            }}
                            className="rounded border border-slate-700 px-1.5 py-0.5 text-[9px] text-slate-400 hover:text-white"
                          >
                            {showAs7Seg ? 'Als LEDs' : 'Als 7-Seg'}
                          </button>
                        )}
                      </div>
                      <div className="mt-1.5 font-mono text-lg font-bold text-emerald-300">
                        {formatShortValue(val, 'hex')}{' '}
                        <span className="text-xs font-normal text-slate-400">
                          (dec: {unsignedVal ?? '?'})
                        </span>
                      </div>
                      <div className="mt-1 font-mono text-[11px] text-slate-500">
                        bin: {bits.join('')}
                      </div>
                    </div>

                    {showAs7Seg ? (
                      <SevenSegmentDisplay bits={bits} label={p.name} />
                    ) : (
                      <div className="flex gap-1">
                        {bits.map((b, idx) => {
                          const on = isLogicHigh(b);
                          return (
                            <div key={idx} className="flex flex-col items-center gap-1">
                              <div
                                className={`h-4 w-4 rounded-full border ${
                                  on
                                    ? 'bg-emerald-400 border-emerald-200 shadow-[0_0_8px_rgba(52,211,153,0.8)]'
                                    : 'bg-slate-900 border-slate-700'
                                }`}
                              />
                              <span className="font-mono text-[9px] text-slate-500">
                                {width - 1 - idx}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Inputs Section: Switches, Push Buttons & Bus Sliders */}
        <div className="mt-6 space-y-4">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
            <ToggleLeft className="h-3.5 w-3.5 text-emerald-400" />
            <span>Eingänge (Schalter, Taster &amp; Bus-Regler)</span>
          </div>

          {/* 1-Bit Switches & Push Buttons */}
          {bitInputs.length > 0 && (
            <div className="flex flex-wrap gap-3 rounded-lg border border-slate-800/80 bg-[#080d17] p-3">
              {bitInputs.map((p) => {
                const val = signalValues.get(p.path.toLowerCase());
                const active =
                  (val?.kind === 'bit' && isLogicHigh(val.val)) ||
                  (val?.kind === 'boolean' && val.val);
                const isPushButton = /btn|req|key|pulse|rst|reset/i.test(p.name);

                return (
                  <div
                    key={p.name}
                    className="flex flex-col items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-2 min-w-[84px]"
                  >
                    {isPushButton ? (
                      <button
                        onMouseDown={() =>
                          onSetInputValue(p.name, { kind: 'bit', val: '1' })
                        }
                        onMouseUp={() =>
                          onSetInputValue(p.name, { kind: 'bit', val: '0' })
                        }
                        onMouseLeave={() => {
                          if (active) onSetInputValue(p.name, { kind: 'bit', val: '0' });
                        }}
                        className={`flex h-9 w-9 items-center justify-center rounded-full border-2 transition ${
                          active
                            ? 'border-amber-300 bg-amber-500 text-slate-950 shadow-[0_0_12px_rgba(245,158,11,0.8)] scale-95'
                            : 'border-slate-600 bg-slate-800 text-slate-300 hover:border-slate-400'
                        }`}
                        title="Taster gedrückt halten oder klicken"
                      >
                        <Power className="h-4 w-4" />
                      </button>
                    ) : (
                      <button
                        onClick={() => onToggleInputBit(p.name)}
                        className={`relative h-9 w-14 rounded-md border-2 transition flex items-center px-1 ${
                          active
                            ? 'border-emerald-400 bg-emerald-500/20 justify-end'
                            : 'border-slate-700 bg-slate-950 justify-start'
                        }`}
                      >
                        <span
                          className={`h-6 w-6 rounded transition ${
                            active ? 'bg-emerald-400 shadow-md shadow-emerald-500/40' : 'bg-slate-600'
                          }`}
                        />
                      </button>
                    )}

                    <div className="flex items-center gap-1">
                      <span className="font-mono text-[11px] font-medium text-slate-200">
                        {p.name}
                      </span>
                      {isPushButton && (
                        <button
                          onClick={() => onToggleInputBit(p.name)}
                          title="Als Rastschalter umschalten"
                          className="rounded bg-slate-800 px-1 text-[9px] text-slate-400 hover:text-white"
                        >
                          {active ? '1' : '0'}
                        </button>
                      )}
                    </div>
                    <span className="font-mono text-[9px] text-slate-500">
                      {isPushButton ? 'Taster (Hold)' : 'Schalter'}
                    </span>
                    {findPinBadge(p.name) && (
                      <span className="rounded bg-amber-500/15 px-1 text-[9px] font-mono text-amber-300">
                        PIN {findPinBadge(p.name)}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Vector Inputs */}
          {vectorInputs.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {vectorInputs.map((p) => {
                const val = signalValues.get(p.path.toLowerCase());
                const bits = val?.kind === 'vector' ? val.bits : [];
                const width = p.type.kind === 'vector' ? p.type.high - p.type.low + 1 : bits.length;
                const numVal = bitsToUnsignedInt(bits) ?? 0;
                const maxVal = Math.pow(2, Math.min(16, width)) - 1;

                return (
                  <div
                    key={p.name}
                    className="rounded-lg border border-slate-800/80 bg-[#080d17] p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-semibold text-cyan-300">
                        {p.name} [{width - 1}:0]
                      </span>
                      <span className="font-mono text-xs text-emerald-300">
                        {formatShortValue(val, 'hex')} ({numVal})
                      </span>
                    </div>

                    {width <= 12 && (
                      <input
                        type="range"
                        min={0}
                        max={maxVal}
                        value={numVal}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          onSetInputValue(p.name, {
                            kind: 'vector',
                            bits: toBinaryBits(v, width),
                            high: p.type.kind === 'vector' ? p.type.high : width - 1,
                            low: p.type.kind === 'vector' ? p.type.low : 0,
                            dir: p.type.kind === 'vector' ? p.type.dir : 'downto',
                          });
                        }}
                        className="w-full accent-cyan-400 cursor-pointer"
                      />
                    )}

                    <div className="flex flex-wrap gap-1">
                      {bits.map((b, idx) => {
                        const on = isLogicHigh(b);
                        return (
                          <button
                            key={idx}
                            onClick={() => {
                              const nextBits = [...bits];
                              nextBits[idx] = on ? '0' : '1';
                              if (val?.kind === 'vector') {
                                onSetInputValue(p.name, { ...val, bits: nextBits });
                              }
                            }}
                            className={`h-7 min-w-[26px] rounded border font-mono text-[11px] font-bold transition ${
                              on
                                ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                                : 'border-slate-700 bg-slate-900 text-slate-400 hover:border-slate-500'
                            }`}
                          >
                            {b}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
