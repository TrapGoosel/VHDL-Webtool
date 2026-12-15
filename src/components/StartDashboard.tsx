import React, { useRef, useState } from 'react';
import { BookOpen } from 'lucide-react';
import { LabExercise } from '../examples/exercises';
import { ExampleProject } from '../examples/projects';
import { SynthTarget, VhdlStandard } from '../vhdl/types';
import { FpgaBoardId } from '../vhdl/xdc';
import { HkaLogo } from './HkaLogo';

interface StartDashboardProps {
  examples: ExampleProject[];
  exercises?: LabExercise[];
  solvedExerciseIds?: Set<string>;
  hasSavedSession: boolean;
  savedProjectName?: string;
  onResumeSaved: () => void;
  onSelectExample: (id: string) => void;
  onSelectExercise?: (ex: LabExercise) => void;
  onCreateNewProject: (opts: {
    projectName: string;
    entityName: string;
    target: SynthTarget;
    standard: VhdlStandard;
    board: FpgaBoardId;
    createXdc: boolean;
    createTb: boolean;
  }) => void;
  onImportFiles: (files: FileList) => void;
  onOpenGuide: () => void;
}

export const StartDashboard: React.FC<StartDashboardProps> = ({
  examples,
  exercises = [],
  solvedExerciseIds,
  hasSavedSession,
  savedProjectName,
  onResumeSaved,
  onSelectExample,
  onSelectExercise,
  onCreateNewProject,
  onImportFiles,
  onOpenGuide,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [creating, setCreating] = useState(false);
  const [sectionTab, setSectionTab] = useState<'examples' | 'exercises'>('examples');
  const [filter, setFilter] = useState<'all' | 'tb' | 'xdc'>('all');

  const [projectName, setProjectName] = useState('HKA_Praktikum_1');
  const [entityName, setEntityName] = useState('');
  const [target, setTarget] = useState<SynthTarget>('xilinx-7');
  const [standard, setStandard] = useState<VhdlStandard>('vhdl-2008');
  const [board, setBoard] = useState<FpgaBoardId>('cmod-a7-15t');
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
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-6">
          <div className="flex items-center gap-3">
            <HkaLogo className="h-5 w-auto shrink-0" />
            <span className="text-sm font-semibold text-zinc-100">
              Labor Digitaltechnik
            </span>
            <span className="text-zinc-700">|</span>
            <span className="text-xs tracking-wide text-zinc-400">
              VHDL-2008 / Cmod A7-15T (xc7a15tcpg236-1)
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={onOpenGuide}
              className="flex items-center gap-1.5 rounded-md border border-[#2a2f3a] bg-[#12151b] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-[#e0a43b]/60 hover:text-white transition"
            >
              <BookOpen className="h-3.5 w-3.5 text-[#e0a43b]" />
              <span>Guide</span>
            </button>
            <button
              onClick={hasSavedSession ? onResumeSaved : () => onSelectExample(examples[0]?.id ?? '')}
              className="rounded-md border border-[#2a2f3a] bg-[#12151b] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-[#e0a43b]/60 hover:text-white transition"
            >
              Editor öffnen
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-9 space-y-8">
        {/* Clean Editorial Hero */}
        <section className="space-y-4">
          <h1 className="text-3xl font-bold tracking-tight text-white">
            Labor Digitaltechnik HKA
          </h1>
          <p className="max-w-2xl text-[15px] leading-relaxed text-zinc-400">
            VHDL-2008-Entwürfe für Xilinx 7-Series FPGAs direkt im Browser schreiben,
            als Schaltplan synthetisieren, mit Testbenches prüfen und auf einem
            virtuellen Board testen.
          </p>

          {/* Primary Action Bar */}
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              onClick={() => setCreating((v) => !v)}
              className={`rounded-md px-4 py-2 text-xs font-semibold transition ${
                creating
                  ? 'border border-[#e0a43b] bg-[#e0a43b]/20 text-[#e0a43b]'
                  : 'bg-[#e0a43b] text-zinc-950 hover:bg-[#f0ba58]'
              }`}
            >
              Neues Projekt
            </button>

            <button
              onClick={() => fileInputRef.current?.click()}
              className="rounded-md border border-[#2a2f3a] bg-[#12151b] px-4 py-2 text-xs font-medium text-zinc-200 hover:border-[#424959] hover:bg-[#171b24] hover:text-white transition"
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
                className="rounded-md border border-[#2a2f3a] bg-[#12151b] px-4 py-2 text-xs font-medium text-zinc-300 hover:border-[#424959] hover:bg-[#171b24] hover:text-white transition"
              >
                Letztes Projekt ({savedProjectName ?? 'Gespeichert'})
              </button>
            )}

            {exercises.length > 0 && (
              <button
                onClick={() => setSectionTab((t) => (t === 'exercises' ? 'examples' : 'exercises'))}
                className={`rounded-md border px-4 py-2 text-xs font-medium transition ${
                  sectionTab === 'exercises'
                    ? 'border-[#e0a43b]/70 bg-[#e0a43b]/15 text-[#e0a43b]'
                    : 'border-[#2a2f3a] bg-[#12151b] text-zinc-300 hover:border-[#e0a43b]/50 hover:text-white'
                }`}
              >
                Übungsaufgaben ({solvedExerciseIds?.size ?? 0}/{exercises.length})
              </button>
            )}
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
                    placeholder="Leer lassen für leeren Projektordner"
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
                    onChange={(e) => setBoard(e.target.value as FpgaBoardId)}
                    className="w-full rounded border border-[#2a2f3a] bg-[#0c0e12] px-2.5 py-1.5 font-mono text-zinc-100 focus:border-[#e0a43b] focus:outline-none"
                  >
                    <option value="cmod-a7-15t">Digilent Cmod A7-15T (xc7a15tcpg236-1)</option>
                    <option value="basys3">Digilent Basys 3 (xc7a35tcpg236-1)</option>
                    <option value="nexys-a7">Digilent Nexys A7 (xc7a100tcsg324-1)</option>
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

        {/* Example Projects & Lab Exercises Section */}
        <section>
          <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center rounded-md border border-[#22262e] bg-[#12151b] p-0.5 text-xs">
              <button
                onClick={() => setSectionTab('examples')}
                className={`rounded px-3 py-1 transition ${
                  sectionTab === 'examples'
                    ? 'bg-[#1e232e] font-semibold text-zinc-100'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Beispielprojekte ({filteredExamples.length})
              </button>
              {exercises.length > 0 && (
                <button
                  onClick={() => setSectionTab('exercises')}
                  className={`rounded px-3 py-1 transition ${
                    sectionTab === 'exercises'
                      ? 'bg-[#1e232e] font-semibold text-zinc-100'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Übungsaufgaben ({exercises.length})
                </button>
              )}
            </div>

            {sectionTab === 'examples' ? (
              <div className="inline-flex items-center rounded-md border border-[#22262e] bg-[#12151b] p-0.5 text-xs">
                <button
                  onClick={() => setFilter('all')}
                  className={`rounded px-2.5 py-1 transition ${
                    filter === 'all'
                      ? 'bg-[#1e232e] font-medium text-zinc-100'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Alle
                </button>
                <button
                  onClick={() => setFilter('tb')}
                  className={`rounded px-2.5 py-1 transition ${
                    filter === 'tb'
                      ? 'bg-[#1e232e] font-medium text-zinc-100'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Mit Testbench
                </button>
                <button
                  onClick={() => setFilter('xdc')}
                  className={`rounded px-2.5 py-1 transition ${
                    filter === 'xdc'
                      ? 'bg-[#1e232e] font-medium text-zinc-100'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Mit Constraints
                </button>
              </div>
            ) : (
              <span className="font-mono text-xs text-zinc-400">
                {solvedExerciseIds?.size ?? 0} von {exercises.length} Aufgaben gelöst
              </span>
            )}
          </div>

          {sectionTab === 'examples' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {filteredExamples.map((ex) => {
                const designCount = ex.files.filter(
                  (f) => !f.category || f.category === 'design'
                ).length;
                const xdcCount = ex.files.filter((f) => f.category === 'constraint').length;
                const tbCount = ex.files.filter((f) => f.category === 'simulation').length;
                const countParts = [`Design: ${designCount}`];
                if (xdcCount > 0) countParts.push(`XDC: ${xdcCount}`);
                if (tbCount > 0) countParts.push(`TB: ${tbCount}`);

                return (
                  <div
                    key={ex.id}
                    onClick={() => onSelectExample(ex.id)}
                    className="group flex flex-col justify-between gap-3 rounded-lg border border-[#22262e] bg-[#12151b] p-4 hover:border-[#3e4554] hover:bg-[#161a22] transition cursor-pointer"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-3">
                        <h3 className="text-sm font-semibold text-zinc-100 group-hover:text-white">
                          {ex.name}
                        </h3>
                        <span className="shrink-0 text-xs font-medium text-zinc-500 group-hover:text-[#e0a43b] transition">
                          Öffnen
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                        {ex.subtitle}
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-[#1d2129] pt-2.5 text-[11px] font-mono text-zinc-500">
                      <span>{countParts.join(' / ')}</span>
                      {ex.topEntity && (
                        <span className="truncate text-zinc-400">{ex.topEntity}</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {exercises.map((ex) => {
                const solved = solvedExerciseIds?.has(ex.id) ?? false;
                return (
                  <div
                    key={ex.id}
                    onClick={() => onSelectExercise?.(ex)}
                    className="group flex flex-col justify-between gap-3 rounded-lg border border-[#22262e] bg-[#12151b] p-4 hover:border-[#3e4554] hover:bg-[#161a22] transition cursor-pointer"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <h3 className="truncate text-sm font-semibold text-zinc-100 group-hover:text-white">
                            {ex.title}
                          </h3>
                          {solved && (
                            <span className="shrink-0 rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                              Gelöst
                            </span>
                          )}
                        </div>
                        <span className="shrink-0 text-xs font-medium text-zinc-500 group-hover:text-[#e0a43b] transition">
                          Starten
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                        {ex.description}
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-[#1d2129] pt-2.5 text-[11px] font-mono text-zinc-500">
                      <span>
                        {ex.difficulty} / {ex.testCases.length} Testfälle
                      </span>
                      <span className="truncate text-zinc-400">{ex.entityName}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>
    </div>
  );
};
