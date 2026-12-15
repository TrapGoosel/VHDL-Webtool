import React, { useEffect, useState } from 'react';
import {
  Activity,
  BookOpen,
  Check,
  Code2,
  Copy,
  Cpu,
  FileCode2,
  FolderTree,
  GitBranch,
  MapPin,
  Wrench,
  X,
} from 'lucide-react';

interface GuideModalProps {
  onClose: () => void;
}

type ChapterId =
  | 'quickstart'
  | 'board'
  | 'schematic_fsm'
  | 'sim_wave'
  | 'xdc'
  | 'tools_export'
  | 'vhdl_ref';

interface ChapterDef {
  id: ChapterId;
  title: string;
  icon: React.ReactNode;
}

const CHAPTERS: ChapterDef[] = [
  { id: 'quickstart', title: 'Schnellstart & Aufbau', icon: <FolderTree className="h-3.5 w-3.5" /> },
  { id: 'board', title: 'Board & 7-Segment', icon: <Cpu className="h-3.5 w-3.5" /> },
  { id: 'schematic_fsm', title: 'Schaltplan & FSM', icon: <GitBranch className="h-3.5 w-3.5" /> },
  { id: 'sim_wave', title: 'Testbench & Waveform', icon: <Activity className="h-3.5 w-3.5" /> },
  { id: 'xdc', title: 'XDC Constraints', icon: <MapPin className="h-3.5 w-3.5" /> },
  { id: 'tools_export', title: 'Editor, Linter & Export', icon: <Wrench className="h-3.5 w-3.5" /> },
  { id: 'vhdl_ref', title: 'VHDL-2008 Spickzettel', icon: <Code2 className="h-3.5 w-3.5" /> },
];

const CodeSnippet: React.FC<{ title?: string; code: string }> = ({ title, code }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard API might be unavailable in restricted contexts
    }
  };

  return (
    <div className="overflow-hidden rounded-lg border border-[#22262e] bg-[#0c0e12]">
      <div className="flex items-center justify-between border-b border-[#1d2129] bg-[#14171f] px-3 py-1.5">
        <span className="flex items-center gap-1.5 font-mono text-[11px] text-zinc-400">
          <FileCode2 className="h-3 w-3 text-[#e0a43b]" />
          {title ?? 'VHDL-2008'}
        </span>
        <button
          onClick={handleCopy}
          className="flex items-center gap-1 rounded border border-[#2a2f3a] bg-[#181c24] px-2 py-0.5 text-[11px] text-zinc-300 hover:border-[#e0a43b]/60 hover:text-white transition"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-emerald-400" />
              <span className="text-emerald-300">Kopiert</span>
            </>
          ) : (
            <>
              <Copy className="h-3 w-3 text-[#e0a43b]" />
              <span>Kopieren</span>
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-[11.5px] leading-relaxed text-zinc-200">
        <code>{code}</code>
      </pre>
    </div>
  );
};

const SevenSegmentDiagram: React.FC = () => (
  <div className="flex flex-col sm:flex-row items-center gap-4 rounded-lg border border-[#22262e] bg-[#0c0e12] p-4">
    <svg width="130" height="160" viewBox="0 0 130 160" className="shrink-0">
      {/* a (Bit 6) */}
      <polygon points="32,18 98,18 90,28 40,28" fill="#e0a43b" opacity="0.9" />
      <text x="65" y="13" textAnchor="middle" fill="#f4f4f5" fontSize="10" fontFamily="monospace">
        a (Bit 6)
      </text>

      {/* b (Bit 5) */}
      <polygon points="101,21 101,75 91,68 91,31" fill="#e0a43b" opacity="0.9" />
      <text x="106" y="50" textAnchor="start" fill="#f4f4f5" fontSize="10" fontFamily="monospace">
        b (5)
      </text>

      {/* c (Bit 4) */}
      <polygon points="101,85 101,139 91,129 91,92" fill="#e0a43b" opacity="0.9" />
      <text x="106" y="114" textAnchor="start" fill="#f4f4f5" fontSize="10" fontFamily="monospace">
        c (4)
      </text>

      {/* d (Bit 3) */}
      <polygon points="32,142 98,142 90,132 40,132" fill="#e0a43b" opacity="0.9" />
      <text x="65" y="155" textAnchor="middle" fill="#f4f4f5" fontSize="10" fontFamily="monospace">
        d (Bit 3)
      </text>

      {/* e (Bit 2) */}
      <polygon points="29,85 29,139 39,129 39,92" fill="#e0a43b" opacity="0.9" />
      <text x="24" y="114" textAnchor="end" fill="#f4f4f5" fontSize="10" fontFamily="monospace">
        e (2)
      </text>

      {/* f (Bit 1) */}
      <polygon points="29,21 29,75 39,68 39,31" fill="#e0a43b" opacity="0.9" />
      <text x="24" y="50" textAnchor="end" fill="#f4f4f5" fontSize="10" fontFamily="monospace">
        f (1)
      </text>

      {/* g (Bit 0) */}
      <polygon points="34,80 42,73 88,73 96,80 88,87 42,87" fill="#10b981" opacity="0.95" />
      <text x="65" y="68" textAnchor="middle" fill="#6ee7b7" fontSize="10" fontFamily="monospace">
        g (Bit 0)
      </text>
    </svg>

    <div className="flex-1 space-y-2 text-xs text-zinc-300">
      <div className="font-semibold text-zinc-100">
        Bit-Belegung für <code className="font-mono text-[#e0a43b]">std_logic_vector(6 downto 0)</code>
      </div>
      <p className="text-zinc-400 leading-relaxed">
        Jeder Ausgang mit genau 7 Bit Breite wird am virtuellen Board automatisch als 7-Segment-Anzeige
        dargestellt (Active-High: <code className="font-mono text-zinc-200">'1'</code> = Segment leuchtet).
        Über den Button <code className="font-mono text-zinc-200">Als LEDs</code> direkt daneben kannst du
        jederzeit zur normalen LED-Leiste umschalten.
      </p>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-1 font-mono text-[11px]">
        <div className="rounded bg-[#14171f] px-2 py-1 text-zinc-300">Bit 6: a (oben)</div>
        <div className="rounded bg-[#14171f] px-2 py-1 text-zinc-300">Bit 5: b (re. ob.)</div>
        <div className="rounded bg-[#14171f] px-2 py-1 text-zinc-300">Bit 4: c (re. un.)</div>
        <div className="rounded bg-[#14171f] px-2 py-1 text-zinc-300">Bit 3: d (unten)</div>
        <div className="rounded bg-[#14171f] px-2 py-1 text-zinc-300">Bit 2: e (li. un.)</div>
        <div className="rounded bg-[#14171f] px-2 py-1 text-zinc-300">Bit 1: f (li. ob.)</div>
        <div className="rounded bg-[#14171f] px-2 py-1 text-emerald-300">Bit 0: g (Mitte)</div>
      </div>
    </div>
  </div>
);

const SEG7_SNIPPET = `library ieee;
use ieee.std_logic_1164.all;

entity seg7_decoder is
  port (
    hex_in  : in  std_logic_vector(3 downto 0);
    seg_out : out std_logic_vector(6 downto 0) -- a b c d e f g (Active-High)
  );
end entity seg7_decoder;

architecture rtl of seg7_decoder is
begin
  with hex_in select seg_out <=
    "1111110" when "0000", -- 0
    "0110000" when "0001", -- 1
    "1101101" when "0010", -- 2
    "1111001" when "0011", -- 3
    "0110011" when "0100", -- 4
    "1011011" when "0101", -- 5
    "1011111" when "0110", -- 6
    "1110000" when "0111", -- 7
    "1111111" when "1000", -- 8
    "1111011" when "1001", -- 9
    "1110111" when "1010", -- A
    "0011111" when "1011", -- b
    "1001110" when "1100", -- C
    "0111101" when "1101", -- d
    "1001111" when "1110", -- E
    "1000111" when "1111", -- F
    "0000000" when others;
end architecture rtl;`;

const HIERARCHY_SNIPPET = `-- Untermodul direkt per work.<entity> einbinden:
u_dec : entity work.seg7_decoder
  port map (
    hex_in  => sw(3 downto 0),
    seg_out => seg
  );`;

const FSM_SNIPPET = `type state_t is (S_IDLE, S_RUN, S_DONE);
signal state : state_t := S_IDLE;

process (clk)
begin
  if rising_edge(clk) then
    if rst = '1' then
      state <= S_IDLE;
    else
      case state is
        when S_IDLE =>
          if start = '1' then
            state <= S_RUN;
          end if;
        when S_RUN =>
          state <= S_DONE;
        when others =>
          state <= S_IDLE;
      end case;
    end if;
  end if;
end process;`;

const TB_LOOP_SNIPPET = `stim_proc : process
begin
  for i in 0 to 15 loop
    s_in <= std_logic_vector(to_unsigned(i, 4));
    wait for 10 ns;
    assert s_out /= "XXXX"
      report "Ungueltiger Ausgang bei i=" & integer'image(i)
      severity error;
  end loop;
  wait;
end process;`;

const XDC_SNIPPET = `## Digilent Cmod A7-15T (xc7a15tcpg236-1) Pin-Zuweisung (Auszug)
set_property -dict { PACKAGE_PIN L17 IOSTANDARD LVCMOS33 } [get_ports { clk }]
create_clock -add -name sys_clk_pin -period 83.33 -waveform {0 41.66} [get_ports { clk }]

set_property -dict { PACKAGE_PIN A18 IOSTANDARD LVCMOS33 } [get_ports { btn0 }]
set_property -dict { PACKAGE_PIN A17 IOSTANDARD LVCMOS33 } [get_ports { led0 }]
set_property -dict { PACKAGE_PIN M3  IOSTANDARD LVCMOS33 } [get_ports { sw0 }]`;

const VHDL_COMB_SNIPPET = `-- Kombinatorisch: process(all) verhindert vergessene Signale
process (all)
begin
  if sel = '1' then
    y <= a;
  else
    y <= b; -- else verhindert unbeabsichtigten Latch!
  end if;
end process;`;

const VHDL_SEQ_SNIPPET = `-- Getaktet mit synchronem Reset
process (clk)
begin
  if rising_edge(clk) then
    if rst = '1' then
      cnt <= (others => '0');
    elsif en = '1' then
      cnt <= cnt + 1;
    end if;
  end if;
end process;`;

const VHDL_CAST_SNIPPET = `-- Typumwandlungen (library ieee; use ieee.numeric_std.all;)
signal u_val : unsigned(3 downto 0);
signal vec   : std_logic_vector(3 downto 0);
signal num   : integer range 0 to 15;

u_val <= unsigned(vec);
vec   <= std_logic_vector(u_val);
vec   <= std_logic_vector(to_unsigned(num, 4));
num   <= to_integer(unsigned(vec));`;

export const GuideModal: React.FC<GuideModalProps> = ({ onClose }) => {
  const [activeChapter, setActiveChapter] = useState<ChapterId>('quickstart');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-[84vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-[#2a2f3a] bg-[#12151b] text-zinc-100 shadow-2xl"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-[#22262e] bg-[#0c0e12] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#e0a43b]/40 bg-[#e0a43b]/10 text-[#e0a43b]">
              <BookOpen className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">
                Handbuch & Funktions-Guide
              </h2>
              <p className="text-[11px] text-zinc-400">
                Labor Digitaltechnik HKA | Alle Funktionen, Board-Konventionen und Vorlagen
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            title="Schließen (Esc)"
            className="rounded-md p-1.5 text-zinc-400 hover:bg-[#1a1e27] hover:text-white transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          {/* Chapter Navigation */}
          <nav className="flex shrink-0 gap-1 overflow-x-auto border-b border-[#22262e] bg-[#0f1217] p-2.5 md:w-56 md:flex-col md:overflow-y-auto md:border-b-0 md:border-r">
            {CHAPTERS.map((ch) => {
              const active = ch.id === activeChapter;
              return (
                <button
                  key={ch.id}
                  onClick={() => setActiveChapter(ch.id)}
                  className={`flex shrink-0 items-center gap-2 rounded-md px-3 py-2 text-left text-xs font-medium transition ${
                    active
                      ? 'border border-[#e0a43b]/60 bg-[#1a1e27] text-white'
                      : 'border border-transparent text-zinc-400 hover:bg-[#181c24] hover:text-zinc-200'
                  }`}
                >
                  <span className={active ? 'text-[#e0a43b]' : 'text-zinc-500'}>{ch.icon}</span>
                  <span>{ch.title}</span>
                </button>
              );
            })}
          </nav>

          {/* Content Area */}
          <div className="flex-1 overflow-y-auto p-5 md:p-6 space-y-5 text-[13px] leading-relaxed text-zinc-300">
            {activeChapter === 'quickstart' && (
              <>
                <div>
                  <h3 className="text-base font-semibold text-white">
                    Schnellstart & Projekt-Aufbau
                  </h3>
                  <p className="mt-1 text-zinc-400">
                    Die Oberfläche orientiert sich an Xilinx Vivado: links liegen deine Quelldateien,
                    in der Mitte der VHDL-Editor mit Live-Diagnose, rechts Schaltplan, Board und Analysen,
                    und unten der Waveform-Analysator.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="rounded-lg border border-[#22262e] bg-[#0c0e12] p-3">
                    <div className="font-semibold text-zinc-100 text-xs">Design Sources (.vhd)</div>
                    <p className="mt-1 text-xs text-zinc-400">
                      Deine Schaltungsmodule. Über <code className="font-mono text-[#e0a43b]">+ Add</code>{' '}
                      kannst du neue Entities inkl. Ports automatisch generieren lassen.
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#22262e] bg-[#0c0e12] p-3">
                    <div className="font-semibold text-zinc-100 text-xs">Constraints (.xdc)</div>
                    <p className="mt-1 text-xs text-zinc-400">
                      Pin-Zuweisungen für Basys 3 / Artix-7. Erscheinen als Pin-Badges direkt am
                      virtuellen Board.
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#22262e] bg-[#0c0e12] p-3">
                    <div className="font-semibold text-zinc-100 text-xs">Simulation Sources</div>
                    <p className="mt-1 text-xs text-zinc-400">
                      Testbenches (<code className="font-mono text-zinc-200">tb_*.vhd</code>). Starten
                      per <code className="font-mono text-[#e0a43b]">Run</code>-Button neben der Datei.
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Multi-File-Projekte & Top-Level
                  </h4>
                  <p className="text-xs text-zinc-400">
                    Mehrere <code className="font-mono text-zinc-200">.vhd</code>-Dateien im Projekt
                    werden automatisch gemeinsam elaboriert. Untermodule bindest du per{' '}
                    <code className="font-mono text-zinc-200">entity work.&lt;name&gt;</code> oder{' '}
                    <code className="font-mono text-zinc-200">component</code> ein. In der oberen Leiste
                    kannst du über <code className="font-mono text-[#e0a43b]">Top:</code> jederzeit das
                    aktive Top-Level-Modul wechseln.
                  </p>
                  <CodeSnippet title="Untermodul instanziieren" code={HIERARCHY_SNIPPET} />
                </div>

                <div className="rounded-lg border border-[#22262e] bg-[#0c0e12] p-3.5 text-xs text-zinc-400">
                  <span className="font-semibold text-zinc-200">Fenster-Layout &amp; Drag &amp; Drop:</span> Alle
                  Trennlinien zwischen Sources, Editor, Synthese und Waveform lassen sich per Maus
                  ziehen. Über die Buttons <code className="font-mono text-zinc-200">Sources</code>,{' '}
                  <code className="font-mono text-zinc-200">Editor</code>,{' '}
                  <code className="font-mono text-zinc-200">Synthese</code> und{' '}
                  <code className="font-mono text-zinc-200">Waveform</code> oben rechts kannst du
                  einzelne Bereiche komplett ein- oder ausblenden. Zudem lassen sich{' '}
                  <code className="font-mono text-zinc-200">.vhd</code>-,{' '}
                  <code className="font-mono text-zinc-200">.xdc</code>- und{' '}
                  <code className="font-mono text-zinc-200">.json</code>-Dateien einfach per Drag &amp; Drop
                  direkt ins Fenster ziehen.
                </div>
              </>
            )}

            {activeChapter === 'board' && (
              <>
                <div>
                  <h3 className="text-base font-semibold text-white">
                    Virtuelles FPGA-Board & 7-Segment-Anzeige
                  </h3>
                  <p className="mt-1 text-zinc-400">
                    Der Tab <code className="font-mono text-[#e0a43b]">Board</code> erzeugt automatisch
                    eine Hardware-Oberfläche für alle Ports deines Top-Level-Moduls.
                  </p>
                </div>

                <SevenSegmentDiagram />

                <CodeSnippet title="Fertiger 7-Segment Hex-Decoder (kopierfertig)" code={SEG7_SNIPPET} />

                <div className="space-y-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Automatische Namenskonventionen am Board
                  </h4>
                  <div className="overflow-hidden rounded-lg border border-[#22262e]">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#14171f] text-zinc-400">
                        <tr>
                          <th className="px-3 py-2 font-medium">Port-Name / Typ</th>
                          <th className="px-3 py-2 font-medium">Darstellung am Board</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1d2129] bg-[#0c0e12] text-zinc-300">
                        <tr>
                          <td className="px-3 py-2 font-mono text-[#e0a43b]">
                            clk, clock (oder rising_edge)
                          </td>
                          <td className="px-3 py-2">
                            Gelber Takt-Puls Button (oder Leertaste) und automatischer Taktgeber oben
                          </td>
                        </tr>
                        <tr>
                          <td className="px-3 py-2 font-mono text-[#e0a43b]">
                            enthält btn, rst, reset, key, req, pulse
                          </td>
                          <td className="px-3 py-2">
                            Tastender Push-Button (nur aktiv solange gedrückt, unterstützt Prellen)
                          </td>
                        </tr>
                        <tr>
                          <td className="px-3 py-2 font-mono text-zinc-200">
                            sonstiger 1-Bit in Port
                          </td>
                          <td className="px-3 py-2">Kippschalter (Switch, rastet ein)</td>
                        </tr>
                        <tr>
                          <td className="px-3 py-2 font-mono text-zinc-200">
                            out std_logic_vector(6 downto 0)
                          </td>
                          <td className="px-3 py-2">
                            Automatische 7-Segment-Anzeige (umschaltbar auf 7 Einzel-LEDs)
                          </td>
                        </tr>
                        <tr>
                          <td className="px-3 py-2 font-mono text-zinc-200">
                            out Name mit red/rot, yellow/gelb, green/gruen
                          </td>
                          <td className="px-3 py-2">
                            Passend gefärbte LED (Rot, Gelb, Grün, Standard: Bernstein)
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="rounded-lg border border-[#22262e] bg-[#0c0e12] p-3.5 text-xs">
                    <div className="font-semibold text-zinc-100">Taster-Prellen (Bounce-Simulation)</div>
                    <p className="mt-1 text-zinc-400">
                      Mit <code className="font-mono text-[#e0a43b]">Taster-Prellen AN</code> erzeugt
                      jeder Taster beim Drücken und Loslassen eine 5-stufige Prell-Sequenz und taktet
                      die Simulation kurz durch. Ideal zum Testen von Entprell-Schaltungen.
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#22262e] bg-[#0c0e12] p-3.5 text-xs">
                    <div className="font-semibold text-zinc-100">Tastatur-Shortcuts</div>
                    <p className="mt-1 text-zinc-400">
                      Solange der Tab <code className="font-mono text-zinc-200">Board</code> aktiv ist
                      und der Cursor nicht im Editor steht, schalten die Ziffern{' '}
                      <code className="font-mono text-[#e0a43b]">0</code> bis{' '}
                      <code className="font-mono text-[#e0a43b]">9</code> direkt die ersten 10 Eingänge.{' '}
                      <code className="font-mono text-[#e0a43b]">Space</code> löst 1 Takt aus.
                    </p>
                  </div>
                </div>
              </>
            )}

            {activeChapter === 'schematic_fsm' && (
              <>
                <div>
                  <h3 className="text-base font-semibold text-white">
                    RTL-Schaltplan & Zustandsautomaten (FSM)
                  </h3>
                  <p className="mt-1 text-zinc-400">
                    Jede Änderung im Editor wird direkt in einen interaktiven Schaltplan und ein
                    Zustandsdiagramm übersetzt.
                  </p>
                </div>

                <div className="space-y-2 rounded-lg border border-[#22262e] bg-[#0c0e12] p-4 text-xs">
                  <div className="font-semibold text-zinc-100">Bedienung im Schaltplan</div>
                  <ul className="list-disc pl-4 space-y-1 text-zinc-400">
                    <li>
                      <strong className="text-zinc-200">Zoomen & Verschieben:</strong> Mausrad /
                      Trackpad-Pinch zum Zoomen, Hintergrund ziehen zum Verschieben.
                    </li>
                    <li>
                      <strong className="text-zinc-200">Hierarchie:</strong> Klick auf einen
                      Modul-Block zoomt in dieses Untermodul (Rückweg über den Breadcrumb oben).
                    </li>
                    <li>
                      <strong className="text-zinc-200">Leitungen prüfen:</strong> Klick auf eine
                      Leitung hebt das gesamte Signalnetz inkl. Abzweigungen hervor.
                    </li>
                    <li>
                      <strong className="text-zinc-200">LUT-Inspektor:</strong> Klick auf eine{' '}
                      <code className="font-mono text-[#e0a43b]">LUT</code> öffnet rechts deren
                      Wahrheitstabelle (<code className="font-mono text-zinc-200">INIT</code>-Wert) und
                      Verschaltung.
                    </li>
                  </ul>
                </div>

                <div className="space-y-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    So wird deine FSM im Tab FSM erkannt
                  </h4>
                  <p className="text-xs text-zinc-400">
                    Definiere einen Enumeration-Typ (z. B. <code className="font-mono text-zinc-200">state_t</code>),
                    ein Zustandssignal (<code className="font-mono text-zinc-200">state</code>,{' '}
                    <code className="font-mono text-zinc-200">curr_state</code> oder{' '}
                    <code className="font-mono text-zinc-200">fsm_state</code>) und verzweige per{' '}
                    <code className="font-mono text-zinc-200">case</code>. Der aktuelle Zustand leuchtet
                    während der Simulation live im Diagramm mit.
                  </p>
                  <CodeSnippet title="FSM-Grundgerüst" code={FSM_SNIPPET} />
                </div>
              </>
            )}

            {activeChapter === 'sim_wave' && (
              <>
                <div>
                  <h3 className="text-base font-semibold text-white">
                    Testbenches, Waveform & Wahrheitstabelle
                  </h3>
                  <p className="mt-1 text-zinc-400">
                    Schaltungen lassen sich interaktiv per Takt/Board, über echte VHDL-Testbenches oder
                    automatisch per Wahrheitstabelle prüfen.
                  </p>
                </div>

                <div className="space-y-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Testbenches ausführen
                  </h4>
                  <p className="text-xs text-zinc-400">
                    Erstelle über <code className="font-mono text-[#e0a43b]">+ Add</code> eine{' '}
                    <code className="font-mono text-zinc-200">Simulation Source</code>. Das Gerüst mit
                    Komponenten-Instanziierung und Signalen wird automatisch aus deinem Top-Level
                    generiert. Gestartet wird die Testbench über{' '}
                    <code className="font-mono text-[#e0a43b]">Run</code> links in der Dateiliste oder
                    oben in der Leiste. Unterstützt werden unter anderem{' '}
                    <code className="font-mono text-zinc-200">wait for</code> in{' '}
                    <code className="font-mono text-zinc-200">for</code>- und{' '}
                    <code className="font-mono text-zinc-200">while</code>-Schleifen sowie{' '}
                    <code className="font-mono text-zinc-200">assert ... report ... severity</code>.
                  </p>
                  <CodeSnippet title="Testbench mit for-Schleife und assert" code={TB_LOOP_SNIPPET} />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="rounded-lg border border-[#22262e] bg-[#0c0e12] p-3.5 space-y-1.5">
                    <div className="font-semibold text-zinc-100">Waveform & Konsole</div>
                    <p className="text-zinc-400">
                      Ein Klick auf eine Log-Zeile oder einen Fehler im Tab{' '}
                      <code className="font-mono text-zinc-200">Signale</code> setzt den Waveform-Cursor
                      direkt auf diesen Zeitpunkt.
                    </p>
                    <p className="text-zinc-400">
                      In der Waveform kannst du Busse per Klick in Einzelbits aufklappen, das
                      Zahlenformat pro Signal (<code className="font-mono text-zinc-200">HEX</code>,{' '}
                      <code className="font-mono text-zinc-200">BIN</code>,{' '}
                      <code className="font-mono text-zinc-200">DEC</code>) umschalten, per{' '}
                      <code className="font-mono text-[#e0a43b]">Shift + Klick</code> einen zweiten
                      Messcursor <code className="font-mono text-zinc-200">T2</code> für die
                      Zeitdifferenz (<code className="font-mono text-zinc-200">Δt</code>) setzen und
                      über <code className="font-mono text-zinc-200">+ Signale</code> interne Signale
                      ergänzen.
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#22262e] bg-[#0c0e12] p-3.5 space-y-1.5">
                    <div className="font-semibold text-zinc-100">Wahrheitstabelle (Tab Tabelle)</div>
                    <p className="text-zinc-400">
                      Testet rein kombinatorische Schaltungen bis 8 Eingangs-Bits (256 Kombinationen)
                      vollständig durch.
                    </p>
                    <p className="text-zinc-400">
                      Ein Klick auf eine Tabellenzeile übernimmt genau diese Eingangskombination direkt
                      in den Simulator. Die komplette Tabelle lässt sich als Markdown fürs Laborprotokoll
                      kopieren.
                    </p>
                  </div>
                </div>
              </>
            )}

            {activeChapter === 'xdc' && (
              <>
                <div>
                  <h3 className="text-base font-semibold text-white">
                    XDC Constraints (Cmod A7-15T / xc7a15tcpg236-1)
                  </h3>
                  <p className="mt-1 text-zinc-400">
                    Im Tab <code className="font-mono text-[#e0a43b]">XDC</code> siehst du alle erkannten
                    Pin- und Takt-Constraints deiner <code className="font-mono text-zinc-200">.xdc</code>-Dateien
                    inklusive Prüfung auf fehlende oder doppelte Pins. Standardmäßig sind die echten
                    Pins des <strong className="text-zinc-200">Digilent Cmod A7-15T</strong> hinterlegt
                    (12 MHz Takt auf <code className="font-mono text-[#e0a43b]">L17</code>, Taster{' '}
                    <code className="font-mono text-zinc-200">A18/B18</code>, LEDs{' '}
                    <code className="font-mono text-zinc-200">A17/C16</code>, RGB{' '}
                    <code className="font-mono text-zinc-200">C17/B16/B17</code>, DIP-PIO{' '}
                    <code className="font-mono text-zinc-200">M3/L3/...</code> und Pmod JA{' '}
                    <code className="font-mono text-zinc-200">G17..K18</code>).
                  </p>
                </div>

                <CodeSnippet title="Unterstützte XDC-Syntax" code={XDC_SNIPPET} />

                <div className="rounded-lg border border-[#22262e] bg-[#0c0e12] p-3.5 text-xs text-zinc-400">
                  <span className="font-semibold text-zinc-200">Tipp:</span> Wenn noch keine{' '}
                  <code className="font-mono text-zinc-200">.xdc</code>-Datei existiert, kannst du direkt
                  im Tab <code className="font-mono text-zinc-200">XDC</code> eine passende Vorlage für dein
                  aktuelles Top-Level erzeugen lassen. Zugewiesene Pins (z. B.{' '}
                  <code className="font-mono text-[#e0a43b]">W5</code>,{' '}
                  <code className="font-mono text-[#e0a43b]">V17</code>) erscheinen danach automatisch als
                  Badges am virtuellen Board.
                </div>
              </>
            )}

            {activeChapter === 'tools_export' && (
              <>
                <div>
                  <h3 className="text-base font-semibold text-white">
                    Editor-Hilfen, Linter, Aufgaben & Export
                  </h3>
                  <p className="mt-1 text-zinc-400">
                    Werkzeuge für schnelles Schreiben, typische Fehlervermeidung und saubere Abgaben.
                  </p>
                </div>

                <div className="space-y-3 text-xs">
                  <div className="rounded-lg border border-[#22262e] bg-[#0c0e12] p-3.5">
                    <div className="font-semibold text-zinc-100">
                      Autocomplete, Auto-Formatter &amp; Schnellspeichern
                    </div>
                    <p className="mt-1 text-zinc-400">
                      <code className="font-mono text-zinc-200">Strg + Leertaste</code> schlägt
                      VHDL-2008-Schlüsselwörter, Code-Vorlagen (<code className="font-mono text-zinc-200">process</code>,{' '}
                      <code className="font-mono text-zinc-200">rising_edge</code>,{' '}
                      <code className="font-mono text-zinc-200">case</code>) sowie alle Ports und Signale
                      vor. Der Button <code className="font-mono text-[#e0a43b]">Format</code> (oder{' '}
                      <code className="font-mono text-zinc-200">Shift + Alt + F</code>) rückt den VHDL-Code
                      sauber ein, <code className="font-mono text-zinc-200">Strg + S</code> speichert
                      direkt lokal im Browser, und versehentlich gelöschte Dateien lassen sich per{' '}
                      <code className="font-mono text-zinc-200">Rückgängig</code> sofort wiederherstellen.
                    </p>
                  </div>

                  <div className="rounded-lg border border-[#22262e] bg-[#0c0e12] p-3.5">
                    <div className="font-semibold text-zinc-100">Vivado-Anfänger-Linter</div>
                    <p className="mt-1 text-zinc-400">
                      Warnt direkt unter dem Editor bei unbeabsichtigten Latches (fehlendes{' '}
                      <code className="font-mono text-zinc-200">else</code> oder{' '}
                      <code className="font-mono text-zinc-200">when others</code>), vergessenen Signalen in
                      kombinatorischen Sensitivitätslisten (inkl. Hinweis auf{' '}
                      <code className="font-mono text-zinc-200">process(all)</code>) und falschen Bitbreiten.
                    </p>
                  </div>

                  <div className="rounded-lg border border-[#22262e] bg-[#0c0e12] p-3.5">
                    <div className="font-semibold text-zinc-100">Übungsaufgaben</div>
                    <p className="mt-1 text-zinc-400">
                      Über die Startseite unter <code className="font-mono text-zinc-200">Übungsaufgaben</code>{' '}
                      startbar. Öffnet den Tab <code className="font-mono text-[#e0a43b]">Aufgabe</code> mit
                      Aufgabenstellung, Hinweisen, automatischer Testfall-Prüfung und Musterlösung.
                    </p>
                  </div>

                  <div className="rounded-lg border border-[#22262e] bg-[#0c0e12] p-3.5">
                    <div className="font-semibold text-zinc-100">Export & Teilen ohne Server</div>
                    <ul className="mt-1.5 list-disc pl-4 space-y-1 text-zinc-400">
                      <li>
                        <strong className="text-zinc-200">SVG / PNG:</strong> Direkt-Export von Schaltplan,
                        FSM-Diagramm und Waveform für Laborberichte.
                      </li>
                      <li>
                        <strong className="text-zinc-200">VCD:</strong> Standard-Waveform-Datei für GTKWave.
                      </li>
                      <li>
                        <strong className="text-zinc-200">ZIP:</strong> Fertige Vivado-Ordnerstruktur (
                        <code className="font-mono text-zinc-200">src/</code>,{' '}
                        <code className="font-mono text-zinc-200">constraints/</code>,{' '}
                        <code className="font-mono text-zinc-200">sim/</code>).
                      </li>
                      <li>
                        <strong className="text-zinc-200">Teilen:</strong> Komprimiert das Projekt direkt in
                        die URL und kopiert den Link in die Zwischenablage.
                      </li>
                    </ul>
                  </div>
                </div>
              </>
            )}

            {activeChapter === 'vhdl_ref' && (
              <>
                <div>
                  <h3 className="text-base font-semibold text-white">
                    VHDL-2008 Spickzettel
                  </h3>
                  <p className="mt-1 text-zinc-400">
                    Die drei wichtigsten Muster für fast jede Laboraufgabe zum direkten Kopieren.
                  </p>
                </div>

                <CodeSnippet title="1. Kombinatorischer Prozess (VHDL-2008)" code={VHDL_COMB_SNIPPET} />
                <CodeSnippet title="2. Getakteter Prozess mit Reset" code={VHDL_SEQ_SNIPPET} />
                <CodeSnippet title="3. Typumwandlungen mit numeric_std" code={VHDL_CAST_SNIPPET} />

                <div className="rounded-lg border border-[#22262e] bg-[#0c0e12] p-3.5 text-xs text-zinc-400">
                  <span className="font-semibold text-zinc-200">Hinweis zum Funktionsumfang:</span>{' '}
                  Alle Simulationen, der RTL-Schaltplan und das virtuelle Board laufen komplett lokal im
                  Browser für den typischen Labor-Sprachumfang. Für echte Bitstream-Dateien (
                  <code className="font-mono text-zinc-200">.bit</code>) und das Flashen auf ein physisches
                  FPGA-Board exportiere das Projekt einfach über{' '}
                  <code className="font-mono text-[#e0a43b]">ZIP</code> und öffne die Dateien in Vivado.
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
