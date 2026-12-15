import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  BookOpen,
  Check,
  CheckCircle2,
  Code2,
  Download,
  FastForward,
  FileUp,
  FlaskConical,
  Pause,
  Play,
  RotateCcw,
  Share2,
  StepForward,
  Upload,
} from 'lucide-react';
import { HkaLogo } from './HkaLogo';
import { ExampleProject } from '../examples/projects';
import { SynthTarget, VhdlStandard } from '../vhdl/types';

interface TopBarProps {
  projects: ExampleProject[];
  activeProjectId: string;
  onSelectProject: (id: string) => void;
  onResetExample: () => void;
  onGoDashboard: () => void;
  vhdlStandard: VhdlStandard;
  onChangeVhdlStandard: (s: VhdlStandard) => void;
  target: SynthTarget;
  onChangeTarget: (t: SynthTarget) => void;
  showSidebar: boolean;
  onToggleSidebar: () => void;
  showEditor: boolean;
  onToggleEditor: () => void;
  showRightPane: boolean;
  onToggleRightPane: () => void;
  waveformCollapsed: boolean;
  onToggleWaveform: () => void;
  topCandidates: string[];
  topEntity: string;
  onChangeTopEntity: (name: string) => void;
  errorCount: number;
  warningCount: number;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onResetSim: () => void;
  onHalfStep: () => void;
  onStepCycle: () => void;
  onRun20: () => void;
  hasTestbench: boolean;
  onRunTestbench: () => void;
  speedHz: number;
  onChangeSpeedHz: (hz: number) => void;
  initMode: 'zero' | 'unknown';
  onToggleInitMode: () => void;
  simTimeNs: number;
  cycleCount: number;
  onImportFiles: (files: FileList) => void;
  onExportJson: () => void;
  onExportVcd: () => void;
  onExportZip: () => void;
  onShareUrl: () => Promise<boolean> | boolean;
  onOpenGuide: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  projects,
  activeProjectId,
  onSelectProject,
  onResetExample,
  onGoDashboard,
  vhdlStandard,
  onChangeVhdlStandard,
  target,
  onChangeTarget,
  showSidebar,
  onToggleSidebar,
  showEditor,
  onToggleEditor,
  showRightPane,
  onToggleRightPane,
  waveformCollapsed,
  onToggleWaveform,
  topCandidates,
  topEntity,
  onChangeTopEntity,
  errorCount,
  warningCount,
  isPlaying,
  onTogglePlay,
  onResetSim,
  onHalfStep,
  onStepCycle,
  onRun20,
  hasTestbench,
  onRunTestbench,
  speedHz,
  onChangeSpeedHz,
  initMode,
  onToggleInitMode,
  simTimeNs,
  cycleCount,
  onImportFiles,
  onExportJson,
  onExportVcd,
  onExportZip,
  onShareUrl,
  onOpenGuide,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [copiedShare, setCopiedShare] = useState(false);

  return (
    <header className="shrink-0 border-b border-[#22262e] bg-[#12151b] text-xs select-none">
      {/* Row 1: Brand, Project, Language, Target & File Actions */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-b border-[#1d2129] px-3 py-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={onGoDashboard}
            title="Zur Startseite (Dashboard)"
            className="flex items-center gap-2 rounded px-1.5 py-0.5 hover:bg-[#1a1e27] transition"
          >
            <HkaLogo className="h-4 w-auto shrink-0" />
            <span className="font-semibold text-zinc-100 text-[12px]">
              Labor Digitaltechnik
            </span>
          </button>

          <div className="h-4 w-px bg-[#252a34]" />

          {/* Project Selector */}
          <select
            value={activeProjectId}
            onChange={(e) => onSelectProject(e.target.value)}
            className="h-7 rounded border border-[#2a2f3a] bg-[#0c0e12] px-2 text-zinc-200 focus:border-[#e0a43b] focus:outline-none"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
            {!projects.some((p) => p.id === activeProjectId) && (
              <option value={activeProjectId}>Eigenes Projekt</option>
            )}
          </select>

          {projects.some((p) => p.id === activeProjectId) && (
            <button
              onClick={onResetExample}
              title="Beispielprojekt auf Originalzustand zurücksetzen"
              className="h-7 rounded border border-[#2a2f3a] bg-[#181c24] px-2 text-zinc-300 hover:bg-[#222733] hover:text-white transition"
            >
              Vorlage
            </button>
          )}

          {topCandidates.length > 0 && (
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-zinc-400">Top:</span>
              <select
                value={topEntity}
                onChange={(e) => onChangeTopEntity(e.target.value)}
                title="Top-Level Entity"
                className="h-7 rounded border border-[#2a2f3a] bg-[#0c0e12] px-2 font-mono text-zinc-200 focus:border-[#e0a43b] focus:outline-none"
              >
                {topCandidates.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Compile Status */}
          <div
            className={`flex h-7 items-center gap-1 rounded border px-2 font-medium ${
              errorCount > 0
                ? 'bg-rose-500/10 text-rose-300 border-rose-500/30'
                : warningCount > 0
                  ? 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                  : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
            }`}
          >
            {errorCount > 0 ? (
              <>
                <AlertTriangle className="h-3 w-3" />
                <span>{errorCount} Fehler</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="h-3 w-3" />
                <span>OK</span>
              </>
            )}
          </div>
        </div>

        {/* Right: Language, Target & File Import/Export */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded border border-[#2a2f3a] bg-[#0c0e12] px-1.5 py-0.5">
            <Code2 className="h-3.5 w-3.5 text-zinc-400" />
            <span className="font-mono text-[11px] font-medium text-zinc-200 px-0.5">VHDL</span>
            <select
              value={vhdlStandard}
              onChange={(e) => onChangeVhdlStandard(e.target.value as VhdlStandard)}
              className="rounded border border-[#2a2f3a] bg-[#12151b] px-1.5 py-0.5 font-mono text-[11px] text-zinc-200 focus:border-[#e0a43b] focus:outline-none cursor-pointer"
            >
              <option value="vhdl-2008">VHDL-2008</option>
              <option value="vhdl-93">VHDL-93</option>
            </select>
          </div>

          <div className="flex items-center gap-1 rounded border border-[#2a2f3a] bg-[#0c0e12] px-1.5 py-0.5">
            <span className="text-[10px] text-zinc-400">Target</span>
            <select
              value={target}
              onChange={(e) => onChangeTarget(e.target.value as SynthTarget)}
              className="rounded border border-[#e0a43b]/60 bg-[#12151b] px-1.5 py-0.5 text-[11px] font-medium text-zinc-100 focus:outline-none cursor-pointer"
            >
              <option value="xilinx-7">Cmod A7-15T (xc7a15t)</option>
              <option value="generic">Generic RTL</option>
            </select>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".vhd,.vhdl,.xdc,.json"
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                onImportFiles(e.target.files);
                e.target.value = '';
              }
            }}
          />
          <button
            onClick={() => fileInputRef.current?.click()}
            title=".vhd, .xdc oder Projekt-JSON importieren"
            className="flex h-7 items-center gap-1 rounded border border-[#2a2f3a] bg-[#181c24] px-2 text-zinc-300 hover:bg-[#222733] hover:text-white transition"
          >
            <FileUp className="h-3.5 w-3.5" />
            <span>Import</span>
          </button>

          <button
            onClick={onExportJson}
            title="Projekt als JSON speichern"
            className="flex h-7 items-center gap-1 rounded border border-[#2a2f3a] bg-[#181c24] px-2 text-zinc-300 hover:bg-[#222733] hover:text-white transition"
          >
            <Upload className="h-3.5 w-3.5 rotate-180" />
            <span>JSON</span>
          </button>

          <button
            onClick={onExportVcd}
            title="Waveform als .vcd exportieren"
            className="flex h-7 items-center gap-1 rounded border border-[#2a2f3a] bg-[#181c24] px-2 text-zinc-200 hover:border-[#e0a43b]/60 hover:text-white transition"
          >
            <Download className="h-3.5 w-3.5" />
            <span>VCD</span>
          </button>

          <button
            onClick={onExportZip}
            title="Vivado-Ordnerstruktur (src/, constraints/, sim/) als ZIP laden"
            className="flex h-7 items-center gap-1 rounded border border-[#2a2f3a] bg-[#181c24] px-2 text-zinc-200 hover:border-[#e0a43b]/60 hover:text-white transition"
          >
            <Archive className="h-3.5 w-3.5 text-[#e0a43b]" />
            <span>ZIP</span>
          </button>

          <button
            onClick={async () => {
              const ok = await onShareUrl();
              if (ok) {
                setCopiedShare(true);
                window.setTimeout(() => setCopiedShare(false), 1800);
              }
            }}
            title="Projekt als Link kopieren (ohne Server)"
            className="flex h-7 items-center gap-1 rounded border border-[#2a2f3a] bg-[#181c24] px-2 text-zinc-200 hover:border-[#e0a43b]/60 hover:text-white transition"
          >
            {copiedShare ? (
              <Check className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <Share2 className="h-3.5 w-3.5 text-[#e0a43b]" />
            )}
            <span>{copiedShare ? 'Kopiert' : 'Teilen'}</span>
          </button>

          <button
            onClick={onOpenGuide}
            title="Handbuch & Funktions-Guide öffnen"
            className="flex h-7 items-center gap-1 rounded border border-[#2a2f3a] bg-[#181c24] px-2 text-zinc-200 hover:border-[#e0a43b]/60 hover:text-white transition"
          >
            <BookOpen className="h-3.5 w-3.5 text-[#e0a43b]" />
            <span>Guide</span>
          </button>
        </div>
      </div>

      {/* Row 2: Simulation Transport & Window Visibility Controls */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 bg-[#0f1217] px-3 py-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center gap-1 rounded border border-[#252a34] bg-[#0c0e12] px-1.5 py-0.5">
            <button
              onClick={onResetSim}
              title="Simulation zurücksetzen"
              className="flex h-6 items-center gap-1 rounded px-1.5 text-zinc-300 hover:bg-[#1a1e27] hover:text-white transition"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset</span>
            </button>

            <button
              onClick={onHalfStep}
              title="Halbtakt (Flanke)"
              className="flex h-6 items-center rounded px-1.5 text-zinc-300 hover:bg-[#1a1e27] hover:text-white transition"
            >
              <span>Halbtakt</span>
            </button>

            <button
              onClick={onStepCycle}
              title="1 voller Takt"
              className="flex h-6 items-center gap-1 rounded bg-[#181c24] px-2 font-medium text-zinc-100 hover:bg-[#232834] transition"
            >
              <StepForward className="h-3.5 w-3.5 text-[#e0a43b]" />
              <span>1 Takt</span>
            </button>

            <button
              onClick={onTogglePlay}
              title={isPlaying ? 'Simulation pausieren' : 'Automatischen Takt starten'}
              className={`flex h-6 items-center gap-1 rounded px-2.5 font-semibold transition ${
                isPlaying
                  ? 'bg-[#e0a43b]/20 text-[#e0a43b] border border-[#e0a43b]/40'
                  : 'bg-[#e0a43b] text-zinc-950 hover:bg-[#f0ba58]'
              }`}
            >
              {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              <span>{isPlaying ? 'Pause' : 'Start'}</span>
            </button>

            <button
              onClick={onRun20}
              title="20 Takte ausführen"
              className="flex h-6 items-center gap-1 rounded px-1.5 text-zinc-300 hover:bg-[#1a1e27] hover:text-white transition"
            >
              <FastForward className="h-3.5 w-3.5" />
              <span>+20</span>
            </button>

            {hasTestbench && (
              <button
                onClick={onRunTestbench}
                title="Testbench ausführen"
                className="flex h-6 items-center gap-1 rounded border border-[#2a2f3a] bg-[#181c24] px-2 font-medium text-zinc-200 hover:border-[#e0a43b]/60 hover:text-white transition"
              >
                <FlaskConical className="h-3.5 w-3.5 text-[#e0a43b]" />
                <span>TB Run</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 rounded border border-[#252a34] bg-[#0c0e12] px-2 py-1 text-[11px] text-zinc-400">
            <input
              type="range"
              min={1}
              max={20}
              value={speedHz}
              onChange={(e) => onChangeSpeedHz(Number(e.target.value))}
              className="w-16 accent-[#e0a43b] cursor-pointer"
              title={`Taktfrequenz: ${speedHz} Hz`}
            />
            <span className="w-9 font-mono text-zinc-300">{speedHz} Hz</span>
          </div>

          <button
            onClick={onToggleInitMode}
            title="Initialisierungsmodus: '0' oder 'U'"
            className="h-7 rounded border border-[#2a2f3a] bg-[#0c0e12] px-2 font-mono text-[11px] text-zinc-300 hover:border-[#424959]"
          >
            Init: {initMode === 'zero' ? "'0'" : "'U'"}
          </button>

          <div className="flex items-center gap-2 font-mono text-[11px] px-1.5">
            <span className="text-zinc-200">T={cycleCount}</span>
            <span className="text-zinc-500">{simTimeNs} ns</span>
          </div>
        </div>

        {/* Window Visibility Toggles */}
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] text-zinc-500">Fenster:</span>
          <div className="flex items-center gap-0.5 rounded border border-[#252a34] bg-[#0c0e12] p-0.5 text-[11px]">
            <button
              onClick={onToggleSidebar}
              className={`rounded px-2 py-0.5 transition ${
                showSidebar ? 'bg-[#1b2029] text-[#e0a43b] font-medium' : 'text-zinc-500 hover:text-zinc-300'
              }`}
              title="Sources-Sidebar ein-/ausblenden"
            >
              Sources
            </button>
            <button
              onClick={onToggleEditor}
              className={`rounded px-2 py-0.5 transition ${
                showEditor ? 'bg-[#1b2029] text-[#e0a43b] font-medium' : 'text-zinc-500 hover:text-zinc-300'
              }`}
              title="Code-Editor ein-/ausblenden"
            >
              Editor
            </button>
            <button
              onClick={onToggleRightPane}
              className={`rounded px-2 py-0.5 transition ${
                showRightPane ? 'bg-[#1b2029] text-[#e0a43b] font-medium' : 'text-zinc-500 hover:text-zinc-300'
              }`}
              title="Synthese / Visualisierung ein-/ausblenden"
            >
              Synthese
            </button>
            <button
              onClick={onToggleWaveform}
              className={`rounded px-2 py-0.5 transition ${
                !waveformCollapsed ? 'bg-[#1b2029] text-[#e0a43b] font-medium' : 'text-zinc-500 hover:text-zinc-300'
              }`}
              title="Waveform ein-/ausklappen"
            >
              Waveform
            </button>
          </div>
        </div>
      </div>
    </header>
  );
};
