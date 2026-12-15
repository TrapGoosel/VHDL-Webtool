import React, { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  GraduationCap,
  Lightbulb,
  Play,
  RotateCcw,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { ExerciseCheckResult, LabExercise } from '../examples/exercises';

interface ExerciseViewProps {
  exercises: LabExercise[];
  activeExerciseId: string | null;
  solvedIds: Set<string>;
  checkResult: ExerciseCheckResult | null;
  onSelectExercise: (ex: LabExercise) => void;
  onCheckSolution: (ex: LabExercise) => void;
  onResetExercise: (ex: LabExercise) => void;
  onLoadSolution: (ex: LabExercise) => void;
}

export const ExerciseView: React.FC<ExerciseViewProps> = ({
  exercises,
  activeExerciseId,
  solvedIds,
  checkResult,
  onSelectExercise,
  onCheckSolution,
  onResetExercise,
  onLoadSolution,
}) => {
  const [showHints, setShowHints] = useState(false);

  const activeExercise =
    exercises.find((e) => e.id === activeExerciseId) ?? exercises[0] ?? null;

  if (!activeExercise) {
    return (
      <div className="flex h-full items-center justify-center bg-[#0c0e12] text-sm text-zinc-500">
        Keine Übungsaufgaben verfügbar.
      </div>
    );
  }

  const isCurrentActive = activeExerciseId === activeExercise.id;
  const currentResult =
    checkResult && checkResult.exerciseId === activeExercise.id ? checkResult : null;

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-[#0c0e12] p-4 select-none">
      <div className="mx-auto w-full max-w-4xl space-y-4">
        {/* Top Exercise Selector Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#22262e] bg-[#12151b] p-3">
          <div className="flex items-center gap-2">
            <GraduationCap className="h-4 w-4 text-[#e0a43b]" />
            <span className="text-xs font-semibold text-zinc-200">Aufgabe:</span>
            <select
              value={activeExercise.id}
              onChange={(e) => {
                const next = exercises.find((ex) => ex.id === e.target.value);
                if (next) {
                  setShowHints(false);
                  onSelectExercise(next);
                }
              }}
              className="rounded border border-[#2a2f3a] bg-[#0c0e12] px-2.5 py-1 text-xs font-medium text-zinc-100 focus:border-[#e0a43b] focus:outline-none cursor-pointer"
            >
              {exercises.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {solvedIds.has(ex.id) ? '[Gelöst] ' : ''}
                  {ex.title} ({ex.difficulty})
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 text-[11px] font-mono text-zinc-400">
            <span>
              Fortschritt: {solvedIds.size}/{exercises.length} gelöst
            </span>
          </div>
        </div>

        {/* Active Exercise Card */}
        <div className="rounded-xl border border-[#22262e] bg-[#12151b] p-4 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#22262e] pb-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold text-zinc-100">
                  {activeExercise.title}
                </h2>
                <span className="rounded border border-[#2a2f3a] bg-[#181c24] px-2 py-0.5 text-[10px] font-mono text-zinc-300">
                  {activeExercise.difficulty}
                </span>
                <span className="rounded border border-[#2a2f3a] bg-[#0c0e12] px-2 py-0.5 text-[10px] font-mono text-zinc-400">
                  {activeExercise.topic}
                </span>
                {solvedIds.has(activeExercise.id) && (
                  <span className="rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                    Gelöst
                  </span>
                )}
              </div>
              <p className="text-xs leading-relaxed text-zinc-300">
                {activeExercise.description}
              </p>
            </div>

            {!isCurrentActive && (
              <button
                onClick={() => onSelectExercise(activeExercise)}
                className="rounded-md bg-[#e0a43b] px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-[#f0ba58] transition shrink-0"
              >
                Aufgabe in Editor laden
              </button>
            )}
          </div>

          {/* Hints Accordion */}
          <div>
            <button
              type="button"
              onClick={() => setShowHints((v) => !v)}
              className="flex items-center gap-1.5 text-xs font-medium text-zinc-300 hover:text-white"
            >
              {showHints ? (
                <ChevronDown className="h-3.5 w-3.5 text-[#e0a43b]" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 text-[#e0a43b]" />
              )}
              <Lightbulb className="h-3.5 w-3.5 text-[#e0a43b]" />
              <span>Tipps ({activeExercise.hints.length})</span>
            </button>
            {showHints && (
              <ul className="mt-2 space-y-1.5 rounded-lg border border-[#22262e] bg-[#0c0e12] p-3 text-xs text-zinc-300 list-disc pl-6">
                {activeExercise.hints.map((h, i) => (
                  <li key={i}>{h}</li>
                ))}
              </ul>
            )}
          </div>

          {/* Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => {
                  if (!isCurrentActive) onSelectExercise(activeExercise);
                  else onCheckSolution(activeExercise);
                }}
                className="flex items-center gap-1.5 rounded-md bg-[#e0a43b] px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-[#f0ba58] transition"
              >
                <Play className="h-3.5 w-3.5" />
                <span>{isCurrentActive ? 'Lösung prüfen' : 'Aufgabe starten'}</span>
              </button>

              {isCurrentActive && (
                <>
                  <button
                    onClick={() => onResetExercise(activeExercise)}
                    className="flex items-center gap-1.5 rounded-md border border-[#2a2f3a] bg-[#181c24] px-3 py-2 text-xs font-medium text-zinc-200 hover:border-[#424959] hover:text-white transition"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Zurücksetzen</span>
                  </button>

                  <button
                    onClick={() => onLoadSolution(activeExercise)}
                    className="flex items-center gap-1.5 rounded-md border border-[#2a2f3a] bg-[#181c24] px-3 py-2 text-xs font-medium text-zinc-300 hover:border-[#e0a43b]/60 hover:text-white transition"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-[#e0a43b]" />
                    <span>Musterlösung</span>
                  </button>
                </>
              )}
            </div>

            {currentResult && (
              <div
                className={`rounded-md border px-3 py-1.5 text-xs font-semibold ${
                  currentResult.allPassed
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                }`}
              >
                {currentResult.passedCount} / {currentResult.totalCount} Testfälle bestanden
              </div>
            )}
          </div>
        </div>

        {/* Compile Errors if any */}
        {currentResult && currentResult.compileErrors.length > 0 && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 space-y-1 text-xs">
            <div className="font-semibold text-rose-300">
              Syntax- oder Elaborierungsfehler ({currentResult.compileErrors.length}):
            </div>
            {currentResult.compileErrors.map((d, idx) => (
              <div key={idx} className="font-mono text-[11px] text-rose-200">
                {d.file}:{d.line} - {d.message}
              </div>
            ))}
          </div>
        )}

        {/* Test Cases List */}
        <div className="rounded-xl border border-[#22262e] bg-[#12151b] p-4 space-y-2.5">
          <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            Testfälle ({activeExercise.testCases.length})
          </div>

          <div className="space-y-2">
            {(currentResult ? currentResult.results : activeExercise.testCases).map((tc) => {
              const hasResult = currentResult !== null && 'passed' in tc;
              const passed = hasResult && (tc as { passed: boolean }).passed;
              const message = hasResult ? (tc as { message?: string }).message : undefined;

              return (
                <div
                  key={tc.id}
                  className={`flex items-start justify-between gap-3 rounded-lg border px-3 py-2.5 text-xs ${
                    !hasResult
                      ? 'border-[#22262e] bg-[#0c0e12]'
                      : passed
                        ? 'border-emerald-500/35 bg-emerald-500/10'
                        : 'border-rose-500/40 bg-rose-500/10'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    {!hasResult ? (
                      <Circle className="h-4 w-4 shrink-0 text-zinc-500 mt-0.5" />
                    ) : passed ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400 mt-0.5" />
                    ) : (
                      <XCircle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
                    )}
                    <div>
                      <div className="font-medium text-zinc-100">{tc.label}</div>
                      <div className="text-[11px] text-zinc-400">{tc.description}</div>
                      {message && (
                        <div className="mt-1 font-mono text-[11px] text-rose-300">{message}</div>
                      )}
                    </div>
                  </div>

                  <span
                    className={`shrink-0 rounded px-2 py-0.5 font-mono text-[10px] font-semibold ${
                      !hasResult
                        ? 'bg-[#181c24] text-zinc-400'
                        : passed
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-rose-500/20 text-rose-300'
                    }`}
                  >
                    {!hasResult ? 'OFFEN' : passed ? 'BESTANDEN' : 'FEHLER'}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
