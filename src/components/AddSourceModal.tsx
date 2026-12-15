import React, { useMemo, useState } from 'react';
import { FileCode2, FlaskConical, MapPin, Plus, Trash2, X } from 'lucide-react';
import {
  ElaboratedInstance,
  FileCategory,
  PortDirection,
  VhdlStandard,
} from '../vhdl/types';
import { DesignPortDraft, generateDesignVhdl, generateTestbenchVhdl } from '../vhdl/testbench';
import { FpgaBoardId, generateXdcTemplate } from '../vhdl/xdc';

interface AddSourceModalProps {
  initialCategory: FileCategory;
  vhdlStandard: VhdlStandard;
  rootInstance: ElaboratedInstance | null;
  topCandidates: string[];
  onClose: () => void;
  onCreateFile: (opts: { name: string; content: string; category: FileCategory }) => void;
}

export const AddSourceModal: React.FC<AddSourceModalProps> = ({
  initialCategory,
  vhdlStandard,
  rootInstance,
  topCandidates,
  onClose,
  onCreateFile,
}) => {
  const [category, setCategory] = useState<FileCategory>(initialCategory);

  // Design source state
  const [entityName, setEntityName] = useState('');
  const [archName, setArchName] = useState('Behavioral');
  const [ports, setPorts] = useState<DesignPortDraft[]>([
    { name: '', direction: 'in', isBus: false, msb: 3, lsb: 0 },
  ]);

  // Constraint source state
  const [xdcFileName, setXdcFileName] = useState(
    `cmod_a7_${rootInstance?.entityName ?? 'constraints'}.xdc`
  );
  const [board, setBoard] = useState<FpgaBoardId>('cmod-a7-15t');
  const [autoMapXdc, setAutoMapXdc] = useState(true);

  // Simulation source state
  const [tbName, setTbName] = useState(`tb_${rootInstance?.entityName ?? 'modul'}`);
  const [dutEntity, setDutEntity] = useState(
    rootInstance?.entityName ?? topCandidates[0] ?? 'top_level'
  );

  const previewContent = useMemo(() => {
    if (category === 'design') {
      return generateDesignVhdl({
        entityName,
        archName,
        standard: vhdlStandard,
        ports,
      });
    }
    if (category === 'constraint') {
      if (!autoMapXdc || !rootInstance) {
        if (board === 'cmod-a7-15t') {
          return `## Xilinx 7-Series Constraints (Digilent Cmod A7-15T - xc7a15tcpg236-1)\n## set_property -dict { PACKAGE_PIN L17 IOSTANDARD LVCMOS33 } [get_ports { clk }]\n`;
        }
        return `## Xilinx 7-Series Constraints (${board === 'basys3' ? 'Basys 3 - xc7a35tcpg236-1' : 'Nexys A7 - xc7a100tcsg324-1'})\n## set_property -dict { PACKAGE_PIN W5 IOSTANDARD LVCMOS33 } [get_ports { clk }]\n`;
      }
      const rootPorts = Array.from(rootInstance.signals.values()).filter((s) => s.isPort);
      return generateXdcTemplate(rootInstance.entityName, rootPorts, board);
    }
    // simulation
    const rootPorts = rootInstance
      ? Array.from(rootInstance.signals.values())
          .filter((s) => s.isPort)
          .map((p) => ({
            name: p.name,
            direction: p.direction ?? ('in' as PortDirection),
            width: p.type.kind === 'vector' ? p.type.high - p.type.low + 1 : 1,
            high: p.type.kind === 'vector' ? p.type.high : 0,
            low: p.type.kind === 'vector' ? p.type.low : 0,
            dir: p.type.kind === 'vector' ? p.type.dir : ('downto' as const),
            isClock: p.isClock,
          }))
      : [];
    return generateTestbenchVhdl({
      tbName,
      dutEntityName: dutEntity,
      ports: rootPorts,
    });
  }, [category, entityName, archName, vhdlStandard, ports, board, autoMapXdc, rootInstance, tbName, dutEntity]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (category === 'design') {
      const clean = (entityName.trim() || 'mein_modul').replace(/[^a-zA-Z0-9_]/g, '_');
      onCreateFile({ name: `${clean}.vhd`, content: previewContent, category: 'design' });
    } else if (category === 'constraint') {
      const clean = xdcFileName.trim() || 'constraints.xdc';
      onCreateFile({
        name: clean.endsWith('.xdc') ? clean : `${clean}.xdc`,
        content: previewContent,
        category: 'constraint',
      });
    } else {
      const clean = (tbName.trim() || 'tb_modul').replace(/[^a-zA-Z0-9_]/g, '_');
      onCreateFile({
        name: clean.endsWith('.vhd') ? clean : `${clean}.vhd`,
        content: previewContent,
        category: 'simulation',
      });
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-[#2a2f3a] bg-[#12151b] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#22262e] bg-[#0c0e12] px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">
              Add Sources - Vivado-Assistent (Labor Digitaltechnik HKA)
            </h2>
            <p className="text-[11px] text-zinc-400">
              Design-Quelle, Xilinx Constraints (.xdc) oder VHDL-2008 Testbench automatisch generieren
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-zinc-400 hover:bg-[#1e222b] hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-y-auto p-4 space-y-4 text-xs">
          {/* Step 1: Category Selection */}
          <div className="grid grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={() => setCategory('design')}
              className={`flex items-center gap-2 rounded-lg border p-2.5 text-left transition ${
                category === 'design'
                  ? 'border-[#e0a43b]/70 bg-[#e0a43b]/12 text-zinc-100'
                  : 'border-[#22262e] bg-[#0c0e12] text-zinc-400 hover:border-[#2a2f3a] hover:text-zinc-200'
              }`}
            >
              <FileCode2
                className={`h-4 w-4 shrink-0 ${
                  category === 'design' ? 'text-[#e0a43b]' : 'text-zinc-400'
                }`}
              />
              <div>
                <div className="font-semibold">Design Sources</div>
                <div className="text-[10px] text-zinc-400">VHDL-Modul (.vhd)</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setCategory('constraint')}
              className={`flex items-center gap-2 rounded-lg border p-2.5 text-left transition ${
                category === 'constraint'
                  ? 'border-[#e0a43b]/70 bg-[#e0a43b]/12 text-zinc-100'
                  : 'border-[#22262e] bg-[#0c0e12] text-zinc-400 hover:border-[#2a2f3a] hover:text-zinc-200'
              }`}
            >
              <MapPin
                className={`h-4 w-4 shrink-0 ${
                  category === 'constraint' ? 'text-[#e0a43b]' : 'text-zinc-400'
                }`}
              />
              <div>
                <div className="font-semibold">Constraints</div>
                <div className="text-[10px] text-zinc-400">Xilinx 7-Series (.xdc)</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setCategory('simulation')}
              className={`flex items-center gap-2 rounded-lg border p-2.5 text-left transition ${
                category === 'simulation'
                  ? 'border-[#e0a43b]/70 bg-[#e0a43b]/12 text-zinc-100'
                  : 'border-[#22262e] bg-[#0c0e12] text-zinc-400 hover:border-[#2a2f3a] hover:text-zinc-200'
              }`}
            >
              <FlaskConical
                className={`h-4 w-4 shrink-0 ${
                  category === 'simulation' ? 'text-[#e0a43b]' : 'text-zinc-400'
                }`}
              />
              <div>
                <div className="font-semibold">Simulation Sources</div>
                <div className="text-[10px] text-zinc-400">Testbench (_tb.vhd)</div>
              </div>
            </button>
          </div>

          {/* Step 2: Category-specific Options */}
          {category === 'design' && (
            <div className="space-y-3 rounded-lg border border-[#22262e] bg-[#0c0e12] p-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-zinc-400 mb-1">Entity-Name (Dateiname)</label>
                  <input
                    value={entityName}
                    onChange={(e) => setEntityName(e.target.value)}
                    placeholder="z.B. mein_modul"
                    className="w-full rounded border border-[#2a2f3a] bg-[#12151b] px-2.5 py-1.5 font-mono text-zinc-100 placeholder:text-zinc-600 focus:border-[#e0a43b] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-zinc-400 mb-1">Architecture-Name</label>
                  <input
                    value={archName}
                    onChange={(e) => setArchName(e.target.value)}
                    placeholder="Behavioral"
                    className="w-full rounded border border-[#2a2f3a] bg-[#12151b] px-2.5 py-1.5 font-mono text-zinc-100 placeholder:text-zinc-600 focus:border-[#e0a43b] focus:outline-none"
                  />
                </div>
              </div>

              {/* Define Module Port Table */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="font-semibold text-zinc-200">
                    Define Module - Ein- &amp; Ausgänge (Ports)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setPorts((prev) => [
                        ...prev,
                        {
                          name: '',
                          direction: 'in',
                          isBus: false,
                          msb: 3,
                          lsb: 0,
                        },
                      ])
                    }
                    className="flex items-center gap-1 rounded border border-[#e0a43b]/50 bg-[#e0a43b]/15 px-2 py-0.5 text-[11px] text-[#e0a43b] hover:bg-[#e0a43b]/25"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Port hinzufügen</span>
                  </button>
                </div>

                <div className="max-h-44 overflow-y-auto rounded border border-[#22262e] bg-[#12151b]">
                  <table className="w-full text-left font-mono text-[11px]">
                    <thead className="bg-[#181c24] text-zinc-400">
                      <tr>
                        <th className="px-2 py-1">Port Name</th>
                        <th className="px-2 py-1">Richtung</th>
                        <th className="px-2 py-1 text-center">Bus</th>
                        <th className="px-2 py-1">MSB</th>
                        <th className="px-2 py-1">LSB</th>
                        <th className="px-2 py-1 w-8"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#22262e]">
                      {ports.map((p, idx) => (
                        <tr key={idx}>
                          <td className="px-2 py-1">
                            <input
                              value={p.name}
                              onChange={(e) =>
                                setPorts((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, name: e.target.value } : row
                                  )
                                )
                              }
                              placeholder="z.B. clk"
                              className="w-full rounded border border-[#2a2f3a] bg-[#0c0e12] px-1.5 py-0.5 text-zinc-100 placeholder:text-zinc-600 focus:border-[#e0a43b] focus:outline-none"
                            />
                          </td>
                          <td className="px-2 py-1">
                            <select
                              value={p.direction}
                              onChange={(e) =>
                                setPorts((prev) =>
                                  prev.map((row, i) =>
                                    i === idx
                                      ? { ...row, direction: e.target.value as PortDirection }
                                      : row
                                  )
                                )
                              }
                              className="rounded border border-[#2a2f3a] bg-[#0c0e12] px-1.5 py-0.5 text-[#e0a43b] focus:border-[#e0a43b] focus:outline-none"
                            >
                              <option value="in">in</option>
                              <option value="out">out</option>
                              <option value="inout">inout</option>
                              <option value="buffer">buffer</option>
                            </select>
                          </td>
                          <td className="px-2 py-1 text-center">
                            <input
                              type="checkbox"
                              checked={p.isBus}
                              onChange={(e) =>
                                setPorts((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, isBus: e.target.checked } : row
                                  )
                                )
                              }
                              className="accent-[#e0a43b]"
                            />
                          </td>
                          <td className="px-2 py-1">
                            <input
                              type="number"
                              disabled={!p.isBus}
                              value={p.msb}
                              onChange={(e) =>
                                setPorts((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, msb: Number(e.target.value) } : row
                                  )
                                )
                              }
                              className="w-14 rounded border border-[#2a2f3a] bg-[#0c0e12] px-1.5 py-0.5 text-zinc-100 disabled:opacity-40 focus:border-[#e0a43b] focus:outline-none"
                            />
                          </td>
                          <td className="px-2 py-1">
                            <input
                              type="number"
                              disabled={!p.isBus}
                              value={p.lsb}
                              onChange={(e) =>
                                setPorts((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, lsb: Number(e.target.value) } : row
                                  )
                                )
                              }
                              className="w-14 rounded border border-[#2a2f3a] bg-[#0c0e12] px-1.5 py-0.5 text-zinc-100 disabled:opacity-40 focus:border-[#e0a43b] focus:outline-none"
                            />
                          </td>
                          <td className="px-2 py-1">
                            <button
                              type="button"
                              onClick={() =>
                                setPorts((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="text-zinc-500 hover:text-rose-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {category === 'constraint' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 rounded-lg border border-[#22262e] bg-[#0c0e12] p-3">
              <div>
                <label className="block text-zinc-400 mb-1">XDC-Dateiname</label>
                <input
                  value={xdcFileName}
                  onChange={(e) => setXdcFileName(e.target.value)}
                  className="w-full rounded border border-[#2a2f3a] bg-[#12151b] px-2.5 py-1.5 font-mono text-zinc-100 focus:border-[#e0a43b] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-zinc-400 mb-1">Xilinx 7-Series Board</label>
                <select
                  value={board}
                  onChange={(e) => setBoard(e.target.value as FpgaBoardId)}
                  className="w-full rounded border border-[#2a2f3a] bg-[#12151b] px-2.5 py-1.5 font-mono text-zinc-100 focus:border-[#e0a43b] focus:outline-none"
                >
                  <option value="cmod-a7-15t">Digilent Cmod A7-15T (xc7a15tcpg236-1)</option>
                  <option value="basys3">Digilent Basys 3 (xc7a35tcpg236-1)</option>
                  <option value="nexys-a7">Digilent Nexys A7 (xc7a100tcsg324-1)</option>
                </select>
              </div>
              <label className="col-span-full flex items-center gap-2 text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoMapXdc}
                  onChange={(e) => setAutoMapXdc(e.target.checked)}
                  className="accent-[#e0a43b]"
                />
                <span>
                  Alle Ports der Top-Entity ({rootInstance?.entityName ?? '-'}) automatisch auf Board-Pins mappen
                </span>
              </label>
            </div>
          )}

          {category === 'simulation' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 rounded-lg border border-[#22262e] bg-[#0c0e12] p-3">
              <div>
                <label className="block text-zinc-400 mb-1">Testbench Entity-Name</label>
                <input
                  value={tbName}
                  onChange={(e) => setTbName(e.target.value)}
                  className="w-full rounded border border-[#2a2f3a] bg-[#12151b] px-2.5 py-1.5 font-mono text-zinc-100 focus:border-[#e0a43b] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-zinc-400 mb-1">Zu testendes Modul (DUT)</label>
                <select
                  value={dutEntity}
                  onChange={(e) => setDutEntity(e.target.value)}
                  className="w-full rounded border border-[#2a2f3a] bg-[#12151b] px-2.5 py-1.5 font-mono text-[#e0a43b] focus:border-[#e0a43b] focus:outline-none"
                >
                  {topCandidates.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {/* Live Code Preview */}
          <div>
            <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              Vorschau (Automatisch generiert)
            </div>
            <pre className="max-h-40 overflow-auto rounded-lg border border-[#22262e] bg-[#0c0e12] p-2.5 font-mono text-[11px] text-zinc-200">
              {previewContent}
            </pre>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#2a2f3a] px-3 py-1.5 text-zinc-300 hover:bg-[#1e222b]"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#e0a43b] px-4 py-1.5 font-semibold text-[#0c0e12] hover:bg-[#eab555]"
            >
              Datei erstellen
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
