import type { PassiveAllocation, PassiveNode, Poe2Build } from '../types/poe2.ts';

export interface PassiveTreeClass {
  name: string;
  baseStr: number;
  baseDex: number;
  baseInt: number;
  ascendancies: {
    id: string;
    name: string;
    published: boolean;
    signature: string;
  }[];
}

export interface PassiveTreeNode {
  name: string;
  kind: PassiveNode['kind'];
  x: number;
  y: number;
  stats: string[];
  out: string[];
  ascendancy: string | null;
}

export interface PassiveTreeFile {
  patch: string;
  sourceCommit: string;
  sourceRepo: string;
  sourceSha256: string;
  nodeCount: number;
  classes: PassiveTreeClass[];
  nodes: Record<string, PassiveTreeNode>;
}

const EXPECTED_PATCH = '1.0.1';

export function assertPassiveTree(tree: PassiveTreeFile): void {
  if (tree.patch !== EXPECTED_PATCH) {
    throw new Error(`Passive tree patch is ${tree.patch}, expected ${EXPECTED_PATCH}.`);
  }
  if (!tree.nodes || typeof tree.nodes !== 'object') {
    throw new Error('Passive tree is missing its node table.');
  }
  for (const [id, node] of Object.entries(tree.nodes)) {
    if (!node || typeof node.name !== 'string' || !Array.isArray(node.stats)) {
      throw new Error(`Passive node ${id} is missing a name or stats array.`);
    }
    if ((node.kind === 'Notable' || node.kind === 'Keystone') && node.name.trim().length === 0) {
      throw new Error(`Passive node ${id} is a ${node.kind} with no name.`);
    }
  }
}

export function classStartingAttributes(
  tree: PassiveTreeFile,
  className: string,
): { strength: number; dexterity: number; intelligence: number } | null {
  const found = tree.classes.find((c) => c.name.toLowerCase() === className.trim().toLowerCase());
  if (!found) return null;
  return { strength: found.baseStr, dexterity: found.baseDex, intelligence: found.baseInt };
}

function categoryFor(stats: string[]): PassiveNode['category'] {
  const text = stats.join(' ').toLowerCase();
  if (text.includes('critical')) return 'Crit';
  if (
    text.includes('life') ||
    text.includes('energy shield') ||
    text.includes('armour') ||
    text.includes('evasion') ||
    text.includes('resistance')
  ) {
    return 'Defense';
  }
  return 'Utility';
}

/**
 * Resolves official passive hashes against the pinned GGG tree.
 * Includes allocated nodes and one hop of neighbours so links can be drawn.
 * Unknown hashes are returned, never replaced with made-up nodes.
 */
export function resolvePassiveAllocation(
  allocation: PassiveAllocation,
  tree: PassiveTreeFile,
): { nodes: PassiveNode[]; unresolved: number[] } {
  const set1 = new Set(allocation.specialisations.set1);
  const set2 = new Set(allocation.specialisations.set2);
  const set3 = new Set(allocation.specialisations.set3);
  const allocatedIds = new Set<number>([
    ...allocation.hashes,
    ...allocation.specialisations.set1,
    ...allocation.specialisations.set2,
    ...allocation.specialisations.set3,
  ]);

  const unresolved: number[] = [];
  const include = new Set<string>();
  for (const id of allocatedIds) {
    const key = String(id);
    if (!tree.nodes[key]) {
      unresolved.push(id);
      continue;
    }
    include.add(key);
    for (const next of tree.nodes[key].out) {
      if (tree.nodes[next]) include.add(next);
    }
  }

  // One reverse hop: nodes that connect into an allocated node.
  for (const [id, node] of Object.entries(tree.nodes)) {
    if (include.has(id)) continue;
    if (node.out.some((next) => allocatedIds.has(Number(next)))) {
      include.add(id);
    }
  }

  const nodes: PassiveNode[] = [];
  for (const id of include) {
    const raw = tree.nodes[id];
    const numeric = Number(id);
    const allocated = allocatedIds.has(numeric);
    let weaponSet: PassiveNode['weaponSet'] = 'Shared';
    if (set3.has(numeric)) weaponSet = 'Set III';
    else if (set2.has(numeric)) weaponSet = 'Set II';
    else if (set1.has(numeric)) weaponSet = 'Set I';
    nodes.push({
      id,
      name: raw.name,
      kind: raw.kind,
      x: raw.x,
      y: raw.y,
      allocated,
      weaponSet,
      category: categoryFor(raw.stats),
      stats: raw.stats.slice(0, 12),
      connections: raw.out.filter((next) => include.has(next)),
      pointCost: raw.kind === 'Jewel' ? 0 : 1,
    });
  }

  nodes.sort((a, b) => Number(a.id) - Number(b.id));
  return { nodes, unresolved };
}

export function applyPassiveTree(build: Poe2Build, tree: PassiveTreeFile | null): Poe2Build {
  const allocation = build.passiveAllocation;
  if (!allocation) return build;
  if (build.passiveNodes.length > 0) return build;
  if (!tree) {
    const unresolved = [
      ...allocation.hashes,
      ...allocation.specialisations.set1,
      ...allocation.specialisations.set2,
      ...allocation.specialisations.set3,
    ];
    return {
      ...build,
      passiveAllocation: { ...allocation, unresolvedHashes: unresolved },
    };
  }
  assertPassiveTree(tree);
  const { nodes, unresolved } = resolvePassiveAllocation(allocation, tree);
  const starting = classStartingAttributes(tree, build.className);
  const baseAttributes =
    build.baseAttributes.strength || build.baseAttributes.dexterity || build.baseAttributes.intelligence
      ? build.baseAttributes
      : starting || build.baseAttributes;
  return {
    ...build,
    baseAttributes,
    passiveNodes: nodes,
    passiveAllocation: { ...allocation, unresolvedHashes: unresolved },
  };
}
