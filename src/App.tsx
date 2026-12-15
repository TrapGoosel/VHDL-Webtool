import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Cpu,
  GitBranch,
  MapPin,
  Maximize2,
  Minimize2,
  Network,
  Table2,
  X,
} from 'lucide-react';
import { EXAMPLE_PROJECTS } from './examples/projects';
import { elaborateProject } from './vhdl/elaborator';
import { extractFsms } from './vhdl/fsmExtractor';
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
import { generateXdcTemplate, parseXdcFiles } from './vhdl/xdc';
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

type CenterTab = 'schematic' | 'fsm' | 'board' | 'constraints' | 'signals';

const STORAGE_KEY = 'hka_vhdl_studio_v2';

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
  const savedInit = useMemo(() => readSavedState(), []);
  const initial = useMemo(
    () => loadProjectById(savedInit?.projectId ?? EXAMPLE_PROJECTS[0].id),
    [savedInit]
  );

  // Start on the HKA Dashboard so the user can pick what to do
  const [viewMode, setViewMode] = useState<'dashboard' | 'ide'>('dashboard');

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

  const combinedDiagnostics = useMemo(
    () => [...project.diagnostics, ...xdcResult.diagnostics, ...simDiagnostics],
    [project.diagnostics, xdcResult.diagnostics, simDiagnostics]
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

      setActiveTab('signals');
      setShowRightPane(true);
      setWaveformCollapsed(false);
      setSimVersion((v) => v + 1);
    },
    [files, project, initMode]
  );

  // Project & File Management
  const handleSelectProject = (id: string, fresh = false) => {
    const loaded = loadProjectById(id, fresh);
    setIsPlaying(false);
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
    board: 'basys3' | 'nexys-a7';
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
      newFiles.push({
        id: `new_xdc_${Date.now()}`,
        name: `${opts.board}_${baseName}.xdc`,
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
    setFiles((prev) => {
      const next = prev.filter((f) => f.id !== id);
      if (activeFileId === id) {
        setActiveFileId(next[0]?.id ?? '');
      }
      return next;
    });
  };

  const handleRenameFile = (id: string, newName: string) => {
    setFiles((prev) => prev.map((f) => (f.id === id ? { ...f, name: newName } : f)));
  };

  const handleGenerateXdcForTop = (board: 'basys3' | 'nexys-a7') => {
    if (!project.rootInstance) return;
    const rootPorts = Array.from(project.rootInstance.signals.values()).filter((s) => s.isPort);
    const content = generateXdcTemplate(project.rootInstance.entityName, rootPorts, board);
    const fileName = `${board}_${project.rootInstance.entityName}.xdc`;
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

  const handleImportFiles = async (fileList: FileList) => {
    const imported: VhdlFile[] = [];
    for (const file of Array.from(fileList)) {
      const text = await file.text();
      if (file.name.endsWith('.json')) {
        try {
          const parsed = JSON.parse(text);
          if (Array.isArray(parsed.files)) {
            setIsPlaying(false);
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
  };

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

  const handleJumpToDiagnostic = (fileName: string, line: number) => {
    const targetFile = files.find((f) => f.name === fileName);
    if (targetFile) {
      setActiveFileId(targetFile.id);
      setShowEditor(true);
      setJumpTarget({ fileName, line, seq: Date.now() });
    }
  };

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
      <StartDashboard
        examples={EXAMPLE_PROJECTS}
        hasSavedSession={Boolean(savedInit?.projectId || files.length > 0)}
        savedProjectName={savedDisplayName}
        onResumeSaved={() => setViewMode('ide')}
        onSelectExample={(id) => handleSelectProject(id, true)}
        onCreateNewProject={handleCreateNewProject}
        onImportFiles={handleImportFiles}
      />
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
                      <span>Schaltplan (RTL)</span>
                    </button>

                    <button
                      onClick={() => setActiveTab('fsm')}
                      className={`flex items-center gap-1.5 rounded px-2.5 py-1 font-medium transition shrink-0 ${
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
                      className={`flex items-center gap-1.5 rounded px-2.5 py-1 font-medium transition shrink-0 ${
                        activeTab === 'board'
                          ? 'bg-[#1a1e27] text-zinc-100 border border-[#e0a43b]/60'
                          : 'text-zinc-400 hover:bg-[#181c24] hover:text-zinc-200'
                      }`}
                    >
                      <Cpu className="h-3.5 w-3.5 text-[#e0a43b]" />
                      <span>Virtuelles Board</span>
                    </button>

                    <button
                      onClick={() => setActiveTab('constraints')}
                      className={`flex items-center gap-1.5 rounded px-2.5 py-1 font-medium transition shrink-0 ${
                        activeTab === 'constraints'
                          ? 'bg-[#1a1e27] text-zinc-100 border border-[#e0a43b]/60'
                          : 'text-zinc-400 hover:bg-[#181c24] hover:text-zinc-200'
                      }`}
                    >
                      <MapPin className="h-3.5 w-3.5 text-[#e0a43b]" />
                      <span>Constraints ({xdcResult.pinConstraints.length})</span>
                    </button>

                    <button
                      onClick={() => setActiveTab('signals')}
                      className={`flex items-center gap-1.5 rounded px-2.5 py-1 font-medium transition shrink-0 ${
                        activeTab === 'signals'
                          ? 'bg-[#1a1e27] text-zinc-100 border border-[#e0a43b]/60'
                          : 'text-zinc-400 hover:bg-[#181c24] hover:text-zinc-200'
                      }`}
                    >
                      <Table2 className="h-3.5 w-3.5 text-[#e0a43b]" />
                      <span>Signale &amp; Konsole</span>
                    </button>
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
    </div>
  );
}

export default App;
