import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Cpu,
  GitBranch,
  GraduationCap,
  MapPin,
  Maximize2,
  Minimize2,
  Network,
  Table2,
  TableProperties,
  X,
} from 'lucide-react';
import {
  evaluateExercise,
  ExerciseCheckResult,
  LAB_EXERCISES,
  LabExercise,
} from './examples/exercises';
import { EXAMPLE_PROJECTS } from './examples/projects';
import { elaborateProject } from './vhdl/elaborator';
import {
  decodeProjectShareHash,
  downloadProjectZip,
  encodeProjectShareHash,
} from './vhdl/exportUtils';
import { extractFsms } from './vhdl/fsmExtractor';
import { lintElaboratedProject } from './vhdl/linter';
import { parseVhdlFile } from './vhdl/parser';
import { buildSchematic } from './vhdl/schematicBuilder';
import { exportToVcd, VhdlSimulator } from './vhdl/simulator';
import { runTestbenchSimulation } from './vhdl/testbench';
import {
  ElaboratedProject,
  FileCategory,
  SynthTarget,
  VhdlFile,
  VhdlStandard,
  VhdlValue,
} from './vhdl/types';
import { FpgaBoardId, generateXdcTemplate, parseXdcFiles } from './vhdl/xdc';
import { StartDashboard } from './components/StartDashboard';
import { TopBar } from './components/TopBar';
import { ProjectSidebar } from './components/ProjectSidebar';
import { VhdlEditor } from './components/VhdlEditor';
import { SchematicView } from './components/SchematicView';
import { FsmView } from './components/FsmView';
import { VirtualBoardView } from './components/VirtualBoardView';
import { SignalsConsoleView } from './components/SignalsConsoleView';
import { ConstraintsView } from './components/ConstraintsView';
import { WaveformView } from './components/WaveformView';
import { AddSourceModal } from './components/AddSourceModal';
import { ExerciseView } from './components/ExerciseView';
import { TruthTableView } from './components/TruthTableView';
import { GuideModal } from './components/GuideModal';

type CenterTab = 'schematic' | 'fsm' | 'board' | 'constraints' | 'signals' | 'truthtable' | 'exercises';

const STORAGE_KEY = 'hka_vhdl_studio_v2';
const SOLVED_EXERCISES_KEY = 'hka_vhdl_solved_exercises_v1';

function readSolvedExercises(): Set<string> {
  try {
    const raw = localStorage.getItem(SOLVED_EXERCISES_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.filter((x) => typeof x === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

interface SavedState {
  projectId: string;
  filesByProject: Record<string, VhdlFile[]>;
}

function readSavedState(): SavedState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as SavedState;
  } catch {
    return null;
  }
}

function loadProjectById(projectId: string, fresh = false): {
  projectId: string;
  files: VhdlFile[];
  topEntity?: string;
} {
  const saved = fresh ? null : readSavedState();
  const proj = EXAMPLE_PROJECTS.find((p) => p.id === projectId) ?? EXAMPLE_PROJECTS[0];
  const savedFiles = saved?.filesByProject?.[projectId];
  if (Array.isArray(savedFiles)) {
    const isBuiltIn = EXAMPLE_PROJECTS.some((p) => p.id === projectId);
    return {
      projectId,
      files: savedFiles,
      topEntity: isBuiltIn ? proj.topEntity : undefined,
    };
  }
  return {
    projectId: proj.id,
    files: proj.files.map((f) => ({ ...f })),
    topEntity: proj.topEntity,
  };
}

function inferCategoryFromFileName(name: string): FileCategory {
  const lower = name.toLowerCase();
  if (lower.endsWith('.xdc')) return 'constraint';
  if (/(^|_)tb(_|\.)|testbench/i.test(lower)) return 'simulation';
  return 'design';
}

export function App() {
  const sharedInit = useMemo(
    () => (typeof window !== 'undefined' ? decodeProjectShareHash(window.location.hash) : null),
    []
  );
  const savedInit = useMemo(() => readSavedState(), []);
  const initial = useMemo(() => {
    if (sharedInit) {
      return {
        projectId: `shared_${Date.now()}`,
        files: sharedInit.files,
        topEntity: sharedInit.topEntity,
      };
    }
    return loadProjectById(savedInit?.projectId ?? EXAMPLE_PROJECTS[0].id);
  }, [sharedInit, savedInit]);

  // Start on the HKA Dashboard unless opened via a shared project URL
  const [viewMode, setViewMode] = useState<'dashboard' | 'ide'>(
    sharedInit ? 'ide' : 'dashboard'
  );

  const [activeProjectId, setActiveProjectId] = useState(initial.projectId);
  const [files, setFiles] = useState<VhdlFile[]>(initial.files);
  const [activeFileId, setActiveFileId] = useState<string>(
    initial.files[initial.files.length - 1]?.id ?? initial.files[0]?.id ?? ''
  );
  const [preferredTopEntity, setPreferredTopEntity] = useState<string | undefined>(
    initial.topEntity
  );

  // VHDL-2008 & Xilinx 7-Series defaults
  const [vhdlStandard, setVhdlStandard] = useState<VhdlStandard>('vhdl-2008');
  const [synthTarget, setSynthTarget] = useState<SynthTarget>('xilinx-7');

  const [initMode, setInitMode] = useState<'zero' | 'unknown'>('zero');
  const [isPlaying, setIsPlaying] = useState(false);
  const [speedHz, setSpeedHz] = useState(4);
  const [activeTab, setActiveTab] = useState<CenterTab>('schematic');
  const [selectedInstancePath, setSelectedInstancePath] = useState<string>('');
  const [watchedSignals, setWatchedSignals] = useState<string[]>([]);
  const [selectedSampleIndex, setSelectedSampleIndex] = useState<number | null>(null);

  // Resizable & Collapsible Windows
  const [showSidebar, setShowSidebar] = useState(true);
  const [sidebarWidth, setSidebarWidth] = useState(252);
  const [showEditor, setShowEditor] = useState(true);
  const [showRightPane, setShowRightPane] = useState(true);
  const [editorWidthPct, setEditorWidthPct] = useState(42);
  const [waveformCollapsed, setWaveformCollapsed] = useState(false);
  const [waveformHeight, setWaveformHeight] = useState(210);

  const [addSourceCat, setAddSourceCat] = useState<FileCategory | null>(null);
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [deletedFileUndo, setDeletedFileUndo] = useState<{
    file: VhdlFile;
    index: number;
  } | null>(null);
  const dragDepthRef = useRef(0);
  const toastTimerRef = useRef<number | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 2200);
  }, []);
  const [activeExerciseId, setActiveExerciseId] = useState<string | null>(null);
  const [exerciseResult, setExerciseResult] = useState<ExerciseCheckResult | null>(null);
  const [solvedExerciseIds, setSolvedExerciseIds] = useState<Set<string>>(() =>
    readSolvedExercises()
  );
  const [jumpTarget, setJumpTarget] = useState<{
    fileName: string;
    line: number;
    seq: number;
  } | null>(null);

  const centerContainerRef = useRef<HTMLDivElement>(null);

  // Persist changes to localStorage
  useEffect(() => {
    try {
      const prev = readSavedState() ?? { projectId: activeProjectId, filesByProject: {} };
      prev.projectId = activeProjectId;
      prev.filesByProject = { ...prev.filesByProject, [activeProjectId]: files };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prev));
    } catch {
      // ignore quota errors
    }
  }, [activeProjectId, files]);

  // Intercept Ctrl+S / Cmd+S to prevent browser "Save Page" dialog
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        try {
          const prev = readSavedState() ?? { projectId: activeProjectId, filesByProject: {} };
          prev.projectId = activeProjectId;
          prev.filesByProject = { ...prev.filesByProject, [activeProjectId]: files };
          localStorage.setItem(STORAGE_KEY, JSON.stringify(prev));
          showToast('Lokal im Browser gespeichert');
        } catch {
          showToast('Speichern fehlgeschlagen');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeProjectId, files, showToast]);

  // Debounced files for elaboration while typing
  const [compiledFiles, setCompiledFiles] = useState<VhdlFile[]>(files);
  useEffect(() => {
    const timer = setTimeout(() => {
      setCompiledFiles(files);
    }, 220);
    return () => clearTimeout(timer);
  }, [files]);

  // Elaborate design files
  const project: ElaboratedProject = useMemo(
    () => elaborateProject(compiledFiles, preferredTopEntity),
    [compiledFiles, preferredTopEntity]
  );

  // Parse XDC constraint files
  const xdcResult = useMemo(() => parseXdcFiles(compiledFiles), [compiledFiles]);

  // Parse simulation testbench files so their warnings/errors show in Diagnostics & Sidebar
  const simDiagnostics = useMemo(
    () =>
      compiledFiles
        .filter((f) => (f.category ?? inferCategoryFromFileName(f.name)) === 'simulation')
        .flatMap((f) => parseVhdlFile(f.content, f.name).diagnostics),
    [compiledFiles]
  );

  const lintDiagnostics = useMemo(() => lintElaboratedProject(project), [project]);

  const combinedDiagnostics = useMemo(
    () => [...project.diagnostics, ...xdcResult.diagnostics, ...simDiagnostics, ...lintDiagnostics],
    [project.diagnostics, xdcResult.diagnostics, simDiagnostics, lintDiagnostics]
  );

  // Simulator instance + reactive tick counter
  const simRef = useRef<VhdlSimulator | null>(null);
  const [simVersion, setSimVersion] = useState(0);

  useEffect(() => {
    setIsPlaying(false);
    setSelectedSampleIndex(null);
    const sim = new VhdlSimulator(project, initMode);
    simRef.current = sim;

    const rootPath = project.rootInstance?.path ?? '';
    setSelectedInstancePath((prev) =>
      project.allInstances.some((i) => i.path === prev) ? prev : rootPath
    );

    const defaults: string[] = [];
    if (project.rootInstance) {
      for (const s of project.rootInstance.signals.values()) {
        if (s.isPort) defaults.push(s.path);
      }
    }
    const fsms = extractFsms(project);
    for (const fsm of fsms) {
      if (!defaults.includes(fsm.stateSignalPath)) {
        defaults.push(fsm.stateSignalPath);
      }
    }
    setWatchedSignals((prev) => {
      const validPrev = prev.filter((p) => project.allSignals.has(p.toLowerCase()));
      return validPrev.length > 0 ? validPrev : defaults.slice(0, 12);
    });

    setSimVersion((v) => v + 1);
  }, [project, initMode]);

  // Auto-clock loop
  useEffect(() => {
    if (!isPlaying) return;
    const ms = Math.max(40, Math.round(1000 / speedHz));
    const timer = setInterval(() => {
      if (simRef.current) {
        simRef.current.stepClock();
        setSelectedSampleIndex(null);
        setSimVersion((v) => v + 1);
      }
    }, ms);
    return () => clearInterval(timer);
  }, [isPlaying, speedHz]);

  const selectedInstance = useMemo(() => {
    return (
      project.allInstances.find((i) => i.path === selectedInstancePath) ??
      project.rootInstance
    );
  }, [project, selectedInstancePath]);

  const schematicGraph = useMemo(() => {
    if (!selectedInstance) return null;
    return buildSchematic(selectedInstance, synthTarget);
  }, [selectedInstance, synthTarget]);

  const fsms = useMemo(() => extractFsms(project), [project]);

  const signalValues = useMemo(() => {
    const sim = simRef.current;
    if (!sim) return new Map<string, VhdlValue>();
    if (selectedSampleIndex !== null) {
      return sim.getSnapshotAt(selectedSampleIndex);
    }
    return sim.getAllCurrentValues();
  }, [simVersion, selectedSampleIndex]);

  // Resizable Drag Handlers
  const startSidebarResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = sidebarWidth;
    const onMove = (ev: MouseEvent) => {
      setSidebarWidth(Math.max(180, Math.min(480, startW + (ev.clientX - startX))));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startEditorSplitResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const container = centerContainerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const onMove = (ev: MouseEvent) => {
      const pct = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 100;
      setEditorWidthPct(Math.max(20, Math.min(80, pct)));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startWaveformResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = waveformHeight;
    const onMove = (ev: MouseEvent) => {
      setWaveformHeight(Math.max(110, Math.min(520, startH + (startY - ev.clientY))));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Transport handlers
  const handleResetSim = useCallback(() => {
    setIsPlaying(false);
    setSelectedSampleIndex(null);
    simRef.current?.reset(initMode);
    setSimVersion((v) => v + 1);
  }, [initMode]);

  const handleHalfStep = useCallback(() => {
    setSelectedSampleIndex(null);
    simRef.current?.stepHalfClock();
    setSimVersion((v) => v + 1);
  }, []);

  const handleStepCycle = useCallback(() => {
    setSelectedSampleIndex(null);
    simRef.current?.stepClock();
    setSimVersion((v) => v + 1);
  }, []);

  const handleRun20 = useCallback(() => {
    setSelectedSampleIndex(null);
    simRef.current?.runCycles(20);
    setSimVersion((v) => v + 1);
  }, []);

  const handleToggleInputBit = useCallback((portName: string) => {
    setSelectedSampleIndex(null);
    simRef.current?.toggleInputBit(portName);
    setSimVersion((v) => v + 1);
  }, []);

  const handleSetInputValue = useCallback((portName: string, val: VhdlValue) => {
    setSelectedSampleIndex(null);
    simRef.current?.setInput(portName, val);
    setSimVersion((v) => v + 1);
  }, []);

  // Testbench Simulation Runner
  const simFiles = useMemo(
    () => files.filter((f) => (f.category ?? inferCategoryFromFileName(f.name)) === 'simulation'),
    [files]
  );

  const applyExternalSimResult = useCallback(
    (res: ReturnType<typeof runTestbenchSimulation>) => {
      if (simRef.current) {
        const mappedSignals = new Map<string, VhdlValue[]>();
        const simKeyMap = new Map<string, string>();
        for (const k of simRef.current.history.signals.keys()) {
          simKeyMap.set(k.toLowerCase(), k);
        }

        const activeRoot = project.rootInstance;
        const dutInst = activeRoot
          ? res.project.allInstances.find(
              (i) =>
                i !== res.project.rootInstance &&
                i.entityName.toLowerCase() === activeRoot.entityName.toLowerCase()
            )
          : undefined;

        for (const [tbPath, arr] of res.simulator.history.signals) {
          if (!activeRoot) continue;
          let relPath: string | null = null;
          if (dutInst && tbPath.toLowerCase().startsWith(dutInst.path.toLowerCase() + '.')) {
            relPath = tbPath.slice(dutInst.path.length + 1);
          } else {
            const parts = tbPath.split('.');
            if (parts.length >= 3) {
              relPath = parts.slice(2).join('.');
            }
          }
          if (relPath) {
            const targetExact = simKeyMap.get((activeRoot.path + '.' + relPath).toLowerCase());
            if (targetExact) {
              mappedSignals.set(targetExact, arr);
            }
          }
        }

        simRef.current.loadExternalRun(
          res.simulator.history.times,
          res.simulator.history.cycles,
          mappedSignals,
          res.logs,
          res.simulator.simTimeNs,
          res.simulator.cycleCount
        );
      }

      setWatchedSignals((prev) => {
        if (prev.length > 0) return prev;
        if (!project.rootInstance) return prev;
        return Array.from(project.rootInstance.signals.values())
          .filter((s) => s.isPort)
          .map((s) => s.path)
          .slice(0, 12);
      });
    },
    [project]
  );

  const handleRunTestbench = useCallback(
    (tbFile?: VhdlFile) => {
      const latestSimFiles = files.filter(
        (f) => (f.category ?? inferCategoryFromFileName(f.name)) === 'simulation'
      );
      const targetTb =
        (tbFile ? latestSimFiles.find((f) => f.id === tbFile.id) ?? tbFile : undefined) ??
        latestSimFiles[0];
      if (!targetTb) return;
      setIsPlaying(false);
      setSelectedSampleIndex(null);
      const designOnly = files.filter(
        (f) => (f.category ?? inferCategoryFromFileName(f.name)) === 'design'
      );
      const res = runTestbenchSimulation(designOnly, targetTb, initMode);
      applyExternalSimResult(res);

      setActiveTab('signals');
      setShowRightPane(true);
      setWaveformCollapsed(false);
      setSimVersion((v) => v + 1);
    },
    [files, initMode, applyExternalSimResult]
  );

  // Lab Exercise Handlers
  const handleStartExercise = useCallback((ex: LabExercise) => {
    setIsPlaying(false);
    setSelectedSampleIndex(null);
    const exFile: VhdlFile = {
      id: `ex_file_${ex.id}`,
      name: ex.fileName,
      category: 'design',
      content: ex.starterCode,
    };
    setActiveProjectId(`exercise_${ex.id}`);
    setFiles([exFile]);
    setCompiledFiles([exFile]);
    setActiveFileId(exFile.id);
    setPreferredTopEntity(ex.entityName);
    setWatchedSignals([]);
    setSelectedInstancePath('');
    setActiveExerciseId(ex.id);
    setExerciseResult(null);
    setActiveTab('exercises');
    setShowEditor(true);
    setShowRightPane(true);
    setViewMode('ide');
  }, []);

  const handleCheckExercise = useCallback(
    (ex: LabExercise) => {
      setIsPlaying(false);
      setSelectedSampleIndex(null);
      const res = evaluateExercise(ex, files);
      setExerciseResult(res);
      applyExternalSimResult(res.runResult);
      setWaveformCollapsed(false);
      setSimVersion((v) => v + 1);

      if (res.allPassed) {
        setSolvedExerciseIds((prev) => {
          const next = new Set(prev);
          next.add(ex.id);
          try {
            localStorage.setItem(SOLVED_EXERCISES_KEY, JSON.stringify(Array.from(next)));
          } catch {
            // ignore storage errors
          }
          return next;
        });
      }
    },
    [files, applyExternalSimResult]
  );

  const handleResetExercise = useCallback((ex: LabExercise) => {
    setIsPlaying(false);
    const exFile: VhdlFile = {
      id: `ex_file_${ex.id}`,
      name: ex.fileName,
      category: 'design',
      content: ex.starterCode,
    };
    setFiles([exFile]);
    setCompiledFiles([exFile]);
    setActiveFileId(exFile.id);
    setExerciseResult(null);
  }, []);

  const handleLoadExerciseSolution = useCallback((ex: LabExercise) => {
    setIsPlaying(false);
    const exFile: VhdlFile = {
      id: `ex_file_${ex.id}`,
      name: ex.fileName,
      category: 'design',
      content: ex.solutionCode,
    };
    setFiles([exFile]);
    setCompiledFiles([exFile]);
    setActiveFileId(exFile.id);
    setExerciseResult(null);
  }, []);

  // Project & File Management
  const handleSelectProject = (id: string, fresh = false) => {
    const loaded = loadProjectById(id, fresh);
    setIsPlaying(false);
    setActiveExerciseId(null);
    setExerciseResult(null);
    setActiveTab((prev) => (prev === 'exercises' ? 'schematic' : prev));
    setActiveProjectId(loaded.projectId);
    setFiles(loaded.files);
    setCompiledFiles(loaded.files);
    const firstDesign =
      loaded.files.find((f) => (f.category ?? inferCategoryFromFileName(f.name)) === 'design') ??
      loaded.files[0];
    setActiveFileId(firstDesign?.id ?? '');
    setPreferredTopEntity(loaded.topEntity);
    setWatchedSignals([]);
    setSelectedInstancePath('');
    setViewMode('ide');
  };

  const handleCreateNewProject = (opts: {
    projectName: string;
    entityName: string;
    target: SynthTarget;
    standard: VhdlStandard;
    board: FpgaBoardId;
    createXdc: boolean;
    createTb: boolean;
  }) => {
    setIsPlaying(false);
    setVhdlStandard(opts.standard);
    setSynthTarget(opts.target);

    const rawEntity = opts.entityName.trim().replace(/[^a-zA-Z0-9_]/g, '_');
    const newFiles: VhdlFile[] = [];

    if (rawEntity) {
      newFiles.push({
        id: `new_design_${Date.now()}`,
        name: `${rawEntity}.vhd`,
        category: 'design',
        content: '',
      });
    }

    const baseName = rawEntity || opts.projectName.replace(/[^a-zA-Z0-9_]/g, '_') || 'projekt';

    if (opts.createXdc) {
      const prefix = opts.board === 'cmod-a7-15t' ? 'cmod_a7' : opts.board;
      newFiles.push({
        id: `new_xdc_${Date.now()}`,
        name: `${prefix}_${baseName}.xdc`,
        category: 'constraint',
        content: '',
      });
    }

    if (opts.createTb) {
      newFiles.push({
        id: `new_tb_${Date.now()}`,
        name: `tb_${baseName}.vhd`,
        category: 'simulation',
        content: '',
      });
    }

    const customId = `custom_${opts.projectName}_${Date.now()}`;
    setActiveExerciseId(null);
    setExerciseResult(null);
    setActiveTab((prev) => (prev === 'exercises' ? 'schematic' : prev));
    setActiveProjectId(customId);
    setFiles(newFiles);
    setCompiledFiles(newFiles);
    setActiveFileId(newFiles[0]?.id ?? '');
    setPreferredTopEntity(rawEntity || undefined);
    setWatchedSignals([]);
    setSelectedInstancePath('');
    setViewMode('ide');
  };

  const handleResetExample = () => {
    const proj = EXAMPLE_PROJECTS.find((p) => p.id === activeProjectId);
    if (!proj) return;
    setIsPlaying(false);
    const fresh = proj.files.map((f) => ({ ...f }));
    setFiles(fresh);
    setCompiledFiles(fresh);
    setActiveFileId(fresh[0]?.id ?? '');
    setPreferredTopEntity(proj.topEntity);
    setWatchedSignals([]);
  };

  const handleChangeFileContent = useCallback((fileId: string, newContent: string) => {
    setFiles((prev) => prev.map((f) => (f.id === fileId ? { ...f, content: newContent } : f)));
  }, []);

  const handleCreateFileFromModal = (opts: {
    name: string;
    content: string;
    category: FileCategory;
  }) => {
    const newFile: VhdlFile = {
      id: `file_${Date.now()}`,
      name: opts.name,
      category: opts.category,
      content: opts.content,
    };
    setFiles((prev) => [...prev, newFile]);
    setActiveFileId(newFile.id);
    setShowEditor(true);
  };

  const handleDeleteFile = (id: string) => {
    const idx = files.findIndex((f) => f.id === id);
    const target = idx >= 0 ? files[idx] : undefined;
    if (target) {
      setDeletedFileUndo({ file: target, index: idx });
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = window.setTimeout(() => setDeletedFileUndo(null), 6000);
    }
    setFiles((prev) => {
      const next = prev.filter((f) => f.id !== id);
      if (activeFileId === id) {
        setActiveFileId(next[0]?.id ?? '');
      }
      return next;
    });
  };

  const handleUndoDeleteFile = () => {
    if (!deletedFileUndo) return;
    const { file, index } = deletedFileUndo;
    setFiles((prev) => {
      if (prev.some((f) => f.id === file.id)) return prev;
      const copy = [...prev];
      copy.splice(Math.min(index, copy.length), 0, file);
      return copy;
    });
    setActiveFileId(file.id);
    setDeletedFileUndo(null);
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
  };

  const handleRenameFile = (id: string, newName: string) => {
    setFiles((prev) => prev.map((f) => (f.id === id ? { ...f, name: newName } : f)));
  };

  const handleGenerateXdcForTop = (board: FpgaBoardId) => {
    if (!project.rootInstance) return;
    const rootPorts = Array.from(project.rootInstance.signals.values()).filter((s) => s.isPort);
    const content = generateXdcTemplate(project.rootInstance.entityName, rootPorts, board);
    const prefix = board === 'cmod-a7-15t' ? 'cmod_a7' : board;
    const fileName = `${prefix}_${project.rootInstance.entityName}.xdc`;
    const existing = files.find((f) => f.name.toLowerCase() === fileName.toLowerCase());
    if (existing) {
      setFiles((prev) =>
        prev.map((f) => (f.id === existing.id ? { ...f, content, category: 'constraint' } : f))
      );
      setActiveFileId(existing.id);
    } else {
      const newFile: VhdlFile = {
        id: `xdc_${Date.now()}`,
        name: fileName,
        category: 'constraint',
        content,
      };
      setFiles((prev) => [...prev, newFile]);
      setActiveFileId(newFile.id);
    }
  };

  const handleImportFiles = useCallback(async (fileList: FileList | File[]) => {
    const supported = Array.from(fileList).filter((file) =>
      /\.(vhdl?|xdc|json)$/i.test(file.name)
    );
    if (supported.length === 0) {
      showToast('Nur .vhd, .vhdl, .xdc oder .json Dateien unterstützt');
      return;
    }
    const imported: VhdlFile[] = [];
    for (const file of supported) {
      const text = await file.text();
      if (file.name.toLowerCase().endsWith('.json')) {
        try {
          const parsed = JSON.parse(text);
          if (Array.isArray(parsed.files)) {
            setIsPlaying(false);
            setActiveExerciseId(null);
            setExerciseResult(null);
            setActiveTab((prev) => (prev === 'exercises' ? 'schematic' : prev));
            setActiveProjectId(`imported_${Date.now()}`);
            setFiles(parsed.files);
            setCompiledFiles(parsed.files);
            setActiveFileId(parsed.files[0]?.id ?? '');
            setPreferredTopEntity(parsed.topEntity);
            setViewMode('ide');
            return;
          }
        } catch {
          // fallback
        }
      } else {
        imported.push({
          id: `imp_${Date.now()}_${file.name}`,
          name: file.name,
          category: inferCategoryFromFileName(file.name),
          content: text,
        });
      }
    }
    if (imported.length >= 2) {
      setIsPlaying(false);
      setActiveExerciseId(null);
      setExerciseResult(null);
      setActiveTab((prev) => (prev === 'exercises' ? 'schematic' : prev));
      setActiveProjectId(`imported_${Date.now()}`);
      setFiles(imported);
      setCompiledFiles(imported);
      setPreferredTopEntity(undefined);
      setWatchedSignals([]);
      setSelectedInstancePath('');
      const topFile = imported.find((f) => /top/i.test(f.name)) ?? imported[0];
      setActiveFileId(topFile.id);
      setViewMode('ide');
    } else if (imported.length === 1) {
      const imp = imported[0];
      setFiles((prev) => {
        const exists = prev.some((f) => f.name.toLowerCase() === imp.name.toLowerCase());
        return exists
          ? prev.map((f) => (f.name.toLowerCase() === imp.name.toLowerCase() ? imp : f))
          : [...prev, imp];
      });
      setPreferredTopEntity(undefined);
      setActiveFileId(imp.id);
      setViewMode('ide');
    }
  }, [showToast]);

  // Global drag & drop for .vhd, .vhdl, .xdc, .json files
  useEffect(() => {
    const hasFiles = (e: DragEvent) =>
      Array.from(e.dataTransfer?.types ?? []).includes('Files');

    const onDragEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepthRef.current += 1;
      setIsDraggingFiles(true);
    };
    const onDragOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
    };
    const onDragLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) {
        setIsDraggingFiles(false);
      }
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepthRef.current = 0;
      setIsDraggingFiles(false);
      if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
        void handleImportFiles(e.dataTransfer.files);
      }
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [handleImportFiles]);

  const downloadBlob = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportJson = () => {
    downloadBlob(
      JSON.stringify({ topEntity: project.topEntity, files }, null, 2),
      `${project.topEntity || 'hka_vhdl_project'}.json`,
      'application/json'
    );
  };

  const handleExportVcd = () => {
    if (!simRef.current) return;
    const vcd = exportToVcd(project, simRef.current.history);
    downloadBlob(vcd, `${project.topEntity || 'simulation'}.vcd`, 'text/plain');
  };

  const handleExportZip = () => {
    downloadProjectZip(files, `${project.topEntity || 'hka_vhdl_project'}_vivado`);
  };

  const handleShareUrl = async (): Promise<boolean> => {
    const hash = encodeProjectShareHash(project.topEntity, files);
    const shareUrl = `${window.location.origin}${window.location.pathname}${hash}`;
    try {
      window.history.replaceState(null, '', hash);
      await navigator.clipboard.writeText(shareUrl);
      return true;
    } catch {
      return false;
    }
  };

  const handleJumpToTime = useCallback((timeNs: number) => {
    const times = simRef.current?.history.times ?? [];
    if (times.length === 0) return;
    let bestIdx = 0;
    let bestDiff = Math.abs(times[0] - timeNs);
    for (let i = 1; i < times.length; i++) {
      const d = Math.abs(times[i] - timeNs);
      if (d < bestDiff) {
        bestDiff = d;
        bestIdx = i;
      }
    }
    setSelectedSampleIndex(bestIdx === times.length - 1 ? null : bestIdx);
    setWaveformCollapsed(false);
  }, []);

  const handleJumpToDiagnostic = (fileName: string, line: number) => {
    const targetFile = files.find((f) => f.name === fileName);
    if (targetFile) {
      setActiveFileId(targetFile.id);
      setShowEditor(true);
      setJumpTarget({ fileName, line, seq: Date.now() });
    }
  };

  const globalOverlays = (
    <>
      {isDraggingFiles && (
        <div className="pointer-events-none fixed inset-0 z-[60] flex items-center justify-center bg-black/65 backdrop-blur-[1px]">
          <div className="rounded-xl border-2 border-dashed border-[#e0a43b] bg-[#12151b]/95 px-8 py-6 text-center shadow-2xl">
            <div className="text-sm font-semibold text-white">
              Dateien zum Importieren ablegen
            </div>
            <div className="mt-1 text-xs text-zinc-400">
              Unterstützt: .vhd, .vhdl, .xdc und Projekt-.json
            </div>
          </div>
        </div>
      )}

      {(toastMsg || deletedFileUndo) && (
        <div className="fixed bottom-4 right-4 z-[55] flex flex-col gap-2">
          {deletedFileUndo && (
            <div className="flex items-center gap-3 rounded-lg border border-[#2a2f3a] bg-[#12151b] px-3.5 py-2 text-xs text-zinc-200 shadow-xl">
              <span>
                Datei <code className="font-mono text-zinc-100">{deletedFileUndo.file.name}</code>{' '}
                gelöscht
              </span>
              <button
                onClick={handleUndoDeleteFile}
                className="rounded border border-[#e0a43b]/60 bg-[#e0a43b]/15 px-2 py-0.5 font-medium text-[#e0a43b] hover:bg-[#e0a43b]/25 transition"
              >
                Rückgängig
              </button>
            </div>
          )}
          {toastMsg && (
            <div className="rounded-lg border border-[#e0a43b]/40 bg-[#12151b] px-3.5 py-2 text-xs text-zinc-100 shadow-xl">
              {toastMsg}
            </div>
          )}
        </div>
      )}
    </>
  );

  if (viewMode === 'dashboard') {
    const knownExample =
      EXAMPLE_PROJECTS.find((p) => p.id === activeProjectId) ??
      EXAMPLE_PROJECTS.find((p) => p.id === savedInit?.projectId);
    const firstDesignName = files
      .find((f) => (f.category ?? inferCategoryFromFileName(f.name)) === 'design')
      ?.name.replace(/\.(vhdl?|xdc)$/i, '');
    const savedDisplayName =
      knownExample?.name ||
      project.topEntity ||
      firstDesignName ||
      'Eigenes Projekt';

    return (
      <>
        <StartDashboard
          examples={EXAMPLE_PROJECTS}
          exercises={LAB_EXERCISES}
          solvedExerciseIds={solvedExerciseIds}
          hasSavedSession={Boolean(savedInit?.projectId || files.length > 0)}
          savedProjectName={savedDisplayName}
          onResumeSaved={() => setViewMode('ide')}
          onSelectExample={(id) => handleSelectProject(id, true)}
          onSelectExercise={handleStartExercise}
          onCreateNewProject={handleCreateNewProject}
          onImportFiles={handleImportFiles}
          onOpenGuide={() => setShowGuideModal(true)}
        />
        {showGuideModal && <GuideModal onClose={() => setShowGuideModal(false)} />}
        {globalOverlays}
      </>
    );
  }

  const activeFile = files.find((f) => f.id === activeFileId) ?? files[0];
  const errorCount = combinedDiagnostics.filter((d) => d.severity === 'error').length;
  const warningCount = combinedDiagnostics.filter((d) => d.severity === 'warning').length;
  const sim = simRef.current;

  const isEditorMaximized = showEditor && !showRightPane;
  const isRightMaximized = showRightPane && !showEditor;

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#0c0e12] text-zinc-100">
      <TopBar
        projects={EXAMPLE_PROJECTS}
        activeProjectId={activeProjectId}
        onSelectProject={(id) => handleSelectProject(id, true)}
        onResetExample={handleResetExample}
        onGoDashboard={() => setViewMode('dashboard')}
        vhdlStandard={vhdlStandard}
        onChangeVhdlStandard={setVhdlStandard}
        target={synthTarget}
        onChangeTarget={setSynthTarget}
        showSidebar={showSidebar}
        onToggleSidebar={() => setShowSidebar((v) => !v)}
        showEditor={showEditor}
        onToggleEditor={() => setShowEditor((v) => !v)}
        showRightPane={showRightPane}
        onToggleRightPane={() => setShowRightPane((v) => !v)}
        waveformCollapsed={waveformCollapsed}
        onToggleWaveform={() => setWaveformCollapsed((c) => !c)}
        topCandidates={project.topCandidates}
        topEntity={project.topEntity}
        onChangeTopEntity={setPreferredTopEntity}
        errorCount={errorCount}
        warningCount={warningCount}
        isPlaying={isPlaying}
        onTogglePlay={() => setIsPlaying((p) => !p)}
        onResetSim={handleResetSim}
        onHalfStep={handleHalfStep}
        onStepCycle={handleStepCycle}
        onRun20={handleRun20}
        hasTestbench={simFiles.length > 0}
        onRunTestbench={() => handleRunTestbench()}
        speedHz={speedHz}
        onChangeSpeedHz={setSpeedHz}
        initMode={initMode}
        onToggleInitMode={() => setInitMode((m) => (m === 'zero' ? 'unknown' : 'zero'))}
        simTimeNs={sim?.simTimeNs ?? 0}
        cycleCount={sim?.cycleCount ?? 0}
        onImportFiles={handleImportFiles}
        onExportJson={handleExportJson}
        onExportVcd={handleExportVcd}
        onExportZip={handleExportZip}
        onShareUrl={handleShareUrl}
        onOpenGuide={() => setShowGuideModal(true)}
      />

      {/* Main Workspace */}
      <div className="flex flex-1 overflow-hidden">
        {showSidebar && (
          <>
            <ProjectSidebar
              width={sidebarWidth}
              files={files}
              activeFileId={activeFile?.id ?? ''}
              onSelectFile={(id) => {
                setActiveFileId(id);
                setShowEditor(true);
              }}
              onOpenAddSource={(cat) => setAddSourceCat(cat)}
              onDeleteFile={handleDeleteFile}
              onRenameFile={handleRenameFile}
              onRunTestbench={handleRunTestbench}
              onCollapseSidebar={() => setShowSidebar(false)}
              diagnostics={combinedDiagnostics}
              rootInstance={project.rootInstance}
              selectedInstancePath={selectedInstance?.path ?? ''}
              onSelectInstance={(path, fileName) => {
                setSelectedInstancePath(path);
                if (fileName) {
                  const f = files.find((x) => x.name === fileName);
                  if (f) setActiveFileId(f.id);
                }
              }}
            />
            {/* Resizable Vertical Splitter: Sidebar | Main */}
            <div
              onMouseDown={startSidebarResize}
              title="Ziehen zum Anpassen der Breite"
              className="w-1 shrink-0 cursor-col-resize bg-[#22262e] hover:bg-[#e0a43b] transition-colors"
            />
          </>
        )}

        {/* Center + Bottom Waveform Column */}
        <div className="flex flex-1 flex-col overflow-hidden">
          <div ref={centerContainerRef} className="flex flex-1 overflow-hidden">
            {/* Left Split: Code Editor */}
            {showEditor && (
              <div
                style={{
                  width: showRightPane ? `${editorWidthPct}%` : '100%',
                }}
                className="min-w-[200px] border-r border-[#22262e] flex flex-col overflow-hidden"
              >
                <VhdlEditor
                  file={activeFile}
                  project={project}
                  vhdlStandard={vhdlStandard}
                  onChangeContent={handleChangeFileContent}
                  diagnostics={combinedDiagnostics}
                  onJumpToDiagnostic={handleJumpToDiagnostic}
                  jumpTarget={jumpTarget}
                  isMaximized={isEditorMaximized}
                  onToggleMaximize={() => {
                    if (isEditorMaximized) {
                      setShowRightPane(true);
                    } else {
                      setShowRightPane(false);
                    }
                  }}
                  onCollapseEditor={() => {
                    setShowEditor(false);
                    if (!showRightPane) setShowRightPane(true);
                  }}
                />
              </div>
            )}

            {/* Resizable Splitter: Editor | Synthese */}
            {showEditor && showRightPane && (
              <div
                onMouseDown={startEditorSplitResize}
                title="Ziehen zum Vergrößern/Verkleinern"
                className="w-1 shrink-0 cursor-col-resize bg-[#22262e] hover:bg-[#e0a43b] transition-colors"
              />
            )}

            {/* Right Split: Tabbed Visualizers */}
            {showRightPane && (
              <div className="flex-1 flex flex-col overflow-hidden min-w-[240px]">
                <div className="flex h-9 shrink-0 items-center justify-between border-b border-[#22262e] bg-[#12151b] px-2 text-xs select-none">
                  <div className="flex items-center gap-1 overflow-x-auto">
                    <button
                      onClick={() => setActiveTab('schematic')}
                      className={`flex items-center gap-1.5 rounded px-2.5 py-1 font-medium transition shrink-0 ${
                        activeTab === 'schematic'
                          ? 'bg-[#1a1e27] text-zinc-100 border border-[#e0a43b]/60'
                          : 'text-zinc-400 hover:bg-[#181c24] hover:text-zinc-200'
                      }`}
                    >
                      <Network className="h-3.5 w-3.5 text-[#e0a43b]" />
                      <span>Schaltplan</span>
                    </button>

                    <button
                      onClick={() => setActiveTab('fsm')}
                      className={`flex items-center gap-1.5 rounded px-2 py-1 font-medium transition shrink-0 ${
                        activeTab === 'fsm'
                          ? 'bg-[#1a1e27] text-zinc-100 border border-[#e0a43b]/60'
                          : 'text-zinc-400 hover:bg-[#181c24] hover:text-zinc-200'
                      }`}
                    >
                      <GitBranch className="h-3.5 w-3.5 text-[#e0a43b]" />
                      <span>FSM ({fsms.length})</span>
                    </button>

                    <button
                      onClick={() => setActiveTab('board')}
                      className={`flex items-center gap-1.5 rounded px-2 py-1 font-medium transition shrink-0 ${
                        activeTab === 'board'
                          ? 'bg-[#1a1e27] text-zinc-100 border border-[#e0a43b]/60'
                          : 'text-zinc-400 hover:bg-[#181c24] hover:text-zinc-200'
                      }`}
                    >
                      <Cpu className="h-3.5 w-3.5 text-[#e0a43b]" />
                      <span>Board</span>
                    </button>

                    <button
                      onClick={() => setActiveTab('constraints')}
                      className={`flex items-center gap-1.5 rounded px-2 py-1 font-medium transition shrink-0 ${
                        activeTab === 'constraints'
                          ? 'bg-[#1a1e27] text-zinc-100 border border-[#e0a43b]/60'
                          : 'text-zinc-400 hover:bg-[#181c24] hover:text-zinc-200'
                      }`}
                    >
                      <MapPin className="h-3.5 w-3.5 text-[#e0a43b]" />
                      <span>XDC ({xdcResult.pinConstraints.length})</span>
                    </button>

                    <button
                      onClick={() => setActiveTab('signals')}
                      className={`flex items-center gap-1.5 rounded px-2 py-1 font-medium transition shrink-0 ${
                        activeTab === 'signals'
                          ? 'bg-[#1a1e27] text-zinc-100 border border-[#e0a43b]/60'
                          : 'text-zinc-400 hover:bg-[#181c24] hover:text-zinc-200'
                      }`}
                    >
                      <Table2 className="h-3.5 w-3.5 text-[#e0a43b]" />
                      <span>Signale</span>
                    </button>

                    <button
                      onClick={() => setActiveTab('truthtable')}
                      className={`flex items-center gap-1.5 rounded px-2 py-1 font-medium transition shrink-0 ${
                        activeTab === 'truthtable'
                          ? 'bg-[#1a1e27] text-zinc-100 border border-[#e0a43b]/60'
                          : 'text-zinc-400 hover:bg-[#181c24] hover:text-zinc-200'
                      }`}
                    >
                      <TableProperties className="h-3.5 w-3.5 text-[#e0a43b]" />
                      <span>Tabelle</span>
                    </button>

                    {activeExerciseId && (
                      <button
                        onClick={() => setActiveTab('exercises')}
                        className={`flex items-center gap-1.5 rounded px-2 py-1 font-medium transition shrink-0 ${
                          activeTab === 'exercises'
                            ? 'bg-[#1a1e27] text-zinc-100 border border-[#e0a43b]/60'
                            : 'text-zinc-400 hover:bg-[#181c24] hover:text-zinc-200'
                        }`}
                      >
                        <GraduationCap className="h-3.5 w-3.5 text-[#e0a43b]" />
                        <span>Aufgabe</span>
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1 pl-2 shrink-0">
                    <button
                      onClick={() => {
                        if (isRightMaximized) {
                          setShowEditor(true);
                        } else {
                          setShowEditor(false);
                        }
                      }}
                      title={
                        isRightMaximized
                          ? 'Split-Ansicht wiederherstellen'
                          : 'Synthese-Fenster maximieren'
                      }
                      className="rounded p-1 text-zinc-400 hover:bg-[#1a1e27] hover:text-white transition"
                    >
                      {isRightMaximized ? (
                        <Minimize2 className="h-3.5 w-3.5 text-[#e0a43b]" />
                      ) : (
                        <Maximize2 className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <button
                      onClick={() => {
                        setShowRightPane(false);
                        if (!showEditor) setShowEditor(true);
                      }}
                      title="Synthese-Fenster einklappen"
                      className="rounded p-1 text-zinc-400 hover:bg-[#1a1e27] hover:text-white transition"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="flex-1 overflow-hidden">
                  {activeTab === 'schematic' && (
                    <SchematicView
                      graph={schematicGraph}
                      instance={selectedInstance}
                      signalValues={signalValues}
                      isRootInstance={selectedInstance?.path === project.rootInstance?.path}
                      target={synthTarget}
                      onChangeTarget={setSynthTarget}
                      onDrillDown={(childPath) => setSelectedInstancePath(childPath)}
                      onNavigateBreadcrumb={(path) => setSelectedInstancePath(path)}
                      onToggleInputBit={handleToggleInputBit}
                      onSetInputValue={handleSetInputValue}
                      isMaximized={isRightMaximized}
                      onToggleMaximize={() => setShowEditor((v) => !v)}
                    />
                  )}

                  {activeTab === 'fsm' && (
                    <FsmView
                      fsms={fsms}
                      signalValues={signalValues}
                      selectedInstancePath={selectedInstance?.path ?? ''}
                    />
                  )}

                  {activeTab === 'board' && (
                    <VirtualBoardView
                      rootInstance={project.rootInstance}
                      signalValues={signalValues}
                      cycleCount={sim?.cycleCount ?? 0}
                      pinConstraints={xdcResult.pinConstraints}
                      isActiveTab={viewMode === 'ide' && activeTab === 'board' && showRightPane}
                      onToggleInputBit={handleToggleInputBit}
                      onSetInputValue={handleSetInputValue}
                      onStepClock={handleStepCycle}
                    />
                  )}

                  {activeTab === 'constraints' && (
                    <ConstraintsView
                      rootInstance={project.rootInstance}
                      pinConstraints={xdcResult.pinConstraints}
                      clockConstraints={xdcResult.clockConstraints}
                      onGenerateXdc={handleGenerateXdcForTop}
                    />
                  )}

                  {activeTab === 'signals' && (
                    <SignalsConsoleView
                      project={project}
                      selectedInstance={selectedInstance}
                      signalValues={signalValues}
                      logs={sim?.logs ?? []}
                      onJumpToTime={handleJumpToTime}
                    />
                  )}

                  {activeTab === 'truthtable' && (
                    <TruthTableView
                      project={project}
                      onApplyInputs={(inputs) => {
                        setSelectedSampleIndex(null);
                        for (const item of inputs) {
                          simRef.current?.setInput(item.portName, item.value);
                        }
                        setSimVersion((v) => v + 1);
                      }}
                    />
                  )}

                  {activeTab === 'exercises' && activeExerciseId && (
                    <ExerciseView
                      exercises={LAB_EXERCISES}
                      activeExerciseId={activeExerciseId}
                      solvedIds={solvedExerciseIds}
                      checkResult={exerciseResult}
                      onSelectExercise={handleStartExercise}
                      onCheckSolution={handleCheckExercise}
                      onResetExercise={handleResetExercise}
                      onLoadSolution={handleLoadExerciseSolution}
                    />
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Resizable Horizontal Splitter above Waveform */}
          {!waveformCollapsed && (
            <div
              onMouseDown={startWaveformResize}
              title="Ziehen zum Anpassen der Waveform-Höhe"
              className="h-1 shrink-0 cursor-row-resize bg-[#22262e] hover:bg-[#e0a43b] transition-colors"
            />
          )}

          {/* Bottom Waveform Analyzer */}
          <WaveformView
            project={project}
            history={sim?.history ?? { times: [], cycles: [], signals: new Map() }}
            watchedSignals={watchedSignals}
            onToggleWatch={(sigPath) => {
              setWatchedSignals((prev) =>
                prev.includes(sigPath)
                  ? prev.filter((p) => p !== sigPath)
                  : [...prev, sigPath]
              );
            }}
            selectedSampleIndex={selectedSampleIndex}
            onSelectSample={setSelectedSampleIndex}
            onClearHistory={() => {
              handleResetSim();
            }}
            collapsed={waveformCollapsed}
            onToggleCollapse={() => setWaveformCollapsed((c) => !c)}
            height={waveformHeight}
          />
        </div>
      </div>

      {/* Add Sources Modal */}
      {addSourceCat && (
        <AddSourceModal
          initialCategory={addSourceCat}
          vhdlStandard={vhdlStandard}
          rootInstance={project.rootInstance}
          topCandidates={project.topCandidates}
          onClose={() => setAddSourceCat(null)}
          onCreateFile={handleCreateFileFromModal}
        />
      )}

      {showGuideModal && <GuideModal onClose={() => setShowGuideModal(false)} />}
      {globalOverlays}
    </div>
  );
}

export default App;
