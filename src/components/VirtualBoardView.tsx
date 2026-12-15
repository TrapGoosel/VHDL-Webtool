import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Cpu, Gauge, Keyboard, Lightbulb, Power, ToggleLeft, Waves } from 'lucide-react';
import { generateBounceSequence } from '../examples/exercises';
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
  isActiveTab?: boolean;
  onToggleInputBit: (portName: string) => void;
  onSetInputValue: (portName: string, val: VhdlValue) => void;
  onStepClock: () => void;
}

type ShortcutSlot =
  | { kind: 'switch'; portName: string }
  | { kind: 'button'; portName: string }
  | { kind: 'vecbit'; portName: string; arrayIdx: number; bitLabel: number };

/**
 * Renders a realistic SVG 7-segment display driven by a 7-bit std_logic_vector (6 downto 0) = a b c d e f g.
 */
const SevenSegmentDisplay: React.FC<{ bits: string[]; label: string }> = ({ bits, label }) => {
  const on = (idx: number) => bits[idx] === '1' || bits[idx] === 'H';
  const segColor = (active: boolean) => (active ? '#10b981' : '#1b1f27');
  const segGlow = (active: boolean) =>
    active ? 'drop-shadow(0 0 6px rgba(16,185,129,0.8))' : 'none';

  return (
    <div className="flex flex-col items-center rounded-lg border border-[#22262e] bg-[#0c0e12] p-2.5">
      <svg width="64" height="104" viewBox="0 0 70 110">
        <polygon
          points="15,8 55,8 49,15 21,15"
          fill={segColor(on(0))}
          style={{ filter: segGlow(on(0)) }}
        />
        <polygon
          points="57,10 57,51 50,46 50,17"
          fill={segColor(on(1))}
          style={{ filter: segGlow(on(1)) }}
        />
        <polygon
          points="57,57 57,98 50,91 50,62"
          fill={segColor(on(2))}
          style={{ filter: segGlow(on(2)) }}
        />
        <polygon
          points="15,100 55,100 49,93 21,93"
          fill={segColor(on(3))}
          style={{ filter: segGlow(on(3)) }}
        />
        <polygon
          points="13,57 13,98 20,91 20,62"
          fill={segColor(on(4))}
          style={{ filter: segGlow(on(4)) }}
        />
        <polygon
          points="13,10 13,51 20,46 20,17"
          fill={segColor(on(5))}
          style={{ filter: segGlow(on(5)) }}
        />
        <polygon
          points="16,54 22,49 48,49 54,54 48,59 22,59"
          fill={segColor(on(6))}
          style={{ filter: segGlow(on(6)) }}
        />
      </svg>
      <div className="mt-1 font-mono text-[10px] text-zinc-400">{label}</div>
    </div>
  );
};

function getLedColorClass(name: string, active: boolean): string {
  const lower = name.toLowerCase();
  if (!active) return 'bg-[#12151b] border-[#2a2f3a] text-zinc-600';
  if (lower.includes('red') || lower.includes('rot') || lower.includes('err')) {
    return 'bg-rose-500 border-rose-300 shadow-[0_0_16px_rgba(244,63,94,0.85)] text-white';
  }
  if (
    lower.includes('yellow') ||
    lower.includes('amber') ||
    lower.includes('gelb') ||
    lower.includes('warn')
  ) {
    return 'bg-amber-400 border-amber-200 shadow-[0_0_16px_rgba(251,191,36,0.85)] text-zinc-950';
  }
  if (lower.includes('green') || lower.includes('gruen') || lower.includes('ok')) {
    return 'bg-emerald-400 border-emerald-200 shadow-[0_0_16px_rgba(52,211,153,0.85)] text-zinc-950';
  }
  return 'bg-[#e0a43b] border-amber-200 shadow-[0_0_14px_rgba(224,164,59,0.8)] text-zinc-950';
}

export const VirtualBoardView: React.FC<VirtualBoardViewProps> = ({
  rootInstance,
  signalValues,
  cycleCount,
  pinConstraints = [],
  isActiveTab = true,
  onToggleInputBit,
  onSetInputValue,
  onStepClock,
}) => {
  const [forceLedPorts, setForceLedPorts] = useState<Set<string>>(new Set());
  const [bounceEnabled, setBounceEnabled] = useState(false);
  const [shortcutsEnabled, setShortcutsEnabled] = useState(true);
  const [bouncingPorts, setBouncingPorts] = useState<Set<string>>(new Set());

  const bounceTimersRef = useRef<Map<string, number[]>>(new Map());
  const signalValuesRef = useRef(signalValues);
  signalValuesRef.current = signalValues;

  const clearPortTimers = useCallback((portName: string) => {
    const existing = bounceTimersRef.current.get(portName);
    if (existing) {
      existing.forEach((id) => window.clearTimeout(id));
      bounceTimersRef.current.delete(portName);
    }
  }, []);

  useEffect(() => {
    return () => {
      bounceTimersRef.current.forEach((ids) => ids.forEach((id) => window.clearTimeout(id)));
      bounceTimersRef.current.clear();
    };
  }, []);

  const findPinBadge = (portName: string, bitIndex?: number): string | undefined => {
    const match = pinConstraints.find(
      (c) => c.portName.toLowerCase() === portName.toLowerCase() && c.bitIndex === bitIndex
    );
    return match?.packagePin;
  };

  const ports = useMemo(
    () => (rootInstance ? Array.from(rootInstance.signals.values()).filter((s) => s.isPort) : []),
    [rootInstance]
  );
  const inputPorts = useMemo(
    () => ports.filter((p) => p.direction === 'in' || p.direction === 'inout'),
    [ports]
  );
  const outputPorts = useMemo(
    () =>
      ports.filter(
        (p) => p.direction === 'out' || p.direction === 'buffer' || p.direction === 'inout'
      ),
    [ports]
  );

  const clockInputs = useMemo(() => inputPorts.filter((p) => p.isClock), [inputPorts]);
  const bitInputs = useMemo(
    () =>
      inputPorts.filter(
        (p) => !p.isClock && (p.type.kind === 'std_logic' || p.type.kind === 'boolean')
      ),
    [inputPorts]
  );
  const vectorInputs = useMemo(
    () => inputPorts.filter((p) => p.type.kind === 'vector'),
    [inputPorts]
  );

  const bitOutputs = useMemo(
    () => outputPorts.filter((p) => p.type.kind === 'std_logic' || p.type.kind === 'boolean'),
    [outputPorts]
  );
  const vectorOutputs = useMemo(
    () => outputPorts.filter((p) => p.type.kind === 'vector'),
    [outputPorts]
  );

  const isPushButtonPort = (name: string) => /btn|req|key|pulse|rst|reset/i.test(name);

  const drivePushButton = useCallback(
    (portName: string, targetBit: '0' | '1') => {
      clearPortTimers(portName);
      if (!bounceEnabled) {
        onSetInputValue(portName, { kind: 'bit', val: targetBit });
        return;
      }

      const seq = generateBounceSequence(targetBit);
      const hasClock = clockInputs.length > 0;
      setBouncingPorts((prev) => {
        const next = new Set(prev);
        next.add(portName);
        return next;
      });

      const timers: number[] = [];
      seq.forEach((bit, idx) => {
        const tid = window.setTimeout(() => {
          onSetInputValue(portName, { kind: 'bit', val: bit });
          if (hasClock) {
            onStepClock();
          }
          if (idx === seq.length - 1) {
            bounceTimersRef.current.delete(portName);
            setBouncingPorts((prev) => {
              const next = new Set(prev);
              next.delete(portName);
              return next;
            });
          }
        }, idx * 45);
        timers.push(tid);
      });
      bounceTimersRef.current.set(portName, timers);
    },
    [bounceEnabled, clearPortTimers, clockInputs.length, onSetInputValue, onStepClock]
  );

  // Assign keyboard slots 0..9 deterministically: switches -> vector bits (LSB first) -> push buttons
  const { shortcutSlots, keyForBitPort, keyForVecBit } = useMemo(() => {
    const slots: ShortcutSlot[] = [];
    const bitPortKey = new Map<string, number>();
    const vecBitKey = new Map<string, number>();

    const switches = bitInputs.filter((p) => !isPushButtonPort(p.name));
    const buttons = bitInputs.filter((p) => isPushButtonPort(p.name));

    for (const sw of switches) {
      if (slots.length >= 10) break;
      const key = slots.length;
      slots.push({ kind: 'switch', portName: sw.name });
      bitPortKey.set(sw.name.toLowerCase(), key);
    }

    for (const vec of vectorInputs) {
      if (slots.length >= 10) break;
      const width = vec.type.kind === 'vector' ? vec.type.high - vec.type.low + 1 : 0;
      const isDownto = vec.type.kind === 'vector' ? vec.type.dir === 'downto' : true;
      for (let bitNum = 0; bitNum < width && slots.length < 10; bitNum++) {
        const arrayIdx = isDownto ? width - 1 - bitNum : bitNum;
        const key = slots.length;
        slots.push({ kind: 'vecbit', portName: vec.name, arrayIdx, bitLabel: bitNum });
        vecBitKey.set(`${vec.name.toLowerCase()}:${arrayIdx}`, key);
      }
    }

    for (const btn of buttons) {
      if (slots.length >= 10) break;
      const key = slots.length;
      slots.push({ kind: 'button', portName: btn.name });
      bitPortKey.set(btn.name.toLowerCase(), key);
    }

    return { shortcutSlots: slots, keyForBitPort: bitPortKey, keyForVecBit: vecBitKey };
  }, [bitInputs, vectorInputs]);

  // Global keyboard shortcuts (0-9 for inputs, Space for 1 clock step) while Virtual Board tab is active
  useEffect(() => {
    if (!isActiveTab || !shortcutsEnabled || !rootInstance) return;

    const isEditableTarget = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      if (!el) return false;
      const tag = el.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (el.isContentEditable) return true;
      if (el.closest('.cm-editor')) return true;
      return false;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isEditableTarget(e.target) || isEditableTarget(document.activeElement)) return;

      if (e.code === 'Space') {
        e.preventDefault();
        if (!e.repeat) {
          onStepClock();
        }
        return;
      }

      if (/^[0-9]$/.test(e.key) && !e.repeat) {
        const slot = shortcutSlots[Number(e.key)];
        if (!slot) return;
        e.preventDefault();

        if (slot.kind === 'switch') {
          onToggleInputBit(slot.portName);
        } else if (slot.kind === 'button') {
          drivePushButton(slot.portName, '1');
        } else if (slot.kind === 'vecbit') {
          const portSig = vectorInputs.find(
            (v) => v.name.toLowerCase() === slot.portName.toLowerCase()
          );
          if (!portSig) return;
          const val = signalValuesRef.current.get(portSig.path.toLowerCase());
          if (val?.kind === 'vector') {
            const nextBits = [...val.bits];
            const cur = nextBits[slot.arrayIdx];
            nextBits[slot.arrayIdx] = isLogicHigh(cur) ? '0' : '1';
            onSetInputValue(slot.portName, { ...val, bits: nextBits });
          }
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (!/^[0-9]$/.test(e.key)) return;
      if (isEditableTarget(e.target) || isEditableTarget(document.activeElement)) return;
      const slot = shortcutSlots[Number(e.key)];
      if (slot?.kind === 'button') {
        e.preventDefault();
        drivePushButton(slot.portName, '0');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [
    isActiveTab,
    shortcutsEnabled,
    rootInstance,
    shortcutSlots,
    vectorInputs,
    onStepClock,
    onToggleInputBit,
    onSetInputValue,
    drivePushButton,
  ]);

  if (!rootInstance) {
    return (
      <div className="flex h-full items-center justify-center bg-[#0c0e12] text-sm text-zinc-500">
        Kein Top-Level Modul elaboriert.
      </div>
    );
  }

  const isSevenSegPort = (p: ResolvedSignalInfo) =>
    p.type.kind === 'vector' && p.type.high - p.type.low + 1 === 7 && !forceLedPorts.has(p.name);

  return (
    <div className="h-full overflow-y-auto bg-[#0c0e12] p-4 select-none">
      {/* PCB Header */}
      <div className="mx-auto max-w-5xl rounded-xl border border-[#22262e] bg-[#12151b] p-4 shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#22262e] pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#e0a43b]/40 bg-[#e0a43b]/10 text-[#e0a43b]">
              <Cpu className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-semibold text-zinc-100">
                Virtuelles FPGA-Board -{' '}
                <span className="font-mono text-[#e0a43b]">{rootInstance.entityName}</span>
              </div>
              <div className="text-[11px] text-zinc-400">
                Hardware-Emulation aller Top-Level Ports | Zyklus {cycleCount}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setBounceEnabled((v) => !v)}
              title="Simuliert mechanisches Taster-Prellen beim Drücken und Loslassen"
              className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition ${
                bounceEnabled
                  ? 'border-[#e0a43b]/70 bg-[#e0a43b]/15 text-[#e0a43b]'
                  : 'border-[#2a2f3a] bg-[#181c24] text-zinc-300 hover:border-[#424959]'
              }`}
            >
              <Waves className="h-3.5 w-3.5" />
              <span>Taster-Prellen {bounceEnabled ? 'AN' : 'AUS'}</span>
            </button>

            <button
              onClick={() => setShortcutsEnabled((v) => !v)}
              title="Tastatursteuerung: Ziffern 0-9 für Eingänge, Leertaste für 1 Takt"
              className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition ${
                shortcutsEnabled
                  ? 'border-[#3a4150] bg-[#181c24] text-zinc-200'
                  : 'border-[#22262e] bg-[#12151b] text-zinc-500'
              }`}
            >
              <Keyboard className="h-3.5 w-3.5 text-[#e0a43b]" />
              <span>Shortcuts {shortcutsEnabled ? 'AN' : 'AUS'}</span>
            </button>

            {clockInputs.length > 0 && (
              <button
                onClick={onStepClock}
                className="flex items-center gap-2 rounded-md border border-[#e0a43b]/60 bg-[#e0a43b] px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-[#f0ba58] active:scale-95 transition"
              >
                <Gauge className="h-4 w-4" />
                <span>Takt-Puls ({clockInputs.map((c) => c.name).join(', ')})</span>
                {shortcutsEnabled && (
                  <kbd className="rounded bg-zinc-950/20 px-1 py-0.5 font-mono text-[10px]">
                    Space
                  </kbd>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Outputs Section: LEDs & 7-Segment & Displays */}
        <div className="mt-4 space-y-4">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
            <Lightbulb className="h-3.5 w-3.5 text-[#e0a43b]" />
            <span>Ausgänge (LEDs, 7-Segment &amp; Bus-Anzeigen)</span>
          </div>

          {/* 1-Bit LEDs */}
          {bitOutputs.length > 0 && (
            <div className="flex flex-wrap gap-3 rounded-lg border border-[#22262e] bg-[#0c0e12] p-3">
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
                    <span className="font-mono text-[11px] text-zinc-300">{p.name}</span>
                    {findPinBadge(p.name) && (
                      <span className="rounded bg-[#e0a43b]/15 px-1 text-[9px] font-mono text-[#e0a43b]">
                        {findPinBadge(p.name)}
                      </span>
                    )}
                    <span className="font-mono text-[10px] text-zinc-500">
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
                    className="rounded-lg border border-[#22262e] bg-[#0c0e12] p-3 flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-zinc-100">
                          {p.name}
                        </span>
                        <span className="font-mono text-[10px] text-zinc-500">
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
                            className="rounded border border-[#2a2f3a] px-1.5 py-0.5 text-[9px] text-zinc-400 hover:text-white"
                          >
                            {showAs7Seg ? 'Als LEDs' : 'Als 7-Seg'}
                          </button>
                        )}
                      </div>
                      <div className="mt-1.5 font-mono text-lg font-bold text-emerald-400">
                        {formatShortValue(val, 'hex')}{' '}
                        <span className="text-xs font-normal text-zinc-400">
                          (dec: {unsignedVal ?? '?'})
                        </span>
                      </div>
                      <div className="mt-1 font-mono text-[11px] text-zinc-500">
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
                                    : 'bg-[#12151b] border-[#2a2f3a]'
                                }`}
                              />
                              <span className="font-mono text-[9px] text-zinc-500">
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
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
              <ToggleLeft className="h-3.5 w-3.5 text-emerald-400" />
              <span>Eingänge (Schalter, Taster &amp; Bus-Regler)</span>
            </div>
            {shortcutsEnabled && shortcutSlots.length > 0 && (
              <span className="font-mono text-[10px] text-zinc-500">
                Tasten [0-{shortcutSlots.length - 1}] schalten Eingänge | [Space] 1 Takt
              </span>
            )}
          </div>

          {/* 1-Bit Switches & Push Buttons */}
          {bitInputs.length > 0 && (
            <div className="flex flex-wrap gap-3 rounded-lg border border-[#22262e] bg-[#0c0e12] p-3">
              {bitInputs.map((p) => {
                const val = signalValues.get(p.path.toLowerCase());
                const active =
                  (val?.kind === 'bit' && isLogicHigh(val.val)) ||
                  (val?.kind === 'boolean' && val.val);
                const isPushButton = isPushButtonPort(p.name);
                const isBouncing = bouncingPorts.has(p.name);
                const shortcutKey = keyForBitPort.get(p.name.toLowerCase());

                return (
                  <div
                    key={p.name}
                    className="relative flex flex-col items-center gap-1.5 rounded-lg border border-[#22262e] bg-[#12151b] px-3 py-2 min-w-[92px]"
                  >
                    {shortcutsEnabled && shortcutKey !== undefined && (
                      <kbd className="absolute right-1.5 top-1.5 rounded border border-[#2a2f3a] bg-[#0c0e12] px-1 font-mono text-[9px] text-zinc-400">
                        {shortcutKey}
                      </kbd>
                    )}

                    {isPushButton ? (
                      <button
                        onMouseDown={() => drivePushButton(p.name, '1')}
                        onMouseUp={() => drivePushButton(p.name, '0')}
                        onMouseLeave={() => {
                          if (active && !bouncingPorts.has(p.name)) {
                            drivePushButton(p.name, '0');
                          }
                        }}
                        className={`flex h-9 w-9 items-center justify-center rounded-full border-2 transition ${
                          isBouncing
                            ? 'border-amber-300 bg-amber-400 text-zinc-950 animate-pulse'
                            : active
                              ? 'border-amber-300 bg-[#e0a43b] text-zinc-950 shadow-[0_0_12px_rgba(224,164,59,0.75)] scale-95'
                              : 'border-[#3a4150] bg-[#181c24] text-zinc-300 hover:border-zinc-400'
                        }`}
                        title={
                          bounceEnabled
                            ? 'Taster gedrückt halten (mit Bounce-Simulation)'
                            : 'Taster gedrückt halten oder klicken'
                        }
                      >
                        <Power className="h-4 w-4" />
                      </button>
                    ) : (
                      <button
                        onClick={() => onToggleInputBit(p.name)}
                        className={`relative h-9 w-14 rounded-md border-2 transition flex items-center px-1 ${
                          active
                            ? 'border-emerald-400 bg-emerald-500/20 justify-end'
                            : 'border-[#2a2f3a] bg-[#0c0e12] justify-start'
                        }`}
                      >
                        <span
                          className={`h-6 w-6 rounded transition ${
                            active
                              ? 'bg-emerald-400 shadow-md shadow-emerald-500/40'
                              : 'bg-zinc-600'
                          }`}
                        />
                      </button>
                    )}

                    <div className="flex items-center gap-1">
                      <span className="font-mono text-[11px] font-medium text-zinc-200">
                        {p.name}
                      </span>
                      {isPushButton && (
                        <button
                          onClick={() => drivePushButton(p.name, active ? '0' : '1')}
                          title="Als Rastschalter umschalten"
                          className="rounded bg-[#181c24] border border-[#2a2f3a] px-1 text-[9px] text-zinc-400 hover:text-white"
                        >
                          {active ? '1' : '0'}
                        </button>
                      )}
                    </div>
                    <span className="font-mono text-[9px] text-zinc-500">
                      {isBouncing ? 'Prellt...' : isPushButton ? 'Taster (Hold)' : 'Schalter'}
                    </span>
                    {findPinBadge(p.name) && (
                      <span className="rounded bg-[#e0a43b]/15 px-1 text-[9px] font-mono text-[#e0a43b]">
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
                    className="rounded-lg border border-[#22262e] bg-[#0c0e12] p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-semibold text-zinc-100">
                        {p.name} [{width - 1}:0]
                      </span>
                      <span className="font-mono text-xs text-emerald-400">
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
                        className="w-full accent-[#e0a43b] cursor-pointer"
                      />
                    )}

                    <div className="flex flex-wrap gap-1.5">
                      {bits.map((b, idx) => {
                        const on = isLogicHigh(b);
                        const bitKey = keyForVecBit.get(`${p.name.toLowerCase()}:${idx}`);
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
                            className={`relative h-7 min-w-[28px] rounded border px-1.5 font-mono text-[11px] font-bold transition flex items-center justify-center gap-1 ${
                              on
                                ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                                : 'border-[#2a2f3a] bg-[#12151b] text-zinc-400 hover:border-zinc-500'
                            }`}
                          >
                            <span>{b}</span>
                            {shortcutsEnabled && bitKey !== undefined && (
                              <span className="text-[8px] font-normal text-zinc-500">
                                [{bitKey}]
                              </span>
                            )}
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
