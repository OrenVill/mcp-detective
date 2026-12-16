import { describe, expect, it } from 'vitest';
import type { DiscoveredTool } from '../../types';
import { mergeDiscoveredTools } from './mergeDiscovered';

const tool = (name: string): DiscoveredTool => ({
  name,
  inputSchema: { type: 'object' },
  source: { via: 'list_tools', kind: 'bulk_list' },
});

describe('mergeDiscoveredTools', () => {
  it('merges new names into an empty list', () => {
    expect(mergeDiscoveredTools(undefined, [tool('a'), tool('b')])).toHaveLength(2);
  });

  it('keeps the higher-trust source when names collide', () => {
    const searchProxy = {
      ...tool('a'),
      description: 'search',
      source: { via: 'list_tools', kind: 'search' as const },
    };
    const bulk = { ...tool('a'), description: 'bulk', source: { via: 'list_tools', kind: 'bulk_list' as const } };
    expect(mergeDiscoveredTools([searchProxy], [bulk])[0].description).toBe('bulk');
    expect(mergeDiscoveredTools([bulk], [searchProxy])[0].description).toBe('bulk');
  });

  it('appends tools that are not already present', () => {
    const merged = mergeDiscoveredTools([tool('a')], [tool('b')]);
    expect(merged.map((t) => t.name)).toEqual(['a', 'b']);
  });
});
