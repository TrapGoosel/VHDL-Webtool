import { Diagnostic, LogicBit } from './types';

export type TokenKind =
  | 'keyword'
  | 'ident'
  | 'int'
  | 'char'
  | 'bit_string'
  | 'string'
  | 'op'
  | 'punct'
  | 'tick'
  | 'eof';

export interface Token {
  kind: TokenKind;
  text: string; // original text
  lower: string; // lowercased text for case-insensitive matching
  line: number;
  col: number;
  bits?: LogicBit[];
  intVal?: number;
}

export const VHDL_KEYWORDS = new Set([
  'abs', 'access', 'after', 'alias', 'all', 'and', 'architecture', 'array', 'assert', 'attribute',
  'begin', 'block', 'body', 'buffer', 'bus',
  'case', 'component', 'configuration', 'constant',
  'disconnect', 'downto',
  'else', 'elsif', 'end', 'entity', 'exit',
  'file', 'for', 'function',
  'generate', 'generic', 'group', 'guarded',
  'if', 'impure', 'in', 'inertial', 'inout', 'is',
  'label', 'library', 'linkage', 'literal', 'loop',
  'map', 'mod',
  'nand', 'new', 'next', 'nor', 'not', 'null',
  'of', 'on', 'open', 'or', 'others', 'out',
  'package', 'port', 'postponed', 'procedure', 'process', 'pure',
  'range', 'record', 'register', 'reject', 'rem', 'report', 'return', 'rol', 'ror',
  'select', 'severity', 'signal', 'shared', 'sla', 'sll', 'sra', 'srl', 'subtype',
  'then', 'to', 'transport', 'type',
  'unaffected', 'units', 'until', 'use',
  'variable',
  'wait', 'when', 'while', 'with',
  'xnor', 'xor',
]);

function charToLogicBit(ch: string): LogicBit {
  const up = ch.toUpperCase();
  if (up === '0' || up === '1' || up === 'U' || up === 'X' || up === 'Z' || up === 'W' || up === 'L' || up === 'H' || up === '-') {
    return up as LogicBit;
  }
  return 'X';
}

function parseBasedBits(baseChar: string, rawDigits: string): LogicBit[] {
  const clean = rawDigits.replace(/_/g, '');
  const bits: LogicBit[] = [];
  const base = baseChar.toUpperCase();
  if (base === 'B') {
    for (const c of clean) bits.push(charToLogicBit(c));
    return bits;
  }
  if (base === 'O') {
    for (const c of clean) {
      const n = parseInt(c, 8);
      if (Number.isNaN(n)) {
        bits.push('X', 'X', 'X');
      } else {
        const s = n.toString(2).padStart(3, '0');
        for (const b of s) bits.push(b as LogicBit);
      }
    }
    return bits;
  }
  if (base === 'X') {
    for (const c of clean) {
      const n = parseInt(c, 16);
      if (Number.isNaN(n)) {
        bits.push('X', 'X', 'X', 'X');
      } else {
        const s = n.toString(2).padStart(4, '0');
        for (const b of s) bits.push(b as LogicBit);
      }
    }
    return bits;
  }
  return bits;
}

export function tokenizeVhdl(
  source: string,
  fileName: string
): { tokens: Token[]; diagnostics: Diagnostic[] } {
  const tokens: Token[] = [];
  const diagnostics: Diagnostic[] = [];
  const len = source.length;
  let i = 0;
  let line = 1;
  let col = 1;

  const advance = (count = 1) => {
    for (let k = 0; k < count; k++) {
      if (source[i] === '\n') {
        line++;
        col = 1;
      } else {
        col++;
      }
      i++;
    }
  };

  while (i < len) {
    const ch = source[i];

    // Whitespace
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      advance();
      continue;
    }

    // Line comment --
    if (ch === '-' && source[i + 1] === '-') {
      while (i < len && source[i] !== '\n') {
        advance();
      }
      continue;
    }

    const startLine = line;
    const startCol = col;

    // Bit-string literals: X"A5", B"1010", O"77" (case-insensitive)
    if (
      (ch === 'x' || ch === 'X' || ch === 'b' || ch === 'B' || ch === 'o' || ch === 'O') &&
      source[i + 1] === '"'
    ) {
      const baseChar = ch;
      advance(2); // skip prefix and opening "
      let raw = '';
      while (i < len && source[i] !== '"' && source[i] !== '\n') {
        raw += source[i];
        advance();
      }
      if (source[i] === '"') {
        advance();
      } else {
        diagnostics.push({
          file: fileName,
          line: startLine,
          col: startCol,
          severity: 'error',
          message: 'Unterminated bit-string literal',
        });
      }
      tokens.push({
        kind: 'bit_string',
        text: `${baseChar}"${raw}"`,
        lower: `${baseChar.toLowerCase()}"${raw.toLowerCase()}"`,
        line: startLine,
        col: startCol,
        bits: parseBasedBits(baseChar, raw),
      });
      continue;
    }

    // String literal "..."
    if (ch === '"') {
      advance();
      let raw = '';
      while (i < len && source[i] !== '\n') {
        if (source[i] === '"') {
          if (source[i + 1] === '"') {
            raw += '"';
            advance(2);
            continue;
          }
          advance();
          break;
        }
        raw += source[i];
        advance();
      }
      const isPureBits = raw.length > 0 && /^[01uUxXzZwWlLhH\-_]+$/.test(raw);
      const bits: LogicBit[] | undefined = isPureBits
        ? raw
            .replace(/_/g, '')
            .split('')
            .map(charToLogicBit)
        : undefined;
      tokens.push({
        kind: isPureBits ? 'bit_string' : 'string',
        text: raw,
        lower: raw.toLowerCase(),
        line: startLine,
        col: startCol,
        bits,
      });
      continue;
    }

    // Single quote: disambiguate character literal ('0', '1', ...) vs attribute tick (clk'event)
    if (ch === "'") {
      const prevTok = tokens[tokens.length - 1];
      const looksLikeAttr =
        prevTok &&
        (prevTok.kind === 'ident' ||
          (prevTok.kind === 'punct' && prevTok.text === ')') ||
          (prevTok.kind === 'keyword' && prevTok.lower === 'all'));

      // Check 'x' character literal (when not immediately after ident/rparen, OR when followed by single char + ')
      if (!looksLikeAttr && i + 2 < len && source[i + 2] === "'") {
        const inner = source[i + 1];
        advance(3);
        tokens.push({
          kind: 'char',
          text: `'${inner}'`,
          lower: `'${inner.toLowerCase()}'`,
          line: startLine,
          col: startCol,
          bits: [charToLogicBit(inner)],
        });
        continue;
      }

      // Attribute tick
      advance();
      tokens.push({
        kind: 'tick',
        text: "'",
        lower: "'",
        line: startLine,
        col: startCol,
      });
      continue;
    }

    // Numbers (decimal or based integer like 16#FF# or 2#1010#)
    if (ch >= '0' && ch <= '9') {
      let numText = '';
      while (i < len && ((source[i] >= '0' && source[i] <= '9') || source[i] === '_')) {
        numText += source[i];
        advance();
      }
      if (source[i] === '#') {
        const base = parseInt(numText.replace(/_/g, ''), 10);
        advance(); // skip #
        let digits = '';
        while (i < len && source[i] !== '#' && source[i] !== '\n') {
          digits += source[i];
          advance();
        }
        if (source[i] === '#') advance();
        const val = parseInt(digits.replace(/_/g, ''), base || 10);
        tokens.push({
          kind: 'int',
          text: `${numText}#${digits}#`,
          lower: `${numText}#${digits}#`.toLowerCase(),
          line: startLine,
          col: startCol,
          intVal: Number.isNaN(val) ? 0 : val,
        });
      } else {
        const val = parseInt(numText.replace(/_/g, ''), 10);
        tokens.push({
          kind: 'int',
          text: numText,
          lower: numText,
          line: startLine,
          col: startCol,
          intVal: Number.isNaN(val) ? 0 : val,
        });
      }
      continue;
    }

    // Identifiers and keywords
    if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_') {
      let ident = '';
      while (
        i < len &&
        ((source[i] >= 'a' && source[i] <= 'z') ||
          (source[i] >= 'A' && source[i] <= 'Z') ||
          (source[i] >= '0' && source[i] <= '9') ||
          source[i] === '_')
      ) {
        ident += source[i];
        advance();
      }
      const lower = ident.toLowerCase();
      tokens.push({
        kind: VHDL_KEYWORDS.has(lower) ? 'keyword' : 'ident',
        text: ident,
        lower,
        line: startLine,
        col: startCol,
      });
      continue;
    }

    // Two-character operators
    const two = source.slice(i, i + 2);
    if (
      two === '<=' ||
      two === '>=' ||
      two === '/=' ||
      two === ':=' ||
      two === '=>' ||
      two === '**' ||
      two === '<>'
    ) {
      advance(2);
      tokens.push({
        kind: 'op',
        text: two,
        lower: two,
        line: startLine,
        col: startCol,
      });
      continue;
    }

    // Single-character operators and punctuation
    if ('+-*/&=<>.'.includes(ch)) {
      advance();
      tokens.push({
        kind: ch === '.' ? 'punct' : 'op',
        text: ch,
        lower: ch,
        line: startLine,
        col: startCol,
      });
      continue;
    }

    if ('(),:;[]|'.includes(ch)) {
      advance();
      tokens.push({
        kind: 'punct',
        text: ch,
        lower: ch,
        line: startLine,
        col: startCol,
      });
      continue;
    }

    // Unknown character
    diagnostics.push({
      file: fileName,
      line: startLine,
      col: startCol,
      severity: 'warning',
      message: `Unexpected character '${ch}'`,
    });
    advance();
  }

  tokens.push({
    kind: 'eof',
    text: '',
    lower: '',
    line,
    col,
  });

  return { tokens, diagnostics };
}
