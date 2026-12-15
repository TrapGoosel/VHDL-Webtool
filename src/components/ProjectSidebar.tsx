import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Cpu,
  FileCode2,
  FlaskConical,
  FolderTree,
  MapPin,
  PanelLeftClose,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  Diagnostic,
  ElaboratedInstance,
  FileCategory,
  VhdlFile,
} from '../vhdl/types';

interface ProjectSidebarProps {
  width: number;
  files: VhdlFile[];
  activeFileId: string;
  onSelectFile: (id: string) => void;
  onOpenAddSource: (category: FileCategory) => void;
  onDeleteFile: (id: string) => void;
  onRenameFile: (id: string, newName: string) => void;
  onRunTestbench: (tbFile: VhdlFile) => void;
  onCollapseSidebar: () => void;
  diagnostics: Diagnostic[];
  rootInstance: ElaboratedInstance | null;
  selectedInstancePath: string;
  onSelectInstance: (path: string, fileName?: string) => void;
}

const HierarchyNode: React.FC<{
  instance: ElaboratedInstance;
  depth: number;
  selectedPath: string;
  onSelect: (path: string, fileName?: string) => void;
}> = ({ instance, depth, selectedPath, onSelect }) => {
  const [expanded, setExpanded] = useState(true);
  const hasChildren = instance.children.length > 0;
  const isSelected = instance.path === selectedPath;

  return (
    <div>
      <div
        onClick={() => onSelect(instance.path, instance.fileName)}
        style={{ paddingLeft: `${8 + depth * 11}px` }}
        className={`flex items-center gap-1.5 py-1 pr-2 text-xs cursor-pointer rounded transition ${
          isSelected
            ? 'bg-[#1a1e27] text-zinc-100 border-l-2 border-[#e0a43b]'
            : 'text-zinc-400 hover:bg-[#161a22] hover:text-zinc-200'
        }`}
      >
        {hasChildren ? (
          <button
            onClick={(e) => {
              e.stopPropagation();
              setExpanded((v) => !v);
            }}
            className="p-0.5 text-zinc-500 hover:text-white"
          >
            {expanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
          </button>
        ) : (
          <span className="w-4 inline-block" />
        )}
        <Cpu className={`h-3 w-3 shrink-0 ${isSelected ? 'text-[#e0a43b]' : 'text-zinc-500'}`} />
        <span className="truncate font-mono text-[11px] font-medium">{instance.instanceName}</span>
        <span className="ml-auto text-[10px] text-zinc-500 truncate">{instance.entityName}</span>
      </div>
      {hasChildren &&
        expanded &&
        instance.children.map((child) => (
          <HierarchyNode
            key={child.path}
            instance={child}
            depth={depth + 1}
            selectedPath={selectedPath}
            onSelect={onSelect}
          />
        ))}
    </div>
  );
};

export const ProjectSidebar: React.FC<ProjectSidebarProps> = ({
  width,
  files,
  activeFileId,
  onSelectFile,
  onOpenAddSource,
  onDeleteFile,
  onRenameFile,
  onRunTestbench,
  onCollapseSidebar,
  diagnostics,
  rootInstance,
  selectedInstancePath,
  onSelectInstance,
}) => {
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameVal, setRenameVal] = useState('');
  const [openDesign, setOpenDesign] = useState(true);
  const [openConstraints, setOpenConstraints] = useState(true);
  const [openSim, setOpenSim] = useState(true);
  const [openHierarchy, setOpenHierarchy] = useState(true);

  const getCategory = (f: VhdlFile): FileCategory => {
    if (f.category) return f.category;
    if (f.name.toLowerCase().endsWith('.xdc')) return 'constraint';
    return 'design';
  };

  const designFiles = files.filter((f) => getCategory(f) === 'design');
  const constraintFiles = files.filter((f) => getCategory(f) === 'constraint');
  const simFiles = files.filter((f) => getCategory(f) === 'simulation');

  const renderFileRow = (f: VhdlFile, cat: FileCategory) => {
    const isActive = f.id === activeFileId;
    const fileErrors = diagnostics.filter(
      (d) => d.file === f.name && d.severity === 'error'
    ).length;

    const Icon =
      cat === 'constraint' ? MapPin : cat === 'simulation' ? FlaskConical : FileCode2;
    const iconColor =
      fileErrors > 0
        ? 'text-rose-400'
        : isActive
          ? 'text-[#e0a43b]'
          : 'text-zinc-500';

    return (
      <div
        key={f.id}
        onClick={() => onSelectFile(f.id)}
        onDoubleClick={() => {
          setRenamingId(f.id);
          setRenameVal(f.name);
        }}
        className={`group flex items-center gap-1.5 rounded px-2 py-1 text-xs cursor-pointer transition ${
          isActive
            ? 'bg-[#1a1e27] text-zinc-100 border-l-2 border-[#e0a43b]'
            : 'text-zinc-400 hover:bg-[#161a22] hover:text-zinc-200'
        }`}
      >
        <Icon className={`h-3.5 w-3.5 shrink-0 ${iconColor}`} />
        {renamingId === f.id ? (
          <input
            autoFocus
            value={renameVal}
            onChange={(e) => setRenameVal(e.target.value)}
            onBlur={() => {
              if (renameVal.trim()) onRenameFile(f.id, renameVal.trim());
              setRenamingId(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                if (renameVal.trim()) onRenameFile(f.id, renameVal.trim());
                setRenamingId(null);
              } else if (e.key === 'Escape') {
                setRenamingId(null);
              }
            }}
            onClick={(e) => e.stopPropagation()}
            className="w-full rounded border border-[#e0a43b] bg-[#0c0e12] px-1 py-0.5 font-mono text-[11px] text-white focus:outline-none"
          />
        ) : (
          <span className="truncate font-mono text-[11px]">{f.name}</span>
        )}

        {fileErrors > 0 && (
          <span className="ml-auto rounded bg-rose-500/20 px-1.5 text-[10px] font-semibold text-rose-300">
            {fileErrors}
          </span>
        )}

        <div className="ml-auto flex items-center gap-0.5">
          {cat === 'simulation' && renamingId !== f.id && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onRunTestbench(f);
              }}
              title="Testbench ausführen"
              className="rounded border border-[#2a2f3a] bg-[#181c24] px-1.5 py-0.5 text-[10px] text-zinc-200 hover:border-[#e0a43b]/60 flex items-center gap-0.5"
            >
              <Play className="h-2.5 w-2.5 text-[#e0a43b]" />
              <span>Run</span>
            </button>
          )}
          {renamingId !== f.id && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onDeleteFile(f.id);
              }}
              title="Datei löschen"
              className="opacity-0 group-hover:opacity-100 rounded p-0.5 text-zinc-500 hover:bg-rose-500/20 hover:text-rose-300 transition"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <aside
      style={{ width }}
      className="flex shrink-0 flex-col border-r border-[#22262e] bg-[#101318] select-none overflow-hidden"
    >
      {/* Header */}
      <div className="flex h-8 shrink-0 items-center justify-between border-b border-[#22262e] bg-[#12151b] px-2.5">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
          Sources
        </span>
        <div className="flex items-center gap-1">
          <button
            onClick={() => onOpenAddSource('design')}
            title="Datei hinzufügen (Design / Constraints / Simulation)"
            className="flex items-center gap-1 rounded border border-[#2a2f3a] bg-[#181c24] px-1.5 py-0.5 text-[10px] font-medium text-zinc-200 hover:border-[#e0a43b]/70 transition"
          >
            <Plus className="h-3 w-3 text-[#e0a43b]" />
            <span>Add</span>
          </button>
          <button
            onClick={onCollapseSidebar}
            title="Sources einklappen"
            className="rounded p-1 text-zinc-500 hover:bg-[#1a1e27] hover:text-zinc-200 transition"
          >
            <PanelLeftClose className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Vivado Sources Tree */}
      <div className="flex-1 overflow-y-auto p-1.5 space-y-2">
        {/* 1. Design Sources */}
        <div>
          <div className="flex items-center justify-between px-1 py-1 text-[11px] font-medium text-zinc-300">
            <button
              onClick={() => setOpenDesign((v) => !v)}
              className="flex items-center gap-1 hover:text-white"
            >
              {openDesign ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
              <span>Design Sources ({designFiles.length})</span>
            </button>
            <button
              onClick={() => onOpenAddSource('design')}
              title="Neues Design-Modul"
              className="rounded p-0.5 text-zinc-500 hover:bg-[#1a1e27] hover:text-zinc-200"
            >
              <Plus className="h-3 w-3" />
            </button>
          </div>
          {openDesign && (
            <div className="pl-2 space-y-0.5">
              {designFiles.length === 0 ? (
                <div className="px-2 py-1 text-[10px] text-zinc-600">Keine Design-Datei</div>
              ) : (
                designFiles.map((f) => renderFileRow(f, 'design'))
              )}
            </div>
          )}
        </div>

        {/* 2. Constraints */}
        <div>
          <div className="flex items-center justify-between px-1 py-1 text-[11px] font-medium text-zinc-300">
            <button
              onClick={() => setOpenConstraints((v) => !v)}
              className="flex items-center gap-1 hover:text-white"
            >
              {openConstraints ? (
                <ChevronDown className="h-3 w-3" />
              ) : (
                <ChevronRight className="h-3 w-3" />
              )}
              <span>Constraints ({constraintFiles.length})</span>
            </button>
            <button
              onClick={() => onOpenAddSource('constraint')}
              title="Neue XDC-Datei"
              className="rounded p-0.5 text-zinc-500 hover:bg-[#1a1e27] hover:text-zinc-200"
            >
              <Plus className="h-3 w-3" />
            </button>
          </div>
          {openConstraints && (
            <div className="pl-2 space-y-0.5">
              {constraintFiles.length === 0 ? (
                <div className="px-2 py-1 text-[10px] text-zinc-600">Keine XDC-Datei</div>
              ) : (
                constraintFiles.map((f) => renderFileRow(f, 'constraint'))
              )}
            </div>
          )}
        </div>

        {/* 3. Simulation Sources */}
        <div>
          <div className="flex items-center justify-between px-1 py-1 text-[11px] font-medium text-zinc-300">
            <button
              onClick={() => setOpenSim((v) => !v)}
              className="flex items-center gap-1 hover:text-white"
            >
              {openSim ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
              <span>Simulation Sources ({simFiles.length})</span>
            </button>
            <button
              onClick={() => onOpenAddSource('simulation')}
              title="Neue Testbench"
              className="rounded p-0.5 text-zinc-500 hover:bg-[#1a1e27] hover:text-zinc-200"
            >
              <Plus className="h-3 w-3" />
            </button>
          </div>
          {openSim && (
            <div className="pl-2 space-y-0.5">
              {simFiles.length === 0 ? (
                <div className="px-2 py-1 text-[10px] text-zinc-600">Keine Testbench</div>
              ) : (
                simFiles.map((f) => renderFileRow(f, 'simulation'))
              )}
            </div>
          )}
        </div>

        {/* 4. Elaborated Hierarchy */}
        <div className="border-t border-[#22262e] pt-1.5">
          <button
            onClick={() => setOpenHierarchy((v) => !v)}
            className="flex w-full items-center gap-1 px-1 py-1 text-[11px] font-medium text-zinc-300 hover:text-white"
          >
            {openHierarchy ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
            <FolderTree className="h-3 w-3 text-zinc-400" />
            <span>Hierarchie</span>
          </button>
          {openHierarchy && (
            <div className="mt-0.5">
              {rootInstance ? (
                <HierarchyNode
                  instance={rootInstance}
                  depth={0}
                  selectedPath={selectedInstancePath}
                  onSelect={onSelectInstance}
                />
              ) : (
                <div className="px-2 py-1 text-[10px] text-zinc-600">
                  Keine elaborierte Entity gefunden.
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
};
