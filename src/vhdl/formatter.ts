/**
 * Lightweight, indentation-aware VHDL-2008 auto-formatter.
 * Preserves comments, strings, and line structure while normalizing indentation.
 */

function stripCommentsAndStrings(line: string): string {
  let out = '';
  let i = 0;
  while (i < line.length) {
    const ch = line[i];
    if (ch === '-' && line[i + 1] === '-') {
      break;
    }
    if (ch === '"') {
      out += '""';
      i++;
      while (i < line.length) {
        if (line[i] === '"') {
          if (line[i + 1] === '"') {
            i += 2;
            continue;
          }
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if (ch === "'" && i + 2 < line.length && line[i + 2] === "'") {
      out += "'0'";
      i += 3;
      continue;
    }
    out += ch;
    i++;
  }
  return out.trim();
}

function countParens(code: string): { open: number; close: number; leadingClose: number } {
  let open = 0;
  let close = 0;
  let leadingClose = 0;
  let seenNonClose = false;

  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    if (ch === '(') {
      open++;
      seenNonClose = true;
    } else if (ch === ')') {
      close++;
      if (!seenNonClose) {
        leadingClose++;
      }
    } else if (ch !== ' ' && ch !== '\t' && ch !== ';') {
      seenNonClose = true;
    }
  }
  return { open, close, leadingClose };
}

export function formatVhdlCode(source: string, indentSize = 2): string {
  const normalized = source.replace(/\r\n/g, '\n');
  const hadTrailingNewline = normalized.endsWith('\n');
  const rawLines = normalized.split('\n');

  const outLines: string[] = [];
  let indent = 0;
  const caseStack: Array<{ baseIndent: number }> = [];
  let consecutiveBlanks = 0;

  for (const raw of rawLines) {
    const trimmed = raw.trim();
    if (trimmed === '') {
      consecutiveBlanks++;
      if (consecutiveBlanks <= 1 && outLines.length > 0) {
        outLines.push('');
      }
      continue;
    }
    consecutiveBlanks = 0;

    if (trimmed.startsWith('--')) {
      outLines.push(' '.repeat(indent * indentSize) + trimmed);
      continue;
    }

    const code = stripCommentsAndStrings(trimmed);
    const { open, close, leadingClose } = countParens(code);

    // Apply leading closing parentheses (e.g. `);`) before computing line indent
    if (leadingClose > 0) {
      indent = Math.max(0, indent - leadingClose);
    }

    let lineIndent = indent;
    let handledCaseKeyword = false;

    if (caseStack.length > 0 && /^end\s+case\b/i.test(code)) {
      const popped = caseStack.pop()!;
      lineIndent = popped.baseIndent;
      indent = popped.baseIndent;
      handledCaseKeyword = true;
    } else if (
      caseStack.length > 0 &&
      /^when\b/i.test(code) &&
      code.includes('=>')
    ) {
      const top = caseStack[caseStack.length - 1];
      lineIndent = top.baseIndent + 1;
      indent = top.baseIndent + 2;
      handledCaseKeyword = true;
    } else if (/^end\b/i.test(code)) {
      lineIndent = Math.max(0, indent - 1);
      indent = lineIndent;
    } else if (/^begin\b/i.test(code) || /^(elsif|else)\b/i.test(code)) {
      lineIndent = Math.max(0, indent - 1);
      indent = lineIndent + 1;
    }

    outLines.push(' '.repeat(lineIndent * indentSize) + trimmed);

    // Post-line indent adjustments for block openers
    if (!handledCaseKeyword) {
      if (/^case\b.*\bis\b/i.test(code) && !/^end\s+case\b/i.test(code)) {
        caseStack.push({ baseIndent: lineIndent });
        indent = lineIndent + 1;
      } else if (
        !/^end\b/i.test(code) &&
        !/^(begin|elsif|else)\b/i.test(code) &&
        (/\b(entity|architecture|package|component)\b.*\bis\b/i.test(code) ||
          /^([a-z_][a-z0-9_]*\s*:\s*)?process\b/i.test(code) ||
          (/^([a-z_][a-z0-9_]*\s*:\s*)?(for|while)\b.*\b(loop|generate)\b/i.test(code) &&
            !/\bend\s+(loop|generate)\b/i.test(code)) ||
          (/^([a-z_][a-z0-9_]*\s*:\s*)?if\b.*\b(then|generate)\b/i.test(code) &&
            !/\bend\s+(if|generate)\b/i.test(code)) ||
          /^type\b.*\brecord\b/i.test(code))
      ) {
        indent = lineIndent + 1;
      }
    }

    // Net unmatched parentheses excluding leading ')' already deducted above
    const remainingClose = close - leadingClose;
    const netParen = open - remainingClose;
    if (netParen !== 0) {
      indent = Math.max(0, indent + netParen);
    }
  }

  while (outLines.length > 0 && outLines[outLines.length - 1] === '') {
    outLines.pop();
  }

  const result = outLines.join('\n');
  return hadTrailingNewline && result.length > 0 ? `${result}\n` : result;
}
