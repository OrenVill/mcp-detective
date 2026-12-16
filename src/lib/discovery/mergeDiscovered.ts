import type { DiscoveredTool, MetaToolKind } from '../../types';

/** Higher trust kinds win name collisions — bulk listing beats search/proxy heuristics. */
const SOURCE_TRUST: Partial<Record<MetaToolKind, number>> = {
  bulk_list: 100,
  paginated_list: 90,
  hybrid_index: 80,
  manifest: 75,
  category_index: 70,
  enable_capability: 60,
  search: 40,
  proxy_invoke: 20,
};

function trustScore(tool: DiscoveredTool): number {
  return SOURCE_TRUST[tool.source.kind] ?? 50;
}

/** Dedupe discovered tools by name; keep the higher-trust source when names collide. */
export function mergeDiscoveredTools(
  existing: DiscoveredTool[] | undefined,
  incoming: DiscoveredTool[],
): DiscoveredTool[] {
  const byName = new Map((existing ?? []).map((t) => [t.name, t]));
  for (const t of incoming) {
    const prev = byName.get(t.name);
    if (!prev || trustScore(t) > trustScore(prev)) byName.set(t.name, t);
  }
  return Array.from(byName.values());
}
