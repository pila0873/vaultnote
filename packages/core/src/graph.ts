// GraphService: note/attachment/tag nodes and link/embed/tag edges.
// Local graph is an undirected BFS from the center note, like Obsidian.

import type {
  GraphData,
  GraphEdge,
  GraphNode,
  GraphService,
  IndexService,
  NoteMeta,
} from './types';
import { basename, dirname, normalizeVaultPath } from './utils';

export class GraphServiceImpl implements GraphService {
  constructor(private readonly index: IndexService) {}

  getGraph(opts: {
    center?: string;
    depth?: number;
    includeTags?: boolean;
    limit?: number;
  } = {}): GraphData {
    const limit = Math.max(1, opts.limit ?? 5000);
    const depth = Math.max(0, opts.depth ?? 2);
    const notes = this.index.getAllNotes();
    const byPath = new Map<string, NoteMeta>();
    for (const note of notes) byPath.set(note.path, note);

    const edges: GraphEdge[] = [];
    const edgeKeys = new Set<string>();
    const addEdge = (edge: GraphEdge): void => {
      const key = `${edge.source}\u0000${edge.target}\u0000${edge.kind}`;
      if (edgeKeys.has(key)) return;
      edgeKeys.add(key);
      edges.push(edge);
    };

    const tagIds = new Set<string>();
    for (const note of notes) {
      for (const link of note.links) {
        if (!link.target) continue;
        if (link.target === note.path) continue;
        if (!byPath.has(link.target)) continue;
        addEdge({
          source: note.path,
          target: link.target,
          kind: link.kind === 'embed' ? 'embed' : 'link',
        });
      }
      if (opts.includeTags && note.kind === 'md') {
        for (const tag of note.tags) {
          const id = `#tag:${tag}`;
          tagIds.add(id);
          addEdge({ source: note.path, target: id, kind: 'tag' });
        }
      }
    }

    const referenced = new Set<string>();
    for (const edge of edges) {
      referenced.add(edge.source);
      referenced.add(edge.target);
    }

    const shouldInclude = (note: NoteMeta): boolean =>
      note.kind === 'md' || referenced.has(note.path);

    let nodeIds = new Set<string>();
    for (const note of notes) if (shouldInclude(note)) nodeIds.add(note.path);
    for (const id of tagIds) nodeIds.add(id);

    if (opts.center) {
      const center = this.resolveCenter(opts.center, nodeIds);
      if (!center) return { nodes: [], edges: [] };
      const adjacency = new Map<string, Set<string>>();
      for (const edge of edges) {
        if (!adjacency.has(edge.source)) adjacency.set(edge.source, new Set());
        if (!adjacency.has(edge.target)) adjacency.set(edge.target, new Set());
        adjacency.get(edge.source)!.add(edge.target);
        adjacency.get(edge.target)!.add(edge.source);
      }

      const visited = new Set<string>([center]);
      let frontier: string[] = [center];
      for (let level = 0; level < depth && frontier.length > 0; level += 1) {
        const next: string[] = [];
        for (const id of frontier) {
          if (visited.size >= limit) break;
          for (const neighbour of adjacency.get(id) ?? []) {
            if (visited.has(neighbour)) continue;
            if (visited.size >= limit) break;
            visited.add(neighbour);
            next.push(neighbour);
          }
        }
        frontier = next;
      }
      nodeIds = visited;
    }

    let degree = new Map<string, number>();
    for (const id of nodeIds) degree.set(id, 0);
    for (const edge of edges) {
      if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) continue;
      degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1);
      degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
    }

    if (nodeIds.size > limit) {
      const kept = [...nodeIds]
        .sort((a, b) => {
          const diff = (degree.get(b) ?? 0) - (degree.get(a) ?? 0);
          if (diff !== 0) return diff;
          return a.localeCompare(b);
        })
        .slice(0, limit);
      nodeIds = new Set(kept);
      if (opts.center) {
        const center = this.resolveCenter(opts.center, new Set([...byPath.keys()]));
        if (center) nodeIds.add(center);
      }
    }

    degree = new Map<string, number>();
    for (const id of nodeIds) degree.set(id, 0);
    const finalEdges: GraphEdge[] = [];
    for (const edge of edges) {
      if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) continue;
      finalEdges.push(edge);
      degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1);
      degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
    }
    finalEdges.sort(
      (a, b) => a.source.localeCompare(b.source) || a.target.localeCompare(b.target),
    );

    const nodes: GraphNode[] = [];
    for (const id of [...nodeIds].sort()) {
      const note = byPath.get(id);
      if (note) {
        nodes.push({
          id,
          label: note.title,
          kind: note.kind === 'md' ? 'note' : 'attachment',
          degree: degree.get(id) ?? 0,
          folder: dirname(id),
        });
        continue;
      }
      if (id.startsWith('#tag:')) {
        const name = id.slice('#tag:'.length);
        nodes.push({
          id,
          label: `#${name}`,
          kind: 'tag',
          degree: degree.get(id) ?? 0,
          folder: '',
        });
      }
    }

    return { nodes, edges: finalEdges };
  }

  private resolveCenter(center: string, known: Set<string>): string | null {
    if (known.has(center)) return center;
    let normalized: string;
    try {
      normalized = normalizeVaultPath(center);
    } catch {
      return null;
    }
    if (known.has(normalized)) return normalized;
    const lower = normalized.toLowerCase();
    for (const id of known) {
      const value = id.toLowerCase();
      if (value === lower) return id;
      if (value === `${lower}.md`) return id;
      if (lower.endsWith('.md') && value === lower.slice(0, -3)) return id;
      if (basename(value) === basename(lower)) return id;
    }
    return null;
  }
}
