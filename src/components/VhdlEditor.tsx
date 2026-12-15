import React, { useEffect, useRef, useState } from 'react';
import { EditorState, Compartment } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { autocompletion, completionKeymap } from '@codemirror/autocomplete';
import { searchKeymap } from '@codemirror/search';
import { HighlightStyle, StreamLanguage, syntaxHighlighting } from '@codemirror/language';
import { tags } from '@lezer/highlight';
import {
  AlertCircle,
  AlertTriangle,
  AlignLeft,
  ChevronDown,
  ChevronUp,
  Info,
  Maximize2,
  Minimize2,
  X,
} from 'lucide-react';
import { createVhdlCompletionSource, createXdcCompletionSource } from '../vhdl/autocomplete';
import { formatVhdlCode } from '../vhdl/formatter';
import { Diagnostic, ElaboratedProject, VhdlFile, VhdlStandard } from '../vhdl/types';

const vhdlKeywords = new Set([
  'library', 'use', 'entity', 'is', 'generic', 'port', 'end', 'architecture', 'of',
  'begin', 'package', 'body', 'component', 'signal', 'variable', 'constant', 'type',
  'subtype', 'array', 'record', 'process', 'if', 'then', 'elsif', 'else', 'case',
  'when', 'others', 'for', 'in', 'out', 'inout', 'buffer', 'to', 'downto', 'loop',
  'while', 'generate', 'map', 'with', 'select', 'wait', 'report', 'assert', 'severity',
  'null', 'after', 'all', 'open', 'and', 'or', 'xor', 'nand', 'nor', 'xnor', 'not',
  'mod', 'rem', 'abs', 'work', 'ieee',
]);

const vhdlTypes = new Set([
  'std_logic', 'std_logic_vector', 'std_ulogic', 'std_ulogic_vector', 'unsigned',
  'signed', 'integer', 'natural', 'positive', 'boolean', 'bit', 'bit_vector', 'string',
  'rising_edge', 'falling_edge', 'to_unsigned', 'to_signed', 'to_integer', 'resize',
  'conv_integer', 'conv_std_logic_vector', 'shift_left', 'shift_right', 'true', 'false',
]);

const vhdlStreamLang = StreamLanguage.define({
  token(stream) {
    if (stream.eatSpace()) return null;
    if (stream.match('--')) {
      stream.skipToEnd();
      return 'comment';
    }
    if (stream.match(/^[xboXBO]"[0-9a-fA-F_]+"/)) {
      return 'number';
    }
    if (stream.match(/^"([^"]|"")*"/)) {
      return 'string';
    }
    if (stream.match(/^'[01uUxXzZwWlLhH\-]'/)) {
      return 'string';
    }
    if (stream.match(/^[0-9]+(#[0-9a-fA-F_]+#)?/)) {
      return 'number';
    }
    if (stream.match(/^<=|^>=|^:=|^=>|^\/=|^\*\*/)) {
      return 'operator';
    }
    if (stream.match(/^[+\-*\/&=<>.(),:;']/)) {
      return 'operator';
    }
    if (stream.match(/^[a-zA-Z_][a-zA-Z0-9_]*/)) {
      const word = stream.current().toLowerCase();
      if (vhdlKeywords.has(word)) return 'keyword';
      if (vhdlTypes.has(word)) return 'typeName';
      return 'variableName';
    }
    stream.next();
    return null;
  },
});

const xdcStreamLang = StreamLanguage.define({
  token(stream) {
    if (stream.eatSpace()) return null;
    if (stream.match('#')) {
      stream.skipToEnd();
      return 'comment';
    }
    if (stream.match(/^(set_property|create_clock|get_ports|get_pins|set_input_delay|set_output_delay)/)) {
      return 'keyword';
    }
    if (stream.match(/^(PACKAGE_PIN|IOSTANDARD|LVCMOS33|LVCMOS18|TRUE|FALSE)/)) {
      return 'typeName';
    }
    if (stream.match(/^[0-9]+(\.[0-9]+)?/)) {
      return 'number';
    }
    if (stream.match(/^[-{}\[\]]/)) {
      return 'operator';
    }
    if (stream.match(/^[a-zA-Z_][a-zA-Z0-9_]*/)) {
      return 'variableName';
    }
    stream.next();
    return null;
  },
});

const darkEdaHighlight = HighlightStyle.define([
  { tag: tags.keyword, color: '#c084fc', fontWeight: '600' },
  { tag: tags.typeName, color: '#38bdf8' },
  { tag: tags.variableName, color: '#e2e8f0' },
  { tag: tags.number, color: '#fbbf24' },
  { tag: tags.string, color: '#34d399' },
  { tag: tags.comment, color: '#64748b', fontStyle: 'italic' },
  { tag: tags.operator, color: '#94a3b8' },
]);

const darkTheme = EditorView.theme(
  {
    '&': {
      height: '100%',
      backgroundColor: '#0c0e12',
      color: '#e6e8ec',
      fontSize: '12.5px',
      fontFamily: '"JetBrains Mono", "Fira Code", ui-monospace, monospace',
    },
    '.cm-content': {
      caretColor: '#e0a43b',
      padding: '8px 0',
    },
    '.cm-gutters': {
      backgroundColor: '#101318',
      color: '#525866',
      borderRight: '1px solid #22262e',
      minWidth: '42px',
    },
    '.cm-activeLineGutter': {
      backgroundColor: '#181c24',
      color: '#a1a7b3',
    },
    '.cm-activeLine': {
      backgroundColor: 'rgba(255, 255, 255, 0.03)',
    },
    '&.cm-focused .cm-cursor': {
      borderLeftColor: '#e0a43b',
    },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': {
      backgroundColor: 'rgba(224, 164, 59, 0.2)',
    },
    '.cm-tooltip.cm-tooltip-autocomplete': {
      backgroundColor: '#12151b',
      border: '1px solid #2a2f3a',
      borderRadius: '6px',
      boxShadow: '0 10px 25px rgba(0, 0, 0, 0.5)',
      fontFamily: '"JetBrains Mono", "Fira Code", ui-monospace, monospace',
      fontSize: '12px',
    },
    '.cm-tooltip-autocomplete > ul > li': {
      padding: '3px 8px',
      color: '#d4d4d8',
    },
    '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
      backgroundColor: '#1f242e',
      color: '#f4f4f5',
      borderLeft: '2px solid #e0a43b',
    },
    '.cm-completionDetail': {
      color: '#71717a',
      fontStyle: 'normal',
      marginLeft: '8px',
    },
  },
  { dark: true }
);

interface VhdlEditorProps {
  file: VhdlFile | undefined;
  project?: ElaboratedProject | null;
  vhdlStandard: VhdlStandard;
  onChangeContent: (fileId: string, newContent: string) => void;
  diagnostics: Diagnostic[];
  onJumpToDiagnostic: (fileName: string, line: number) => void;
  jumpTarget?: { fileName: string; line: number; seq: number } | null;
  isMaximized?: boolean;
  onToggleMaximize?: () => void;
  onCollapseEditor?: () => void;
}

export const VhdlEditor: React.FC<VhdlEditorProps> = ({
  file,
  project = null,
  vhdlStandard,
  onChangeContent,
  diagnostics,
  onJumpToDiagnostic,
  jumpTarget,
  isMaximized,
  onToggleMaximize,
  onCollapseEditor,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const activeFileIdRef = useRef<string | undefined>(file?.id);
  const activeFileRef = useRef<VhdlFile | undefined>(file);
  const projectRef = useRef<ElaboratedProject | null>(project);
  const onChangeRef = useRef(onChangeContent);
  onChangeRef.current = onChangeContent;
  activeFileIdRef.current = file?.id;
  activeFileRef.current = file;
  projectRef.current = project;

  const [diagCollapsed, setDiagCollapsed] = useState(false);
  const readonlyCompartment = useRef(new Compartment());
  const langCompartment = useRef(new Compartment());

  const handleFormatCode = () => {
    const view = viewRef.current;
    const cur = activeFileRef.current;
    if (!view || !cur) return;
    const isXdc = cur.category === 'constraint' || cur.name.toLowerCase().endsWith('.xdc');
    if (isXdc) return;
    const currentDoc = view.state.doc.toString();
    const formatted = formatVhdlCode(currentDoc);
    if (formatted !== currentDoc) {
      view.dispatch({
        changes: { from: 0, to: currentDoc.length, insert: formatted },
      });
    }
  };
  const handleFormatRef = useRef(handleFormatCode);
  handleFormatRef.current = handleFormatCode;

  useEffect(() => {
    if (!containerRef.current) return;

    const vhdlCompletion = createVhdlCompletionSource(() => projectRef.current);
    const xdcCompletion = createXdcCompletionSource(() => projectRef.current);

    const state = EditorState.create({
      doc: file?.content ?? '',
      extensions: [
        lineNumbers(),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        history(),
        keymap.of([
          {
            key: 'Shift-Alt-f',
            run: () => {
              handleFormatRef.current();
              return true;
            },
          },
          ...completionKeymap,
          ...defaultKeymap,
          ...historyKeymap,
          ...searchKeymap,
          indentWithTab,
        ]),
        autocompletion({
          override: [
            (ctx) => {
              const cur = activeFileRef.current;
              const isXdc =
                cur?.category === 'constraint' || cur?.name.toLowerCase().endsWith('.xdc');
              return isXdc ? xdcCompletion(ctx) : vhdlCompletion(ctx);
            },
          ],
          activateOnTyping: true,
        }),
        langCompartment.current.of(
          file?.name.toLowerCase().endsWith('.xdc') ? xdcStreamLang : vhdlStreamLang
        ),
        syntaxHighlighting(darkEdaHighlight),
        darkTheme,
        readonlyCompartment.current.of([]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && activeFileIdRef.current) {
            onChangeRef.current(activeFileIdRef.current, update.state.doc.toString());
          }
        }),
      ],
    });

    const view = new EditorView({ state, parent: containerRef.current });
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, []);

  // Sync file content & language mode when switching files or resetting example
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !file) return;
    const isXdc = file.category === 'constraint' || file.name.toLowerCase().endsWith('.xdc');
    view.dispatch({
      effects: langCompartment.current.reconfigure(isXdc ? xdcStreamLang : vhdlStreamLang),
    });
    const currentDoc = view.state.doc.toString();
    if (currentDoc !== file.content) {
      view.dispatch({
        changes: { from: 0, to: currentDoc.length, insert: file.content },
      });
    }
  }, [file?.id, file?.content, file?.name, file?.category]);

  // Jump to line when requested
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !jumpTarget || !file || jumpTarget.fileName !== file.name) return;
    const lineNum = Math.max(1, Math.min(jumpTarget.line, view.state.doc.lines));
    const line = view.state.doc.line(lineNum);
    view.dispatch({
      selection: { anchor: line.from },
      effects: EditorView.scrollIntoView(line.from, { y: 'center' }),
    });
    view.focus();
  }, [jumpTarget, file?.name]);

  return (
    <div className="flex h-full flex-col bg-[#0c0e12]">
      {/* File Header Tab */}
      <div className="flex h-8 shrink-0 items-center justify-between border-b border-[#22262e] bg-[#12151b] px-3 text-xs">
        <div className="flex items-center gap-2">
          <span className="font-mono font-semibold text-zinc-100">
            {file?.name ?? 'Keine Datei'}
          </span>
          <span className="rounded border border-[#2a2f3a] bg-[#181c24] px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
            {file?.name.toLowerCase().endsWith('.xdc')
              ? 'Xilinx XDC'
              : vhdlStandard.toUpperCase()}
          </span>
          <span className="text-[10px] text-zinc-500 hidden sm:inline">
            {file ? `${file.content.split('\n').length} Zeilen` : ''}
          </span>
        </div>

        <div className="flex items-center gap-1">
          {file && file.category !== 'constraint' && !file.name.toLowerCase().endsWith('.xdc') && (
            <button
              onClick={handleFormatCode}
              title="VHDL formatieren (Shift+Alt+F)"
              className="flex items-center gap-1 rounded border border-[#2a2f3a] bg-[#181c24] px-2 py-0.5 text-[11px] text-zinc-300 hover:border-[#e0a43b]/60 hover:text-white transition"
            >
              <AlignLeft className="h-3 w-3 text-[#e0a43b]" />
              <span>Format</span>
            </button>
          )}
          {onToggleMaximize && (
            <button
              onClick={onToggleMaximize}
              title={isMaximized ? 'Fenster wiederherstellen' : 'Editor maximieren'}
              className="rounded p-1 text-zinc-400 hover:bg-[#1a1e27] hover:text-white transition"
            >
              {isMaximized ? (
                <Minimize2 className="h-3.5 w-3.5 text-[#e0a43b]" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" />
              )}
            </button>
          )}
          {onCollapseEditor && (
            <button
              onClick={onCollapseEditor}
              title="Editor einklappen"
              className="rounded p-1 text-zinc-400 hover:bg-[#1a1e27] hover:text-white transition"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* CodeMirror Container or Empty Folder Message */}
      {!file && (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-xs text-zinc-500">
          <div className="text-sm font-medium text-zinc-300">Keine Datei geöffnet</div>
          <p className="max-w-xs text-zinc-500">
            Lege links unter Sources mit &quot;+ Add&quot; eine neue Design-, Constraints- oder Simulationsdatei an.
          </p>
        </div>
      )}
      <div
        ref={containerRef}
        className={file ? 'flex-1 overflow-hidden' : 'hidden'}
      />

      {/* Collapsible Diagnostics Strip */}
      <div
        className={`shrink-0 border-t border-[#22262e] bg-[#101318] flex flex-col transition-all ${
          diagCollapsed ? 'h-7' : 'h-28'
        }`}
      >
        <button
          onClick={() => setDiagCollapsed((c) => !c)}
          className="flex items-center justify-between border-b border-[#22262e] px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 hover:text-white"
        >
          <span>Diagnose ({diagnostics.length})</span>
          {diagCollapsed ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
        </button>
        {!diagCollapsed && (
          <div className="flex-1 overflow-y-auto p-1.5 space-y-1 font-mono text-[11px]">
          {diagnostics.length === 0 ? (
            <div className="px-2 py-1 text-zinc-400">
              Keine Syntax- oder Elaborierungsfehler gefunden.
            </div>
          ) : (
            diagnostics.map((d, idx) => (
              <div
                key={idx}
                onClick={() => onJumpToDiagnostic(d.file, d.line)}
                className="flex items-start gap-2 rounded px-2 py-1 cursor-pointer hover:bg-slate-800/70 transition"
              >
                {d.severity === 'error' ? (
                  <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-400 mt-0.5" />
                ) : d.severity === 'warning' ? (
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400 mt-0.5" />
                ) : (
                  <Info className="h-3.5 w-3.5 shrink-0 text-cyan-400 mt-0.5" />
                )}
                <span className="text-slate-400 shrink-0">
                  {d.file}:{d.line}:{d.col}
                </span>
                <span
                  className={
                    d.severity === 'error'
                      ? 'text-rose-200'
                      : d.severity === 'warning'
                        ? 'text-amber-200'
                        : 'text-slate-200'
                  }
                >
                  {d.message}
                </span>
              </div>
            ))
          )}
          </div>
        )}
      </div>
    </div>
  );
};
