import React, { useRef, useState } from 'react';
import { ExampleProject } from '../examples/projects';
import { SynthTarget, VhdlStandard } from '../vhdl/types';

interface StartDashboardProps {
  examples: ExampleProject[];
  hasSavedSession: boolean;
  savedProjectName?: string;
  onResumeSaved: () => void;
  onSelectExample: (id: string) => void;
  onCreateNewProject: (opts: {
    projectName: string;
    entityName: string;
    target: SynthTarget;
    standard: VhdlStandard;
    board: 'basys3' | 'nexys-a7';
    createXdc: boolean;
    createTb: boolean;
  }) => void;
  onImportFiles: (files: FileList) => void;
}

export const StartDashboard: React.FC<StartDashboardProps> = ({
  examples,
  hasSavedSession,
  savedProjectName,
  onResumeSaved,
  onSelectExample,
  onCreateNewProject,
  onImportFiles,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [creating, setCreating] = useState(false);
  const [filter, setFilter] = useState<'all' | 'tb' | 'xdc'>('all');

  const [projectName, setProjectName] = useState('HKA_Praktikum_1');
  const [entityName, setEntityName] = useState('');
  const [target, setTarget] = useState<SynthTarget>('xilinx-7');
  const [standard, setStandard] = useState<VhdlStandard>('vhdl-2008');
  const [board, setBoard] = useState<'basys3' | 'nexys-a7'>('basys3');
  const [createXdc, setCreateXdc] = useState(false);
  const [createTb, setCreateTb] = useState(false);

  const handleSubmitCreate = (e: React.FormEvent) => {
    e.preventDefault();
    onCreateNewProject({
      projectName: projectName.trim() || 'HKA_Projekt',
      entityName: entityName.trim(),
      target,
      standard,
      board,
      createXdc,
      createTb,
    });
  };

  const filteredExamples = examples.filter((ex) => {
    if (filter === 'tb') return ex.files.some((f) => f.category === 'simulation');
    if (filter === 'xdc') return ex.files.some((f) => f.category === 'constraint');
    return true;
  });

  return (
    <div className="flex h-screen w-screen flex-col overflow-y-auto bg-[#0c0e12] text-zinc-100">
      {/* Minimalist Top Bar */}
      <header className="border-b border-[#22262e] bg-[#0c0e12]">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between px-6">
          <div className="flex items-center gap-3">
            <span className="rounded border border-[#e0a43b]/70 px-2 py-0.5 font-mono text-xs font-semibold tracking-wider text-[#e0a43b]">
              HKA
            </span>
            <span className="text-sm font-semibold text-zinc-100">
              Labor Digitaltechnik
            </span>
            <span className="text-zinc-700">|</span>
            <span className="text-xs tracking-wide text-zinc-400">
              VHDL-2008
            </span>
          </div>

          <button
            onClick={hasSavedSession ? onResumeSaved : () => onSelectExample(examples[0]?.id ?? '')}
            className="text-sm font-medium text-[#e0a43b] hover:text-[#f0ba58] transition"
          >
            Editor öffnen
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 px-6 py-12 space-y-10">
        {/* Clean Editorial Hero */}
        <section className="space-y-5">
          <h1 className="text-3xl font-bold tracking-tight text-white">
            Labor Digitaltechnik HKA
          </h1>
          <p className="max-w-2xl text-[15px] leading-relaxed text-zinc-400">
            VHDL-2008-Entwürfe für Xilinx 7-Series FPGAs direkt im Browser schreiben,
            als Schaltplan synthetisieren, mit Testbenches prüfen und auf einem
            virtuellen Board testen.
          </p>

          {/* Clean Action & Filter Row */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                onClick={() => setCreating((v) => !v)}
                className={`rounded-full border px-4 py-1.5 text-xs font-medium transition ${
                  creating
                    ? 'border-[#e0a43b] bg-[#e0a43b] text-zinc-950'
                    : 'border-[#e0a43b]/70 bg-transparent text-[#e0a43b] hover:bg-[#e0a43b]/10'
                }`}
              >
                Neues Projekt
              </button>

              <button
                onClick={() => fileInputRef.current?.click()}
                className="rounded-full border border-[#2a2f3a] bg-[#12151b] px-4 py-1.5 text-xs font-medium text-zinc-200 hover:border-[#424959] hover:text-white transition"
              >
                Dateien laden
              </button>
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

              {hasSavedSession && (
                <button
                  onClick={onResumeSaved}
                  className="rounded-full border border-[#2a2f3a] bg-[#12151b] px-4 py-1.5 text-xs font-medium text-zinc-300 hover:border-[#424959] hover:text-white transition"
                >
                  Letztes Projekt öffnen ({savedProjectName ?? 'Gespeichert'})
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 text-xs">
              <button
                onClick={() => setFilter('all')}
                className={`rounded-full border px-3 py-1 transition ${
                  filter === 'all'
                    ? 'border-[#e0a43b]/70 text-zinc-100'
                    : 'border-[#22262e] text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Alle
              </button>
              <button
                onClick={() => setFilter('tb')}
                className={`rounded-full border px-3 py-1 transition ${
                  filter === 'tb'
                    ? 'border-[#e0a43b]/70 text-zinc-100'
                    : 'border-[#22262e] text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Mit Testbench
              </button>
              <button
                onClick={() => setFilter('xdc')}
                className={`rounded-full border px-3 py-1 transition ${
                  filter === 'xdc'
                    ? 'border-[#e0a43b]/70 text-zinc-100'
                    : 'border-[#22262e] text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Mit Constraints
              </button>
            </div>
          </div>

          {/* Clean New Project Panel */}
          {creating && (
            <form
              onSubmit={handleSubmitCreate}
              className="rounded-lg border border-[#2a2f3a] bg-[#12151b] p-5 space-y-4"
            >
              <div className="flex items-center justify-between border-b border-[#22262e] pb-2.5">
                <span className="text-sm font-semibold text-zinc-100">
                  Neues Projekt anlegen
                </span>
                <button
                  type="button"
                  onClick={() => setCreating(false)}
                  className="text-xs text-zinc-400 hover:text-zinc-200"
                >
                  Abbrechen
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                <div>
                  <label className="block text-zinc-400 mb-1">Projektname</label>
                  <input
                    value={projectName}
                    onChange={(e) => setProjectName(e.target.value)}
                    className="w-full rounded border border-[#2a2f3a] bg-[#0c0e12] px-2.5 py-1.5 font-mono text-zinc-100 focus:border-[#e0a43b] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-zinc-400 mb-1">
                    Top-Entity Name (optional)
                  </label>
                  <input
                    value={entityName}
                    onChange={(e) => setEntityName(e.target.value)}
                    placeholder="Leer lassen fuer leeren Projektordner"
                    className="w-full rounded border border-[#2a2f3a] bg-[#0c0e12] px-2.5 py-1.5 font-mono text-zinc-100 placeholder:text-zinc-600 focus:border-[#e0a43b] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-zinc-400 mb-1">VHDL-Standard</label>
                  <select
                    value={standard}
                    onChange={(e) => setStandard(e.target.value as VhdlStandard)}
                    className="w-full rounded border border-[#2a2f3a] bg-[#0c0e12] px-2.5 py-1.5 font-mono text-zinc-100 focus:border-[#e0a43b] focus:outline-none"
                  >
                    <option value="vhdl-2008">VHDL-2008</option>
                    <option value="vhdl-93">VHDL-93</option>
                  </select>
                </div>
                <div>
                  <label className="block text-zinc-400 mb-1">Synthese-Target</label>
                  <select
                    value={target}
                    onChange={(e) => setTarget(e.target.value as SynthTarget)}
                    className="w-full rounded border border-[#2a2f3a] bg-[#0c0e12] px-2.5 py-1.5 font-mono text-zinc-100 focus:border-[#e0a43b] focus:outline-none"
                  >
                    <option value="xilinx-7">Xilinx 7-Series</option>
                    <option value="generic">Generic RTL</option>
                  </select>
                </div>
                <div>
                  <label className="block text-zinc-400 mb-1">Board-Preset (XDC)</label>
                  <select
                    value={board}
                    onChange={(e) => setBoard(e.target.value as 'basys3' | 'nexys-a7')}
                    className="w-full rounded border border-[#2a2f3a] bg-[#0c0e12] px-2.5 py-1.5 font-mono text-zinc-100 focus:border-[#e0a43b] focus:outline-none"
                  >
                    <option value="basys3">Digilent Basys 3 (xc7a35t)</option>
                    <option value="nexys-a7">Digilent Nexys A7 (xc7a100t)</option>
                  </select>
                </div>
                <div className="flex flex-col justify-end gap-1.5 pb-0.5 text-zinc-300">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={createXdc}
                      onChange={(e) => setCreateXdc(e.target.checked)}
                      className="accent-[#e0a43b]"
                    />
                    <span>Constraints (.xdc) anlegen</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={createTb}
                      onChange={(e) => setCreateTb(e.target.checked)}
                      className="accent-[#e0a43b]"
                    />
                    <span>Testbench (_tb.vhd) anlegen</span>
                  </label>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[11px] text-zinc-500">
                  Neue Dateien starten leer. Ohne Top-Entity entsteht ein leerer Projektordner.
                </span>
                <button
                  type="submit"
                  className="rounded-md bg-[#e0a43b] px-4 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-[#f0ba58] transition"
                >
                  Projekt anlegen
                </button>
              </div>
            </form>
          )}
        </section>

        {/* Clean Stacked Example List (RapidRTL-style) */}
        <section>
          <h2 className="mb-3 text-sm font-semibold text-zinc-200">
            Beispielprojekte
          </h2>

          <div className="space-y-3">
            {filteredExamples.map((ex) => {
              const designCount = ex.files.filter(
                (f) => !f.category || f.category === 'design'
              ).length;
              const xdcCount = ex.files.filter((f) => f.category === 'constraint').length;
              const tbCount = ex.files.filter((f) => f.category === 'simulation').length;

              return (
                <div
                  key={ex.id}
                  onClick={() => onSelectExample(ex.id)}
                  className="group cursor-pointer rounded-lg border border-[#22262e] bg-[#12151b] px-5 py-4 hover:border-[#3e4554] hover:bg-[#161a22] transition"
                >
                  <div className="flex items-center justify-between gap-4">
                    <h3 className="text-[15px] font-semibold text-zinc-100 group-hover:text-white">
                      {ex.name}
                    </h3>
                    <span className="text-xs font-medium text-zinc-500 group-hover:text-[#e0a43b] transition">
                      Öffnen
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-zinc-400">
                    {ex.subtitle}
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] font-mono text-zinc-400">
                    <span className="rounded border border-[#272c38] bg-[#181c24] px-2 py-0.5">
                      Design ({designCount})
                    </span>
                    {xdcCount > 0 && (
                      <span className="rounded border border-[#272c38] bg-[#181c24] px-2 py-0.5">
                        Constraints ({xdcCount})
                      </span>
                    )}
                    {tbCount > 0 && (
                      <span className="rounded border border-[#272c38] bg-[#181c24] px-2 py-0.5">
                        Testbench ({tbCount})
                      </span>
                    )}
                    <span className="rounded border border-[#272c38] bg-[#181c24] px-2 py-0.5">
                      VHDL-2008
                    </span>
                    <span className="rounded border border-[#272c38] bg-[#181c24] px-2 py-0.5">
                      Xilinx 7-Series
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </main>
    </div>
  );
};
