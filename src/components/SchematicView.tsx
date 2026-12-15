import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronRight,
  Cpu,
  Download,
  Maximize2,
  Minimize2,
  MousePointerClick,
  Scan,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { exportSvgElement } from '../vhdl/exportUtils';
import {
  ElaboratedInstance,
  SchematicEdge,
  SchematicGraph,
  SchematicNode,
  SynthTarget,
  VhdlValue,
} from '../vhdl/types';
import {
  formatShortValue,
  formatValue,
  formatVhdlType,
  isLogicHigh,
  isLogicUnknown,
  toBinaryBits,
} from '../vhdl/values';

interface SchematicViewProps {
  graph: SchematicGraph | null;
  instance: ElaboratedInstance | null;
  signalValues: Map<string, VhdlValue>;
  isRootInstance: boolean;
  target: SynthTarget;
  onChangeTarget: (target: SynthTarget) => void;
  onDrillDown: (childInstancePath: string) => void;
  onNavigateBreadcrumb: (path: string) => void;
  onToggleInputBit: (portName: string) => void;
  onSetInputValue: (portName: string, val: VhdlValue) => void;
  isMaximized?: boolean;
  onToggleMaximize?: () => void;
}

function getWireColor(
  val: VhdlValue | undefined,
  width: number,
  monoNetlist: boolean
): { stroke: string; glow?: boolean } {
  if (monoNetlist) {
    if (val?.kind === 'bit' && isLogicHigh(val.val)) {
      return { stroke: '#f8fafc', glow: false };
    }
    return { stroke: '#cbd5e1', glow: false };
  }
  if (!val) return { stroke: '#475569' };
  if (val.kind === 'bit') {
    if (isLogicHigh(val.val)) return { stroke: '#10b981', glow: true };
    if (val.val === '0' || val.val === 'L') return { stroke: '#475569' };
    if (val.val === 'Z') return { stroke: '#a855f7' };
    if (isLogicUnknown(val.val)) return { stroke: '#f43f5e' };
  }
  if (val.kind === 'boolean') {
    return val.val ? { stroke: '#10b981', glow: true } : { stroke: '#475569' };
  }
  if (val.kind === 'vector') {
    if (val.bits.some(isLogicUnknown)) return { stroke: '#f59e0b' };
    return { stroke: '#38bdf8' };
  }
  if (width > 1 || val.kind === 'enum' || val.kind === 'integer') {
    return { stroke: '#38bdf8' };
  }
  return { stroke: '#475569' };
}

function getEdgeNetKey(edge: SchematicEdge): string {
  return `${edge.fromNode}::${edge.fromPin ?? 'OUT'}::${edge.label}`;
}

function buildPathWithBridges(
  points: { x: number; y: number }[],
  crossings: { segIdx: number; x: number; y: number }[]
): { mainD: string; haloD: string } {
  if (points.length === 0) return { mainD: '', haloD: '' };
  if (crossings.length === 0) {
    const mainD = points
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
    return { mainD, haloD: '' };
  }

  const bySeg = new Map<number, number[]>();
  for (const c of crossings) {
    const arr = bySeg.get(c.segIdx) ?? [];
    arr.push(c.x);
    bySeg.set(c.segIdx, arr);
  }

  const parts: string[] = [`M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`];
  const haloParts: string[] = [];

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const xs = bySeg.get(i);

    if (!xs || xs.length === 0 || Math.abs(a.y - b.y) >= 1) {
      parts.push(`L ${b.x.toFixed(1)} ${b.y.toFixed(1)}`);
      continue;
    }

    const dir = b.x >= a.x ? 1 : -1;
    const sorted = [...xs].sort((u, v) => (dir > 0 ? u - v : v - u));
    const yStr = a.y.toFixed(1);
    const sweepFlag = dir > 0 ? 1 : 0;
    let cursorX = a.x;

    for (let k = 0; k < sorted.length; k++) {
      const cx = sorted[k];
      const distFromCursor = Math.abs(cx - cursorX);
      const distToEnd = Math.abs(b.x - cx);
      const distToNext = k + 1 < sorted.length ? Math.abs(sorted[k + 1] - cx) / 2 : Infinity;
      const r = Math.min(4.5, distFromCursor - 0.5, distToEnd - 0.5, distToNext - 0.5);
      if (r < 2) continue;

      const xStart = cx - dir * r;
      const xEnd = cx + dir * r;
      const arcCmd = `A ${r.toFixed(1)} ${r.toFixed(1)} 0 0 ${sweepFlag} ${xEnd.toFixed(1)} ${yStr}`;
      parts.push(`L ${xStart.toFixed(1)} ${yStr}`, arcCmd);
      haloParts.push(`M ${xStart.toFixed(1)} ${yStr} ${arcCmd}`);
      cursorX = xEnd;
    }

    parts.push(`L ${b.x.toFixed(1)} ${b.y.toFixed(1)}`);
  }

  return { mainD: parts.join(' '), haloD: haloParts.join(' ') };
}

function isXilinxPrimitive(kind: SchematicNode['kind']): boolean {
  return (
    kind === 'lut' ||
    kind === 'carry4' ||
    kind === 'fdre' ||
    kind === 'ldce' ||
    kind === 'inv' ||
    kind === 'splitter'
  );
}

function isInspectableNode(kind: SchematicNode['kind']): boolean {
  return (
    kind === 'lut' ||
    kind === 'inv' ||
    kind === 'fdre' ||
    kind === 'ldce' ||
    kind === 'carry4' ||
    kind === 'dff' ||
    kind === 'mux' ||
    kind === 'gate' ||
    kind === 'alu_op' ||
    kind === 'fsm_block' ||
    kind === 'comb_block'
  );
}

function getLiveBit(val: VhdlValue | undefined): 0 | 1 | null {
  if (!val) return null;
  if (val.kind === 'bit') return isLogicHigh(val.val) ? 1 : 0;
  if (val.kind === 'boolean') return val.val ? 1 : 0;
  if (val.kind === 'vector' && val.bits.length > 0) {
    return isLogicHigh(val.bits[val.bits.length - 1]) ? 1 : 0;
  }
  return null;
}

export const SchematicView: React.FC<SchematicViewProps> = ({
  graph,
  instance,
  signalValues,
  isRootInstance,
  target,
  onChangeTarget,
  onDrillDown,
  onNavigateBreadcrumb,
  onToggleInputBit,
  onSetInputValue,
  isMaximized,
  onToggleMaximize,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 20, y: 20 });
  const zoomRef = useRef(zoom);
  const panRef = useRef(pan);
  zoomRef.current = zoom;
  panRef.current = pan;

  const [dragging, setDragging] = useState<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const [showCritical, setShowCritical] = useState(false);
  const [showLiveValues, setShowLiveValues] = useState(true);
  const [monoNetlist, setMonoNetlist] = useState(true);
  const [radix, setRadix] = useState<'hex' | 'bin' | 'dec'>('hex');
  const [hoveredSignal, setHoveredSignal] = useState<{ path: string; x: number; y: number } | null>(
    null
  );
  const [hoveredNetKey, setHoveredNetKey] = useState<string | null>(null);
  const [selectedNetKey, setSelectedNetKey] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [editingVectorPort, setEditingVectorPort] = useState<string | null>(null);
  const [hexInputText, setHexInputText] = useState('');

  const zoomAtClientPoint = (clientX: number, clientY: number, scaleFactor: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = clientX - rect.left;
    const cy = clientY - rect.top;
    const oldZoom = zoomRef.current;
    const newZoom = Math.max(0.2, Math.min(3.5, oldZoom * scaleFactor));
    if (Math.abs(newZoom - oldZoom) < 1e-5) return;
    const ratio = newZoom / oldZoom;
    const oldPan = panRef.current;
    const nextPan = {
      x: cx - (cx - oldPan.x) * ratio,
      y: cy - (cy - oldPan.y) * ratio,
    };
    zoomRef.current = newZoom;
    panRef.current = nextPan;
    setZoom(newZoom);
    setPan(nextPan);
  };

  // Native non-passive wheel & touch listeners for smooth Ctrl+Wheel, trackpad pinch/scroll, and touch pinch-zoom
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const factor = Math.exp(-e.deltaY * 0.008);
        zoomAtClientPoint(e.clientX, e.clientY, factor);
      } else if (Math.abs(e.deltaX) > 0 && e.deltaMode === 0) {
        // Trackpad 2-finger pan
        const nextPan = {
          x: panRef.current.x - e.deltaX,
          y: panRef.current.y - e.deltaY,
        };
        panRef.current = nextPan;
        setPan(nextPan);
      } else {
        // Mouse wheel smooth cursor-anchored zoom
        const factor = Math.exp(-e.deltaY * 0.0022);
        zoomAtClientPoint(e.clientX, e.clientY, factor);
      }
    };

    let touchState:
      | { mode: 'pan'; x: number; y: number }
      | { mode: 'pinch'; dist: number; midX: number; midY: number }
      | null = null;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 1) {
        const t = e.touches[0];
        touchState = { mode: 'pan', x: t.clientX, y: t.clientY };
      } else if (e.touches.length === 2) {
        const [t0, t1] = [e.touches[0], e.touches[1]];
        touchState = {
          mode: 'pinch',
          dist: Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY) || 1,
          midX: (t0.clientX + t1.clientX) / 2,
          midY: (t0.clientY + t1.clientY) / 2,
        };
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!touchState) return;
      e.preventDefault();
      if (e.touches.length === 1 && touchState.mode === 'pan') {
        const t = e.touches[0];
        const dx = t.clientX - touchState.x;
        const dy = t.clientY - touchState.y;
        touchState.x = t.clientX;
        touchState.y = t.clientY;
        const nextPan = { x: panRef.current.x + dx, y: panRef.current.y + dy };
        panRef.current = nextPan;
        setPan(nextPan);
      } else if (e.touches.length === 2 && touchState.mode === 'pinch') {
        const [t0, t1] = [e.touches[0], e.touches[1]];
        const newDist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY) || 1;
        const newMidX = (t0.clientX + t1.clientX) / 2;
        const newMidY = (t0.clientY + t1.clientY) / 2;
        const dx = newMidX - touchState.midX;
        const dy = newMidY - touchState.midY;
        const panMoved = { x: panRef.current.x + dx, y: panRef.current.y + dy };
        panRef.current = panMoved;
        setPan(panMoved);
        zoomAtClientPoint(newMidX, newMidY, newDist / touchState.dist);
        touchState.dist = newDist;
        touchState.midX = newMidX;
        touchState.midY = newMidY;
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length === 1) {
        const t = e.touches[0];
        touchState = { mode: 'pan', x: t.clientX, y: t.clientY };
      } else if (e.touches.length === 0) {
        touchState = null;
      }
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('touchstart', onTouchStart, { passive: false });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd);

    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
    };
  }, [graph?.instancePath]);

  const fitToView = () => {
    if (!graph || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const scaleX = (rect.width - 48) / Math.max(1, graph.width);
    const scaleY = (rect.height - 48) / Math.max(1, graph.height);
    const newZoom = Math.max(0.35, Math.min(1.35, Math.min(scaleX, scaleY)));
    const nextPan = {
      x: Math.max(16, (rect.width - graph.width * newZoom) / 2),
      y: Math.max(16, (rect.height - graph.height * newZoom) / 2),
    };
    zoomRef.current = newZoom;
    panRef.current = nextPan;
    setZoom(newZoom);
    setPan(nextPan);
  };

  useEffect(() => {
    setSelectedNodeId(null);
    setSelectedNetKey(null);
    setHoveredNetKey(null);
    fitToView();
  }, [graph?.instancePath, graph?.nodes.length, target]);

  const breadcrumbs = useMemo(() => {
    if (!graph) return [];
    const parts = graph.instancePath.split('.');
    return parts.map((p, idx) => ({
      label: p,
      path: parts.slice(0, idx + 1).join('.'),
    }));
  }, [graph]);

  // Precompute true same-net & shared-bus-stem T-junction dots, perpendicular jump crossings, and non-overlapping wire labels
  const { junctionDots, crossingsByEdge, edgeLabels } = useMemo(() => {
    const dotsMap = new Map<
      string,
      {
        x: number;
        y: number;
        netKeys: Set<string>;
        signalPath?: string;
        width: number;
      }
    >();
    const crossings = new Map<string, { segIdx: number; x: number; y: number }[]>();
    const labels = new Map<string, { x: number; y: number }>();
    if (!graph) {
      return {
        junctionDots: [] as {
          x: number;
          y: number;
          netKeys: string[];
          signalPath?: string;
          width: number;
        }[],
        crossingsByEdge: crossings,
        edgeLabels: labels,
      };
    }

    // 1. True T-junction dots (>= 3 cardinal branches meeting within a net, shared fromPinKey, or shared toPinKey)
    const groupsForJunctions: { groupEdges: SchematicEdge[] }[] = [];
    const edgesByNet = new Map<string, SchematicEdge[]>();
    const edgesByFromPin = new Map<string, SchematicEdge[]>();
    const edgesByToPin = new Map<string, SchematicEdge[]>();

    for (const e of graph.edges) {
      const nk = getEdgeNetKey(e);
      const netArr = edgesByNet.get(nk) ?? [];
      netArr.push(e);
      edgesByNet.set(nk, netArr);

      const fpk = `${e.fromNode}::${e.fromPin ?? 'OUT'}`;
      const fpArr = edgesByFromPin.get(fpk) ?? [];
      fpArr.push(e);
      edgesByFromPin.set(fpk, fpArr);

      const tpk = `${e.toNode}::${e.toPin ?? 'IN'}`;
      const tpArr = edgesByToPin.get(tpk) ?? [];
      tpArr.push(e);
      edgesByToPin.set(tpk, tpArr);
    }

    for (const groupEdges of edgesByNet.values()) groupsForJunctions.push({ groupEdges });
    for (const groupEdges of edgesByFromPin.values()) {
      if (groupEdges.length > 1) groupsForJunctions.push({ groupEdges });
    }
    for (const groupEdges of edgesByToPin.values()) {
      if (groupEdges.length > 1) groupsForJunctions.push({ groupEdges });
    }

    for (const { groupEdges } of groupsForJunctions) {
      const grpSegs: { x1: number; y1: number; x2: number; y2: number; edge: SchematicEdge }[] = [];
      const candVerts = new Map<string, { x: number; y: number }>();

      for (const e of groupEdges) {
        for (let i = 0; i < e.points.length - 1; i++) {
          const p1 = e.points[i];
          const p2 = e.points[i + 1];
          if (Math.hypot(p2.x - p1.x, p2.y - p1.y) < 0.5) continue;
          grpSegs.push({ x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, edge: e });
          for (const pt of [p1, p2]) {
            const rx = Math.round(pt.x * 2) / 2;
            const ry = Math.round(pt.y * 2) / 2;
            const vKey = `${rx}:${ry}`;
            if (!candVerts.has(vKey)) candVerts.set(vKey, { x: rx, y: ry });
          }
        }
      }

      for (const [vKey, v] of candVerts.entries()) {
        const dirs = new Set<'N' | 'S' | 'E' | 'W'>();
        const touchingNetKeys = new Set<string>();
        let sampleEdge: SchematicEdge | null = null;

        for (const s of grpSegs) {
          const isHoriz = Math.abs(s.y1 - s.y2) <= Math.abs(s.x1 - s.x2);
          let touches = false;
          if (isHoriz) {
            const sy = (s.y1 + s.y2) / 2;
            const minX = Math.min(s.x1, s.x2);
            const maxX = Math.max(s.x1, s.x2);
            if (Math.abs(v.y - sy) < 1 && v.x >= minX - 1 && v.x <= maxX + 1) {
              touches = true;
              if (minX < v.x - 1.5) dirs.add('W');
              if (maxX > v.x + 1.5) dirs.add('E');
            }
          } else {
            const sx = (s.x1 + s.x2) / 2;
            const minY = Math.min(s.y1, s.y2);
            const maxY = Math.max(s.y1, s.y2);
            if (Math.abs(v.x - sx) < 1 && v.y >= minY - 1 && v.y <= maxY + 1) {
              touches = true;
              if (minY < v.y - 1.5) dirs.add('N');
              if (maxY > v.y + 1.5) dirs.add('S');
            }
          }
          if (touches) {
            touchingNetKeys.add(getEdgeNetKey(s.edge));
            if (!sampleEdge) sampleEdge = s.edge;
          }
        }

        if (dirs.size >= 3 && sampleEdge) {
          const existing = dotsMap.get(vKey);
          if (existing) {
            for (const nk of touchingNetKeys) existing.netKeys.add(nk);
          } else {
            dotsMap.set(vKey, {
              x: v.x,
              y: v.y,
              netKeys: touchingNetKeys,
              signalPath: sampleEdge.signalPath,
              width: sampleEdge.width,
            });
          }
        }
      }
    }

    const dots = Array.from(dotsMap.values()).map((d) => ({
      x: d.x,
      y: d.y,
      netKeys: Array.from(d.netKeys),
      signalPath: d.signalPath,
      width: d.width,
    }));

    // 2. Perpendicular crossings between DIFFERENT nets (horizontal edge jumps over vertical wire)
    const horizSegs: {
      edgeId: string;
      netKey: string;
      segIdx: number;
      minX: number;
      maxX: number;
      y: number;
    }[] = [];
    const vertSegs: {
      netKey: string;
      x: number;
      minY: number;
      maxY: number;
    }[] = [];

    for (const e of graph.edges) {
      const netKey = getEdgeNetKey(e);
      for (let i = 0; i < e.points.length - 1; i++) {
        const a = e.points[i];
        const b = e.points[i + 1];
        const dx = Math.abs(b.x - a.x);
        const dy = Math.abs(b.y - a.y);
        if (dx < 0.5 && dy < 0.5) continue;
        if (dy < 1) {
          horizSegs.push({
            edgeId: e.id,
            netKey,
            segIdx: i,
            minX: Math.min(a.x, b.x),
            maxX: Math.max(a.x, b.x),
            y: (a.y + b.y) / 2,
          });
        } else if (dx < 1) {
          vertSegs.push({
            netKey,
            x: (a.x + b.x) / 2,
            minY: Math.min(a.y, b.y),
            maxY: Math.max(a.y, b.y),
          });
        }
      }
    }

    const allCrossingPts: { x: number; y: number }[] = [];
    for (const h of horizSegs) {
      for (const v of vertSegs) {
        if (h.netKey === v.netKey) continue;
        if (v.x > h.minX + 4 && v.x < h.maxX - 4 && h.y > v.minY + 4 && h.y < v.maxY - 4) {
          const list = crossings.get(h.edgeId) ?? [];
          list.push({ segIdx: h.segIdx, x: v.x, y: h.y });
          crossings.set(h.edgeId, list);
          allCrossingPts.push({ x: v.x, y: h.y });
        }
      }
    }

    // 3. Deduplicated, collision-free label placement (1 badge per net max)
    const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
    const nodeRects = graph.nodes.map((n) => ({
      x1: n.x - 4,
      y1: n.y - 4,
      x2: n.x + n.w + 4,
      y2: n.y + n.h + 4,
    }));
    const placedRects: { x1: number; y1: number; x2: number; y2: number }[] = [];
    const labeledNets = new Set<string>();

    for (const e of graph.edges) {
      const netKey = getEdgeNetKey(e);
      if (labeledNets.has(netKey)) continue;

      let totalLen = 0;
      const candHoriz: { x1: number; x2: number; y: number; len: number }[] = [];
      for (let i = 0; i < e.points.length - 1; i++) {
        const a = e.points[i];
        const b = e.points[i + 1];
        totalLen += Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
        if (Math.abs(a.y - b.y) < 1) {
          const len = Math.abs(b.x - a.x);
          if (len >= 64) {
            candHoriz.push({
              x1: Math.min(a.x, b.x),
              x2: Math.max(a.x, b.x),
              y: (a.y + b.y) / 2,
              len,
            });
          }
        }
      }

      const fromNode = nodeMap.get(e.fromNode);
      if (fromNode?.kind === 'input_port' && e.label === fromNode.label && totalLen < 170) {
        continue;
      }

      candHoriz.sort((a, b) => b.len - a.len);

      let placedPt: { x: number; y: number } | null = null;
      for (const seg of candHoriz) {
        for (const frac of [0.5, 0.35, 0.65]) {
          const cx = seg.x1 + seg.len * frac;
          const cy = seg.y - 8;
          const rx1 = cx - 28;
          const ry1 = cy - 7;
          const rx2 = cx + 28;
          const ry2 = cy + 7;

          const hitsNode = nodeRects.some(
            (nr) => rx2 > nr.x1 && rx1 < nr.x2 && ry2 > nr.y1 && ry1 < nr.y2
          );
          if (hitsNode) continue;

          const hitsCrossing = allCrossingPts.some(
            (cp) => cp.x + 8 > rx1 && cp.x - 8 < rx2 && cp.y + 8 > ry1 && cp.y - 8 < ry2
          );
          if (hitsCrossing) continue;

          const hitsLabel = placedRects.some(
            (lr) => rx2 + 4 > lr.x1 && rx1 - 4 < lr.x2 && ry2 + 4 > lr.y1 && ry1 - 4 < lr.y2
          );
          if (hitsLabel) continue;

          placedPt = { x: cx, y: cy };
          placedRects.push({ x1: rx1, y1: ry1, x2: rx2, y2: ry2 });
          break;
        }
        if (placedPt) break;
      }

      if (placedPt) {
        labeledNets.add(netKey);
        labels.set(e.id, placedPt);
      }
    }

    return { junctionDots: dots, crossingsByEdge: crossings, edgeLabels: labels };
  }, [graph]);

  const selectedNode = useMemo(
    () => (graph && selectedNodeId ? graph.nodes.find((n) => n.id === selectedNodeId) ?? null : null),
    [graph, selectedNodeId]
  );

  const hoveredSigInfo =
    hoveredSignal && instance
      ? Array.from(instance.signals.values()).find(
        (s) => s.path.toLowerCase() === hoveredSignal.path.toLowerCase()
      )
      : undefined;
  const hoveredSigVal = hoveredSignal
    ? signalValues.get(hoveredSignal.path.toLowerCase())
    : undefined;

  if (!graph || !instance) {
    return (
      <div className="flex h-full items-center justify-center bg-[#0a0c10] text-sm text-zinc-500">
        Kein elaborierter Schaltplan verfügbar.
      </div>
    );
  }

  const handlePortClick = (node: SchematicNode) => {
    if (!isRootInstance || node.kind !== 'input_port') return;
    const portSig = instance.signals.get(node.label.toLowerCase());
    if (!portSig) return;
    if (portSig.type.kind === 'std_logic' || portSig.type.kind === 'boolean') {
      onToggleInputBit(portSig.name);
    } else if (portSig.type.kind === 'vector') {
      const cur = signalValues.get(portSig.path.toLowerCase());
      setHexInputText(cur ? formatShortValue(cur, 'hex').replace(/^0x/i, '') : '0');
      setEditingVectorPort(portSig.name);
    }
  };

  const editingSig = editingVectorPort
    ? instance.signals.get(editingVectorPort.toLowerCase())
    : undefined;
  const editingVal = editingSig ? signalValues.get(editingSig.path.toLowerCase()) : undefined;
  const util = graph.utilization;

  // Live input bits for active row highlight in LUT truth table
  const liveLutRowBits =
    selectedNode?.truthTable?.inputSignalPaths.map((sp) =>
      sp ? getLiveBit(signalValues.get(sp.toLowerCase())) : null
    ) ?? [];

  return (
    <div className="relative flex h-full flex-col bg-[#0a0c10] select-none">
      {/* Toolbar */}
      <div className="flex min-h-9 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#22262e] bg-[#12151b] px-3 py-1 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {breadcrumbs.map((bc, idx) => (
            <React.Fragment key={bc.path}>
              {idx > 0 && <ChevronRight className="h-3.5 w-3.5 text-zinc-600" />}
              <button
                onClick={() => onNavigateBreadcrumb(bc.path)}
                className={`rounded px-1.5 py-0.5 font-mono text-[11px] transition ${idx === breadcrumbs.length - 1
                  ? 'bg-[#1a1e27] text-zinc-100 font-semibold border border-[#e0a43b]/60'
                  : 'text-zinc-400 hover:bg-[#1a1e27] hover:text-white'
                  }`}
              >
                {bc.label}
              </button>
            </React.Fragment>
          ))}

          <div className="ml-1 flex items-center gap-1.5 rounded-md border border-[#2a2f3a] bg-[#0c0e12] px-2 py-0.5">
            <Cpu className="h-3.5 w-3.5 text-zinc-400" />
            <span className="text-[11px] text-zinc-400">Target</span>
            <select
              value={target}
              onChange={(e) => onChangeTarget(e.target.value as SynthTarget)}
              className="rounded border border-[#e0a43b]/70 bg-[#12151b] px-1.5 py-0.5 text-[11px] font-medium text-zinc-100 focus:outline-none cursor-pointer"
            >
              <option value="xilinx-7">Xilinx 7-Series</option>
              <option value="generic">Generic RTL</option>
            </select>
          </div>

          {target === 'xilinx-7' && util && (
            <div className="hidden 2xl:flex items-center gap-1.5 font-mono text-[10px] text-zinc-400 ml-1">
              <span className="rounded border border-[#272c38] bg-[#181c24] px-1.5 py-0.5 text-zinc-300">
                LUT:{util.luts}
              </span>
              <span className="rounded border border-[#272c38] bg-[#181c24] px-1.5 py-0.5 text-zinc-300">
                FDRE:{util.ffs}
              </span>
              {util.latches > 0 && (
                <span className="rounded border border-[#272c38] bg-[#181c24] px-1.5 py-0.5 text-zinc-300">
                  LDCE:{util.latches}
                </span>
              )}
              {util.carry4 > 0 && (
                <span className="rounded border border-[#272c38] bg-[#181c24] px-1.5 py-0.5 text-zinc-300">
                  CARRY4:{util.carry4}
                </span>
              )}
              <span className="rounded border border-[#272c38] bg-[#181c24] px-1.5 py-0.5 text-zinc-300">
                IO:{util.ios}
              </span>
            </div>
          )}
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-1.5">
          {isRootInstance && (
            <span className="hidden xl:flex items-center gap-1 text-[10px] text-zinc-400 mr-1">
              <MousePointerClick className="h-3 w-3 text-[#e0a43b]" />
              Pin-Klick = Toggeln
            </span>
          )}

          <button
            onClick={() => setMonoNetlist((m) => !m)}
            title="Darstellung umschalten: Netlist (Mono) vs. Live-Farben"
            className={`rounded border px-2 py-0.5 text-[11px] transition ${monoNetlist
              ? 'border-[#3a4150] bg-[#181c24] text-zinc-100'
              : 'border-[#e0a43b]/60 bg-[#1a1e27] text-zinc-100'
              }`}
          >
            {monoNetlist ? 'Netlist (Mono)' : 'Live-Farben'}
          </button>

          <button
            onClick={() => setShowCritical((v) => !v)}
            title={`Kritischer Pfad (Tiefe: ${graph.criticalPath.depth})`}
            className={`rounded border px-2 py-0.5 text-[11px] transition ${showCritical
              ? 'border-[#e0a43b] bg-[#e0a43b]/15 text-[#e0a43b]'
              : 'border-[#2a2f3a] bg-[#181c24] text-zinc-300 hover:text-white'
              }`}
          >
            Krit. Pfad ({graph.criticalPath.depth})
          </button>

          <button
            onClick={() => setShowLiveValues((v) => !v)}
            className={`rounded border px-2 py-0.5 text-[11px] transition ${showLiveValues
              ? 'border-[#3a4150] bg-[#181c24] text-zinc-100'
              : 'border-[#2a2f3a] bg-[#12151b] text-zinc-500'
              }`}
          >
            Werte
          </button>

          <button
            onClick={() => setRadix((r) => (r === 'hex' ? 'bin' : r === 'bin' ? 'dec' : 'hex'))}
            className="rounded border border-[#2a2f3a] bg-[#181c24] px-2 py-0.5 font-mono text-[11px] text-zinc-200 hover:border-[#424959]"
            title="Zahlenformat umschalten (HEX / BIN / DEC)"
          >
            {radix.toUpperCase()}
          </button>

          <div className="flex items-center gap-0.5 border-l border-[#22262e] pl-1.5">
            <button
              onClick={() => {
                const el = containerRef.current;
                if (el) {
                  const r = el.getBoundingClientRect();
                  zoomAtClientPoint(r.left + r.width / 2, r.top + r.height / 2, 0.85);
                }
              }}
              className="rounded p-1 text-zinc-400 hover:bg-[#1a1e27] hover:text-white"
              title="Verkleinern"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="w-9 text-center font-mono text-[10px] text-zinc-400">
              {Math.round(zoom * 100)}%
            </span>
            <button
              onClick={() => {
                const el = containerRef.current;
                if (el) {
                  const r = el.getBoundingClientRect();
                  zoomAtClientPoint(r.left + r.width / 2, r.top + r.height / 2, 1.18);
                }
              }}
              className="rounded p-1 text-zinc-400 hover:bg-[#1a1e27] hover:text-white"
              title="Vergrößern"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={fitToView}
              className="rounded p-1 text-zinc-400 hover:bg-[#1a1e27] hover:text-white"
              title="Ansicht einpassen"
            >
              <Scan className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() =>
                svgRef.current &&
                exportSvgElement(svgRef.current, `${graph.entityName}_schematic`, 'svg', {
                  bgColor: '#0a0c10',
                  width: graph.width,
                  height: graph.height,
                  stripPanZoom: true,
                })
              }
              className="flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] text-zinc-300 hover:bg-[#1a1e27] hover:text-white"
              title="Schaltplan als SVG exportieren"
            >
              <Download className="h-3 w-3" />
              <span>SVG</span>
            </button>
            {onToggleMaximize && (
              <button
                onClick={onToggleMaximize}
                className="rounded p-1 text-zinc-400 hover:bg-[#1a1e27] hover:text-white"
                title={isMaximized ? 'Fenster wiederherstellen' : 'Synthese-Fenster maximieren'}
              >
                {isMaximized ? (
                  <Minimize2 className="h-3.5 w-3.5 text-[#e0a43b]" />
                ) : (
                  <Maximize2 className="h-3.5 w-3.5" />
                )}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Content: Canvas + Optional LUT/Primitive Inspector Drawer */}
      <div className="relative flex flex-1 overflow-hidden">
        {/* SVG Canvas */}
        <div
          ref={containerRef}
          className="relative flex-1 overflow-hidden cursor-grab active:cursor-grabbing"
          style={{
            touchAction: 'none',
            backgroundImage:
              'radial-gradient(circle, rgba(148, 163, 184, 0.22) 1px, transparent 1px)',
            backgroundSize: '22px 22px',
          }}
          onMouseDown={(e) => {
            if ((e.target as HTMLElement).closest('[data-node-interactive="true"]')) return;
            setSelectedNodeId(null);
            setSelectedNetKey(null);
            setDragging({ startX: e.clientX, startY: e.clientY, origX: pan.x, origY: pan.y });
          }}
          onMouseMove={(e) => {
            if (dragging) {
              const nextPan = {
                x: dragging.origX + (e.clientX - dragging.startX),
                y: dragging.origY + (e.clientY - dragging.startY),
              };
              panRef.current = nextPan;
              setPan(nextPan);
            }
          }}
          onMouseUp={() => setDragging(null)}
          onMouseLeave={() => setDragging(null)}
        >
          <svg ref={svgRef} className="h-full w-full">
            <defs>
              <filter id="glow-green" x="-30%" y="-30%" width="160%" height="160%">
                <feGaussianBlur stdDeviation="2.5" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
              {/* Orthogonal Routed Wires with Jump Bridges & Full-Net Highlight */}
              {(() => {
                const activeNetKey = hoveredNetKey ?? selectedNetKey;
                const sortedEdges = activeNetKey
                  ? [...graph.edges].sort((a, b) => {
                      const aMatch = getEdgeNetKey(a) === activeNetKey ? 1 : 0;
                      const bMatch = getEdgeNetKey(b) === activeNetKey ? 1 : 0;
                      return aMatch - bMatch;
                    })
                  : graph.edges;

                return (
                  <>
                    {sortedEdges.map((edge: SchematicEdge) => {
                      const netKey = getEdgeNetKey(edge);
                      const val = edge.signalPath
                        ? signalValues.get(edge.signalPath.toLowerCase())
                        : undefined;
                      const isCrit = showCritical && graph.criticalPath.edgeIds.has(edge.id);
                      const isNetActive = activeNetKey === netKey;
                      const isDimmed = activeNetKey !== null && !isNetActive;
                      const wire = getWireColor(val, edge.width, monoNetlist);
                      const stroke = isNetActive ? '#e0a43b' : isCrit ? '#f59e0b' : wire.stroke;
                      const strokeWidth = isNetActive
                        ? 2.6
                        : isCrit
                          ? 2.4
                          : edge.width > 1
                            ? 2.0
                            : 1.4;
                      const { mainD, haloD } = buildPathWithBridges(
                        edge.points,
                        crossingsByEdge.get(edge.id) ?? []
                      );
                      const labelPt = showLiveValues ? edgeLabels.get(edge.id) ?? null : null;

                      return (
                        <g
                          key={edge.id}
                          data-node-interactive="true"
                          opacity={isDimmed ? 0.32 : 1}
                          onClick={(ev) => {
                            ev.stopPropagation();
                            setSelectedNetKey((prev) => (prev === netKey ? null : netKey));
                          }}
                          onMouseEnter={(ev) => {
                            setHoveredNetKey(netKey);
                            if (edge.signalPath) {
                              setHoveredSignal({ path: edge.signalPath, x: ev.clientX, y: ev.clientY });
                            }
                          }}
                          onMouseLeave={() => {
                            setHoveredNetKey(null);
                            setHoveredSignal(null);
                          }}
                        >
                          <path
                            d={mainD}
                            fill="none"
                            stroke="transparent"
                            strokeWidth={11}
                            className="cursor-pointer"
                          />
                          {haloD && (
                            <path
                              d={haloD}
                              fill="none"
                              stroke="#0a0c10"
                              strokeWidth={strokeWidth + 3.2}
                              strokeLinecap="round"
                            />
                          )}
                          <path
                            d={mainD}
                            fill="none"
                            stroke={stroke}
                            strokeWidth={strokeWidth}
                            strokeLinejoin="round"
                            strokeLinecap="round"
                            strokeDasharray={isCrit && !isNetActive ? '6 3' : undefined}
                            filter={wire.glow && !isCrit && !isNetActive ? 'url(#glow-green)' : undefined}
                          />

                          {/* Clean deduplicated wire badge */}
                          {labelPt && val && (
                            <g transform={`translate(${labelPt.x}, ${labelPt.y})`}>
                              <rect
                                x={-28}
                                y={-7}
                                width={56}
                                height={13}
                                rx={2}
                                fill="#0a0c10"
                                fillOpacity={0.92}
                                stroke={isNetActive ? '#e0a43b' : '#272c38'}
                                strokeWidth={0.8}
                              />
                              <text
                                textAnchor="middle"
                                y={2.5}
                                fontSize={8}
                                fontFamily="monospace"
                                fill={isNetActive ? '#e0a43b' : '#cbd5e1'}
                              >
                                {`${edge.label.slice(0, 6)}:${formatShortValue(val, radix).slice(0, 4)}`}
                              </text>
                            </g>
                          )}
                        </g>
                      );
                    })}

                    {/* True Same-Net & Shared-Bus-Stem T-Junction Dots */}
                    {junctionDots.map((dot, idx) => {
                      const val = dot.signalPath
                        ? signalValues.get(dot.signalPath.toLowerCase())
                        : undefined;
                      const isNetActive =
                        activeNetKey !== null && dot.netKeys.includes(activeNetKey);
                      const isDimmed = activeNetKey !== null && !isNetActive;
                      const wire = getWireColor(val, dot.width, monoNetlist);
                      return (
                        <circle
                          key={`junc_${idx}_${dot.x}_${dot.y}`}
                          cx={dot.x}
                          cy={dot.y}
                          r={2.8}
                          fill={isNetActive ? '#e0a43b' : wire.stroke}
                          opacity={isDimmed ? 0.32 : 1}
                          pointerEvents="none"
                        />
                      );
                    })}
                  </>
                );
              })()}

              {/* Nodes */}
              {graph.nodes.map((node: SchematicNode) => {
                const val = node.signalPath
                  ? signalValues.get(node.signalPath.toLowerCase())
                  : undefined;
                const isCrit = showCritical && graph.criticalPath.nodeIds.has(node.id);
                const isSelected = selectedNodeId === node.id;
                const isPortHigh = val?.kind === 'bit' && isLogicHigh(val.val);
                const clickableInput = isRootInstance && node.kind === 'input_port';
                const clickableSub = node.kind === 'submodule' && node.childInstancePath;
                const inspectable = isInspectableNode(node.kind);

                // Sleek Pentagon Port Pins (pointing right)
                if (node.kind === 'input_port' || node.kind === 'output_port') {
                  const isInput = node.kind === 'input_port';
                  const stroke = isCrit
                    ? '#f59e0b'
                    : monoNetlist
                      ? isPortHigh
                        ? '#10b981'
                        : '#e2e8f0'
                      : isPortHigh
                        ? '#10b981'
                        : '#38bdf8';
                  const fill =
                    isPortHigh && !monoNetlist ? '#064e3b' : isPortHigh ? '#0b2920' : '#0d1117';
                  const tip = 9;
                  const pts = isInput
                    ? `0,0 ${node.w - tip},0 ${node.w},${node.h / 2} ${node.w - tip},${node.h} 0,${node.h}`
                    : `${tip},0 ${node.w},0 ${node.w},${node.h} ${tip},${node.h} 0,${node.h / 2}`;
                  const cx = isInput ? (node.w - tip) / 2 : tip + (node.w - tip) / 2;

                  return (
                    <g
                      key={node.id}
                      data-node-interactive="true"
                      transform={`translate(${node.x}, ${node.y})`}
                      className={clickableInput ? 'cursor-pointer' : 'cursor-default'}
                      onClick={() => clickableInput && handlePortClick(node)}
                      onMouseEnter={(ev) =>
                        node.signalPath &&
                        setHoveredSignal({ path: node.signalPath, x: ev.clientX, y: ev.clientY })
                      }
                      onMouseLeave={() => setHoveredSignal(null)}
                    >
                      <polygon
                        points={pts}
                        fill={fill}
                        stroke={stroke}
                        strokeWidth={isCrit ? 2.1 : 1.3}
                      />
                      <text
                        x={cx}
                        y={node.h / 2 + 3.5}
                        textAnchor="middle"
                        fontSize={10}
                        fontWeight="600"
                        fontFamily="monospace"
                        fill="#f8fafc"
                      >
                        {showLiveValues && val
                          ? `${node.label}:${formatShortValue(val, radix)}`
                          : node.label}
                      </text>
                    </g>
                  );
                }

                // Xilinx 7-Series Primitive Cells (FDRE, LDCE, CARRY4, LUT, INV)
                if (isXilinxPrimitive(node.kind)) {
                  const headerTitle = node.multiplier
                    ? `${node.label} ×${node.multiplier}`
                    : node.label;
                  const stroke = isSelected
                    ? '#e0a43b'
                    : isCrit
                      ? '#f59e0b'
                      : monoNetlist
                        ? '#e2e8f0'
                        : node.kind === 'fdre'
                          ? '#818cf8'
                          : node.kind === 'ldce'
                            ? '#f59e0b'
                            : node.kind === 'carry4'
                              ? '#22d3ee'
                              : '#38bdf8';

                  const inPins = node.inPins ?? [];
                  const outPins = node.outPins ?? ['O'];

                  return (
                    <g
                      key={node.id}
                      data-node-interactive="true"
                      transform={`translate(${node.x}, ${node.y})`}
                      className="cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedNodeId((prev) => (prev === node.id ? null : node.id));
                      }}
                      onMouseEnter={(ev) =>
                        node.signalPath &&
                        setHoveredSignal({ path: node.signalPath, x: ev.clientX, y: ev.clientY })
                      }
                      onMouseLeave={() => setHoveredSignal(null)}
                    >
                      <text
                        x={node.w / 2}
                        y={-5}
                        textAnchor="middle"
                        fontSize={9.5}
                        fontWeight="600"
                        fontFamily="monospace"
                        fill={isSelected ? '#e0a43b' : '#e2e8f0'}
                      >
                        {headerTitle}
                      </text>

                      <rect
                        width={node.w}
                        height={node.h}
                        rx={2}
                        fill={isSelected ? '#171510' : '#0d1117'}
                        stroke={stroke}
                        strokeWidth={isSelected || isCrit ? 2.1 : 1.3}
                      />

                      {inPins.map((pin, idx) => {
                        const py = ((idx + 1) * node.h) / (inPins.length + 1);
                        return (
                          <g key={pin.name}>
                            <line x1={-6} y1={py} x2={0} y2={py} stroke={stroke} strokeWidth={1.2} />
                            <text
                              x={6}
                              y={py + 3}
                              fontSize={9}
                              fontFamily="monospace"
                              fill="#e2e8f0"
                            >
                              {pin.name}
                            </text>
                            {pin.constVal !== undefined && (
                              <g transform={`translate(${-26}, ${py - 7})`}>
                                <rect
                                  width={18}
                                  height={14}
                                  rx={2}
                                  fill="#0a0c10"
                                  stroke="#94a3b8"
                                  strokeWidth={1}
                                />
                                <text
                                  x={9}
                                  y={10}
                                  textAnchor="middle"
                                  fontSize={8}
                                  fontFamily="monospace"
                                  fill="#f8fafc"
                                >
                                  {pin.constVal}
                                </text>
                              </g>
                            )}
                          </g>
                        );
                      })}

                      {outPins.map((op, idx) => {
                        const py = ((idx + 1) * node.h) / (outPins.length + 1);
                        return (
                          <g key={op}>
                            <line
                              x1={node.w}
                              y1={py}
                              x2={node.w + 6}
                              y2={py}
                              stroke={stroke}
                              strokeWidth={1.2}
                            />
                            <text
                              x={node.w - 6}
                              y={py + 3}
                              textAnchor="end"
                              fontSize={9}
                              fontFamily="monospace"
                              fill="#e2e8f0"
                            >
                              {op}
                            </text>
                          </g>
                        );
                      })}

                      {showLiveValues && val && (
                        <text
                          x={node.w / 2}
                          y={node.h - 4}
                          textAnchor="middle"
                          fontSize={8}
                          fontFamily="monospace"
                          fill="#e0a43b"
                        >
                          {formatShortValue(val, radix)}
                        </text>
                      )}
                    </g>
                  );
                }

                // Generic RTL / Submodule Boxes
                let fill = isSelected ? '#171510' : '#0d1117';
                let border = isSelected
                  ? '#e0a43b'
                  : monoNetlist
                    ? '#cbd5e1'
                    : '#334155';
                const headerBg = '#1a1e27';

                if (!monoNetlist && !isSelected) {
                  if (node.kind === 'submodule') border = '#38bdf8';
                  else if (node.kind === 'dff') border = '#818cf8';
                  else if (node.kind === 'fsm_block') border = '#c084fc';
                  else if (node.kind === 'mux') border = '#fb923c';
                  else if (node.kind === 'alu_op') border = '#22d3ee';
                }
                if (isCrit && !isSelected) border = '#f59e0b';

                return (
                  <g
                    key={node.id}
                    data-node-interactive="true"
                    transform={`translate(${node.x}, ${node.y})`}
                    className={clickableSub || inspectable ? 'cursor-pointer' : 'cursor-default'}
                    onClick={(e) => {
                      if (inspectable) {
                        e.stopPropagation();
                        setSelectedNodeId((prev) => (prev === node.id ? null : node.id));
                      }
                    }}
                    onDoubleClick={() => {
                      if (clickableSub && node.childInstancePath) {
                        onDrillDown(node.childInstancePath);
                      }
                    }}
                    onMouseEnter={(ev) =>
                      node.signalPath &&
                      setHoveredSignal({ path: node.signalPath, x: ev.clientX, y: ev.clientY })
                    }
                    onMouseLeave={() => setHoveredSignal(null)}
                  >
                    <rect
                      width={node.w}
                      height={node.h}
                      rx={3}
                      fill={fill}
                      stroke={border}
                      strokeWidth={isSelected || isCrit ? 2.1 : 1.3}
                    />
                    <rect width={node.w} height={21} rx={2} fill={headerBg} />
                    {node.kind === 'dff' && (
                      <polygon
                        points={`0,${node.h - 16} 9,${node.h - 11} 0,${node.h - 6}`}
                        fill="#818cf8"
                      />
                    )}
                    <text
                      x={node.w / 2}
                      y={14}
                      textAnchor="middle"
                      fontSize={10}
                      fontWeight="600"
                      fontFamily="monospace"
                      fill="#f8fafc"
                    >
                      {node.label}
                    </text>
                    <text
                      x={node.w / 2}
                      y={37}
                      textAnchor="middle"
                      fontSize={9}
                      fontFamily="monospace"
                      fill="#94a3b8"
                    >
                      {showLiveValues && val ? formatShortValue(val, radix) : node.sublabel ?? ''}
                    </text>

                    {node.kind === 'submodule' && node.childInstancePath && (
                      <g
                        onClick={(e) => {
                          e.stopPropagation();
                          onDrillDown(node.childInstancePath!);
                        }}
                      >
                        <rect
                          x={node.w - 48}
                          y={node.h - 20}
                          width={42}
                          height={15}
                          rx={2}
                          fill="#1e2430"
                          stroke="#e0a43b"
                          strokeOpacity={0.6}
                          strokeWidth={0.9}
                        />
                        <text
                          x={node.w - 27}
                          y={node.h - 9.5}
                          textAnchor="middle"
                          fontSize={8.5}
                          fontWeight="600"
                          fill="#e0a43b"
                        >
                          Öffnen
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}
            </g>
          </svg>

          {/* Bottom-right interaction hint */}
          <div className="pointer-events-none absolute bottom-2 right-3 rounded bg-[#0a0c10]/85 px-2 py-0.5 text-[10px] text-zinc-500">
            Ziehen zum Verschieben, Mausrad / Strg+Rad / Pinch zum Zoomen, Klick auf LUT für Wahrheitstabelle
          </div>

          {/* Hover Signal Tooltip */}
          {hoveredSignal && hoveredSigInfo && (
            <div
              className="pointer-events-none fixed z-50 rounded-md border border-[#2a2f3a] bg-[#12151b]/95 px-2.5 py-1.5 text-[11px] shadow-xl"
              style={{ left: hoveredSignal.x + 14, top: hoveredSignal.y + 14 }}
            >
              <div className="font-mono font-semibold text-zinc-100">{hoveredSigInfo.path}</div>
              <div className="text-zinc-400">{formatVhdlType(hoveredSigInfo.type)}</div>
              {hoveredSigVal && (
                <div className="mt-1 font-mono text-[#e0a43b]">
                  Wert: {formatValue(hoveredSigVal, 'hex')} ({formatValue(hoveredSigVal, 'bin')})
                </div>
              )}
            </div>
          )}

          {/* Vector Input Popover */}
          {editingVectorPort && editingSig && editingSig.type.kind === 'vector' && (
            <div className="absolute right-4 top-4 z-40 w-64 rounded-lg border border-[#e0a43b]/50 bg-[#12151b] p-3 shadow-2xl">
              <div className="flex items-center justify-between border-b border-[#22262e] pb-1.5">
                <span className="font-mono text-xs font-semibold text-zinc-100">
                  {editingSig.name} [{editingSig.type.high}:{editingSig.type.low}]
                </span>
                <button
                  onClick={() => setEditingVectorPort(null)}
                  className="text-xs text-zinc-400 hover:text-white"
                >
                  Schließen
                </button>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const width =
                    editingSig.type.kind === 'vector'
                      ? editingSig.type.high - editingSig.type.low + 1
                      : 8;
                  const parsed = parseInt(hexInputText.replace(/^0x/i, ''), 16);
                  if (!Number.isNaN(parsed)) {
                    onSetInputValue(editingSig.name, {
                      kind: 'vector',
                      bits: toBinaryBits(parsed, width),
                      high: editingSig.type.kind === 'vector' ? editingSig.type.high : width - 1,
                      low: editingSig.type.kind === 'vector' ? editingSig.type.low : 0,
                      dir: editingSig.type.kind === 'vector' ? editingSig.type.dir : 'downto',
                    });
                  }
                  setEditingVectorPort(null);
                }}
                className="mt-2 space-y-2"
              >
                <div className="flex gap-1.5">
                  <input
                    autoFocus
                    value={hexInputText}
                    onChange={(e) => setHexInputText(e.target.value)}
                    placeholder="Hex z.B. 0A"
                    className="w-full rounded border border-[#2a2f3a] bg-[#0c0e12] px-2 py-1 font-mono text-xs text-white focus:border-[#e0a43b] focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="rounded bg-[#e0a43b] px-2.5 py-1 text-xs font-semibold text-zinc-950 hover:bg-[#f0ba58]"
                  >
                    OK
                  </button>
                </div>
                {editingVal?.kind === 'vector' && (
                  <div className="flex flex-wrap gap-1 pt-1">
                    {editingVal.bits.map((b, idx) => (
                      <button
                        type="button"
                        key={idx}
                        onClick={() => {
                          const nextBits = [...editingVal.bits];
                          nextBits[idx] = isLogicHigh(b) ? '0' : '1';
                          onSetInputValue(editingSig.name, { ...editingVal, bits: nextBits });
                        }}
                        className={`h-6 w-6 rounded font-mono text-[11px] font-bold border ${isLogicHigh(b)
                          ? 'border-[#e0a43b] bg-[#e0a43b]/15 text-[#e0a43b]'
                          : 'border-[#2a2f3a] bg-[#0c0e12] text-zinc-400'
                          }`}
                      >
                        {b}
                      </button>
                    ))}
                  </div>
                )}
              </form>
            </div>
          )}
        </div>

        {/* LUT / Primitive Inspector Drawer (RapidRTL-style Truth Table) */}
        {selectedNode && (
          <aside className="w-80 shrink-0 border-l border-[#22262e] bg-[#12151b] flex flex-col overflow-hidden text-xs">
            <div className="flex items-start justify-between border-b border-[#22262e] px-4 py-3">
              <div>
                <div className="font-semibold text-zinc-100">
                  {selectedNode.truthTable
                    ? `${selectedNode.label} (Lookup Table)`
                    : selectedNode.label}
                </div>
                <div className="font-mono text-[11px] text-zinc-400">
                  {selectedNode.sublabel || selectedNode.kind.toUpperCase()}
                </div>
              </div>
              <button
                onClick={() => setSelectedNodeId(null)}
                className="rounded p-1 text-zinc-400 hover:bg-[#1a1e27] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-5">
              {/* Description */}
              {selectedNode.description && (
                <div>
                  <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-[#e0a43b]">
                    Was ist das
                  </div>
                  <p className="text-xs leading-relaxed text-zinc-300">
                    {selectedNode.description}
                  </p>
                </div>
              )}

              {/* Truth Table */}
              {selectedNode.truthTable && (
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                      Wahrheitstabelle ({selectedNode.truthTable.inputNames.length}-Input)
                    </span>
                    <span className="font-mono text-[11px] text-[#e0a43b]">
                      INIT = {selectedNode.truthTable.initHex}
                    </span>
                  </div>

                  <div className="overflow-hidden rounded border border-[#22262e]">
                    <table className="w-full text-center font-mono text-[11px]">
                      <thead className="bg-[#0c0e12] text-zinc-400 border-b border-[#22262e]">
                        <tr>
                          {selectedNode.truthTable.inputNames.map((inName, idx) => (
                            <th key={idx} className="px-2 py-1.5 font-semibold">
                              {inName}
                            </th>
                          ))}
                          <th className="px-2 py-1.5 font-semibold text-[#e0a43b]">Y</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1d2129]">
                        {selectedNode.truthTable.rows.map((row, rIdx) => {
                          const matchesLive =
                            liveLutRowBits.length === row.inputs.length &&
                            row.inputs.every((bit, j) => liveLutRowBits[j] === bit);

                          return (
                            <tr
                              key={rIdx}
                              className={
                                matchesLive
                                  ? 'bg-[#e0a43b]/20 ring-1 ring-inset ring-[#e0a43b]/60'
                                  : row.output === 1
                                    ? 'bg-[#e0a43b]/6'
                                    : 'bg-[#0e1116]'
                              }
                            >
                              {row.inputs.map((b, cIdx) => (
                                <td key={cIdx} className="px-2 py-1 text-zinc-300">
                                  {b}
                                </td>
                              ))}
                              <td
                                className={`px-2 py-1 font-bold ${row.output === 1 ? 'text-[#e0a43b]' : 'text-zinc-500'
                                  }`}
                              >
                                {row.output}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <div className="mt-2 font-mono text-[11px] text-zinc-400">
                    Parameters: INIT = {selectedNode.truthTable.initDec} ({selectedNode.truthTable.initHex})
                  </div>
                </div>
              )}

              {/* Pin Connections */}
              {selectedNode.pinConnections && selectedNode.pinConnections.length > 0 && (
                <div>
                  <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                    Anschlüsse
                  </div>
                  <div className="space-y-1 font-mono text-[11px]">
                    {selectedNode.pinConnections.map((pc, idx) => {
                      const val = pc.signalPath
                        ? signalValues.get(pc.signalPath.toLowerCase())
                        : undefined;
                      return (
                        <div
                          key={idx}
                          className="flex items-center justify-between rounded border border-[#22262e] bg-[#0c0e12] px-2.5 py-1"
                        >
                          <div className="flex items-center gap-2">
                            <span className="text-zinc-500 w-7">{pc.pin}</span>
                            <span className="text-zinc-200">{pc.net}</span>
                          </div>
                          <span className="text-[#e0a43b]">
                            {val ? formatShortValue(val, radix) : '-'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};
