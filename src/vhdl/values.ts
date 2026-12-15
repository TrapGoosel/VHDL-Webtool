import { LogicBit, RangeDir, VhdlType, VhdlValue } from './types';

export function cloneValue(v: VhdlValue): VhdlValue {
  switch (v.kind) {
    case 'bit':
      return { kind: 'bit', val: v.val };
    case 'vector':
      return {
        kind: 'vector',
        bits: [...v.bits],
        high: v.high,
        low: v.low,
        dir: v.dir,
        signed: v.signed,
      };
    case 'integer':
      return { kind: 'integer', val: v.val };
    case 'boolean':
      return { kind: 'boolean', val: v.val };
    case 'enum':
      return { kind: 'enum', typeName: v.typeName, literal: v.literal, index: v.index };
    case 'array':
      return {
        kind: 'array',
        elements: v.elements.map(cloneValue),
        low: v.low,
        high: v.high,
        dir: v.dir,
      };
  }
}

export function valuesEqual(a: VhdlValue, b: VhdlValue): boolean {
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case 'bit':
      return a.val === (b as typeof a).val;
    case 'vector': {
      const vb = b as typeof a;
      if (a.bits.length !== vb.bits.length) return false;
      for (let i = 0; i < a.bits.length; i++) {
        if (a.bits[i] !== vb.bits[i]) return false;
      }
      return true;
    }
    case 'integer':
      return a.val === (b as typeof a).val;
    case 'boolean':
      return a.val === (b as typeof a).val;
    case 'enum':
      return a.literal.toLowerCase() === (b as typeof a).literal.toLowerCase();
    case 'array': {
      const ab = b as typeof a;
      if (a.elements.length !== ab.elements.length) return false;
      return a.elements.every((el, idx) => valuesEqual(el, ab.elements[idx]));
    }
  }
}

export function defaultValueForType(t: VhdlType, initMode: 'zero' | 'unknown' = 'zero'): VhdlValue {
  const defaultBit: LogicBit = initMode === 'zero' ? '0' : 'U';
  switch (t.kind) {
    case 'std_logic':
      return { kind: 'bit', val: defaultBit };
    case 'vector': {
      const len = Math.max(0, t.high - t.low + 1);
      return {
        kind: 'vector',
        bits: Array<LogicBit>(len).fill(defaultBit),
        high: t.high,
        low: t.low,
        dir: t.dir,
        signed: t.signed,
      };
    }
    case 'integer':
      return { kind: 'integer', val: Math.max(t.low, Math.min(t.high, 0)) };
    case 'boolean':
      return { kind: 'boolean', val: false };
    case 'enum':
      return {
        kind: 'enum',
        typeName: t.name,
        literal: t.literals[0] ?? 'IDLE',
        index: 0,
      };
    case 'array': {
      const len = Math.max(0, t.high - t.low + 1);
      return {
        kind: 'array',
        elements: Array.from({ length: len }, () => defaultValueForType(t.elementType, initMode)),
        low: t.low,
        high: t.high,
        dir: t.dir,
      };
    }
  }
}

export function typeBitWidth(t: VhdlType): number {
  switch (t.kind) {
    case 'std_logic':
    case 'boolean':
      return 1;
    case 'vector':
      return Math.max(1, t.high - t.low + 1);
    case 'integer':
      return 32;
    case 'enum':
      return Math.max(1, Math.ceil(Math.log2(Math.max(2, t.literals.length))));
    case 'array':
      return (t.high - t.low + 1) * typeBitWidth(t.elementType);
  }
}

export function isLogicHigh(b: LogicBit): boolean {
  return b === '1' || b === 'H';
}

export function isLogicLow(b: LogicBit): boolean {
  return b === '0' || b === 'L';
}

export function isLogicUnknown(b: LogicBit): boolean {
  return b === 'U' || b === 'X' || b === 'W' || b === '-';
}

// IEEE std_logic_1164 single-bit logic gates
export function bitNot(a: LogicBit): LogicBit {
  switch (a) {
    case '0':
    case 'L':
      return '1';
    case '1':
    case 'H':
      return '0';
    case 'U':
      return 'U';
    default:
      return 'X';
  }
}

export function bitAnd(a: LogicBit, b: LogicBit): LogicBit {
  if (isLogicLow(a) || isLogicLow(b)) return '0';
  if (isLogicHigh(a) && isLogicHigh(b)) return '1';
  if (a === 'U' || b === 'U') return 'U';
  return 'X';
}

export function bitOr(a: LogicBit, b: LogicBit): LogicBit {
  if (isLogicHigh(a) || isLogicHigh(b)) return '1';
  if (isLogicLow(a) && isLogicLow(b)) return '0';
  if (a === 'U' || b === 'U') return 'U';
  return 'X';
}

export function bitXor(a: LogicBit, b: LogicBit): LogicBit {
  if ((isLogicHigh(a) || isLogicLow(a)) && (isLogicHigh(b) || isLogicLow(b))) {
    return isLogicHigh(a) !== isLogicHigh(b) ? '1' : '0';
  }
  if (a === 'U' || b === 'U') return 'U';
  return 'X';
}

export function toBinaryBits(val: number, width: number, signed = false): LogicBit[] {
  if (width <= 0) return [];
  const bits: LogicBit[] = Array<LogicBit>(width).fill('0');
  let n = Math.trunc(val);
  if (signed && n < 0) {
    const mod = 1 << Math.min(width, 30);
    if (width <= 30) {
      n = ((n % mod) + mod) % mod;
    } else {
      const bigMod = 1n << BigInt(width);
      let bn = BigInt(n) % bigMod;
      if (bn < 0n) bn += bigMod;
      for (let i = 0; i < width; i++) {
        bits[width - 1 - i] = (bn >> BigInt(i)) & 1n ? '1' : '0';
      }
      return bits;
    }
  }
  for (let i = 0; i < width; i++) {
    const bit = (Math.floor(n / Math.pow(2, i)) & 1) === 1;
    bits[width - 1 - i] = bit ? '1' : '0';
  }
  return bits;
}

export function bitsToUnsignedInt(bits: LogicBit[]): number | null {
  if (bits.length === 0) return 0;
  let acc = 0;
  for (let i = 0; i < bits.length; i++) {
    const b = bits[i];
    if (isLogicUnknown(b) || b === 'Z') return null;
    acc = acc * 2 + (isLogicHigh(b) ? 1 : 0);
  }
  return acc;
}

export function bitsToSignedInt(bits: LogicBit[]): number | null {
  const u = bitsToUnsignedInt(bits);
  if (u === null) return null;
  if (bits.length === 0) return 0;
  if (isLogicHigh(bits[0])) {
    return u - Math.pow(2, bits.length);
  }
  return u;
}

export function resizeBits(bits: LogicBit[], newWidth: number, signed = false): LogicBit[] {
  if (newWidth <= 0) return [];
  if (bits.length === newWidth) return [...bits];
  if (bits.length > newWidth) {
    return bits.slice(bits.length - newWidth);
  }
  const pad: LogicBit = signed && bits.length > 0 ? bits[0] : '0';
  return [...Array<LogicBit>(newWidth - bits.length).fill(pad), ...bits];
}

export function makeVector(bits: LogicBit[], dir: RangeDir = 'downto', signed = false): VhdlValue {
  const len = bits.length;
  return {
    kind: 'vector',
    bits: [...bits],
    high: len > 0 ? len - 1 : 0,
    low: 0,
    dir,
    signed,
  };
}

/**
 * Maps a VHDL index in range (high downto low) or (low to high) to 0-based array index in `bits`.
 * Note: `bits[0]` is always the leftmost bit (MSB in `downto`, or `low` in `to`).
 */
export function resolveBitArrayOffset(
  high: number,
  low: number,
  dir: RangeDir,
  vhdlIndex: number
): number {
  if (dir === 'downto') {
    return high - vhdlIndex;
  }
  return vhdlIndex - low;
}

export function readVectorSlice(
  vec: Extract<VhdlValue, { kind: 'vector' }>,
  leftIdx: number,
  dir: RangeDir,
  rightIdx: number
): VhdlValue {
  const high = Math.max(leftIdx, rightIdx);
  const low = Math.min(leftIdx, rightIdx);
  const startOff = resolveBitArrayOffset(vec.high, vec.low, vec.dir, leftIdx);
  const endOff = resolveBitArrayOffset(vec.high, vec.low, vec.dir, rightIdx);
  const loOff = Math.max(0, Math.min(startOff, endOff));
  const hiOff = Math.min(vec.bits.length - 1, Math.max(startOff, endOff));
  if (loOff > hiOff || vec.bits.length === 0) {
    return { kind: 'vector', bits: [], high: 0, low: 0, dir, signed: vec.signed };
  }
  const sliced = vec.bits.slice(loOff, hiOff + 1);
  return {
    kind: 'vector',
    bits: sliced,
    high,
    low,
    dir,
    signed: vec.signed,
  };
}

export function coerceValueToType(val: VhdlValue, targetType: VhdlType): VhdlValue {
  if (targetType.kind === 'std_logic') {
    if (val.kind === 'bit') return val;
    if (val.kind === 'vector' && val.bits.length === 1) {
      return { kind: 'bit', val: val.bits[0] };
    }
    if (val.kind === 'boolean') {
      return { kind: 'bit', val: val.val ? '1' : '0' };
    }
    if (val.kind === 'integer') {
      return { kind: 'bit', val: val.val !== 0 ? '1' : '0' };
    }
  }
  if (targetType.kind === 'vector') {
    const targetLen = Math.max(0, targetType.high - targetType.low + 1);
    if (val.kind === 'vector') {
      const bits =
        val.bits.length === targetLen
          ? [...val.bits]
          : resizeBits(val.bits, targetLen, Boolean(targetType.signed || val.signed));
      return {
        kind: 'vector',
        bits,
        high: targetType.high,
        low: targetType.low,
        dir: targetType.dir,
        signed: targetType.signed,
      };
    }
    if (val.kind === 'integer') {
      return {
        kind: 'vector',
        bits: toBinaryBits(val.val, targetLen, Boolean(targetType.signed)),
        high: targetType.high,
        low: targetType.low,
        dir: targetType.dir,
        signed: targetType.signed,
      };
    }
    if (val.kind === 'bit') {
      return {
        kind: 'vector',
        bits: Array<LogicBit>(targetLen).fill(val.val),
        high: targetType.high,
        low: targetType.low,
        dir: targetType.dir,
        signed: targetType.signed,
      };
    }
  }
  if (targetType.kind === 'integer') {
    if (val.kind === 'integer') {
      return val;
    }
    if (val.kind === 'vector') {
      const num = targetType.low < 0 || val.signed ? bitsToSignedInt(val.bits) : bitsToUnsignedInt(val.bits);
      return { kind: 'integer', val: num ?? 0 };
    }
  }
  if (targetType.kind === 'boolean') {
    if (val.kind === 'boolean') return val;
    if (val.kind === 'bit') return { kind: 'boolean', val: isLogicHigh(val.val) };
  }
  return cloneValue(val);
}

export function formatValue(val: VhdlValue | undefined, radix: 'hex' | 'bin' | 'dec' = 'hex'): string {
  if (!val) return '?';
  switch (val.kind) {
    case 'bit':
      return `'${val.val}'`;
    case 'boolean':
      return val.val ? 'TRUE' : 'FALSE';
    case 'integer':
      if (radix === 'hex') return `0x${(val.val >>> 0).toString(16).toUpperCase()}`;
      if (radix === 'bin') return (val.val >>> 0).toString(2);
      return String(val.val);
    case 'enum':
      return val.literal;
    case 'array':
      return `[${val.elements.map((e) => formatValue(e, radix)).join(', ')}]`;
    case 'vector': {
      const bitStr = val.bits.join('');
      if (radix === 'bin' || val.bits.length <= 3) {
        return `"${bitStr}"`;
      }
      const hasUnknown = val.bits.some((b) => isLogicUnknown(b) || b === 'Z');
      if (hasUnknown) {
        return `"${bitStr}"`;
      }
      if (radix === 'dec') {
        const n = val.signed ? bitsToSignedInt(val.bits) : bitsToUnsignedInt(val.bits);
        return n === null ? `"${bitStr}"` : String(n);
      }
      // hex
      const paddedLen = Math.ceil(val.bits.length / 4) * 4;
      const padded = Array<LogicBit>(paddedLen - val.bits.length).fill('0').concat(val.bits);
      let hex = '';
      for (let i = 0; i < padded.length; i += 4) {
        const nibble = padded.slice(i, i + 4);
        const v = bitsToUnsignedInt(nibble) ?? 0;
        hex += v.toString(16).toUpperCase();
      }
      return `0x${hex}`;
    }
  }
}

export function formatShortValue(val: VhdlValue | undefined, radix: 'hex' | 'bin' | 'dec' = 'hex'): string {
  if (!val) return '?';
  switch (val.kind) {
    case 'bit':
      return val.val;
    case 'boolean':
      return val.val ? 'T' : 'F';
    case 'integer':
      return String(val.val);
    case 'enum':
      return val.literal;
    case 'vector': {
      const hasUnknown = val.bits.some((b) => isLogicUnknown(b) || b === 'Z');
      if (hasUnknown || radix === 'bin') return val.bits.join('');
      if (radix === 'dec') {
        const n = val.signed ? bitsToSignedInt(val.bits) : bitsToUnsignedInt(val.bits);
        return n === null ? val.bits.join('') : String(n);
      }
      if (val.bits.length <= 2) return val.bits.join('');
      const paddedLen = Math.ceil(val.bits.length / 4) * 4;
      const padded = Array<LogicBit>(paddedLen - val.bits.length).fill('0').concat(val.bits);
      let hex = '';
      for (let i = 0; i < padded.length; i += 4) {
        hex += (bitsToUnsignedInt(padded.slice(i, i + 4)) ?? 0).toString(16).toUpperCase();
      }
      return `0x${hex}`;
    }
    case 'array':
      return `[${val.elements.length}]`;
  }
}

export function formatVhdlType(t: VhdlType): string {
  switch (t.kind) {
    case 'std_logic':
      return 'std_logic';
    case 'vector':
      return `${t.signed ? 'signed' : 'std_logic_vector'}(${t.high} ${t.dir} ${t.low})`;
    case 'integer':
      return 'integer';
    case 'boolean':
      return 'boolean';
    case 'enum':
      return t.name;
    case 'array':
      return `array(${t.low} ${t.dir} ${t.high}) of ${formatVhdlType(t.elementType)}`;
  }
}
