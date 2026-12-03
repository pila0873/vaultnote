import { useEffect, useMemo, useRef, useState } from 'react';
import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type Simulation,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from 'd3-force';
import type { GraphEdge, GraphNode } from '@vaultnote/core';
import { noteName, useAppStore } from '../store/useAppStore';
import { plural } from '../lib/plural';

interface SimNode extends GraphNode, SimulationNodeDatum {}

type SimLink = SimulationLinkDatum<SimNode> & { kind: GraphEdge['kind'] };

interface Transform {
  k: number;
  x: number;
  y: number;
}

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4;

function nodeRadius(node: SimNode): number {
  return 5 + Math.min(9, node.degree * 1.4);
}

function endpointId(value: SimLink['source']): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  return value.id;
}

export function GraphView() {
  const core = useAppStore((s) => s.core);
  const activePath = useAppStore((s) => s.activePath);
  const indexVersion = useAppStore((s) => s.indexVersion);
  const openNote = useAppStore((s) => s.openNote);
  const openPalette = useAppStore((s) => s.openPalette);
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);

  const [scope, setScope] = useState<'local' | 'all'>(activePath ? 'local' : 'all');
  const depth = settings.graphDepth;
  const includeTags = settings.graphTags;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const nodesRef = useRef<SimNode[]>([]);
  const linksRef = useRef<SimLink[]>([]);
  const simRef = useRef<Simulation<SimNode, SimLink> | null>(null);
  const transformRef = useRef<Transform>({ k: 1, x: 0, y: 0 });
  const hoverRef = useRef<string | null>(null);
  const selectedRef = useRef<string | null>(null);
  const drawRef = useRef<() => void>(() => {});
  const dragRef = useRef<{ node: SimNode | null; moved: boolean }>({ node: null, moved: false });
  const panRef = useRef<{ active: boolean; lastX: number; lastY: number; moved: boolean }>({
    active: false,
    lastX: 0,
    lastY: 0,
    moved: false,
  });

  const graphData = useMemo(() => {
    if (!core) return { nodes: [], edges: [] };
    return core.graph.getGraph({
      center: scope === 'local' ? (activePath ?? undefined) : undefined,
      depth,
      includeTags,
    });
    // indexVersion: триггер пересборки после сохранения
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [core, scope, activePath, depth, includeTags, indexVersion]);

  const draw = useMemo(() => {
    return () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = window.devicePixelRatio || 1;
      const width = canvas.width / dpr;
      const height = canvas.height / dpr;
      if (width === 0 || height === 0) return;

      const styles = getComputedStyle(canvas);
      const cssVar = (name: string, fallback: string): string =>
        styles.getPropertyValue(name).trim() || fallback;

      const colorNote = cssVar('--graph-note', '#7aa2f7');
      const colorTag = cssVar('--graph-tag', '#e0af68');
      const colorEdge = cssVar('--graph-edge', '#3b4261');
      const colorLabel = cssVar('--graph-label', '#c0caf5');
      const colorActive = cssVar('--graph-active', '#ff9e64');

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const t = transformRef.current;
      ctx.save();
      ctx.translate(width / 2 + t.x, height / 2 + t.y);
      ctx.scale(t.k, t.k);

      const nodes = nodesRef.current;
      const byId = new Map(nodes.map((node) => [node.id, node]));
      const hovered = hoverRef.current;
      const selected = selectedRef.current;
      const highlighted = new Set<string>();
      if (hovered) {
        highlighted.add(hovered);
        for (const link of linksRef.current) {
          const from = endpointId(link.source);
          const to = endpointId(link.target);
          if (from === hovered) highlighted.add(to);
          if (to === hovered) highlighted.add(from);
        }
      }

      ctx.lineWidth = 1 / t.k;
      for (const link of linksRef.current) {
        const from = byId.get(endpointId(link.source));
        const to = byId.get(endpointId(link.target));
        if (!from?.x || !from?.y || !to?.x || !to?.y) continue;

        const fromId = from.id;
        const toId = to.id;
        const dim = hovered !== null && !(highlighted.has(fromId) && highlighted.has(toId));
        ctx.strokeStyle = colorEdge;
        ctx.globalAlpha = dim ? 0.18 : 0.75;
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.lineTo(to.x, to.y);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      for (const node of nodes) {
        if (node.x == null || node.y == null) continue;
        const isHovered = hovered === node.id;
        const isSelected = selected === node.id;
        const dim = hovered !== null && !highlighted.has(node.id);

        ctx.globalAlpha = dim ? 0.25 : 1;
        ctx.beginPath();
        ctx.arc(node.x, node.y, nodeRadius(node) + (isHovered ? 2 : 0), 0, Math.PI * 2);
        ctx.fillStyle = node.kind === 'tag' ? colorTag : colorNote;
        ctx.fill();

        if (isSelected) {
          ctx.lineWidth = 2 / t.k;
          ctx.strokeStyle = colorActive;
          ctx.stroke();
        }

        if (isHovered || isSelected || node.degree > 2 || node.kind === 'tag') {
          const fontSize = 11 / t.k;
          ctx.font = `${fontSize}px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          ctx.fillStyle = colorLabel;
          ctx.fillText(node.label, node.x, node.y + nodeRadius(node) + 5 / t.k);
        }
      }

      ctx.restore();
      ctx.globalAlpha = 1;
    };
  }, []);

  drawRef.current = draw;

  // размер канваса
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      const rect = container.getBoundingClientRect();
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      canvas.style.width = `${rect.width}px`;
      canvas.style.height = `${rect.height}px`;
      drawRef.current();
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  // симуляция
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    simRef.current?.stop();

    const previous = new Map(nodesRef.current.map((node) => [node.id, node]));
    const nodes: SimNode[] = graphData.nodes.map((node) => {
      const old = previous.get(node.id);
      return {
        ...node,
        x: old?.x ?? (Math.random() - 0.5) * 220,
        y: old?.y ?? (Math.random() - 0.5) * 220,
      };
    });
    const links: SimLink[] = graphData.edges.map((edge) => ({
      source: edge.source,
      target: edge.target,
      kind: edge.kind,
    }));

    nodesRef.current = nodes;
    linksRef.current = links;

    if (nodes.length === 0) {
      drawRef.current();
      return;
    }

    const width = canvas.width / (window.devicePixelRatio || 1);
    const height = canvas.height / (window.devicePixelRatio || 1);

    const simulation = forceSimulation<SimNode, SimLink>(nodes)
      .force(
        'link',
        forceLink<SimNode, SimLink>(links)
          .id((node) => node.id)
          .distance(78)
          .strength(0.5),
      )
      .force('charge', forceManyBody().strength(-190))
      .force('collide', forceCollide<SimNode>().radius((node) => nodeRadius(node) + 7))
      .force('center', forceCenter(0, 0))
      .force('x', forceX(0).strength(0.05))
      .force('y', forceY(0).strength(0.05))
      .alpha(0.9);

    simulation.on('tick', () => {
      if (width > 0 && height > 0) drawRef.current();
    });

    simRef.current = simulation;
    drawRef.current();

    return () => {
      simulation.stop();
    };
  }, [graphData]);

  // зум колесом: нативно, чтобы можно было отменить скролл страницы
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const sx = event.clientX - rect.left;
      const sy = event.clientY - rect.top;
      const width = rect.width;
      const height = rect.height;
      const t = transformRef.current;

      const factor = Math.exp(-event.deltaY * 0.0015);
      const nextK = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, t.k * factor));
      const graphX = (sx - (width / 2 + t.x)) / t.k;
      const graphY = (sy - (height / 2 + t.y)) / t.k;

      transformRef.current = {
        k: nextK,
        x: sx - width / 2 - graphX * nextK,
        y: sy - height / 2 - graphY * nextK,
      };
      drawRef.current();
    };

    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, []);

  const toGraph = (clientX: number, clientY: number): { x: number; y: number } => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const t = transformRef.current;
    return {
      x: (clientX - rect.left - (rect.width / 2 + t.x)) / t.k,
      y: (clientY - rect.top - (rect.height / 2 + t.y)) / t.k,
    };
  };

  const hitTest = (clientX: number, clientY: number): SimNode | null => {
    const point = toGraph(clientX, clientY);
    for (const node of nodesRef.current) {
      if (node.x == null || node.y == null) continue;
      const dx = node.x - point.x;
      const dy = node.y - point.y;
      const radius = nodeRadius(node) + 6;
      if (dx * dx + dy * dy <= radius * radius) return node;
    }
    return null;
  };

  const resetView = () => {
    transformRef.current = { k: 1, x: 0, y: 0 };
    selectedRef.current = null;
    drawRef.current();
  };

  const activateNode = (node: SimNode) => {
    if (node.kind === 'tag') {
      openPalette(`#${node.id.replace(/^#tag:/, '')}`);
      return;
    }
    void openNote(node.id);
  };

  return (
    <div className="graph-view">
      <h1 className="sr-only">Граф связей</h1>
      <div className="graph-toolbar">
        <div className="segmented" role="group" aria-label="Область графа">
          <button
            type="button"
            className={scope === 'local' ? 'is-active' : ''}
            onClick={() => setScope('local')}
            disabled={!activePath}
            title={activePath ? `Вокруг ${noteName(activePath)}` : 'Заметка не выбрана'}
          >
            Локальный
          </button>
          <button
            type="button"
            className={scope === 'all' ? 'is-active' : ''}
            onClick={() => setScope('all')}
          >
            Весь vault
          </button>
        </div>

        <label className="graph-option">
          Глубина
          <input
            type="range"
            min={1}
            max={4}
            step={1}
            value={depth}
            onChange={(event) => updateSettings({ graphDepth: Number(event.target.value) })}
          />
          <span className="graph-option-value">{depth}</span>
        </label>

        <label className="graph-option">
          <input
            type="checkbox"
            checked={includeTags}
            onChange={(event) => updateSettings({ graphTags: event.target.checked })}
          />
          теги
        </label>

        <button type="button" className="ghost-button" onClick={resetView}>
          Сбросить вид
        </button>

        <span className="graph-count">
          {graphData.nodes.length} {plural.nodes(graphData.nodes.length)} ·{' '}
          {graphData.edges.length} {plural.edges(graphData.edges.length)}
        </span>
      </div>

      <div className="graph-canvas-wrap" ref={containerRef}>
        <canvas
          ref={canvasRef}
          className="graph-canvas"
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            const node = hitTest(event.clientX, event.clientY);
            event.currentTarget.setPointerCapture(event.pointerId);
            dragRef.current = { node, moved: false };
            if (node) {
              node.fx = node.x;
              node.fy = node.y;
              simRef.current?.alphaTarget(0.2).restart();
            } else {
              panRef.current = {
                active: true,
                lastX: event.clientX,
                lastY: event.clientY,
                moved: false,
              };
            }
          }}
          onPointerMove={(event) => {
            const drag = dragRef.current;
            if (drag.node) {
              const point = toGraph(event.clientX, event.clientY);
              drag.node.fx = point.x;
              drag.node.fy = point.y;
              drag.moved = drag.moved || Math.abs(event.movementX) + Math.abs(event.movementY) > 2;
              simRef.current?.alphaTarget(0.2).restart();
              return;
            }

            if (panRef.current.active) {
              const dx = event.clientX - panRef.current.lastX;
              const dy = event.clientY - panRef.current.lastY;
              if (Math.abs(dx) + Math.abs(dy) > 1) panRef.current.moved = true;
              panRef.current.lastX = event.clientX;
              panRef.current.lastY = event.clientY;
              transformRef.current = {
                k: transformRef.current.k,
                x: transformRef.current.x + dx,
                y: transformRef.current.y + dy,
              };
              drawRef.current();
              return;
            }

            const hovered = hitTest(event.clientX, event.clientY);
            const next = hovered?.id ?? null;
            if (next !== hoverRef.current) {
              hoverRef.current = next;
              event.currentTarget.style.cursor = next ? 'pointer' : 'grab';
              drawRef.current();
            }
          }}
          onPointerUp={(event) => {
            const drag = dragRef.current;
            if (drag.node) {
              const node = drag.node;
              const moved = drag.moved;
              node.fx = null;
              node.fy = null;
              simRef.current?.alphaTarget(0);
              if (!moved) {
                selectedRef.current = node.id;
                drawRef.current();
                activateNode(node);
              }
              dragRef.current = { node: null, moved: false };
              return;
            }

            if (panRef.current.active && !panRef.current.moved) {
              resetView();
            }
            panRef.current = { active: false, lastX: 0, lastY: 0, moved: false };
            dragRef.current = { node: null, moved: false };
          }}
          onPointerCancel={() => {
            dragRef.current = { node: null, moved: false };
            panRef.current = { active: false, lastX: 0, lastY: 0, moved: false };
          }}
          onPointerLeave={() => {
            if (!dragRef.current.node && !panRef.current.active) {
              hoverRef.current = null;
              drawRef.current();
            }
          }}
        />

        {graphData.nodes.length === 0 ? (
          <div className="graph-empty">
            <p>Связей пока нет.</p>
            <p className="muted">Добавьте [[ссылку]] в заметку, узлы появятся здесь.</p>
          </div>
        ) : null}
      </div>
    </div>
  );
}
