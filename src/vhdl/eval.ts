import { Expr, LogicBit, RangeDir, VhdlType, VhdlValue } from './types';
import {
  bitAnd,
  bitNot,
  bitOr,
  bitsToSignedInt,
  bitsToUnsignedInt,
  bitXor,
  cloneValue,
  coerceValueToType,
  isLogicHigh,
  isLogicLow,
  makeVector,
  readVectorSlice,
  resizeBits,
  resolveBitArrayOffset,
  toBinaryBits,
  valuesEqual,
} from './values';

export interface EvalScope {
  getIdentifier(name: string): VhdlValue | undefined;
  getPrevIdentifier?(name: string): VhdlValue | undefined;
  getType(name: string): VhdlType | undefined;
  getEnumLiteral?(name: string): { typeName: string; index: number } | undefined;
}

function asNumber(v: VhdlValue | undefined): number {
  if (!v) return 0;
  if (v.kind === 'integer') return v.val;
  if (v.kind === 'vector') {
    const n = v.signed ? bitsToSignedInt(v.bits) : bitsToUnsignedInt(v.bits);
    return n ?? 0;
  }
  if (v.kind === 'bit') return isLogicHigh(v.val) ? 1 : 0;
  if (v.kind === 'boolean') return v.val ? 1 : 0;
  return 0;
}

function toBoolean(v: VhdlValue | undefined): boolean {
  if (!v) return false;
  if (v.kind === 'boolean') return v.val;
  if (v.kind === 'bit') return isLogicHigh(v.val);
  if (v.kind === 'integer') return v.val !== 0;
  if (v.kind === 'vector') return (bitsToUnsignedInt(v.bits) ?? 0) !== 0;
  return false;
}

function vectorBitwise(
  a: Extract<VhdlValue, { kind: 'vector' }>,
  b: Extract<VhdlValue, { kind: 'vector' }>,
  fn: (x: LogicBit, y: LogicBit) => LogicBit
): VhdlValue {
  const len = Math.max(a.bits.length, b.bits.length);
  const ba = resizeBits(a.bits, len, a.signed);
  const bb = resizeBits(b.bits, len, b.signed);
  const out = ba.map((bit, idx) => fn(bit, bb[idx]));
  return makeVector(out, a.dir, a.signed);
}

function vectorAddSub(
  aBits: LogicBit[],
  bVal: number,
  width: number,
  signed: boolean,
  isSub: boolean,
  dir: RangeDir
): VhdlValue {
  const aNum = signed ? bitsToSignedInt(aBits) : bitsToUnsignedInt(aBits);
  if (aNum === null) {
    return makeVector(Array<LogicBit>(width).fill('X'), dir, signed);
  }
  const res = isSub ? aNum - bVal : aNum + bVal;
  return makeVector(toBinaryBits(res, width, signed), dir, signed);
}

export function evalAggregate(expr: Extract<Expr, { kind: 'aggregate' }>, scope: EvalScope, targetType?: VhdlType): VhdlValue {
  if (targetType?.kind === 'array') {
    const len = Math.max(0, targetType.high - targetType.low + 1);
    const elements: VhdlValue[] = [];
    for (let i = 0; i < len; i++) {
      const idxVal = targetType.dir === 'downto' ? targetType.high - i : targetType.low + i;
      let matchedExpr: Expr | undefined;
      for (const assoc of expr.assocs) {
        if (assoc.choices.length === 0 && i === expr.assocs.indexOf(assoc)) {
          matchedExpr = assoc.value;
          break;
        }
        for (const ch of assoc.choices) {
          if (ch === 'others') {
            if (!matchedExpr) matchedExpr = assoc.value;
          } else if (typeof ch === 'object' && ch.kind === 'range') {
            const l = asNumber(evalExpr(ch.left, scope));
            const r = asNumber(evalExpr(ch.right, scope));
            if (idxVal >= Math.min(l, r) && idxVal <= Math.max(l, r)) matchedExpr = assoc.value;
          } else {
            if (asNumber(evalExpr(ch, scope)) === idxVal) matchedExpr = assoc.value;
          }
        }
      }
      const val = matchedExpr
        ? evalExpr(matchedExpr, scope, targetType.elementType)
        : coerceValueToType({ kind: 'integer', val: 0 }, targetType.elementType);
      elements.push(coerceValueToType(val, targetType.elementType));
    }
    return { kind: 'array', elements, low: targetType.low, high: targetType.high, dir: targetType.dir };
  }

  // Vector or inferred bit vector
  const high = targetType?.kind === 'vector' ? targetType.high : Math.max(0, expr.assocs.length - 1);
  const low = targetType?.kind === 'vector' ? targetType.low : 0;
  const dir: RangeDir = targetType?.kind === 'vector' ? targetType.dir : 'downto';
  const signed = targetType?.kind === 'vector' ? targetType.signed : false;
  const len = targetType?.kind === 'vector' ? Math.max(0, high - low + 1) : expr.assocs.length || 1;
  const bits: LogicBit[] = Array<LogicBit>(len).fill('0');

  let othersBit: LogicBit = '0';
  for (const assoc of expr.assocs) {
    if (assoc.choices.includes('others')) {
      const v = evalExpr(assoc.value, scope);
      if (v.kind === 'bit') othersBit = v.val;
      else if (v.kind === 'integer') othersBit = v.val !== 0 ? '1' : '0';
      break;
    }
  }
  bits.fill(othersBit);

  // Positional or keyed choices
  expr.assocs.forEach((assoc, posIdx) => {
    if (assoc.choices.length === 0) {
      const v = evalExpr(assoc.value, scope);
      if (posIdx < bits.length) {
        bits[posIdx] =
          v.kind === 'bit'
            ? v.val
            : v.kind === 'integer'
              ? v.val !== 0
                ? '1'
                : '0'
              : '0';
      }
      return;
    }
    for (const ch of assoc.choices) {
      if (ch === 'others') continue;
      const v = evalExpr(assoc.value, scope);
      const b: LogicBit = v.kind === 'bit' ? v.val : v.kind === 'integer' ? (v.val !== 0 ? '1' : '0') : '0';
      if (typeof ch === 'object' && ch.kind === 'range') {
        const l = asNumber(evalExpr(ch.left, scope));
        const r = asNumber(evalExpr(ch.right, scope));
        const lo = Math.min(l, r);
        const hi = Math.max(l, r);
        for (let idx = lo; idx <= hi; idx++) {
          const off = resolveBitArrayOffset(high, low, dir, idx);
          if (off >= 0 && off < bits.length) bits[off] = b;
        }
      } else {
        const idx = asNumber(evalExpr(ch, scope));
        const off = resolveBitArrayOffset(high, low, dir, idx);
        if (off >= 0 && off < bits.length) bits[off] = b;
      }
    }
  });

  return { kind: 'vector', bits, high, low, dir, signed };
}

export function evalCall(name: string, args: Expr[], scope: EvalScope, targetType?: VhdlType): VhdlValue {
  const fn = name.toLowerCase();
  if (fn === 'rising_edge') {
    const argExpr = args[0];
    if (argExpr?.kind === 'id') {
      const cur = scope.getIdentifier(argExpr.name);
      const prev = scope.getPrevIdentifier?.(argExpr.name);
      const isRising =
        cur?.kind === 'bit' &&
        prev?.kind === 'bit' &&
        isLogicLow(prev.val) &&
        isLogicHigh(cur.val);
      return { kind: 'boolean', val: Boolean(isRising) };
    }
    return { kind: 'boolean', val: false };
  }

  if (fn === 'falling_edge') {
    const argExpr = args[0];
    if (argExpr?.kind === 'id') {
      const cur = scope.getIdentifier(argExpr.name);
      const prev = scope.getPrevIdentifier?.(argExpr.name);
      const isFalling =
        cur?.kind === 'bit' &&
        prev?.kind === 'bit' &&
        isLogicHigh(prev.val) &&
        isLogicLow(cur.val);
      return { kind: 'boolean', val: Boolean(isFalling) };
    }
    return { kind: 'boolean', val: false };
  }

  const evaled = args.map((a) => evalExpr(a, scope));

  if (fn === 'unsigned' || fn === 'std_logic_vector') {
    const v = evaled[0];
    if (!v) return makeVector(['0']);
    if (v.kind === 'vector') return { ...v, bits: [...v.bits], signed: false };
    if (v.kind === 'integer') {
      const w = targetType?.kind === 'vector' ? targetType.high - targetType.low + 1 : 8;
      return makeVector(toBinaryBits(v.val, w, false), 'downto', false);
    }
    if (v.kind === 'bit') return makeVector([v.val]);
  }

  if (fn === 'signed') {
    const v = evaled[0];
    if (!v) return makeVector(['0'], 'downto', true);
    if (v.kind === 'vector') return { ...v, bits: [...v.bits], signed: true };
    if (v.kind === 'integer') {
      const w = targetType?.kind === 'vector' ? targetType.high - targetType.low + 1 : 8;
      return makeVector(toBinaryBits(v.val, w, true), 'downto', true);
    }
  }

  if (fn === 'to_unsigned' || fn === 'conv_std_logic_vector') {
    const val = asNumber(evaled[0]);
    const width = Math.max(1, asNumber(evaled[1]));
    return makeVector(toBinaryBits(val, width, false), 'downto', false);
  }

  if (fn === 'to_signed') {
    const val = asNumber(evaled[0]);
    const width = Math.max(1, asNumber(evaled[1]));
    return makeVector(toBinaryBits(val, width, true), 'downto', true);
  }

  if (fn === 'to_integer' || fn === 'conv_integer') {
    const v = evaled[0];
    if (!v) return { kind: 'integer', val: 0 };
    if (v.kind === 'integer') return v;
    if (v.kind === 'vector') {
      const n = v.signed ? bitsToSignedInt(v.bits) : bitsToUnsignedInt(v.bits);
      return { kind: 'integer', val: n ?? 0 };
    }
    if (v.kind === 'bit') return { kind: 'integer', val: isLogicHigh(v.val) ? 1 : 0 };
    return { kind: 'integer', val: 0 };
  }

  if (fn === 'resize') {
    const v = evaled[0];
    const width = Math.max(1, asNumber(evaled[1]));
    if (v?.kind === 'vector') {
      return makeVector(resizeBits(v.bits, width, v.signed), v.dir, v.signed);
    }
    return makeVector(toBinaryBits(asNumber(v), width, false), 'downto', false);
  }

  if (fn === 'shift_left') {
    const v = evaled[0];
    const amt = Math.max(0, asNumber(evaled[1]));
    if (v?.kind === 'vector') {
      const len = v.bits.length;
      if (amt >= len) return makeVector(Array<LogicBit>(len).fill('0'), v.dir, v.signed);
      const shifted = [...v.bits.slice(amt), ...Array<LogicBit>(amt).fill('0')];
      return makeVector(shifted, v.dir, v.signed);
    }
    return { kind: 'integer', val: asNumber(v) << amt };
  }

  if (fn === 'shift_right') {
    const v = evaled[0];
    const amt = Math.max(0, asNumber(evaled[1]));
    if (v?.kind === 'vector') {
      const len = v.bits.length;
      const pad: LogicBit = v.signed && len > 0 ? v.bits[0] : '0';
      if (amt >= len) return makeVector(Array<LogicBit>(len).fill(pad), v.dir, v.signed);
      const shifted = [...Array<LogicBit>(amt).fill(pad), ...v.bits.slice(0, len - amt)];
      return makeVector(shifted, v.dir, v.signed);
    }
    return { kind: 'integer', val: asNumber(v) >> amt };
  }

  return evaled[0] ?? { kind: 'integer', val: 0 };
}

export function evalExpr(expr: Expr, scope: EvalScope, targetType?: VhdlType): VhdlValue {
  switch (expr.kind) {
    case 'int_lit':
      return { kind: 'integer', val: expr.val };
    case 'bit_lit':
      return { kind: 'bit', val: expr.val };
    case 'bool_lit':
      return { kind: 'boolean', val: expr.val };
    case 'string_lit':
      return makeVector(expr.bits, 'downto', false);
    case 'id': {
      const sym = scope.getIdentifier(expr.name);
      if (sym) return cloneValue(sym);
      const enumLit = scope.getEnumLiteral?.(expr.name);
      if (enumLit) {
        return {
          kind: 'enum',
          typeName: enumLit.typeName,
          literal: expr.name,
          index: enumLit.index,
        };
      }
      return { kind: 'integer', val: 0 };
    }
    case 'call':
      return evalCall(expr.name, expr.args, scope, targetType);
    case 'aggregate':
      return evalAggregate(expr, scope, targetType);
    case 'index': {
      // Disambiguate single-argument built-in function call like `unsigned(x)` or `to_integer(x)`
      if (expr.target.kind === 'id') {
        const fn = expr.target.name.toLowerCase();
        if (
          fn === 'unsigned' ||
          fn === 'signed' ||
          fn === 'std_logic_vector' ||
          fn === 'to_integer' ||
          fn === 'conv_integer' ||
          fn === 'rising_edge' ||
          fn === 'falling_edge'
        ) {
          return evalCall(expr.target.name, [expr.index], scope, targetType);
        }
      }
      const base = evalExpr(expr.target, scope);
      const idx = asNumber(evalExpr(expr.index, scope));
      if (base.kind === 'vector') {
        const off = resolveBitArrayOffset(base.high, base.low, base.dir, idx);
        const bit = off >= 0 && off < base.bits.length ? base.bits[off] : 'U';
        return { kind: 'bit', val: bit };
      }
      if (base.kind === 'array') {
        const off = resolveBitArrayOffset(base.high, base.low, base.dir, idx);
        if (off >= 0 && off < base.elements.length) return cloneValue(base.elements[off]);
      }
      return { kind: 'bit', val: 'U' };
    }
    case 'slice': {
      const base = evalExpr(expr.target, scope);
      const l = asNumber(evalExpr(expr.left, scope));
      const r = asNumber(evalExpr(expr.right, scope));
      if (base.kind === 'vector') {
        return readVectorSlice(base, l, expr.dir, r);
      }
      return makeVector(['0']);
    }
    case 'attr': {
      if (expr.attr === 'event' && expr.target.kind === 'id') {
        const cur = scope.getIdentifier(expr.target.name);
        const prev = scope.getPrevIdentifier?.(expr.target.name);
        if (cur && prev) {
          return { kind: 'boolean', val: !valuesEqual(cur, prev) };
        }
        return { kind: 'boolean', val: false };
      }
      const targetVal = evalExpr(expr.target, scope);
      if (targetVal.kind === 'vector') {
        if (expr.attr === 'length') return { kind: 'integer', val: targetVal.bits.length };
        if (expr.attr === 'high') return { kind: 'integer', val: targetVal.high };
        if (expr.attr === 'low') return { kind: 'integer', val: targetVal.low };
        if (expr.attr === 'left') return { kind: 'integer', val: targetVal.dir === 'downto' ? targetVal.high : targetVal.low };
        if (expr.attr === 'right') return { kind: 'integer', val: targetVal.dir === 'downto' ? targetVal.low : targetVal.high };
      }
      return { kind: 'integer', val: 0 };
    }
    case 'unary': {
      const v = evalExpr(expr.expr, scope, targetType);
      if (expr.op === 'not') {
        if (v.kind === 'bit') return { kind: 'bit', val: bitNot(v.val) };
        if (v.kind === 'boolean') return { kind: 'boolean', val: !v.val };
        if (v.kind === 'vector') return makeVector(v.bits.map(bitNot), v.dir, v.signed);
      }
      if (expr.op === '-') {
        if (v.kind === 'integer') return { kind: 'integer', val: -v.val };
        if (v.kind === 'vector') {
          const n = v.signed ? bitsToSignedInt(v.bits) : bitsToUnsignedInt(v.bits);
          return makeVector(toBinaryBits(-(n ?? 0), v.bits.length, Boolean(v.signed)), v.dir, v.signed);
        }
      }
      return v;
    }
    case 'binary': {
      const left = evalExpr(expr.left, scope);
      const right = evalExpr(expr.right, scope);
      const op = expr.op;

      if (op === '&') {
        const lBits: LogicBit[] =
          left.kind === 'vector' ? left.bits : left.kind === 'bit' ? [left.val] : [];
        const rBits: LogicBit[] =
          right.kind === 'vector' ? right.bits : right.kind === 'bit' ? [right.val] : [];
        return makeVector([...lBits, ...rBits], 'downto', false);
      }

      if (op === 'and' || op === 'or' || op === 'xor' || op === 'nand' || op === 'nor' || op === 'xnor') {
        if (left.kind === 'boolean' || right.kind === 'boolean') {
          const lb = toBoolean(left);
          const rb = toBoolean(right);
          const res =
            op === 'and'
              ? lb && rb
              : op === 'or'
                ? lb || rb
                : op === 'xor'
                  ? lb !== rb
                  : op === 'nand'
                    ? !(lb && rb)
                    : op === 'nor'
                      ? !(lb || rb)
                      : lb === rb;
          return { kind: 'boolean', val: res };
        }
        const gateFn =
          op === 'and'
            ? bitAnd
            : op === 'or'
              ? bitOr
              : op === 'xor'
                ? bitXor
                : op === 'nand'
                  ? (x: LogicBit, y: LogicBit) => bitNot(bitAnd(x, y))
                  : op === 'nor'
                    ? (x: LogicBit, y: LogicBit) => bitNot(bitOr(x, y))
                    : (x: LogicBit, y: LogicBit) => bitNot(bitXor(x, y));

        if (left.kind === 'bit' && right.kind === 'bit') {
          return { kind: 'bit', val: gateFn(left.val, right.val) };
        }
        if (left.kind === 'vector' && right.kind === 'vector') {
          return vectorBitwise(left, right, gateFn);
        }
        if (left.kind === 'vector' && right.kind === 'bit') {
          return makeVector(left.bits.map((b) => gateFn(b, right.val)), left.dir, left.signed);
        }
        if (left.kind === 'bit' && right.kind === 'vector') {
          return makeVector(right.bits.map((b) => gateFn(left.val, b)), right.dir, right.signed);
        }
      }

      if (op === '=' || op === '/=') {
        let eq = false;
        if (left.kind === right.kind) {
          eq = valuesEqual(left, right);
        } else if (left.kind === 'vector' && right.kind === 'integer') {
          const n = left.signed ? bitsToSignedInt(left.bits) : bitsToUnsignedInt(left.bits);
          eq = n === right.val;
        } else if (left.kind === 'integer' && right.kind === 'vector') {
          const n = right.signed ? bitsToSignedInt(right.bits) : bitsToUnsignedInt(right.bits);
          eq = left.val === n;
        } else if (left.kind === 'bit' && right.kind === 'vector' && right.bits.length === 1) {
          eq = left.val === right.bits[0];
        } else if (left.kind === 'vector' && left.bits.length === 1 && right.kind === 'bit') {
          eq = left.bits[0] === right.val;
        }
        return { kind: 'boolean', val: op === '=' ? eq : !eq };
      }

      if (op === '<' || op === '<=' || op === '>' || op === '>=') {
        const ln = asNumber(left);
        const rn = asNumber(right);
        const res = op === '<' ? ln < rn : op === '<=' ? ln <= rn : op === '>' ? ln > rn : ln >= rn;
        return { kind: 'boolean', val: res };
      }

      // Arithmetic: +, -, *, /, mod, rem, **
      if (op === '+' || op === '-') {
        if (left.kind === 'vector' || right.kind === 'vector') {
          const vec = left.kind === 'vector' ? left : (right as Extract<VhdlValue, { kind: 'vector' }>);
          const lNum = asNumber(left);
          const rNum = asNumber(right);
          const width =
            left.kind === 'vector' && right.kind === 'vector'
              ? Math.max(left.bits.length, right.bits.length)
              : vec.bits.length;
          return vectorAddSub(
            toBinaryBits(lNum, width, Boolean(vec.signed)),
            rNum,
            width,
            Boolean(vec.signed),
            op === '-',
            vec.dir
          );
        }
        const ln = asNumber(left);
        const rn = asNumber(right);
        return { kind: 'integer', val: op === '+' ? ln + rn : ln - rn };
      }

      const ln = asNumber(left);
      const rn = asNumber(right);
      let res = 0;
      if (op === '*') res = ln * rn;
      else if (op === '/') res = rn === 0 ? 0 : Math.trunc(ln / rn);
      else if (op === 'mod') res = rn === 0 ? 0 : ((ln % rn) + rn) % rn;
      else if (op === 'rem') res = rn === 0 ? 0 : ln % rn;
      else if (op === '**') res = Math.pow(ln, rn);

      if (left.kind === 'vector') {
        return makeVector(toBinaryBits(res, left.bits.length, Boolean(left.signed)), left.dir, left.signed);
      }
      return { kind: 'integer', val: Math.trunc(res) };
    }
  }
}

export function evalIntConst(expr: Expr, scope: EvalScope): number {
  return asNumber(evalExpr(expr, scope));
}
