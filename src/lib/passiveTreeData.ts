import type {
  BuildPlannerPassiveEntry,
  OfficialPassiveTreeBundle,
  PassiveNode,
  Poe2Build,
} from '../types/poe2.ts';
import { isWeaponSetRestrictedNode } from './buildEngine.ts';

export const OFFICIAL_TREE_BUNDLE_URL = '/game-data/poe2-passive-tree.json';

let cachedBundle: OfficialPassiveTreeBundle | null = null;
let pendingPromise: Promise<OfficialPassiveTreeBundle> | null = null;

export function getCachedOfficialPassiveTree(): OfficialPassiveTreeBundle | null {
  return cachedBundle;
}

export function setCachedOfficialPassiveTree(bundle: OfficialPassiveTreeBundle | null): void {
  cachedBundle = bundle;
  pendingPromise = bundle ? Promise.resolve(bundle) : null;
}

/**
 * Fetches and caches the versioned static PoE 2 1.0.1 passive tree bundle from `/game-data/poe2-passive-tree.json`.
 * Zero runtime GitHub requests ever occur in the browser.
 */
export async function loadOfficialPassiveTree(): Promise<OfficialPassiveTreeBundle> {
  if (cachedBundle) return cachedBundle;
  if (pendingPromise) return pendingPromise;

  pendingPromise = fetch(OFFICIAL_TREE_BUNDLE_URL)
    .then((res) => {
      if (!res.ok) {
        throw new Error(`Failed to load official PoE 2 passive tree bundle (${res.status})`);
      }
      return res.json() as Promise<OfficialPassiveTreeBundle>;
    })
    .then((bundle) => {
      cachedBundle = bundle;
      return bundle;
    })
    .catch((err) => {
      pendingPromise = null;
      throw err;
    });

  return pendingPromise;
}

export function weaponSetCodeToName(code: number | undefined): PassiveNode['weaponSet'] {
  if (code === 1) return 'Set I';
  if (code === 2) return 'Set II';
  return 'Shared';
}

export function weaponSetNameToCode(name: PassiveNode['weaponSet']): 0 | 1 | 2 {
  if (name === 'Set I') return 1;
  if (name === 'Set II') return 2;
  return 0;
}

export function resolveClassStartNodeId(
  bundle: OfficialPassiveTreeBundle,
  className: string,
): string | null {
  const target = className.trim().toLowerCase();
  for (const [name, id] of Object.entries(bundle.classStarts)) {
    if (name.toLowerCase() === target) return id;
  }
  return bundle.classStarts.Witch || Object.values(bundle.classStarts)[0] || null;
}

export function resolveAscendancyStartNodeId(
  bundle: OfficialPassiveTreeBundle,
  ascendancy: string,
): string | null {
  const target = ascendancy.trim().toLowerCase();
  if (!target) return null;
  for (const [name, id] of Object.entries(bundle.ascendancyStarts)) {
    if (name.toLowerCase() === target) return id;
  }
  return null;
}

/**
 * Materializes full `PassiveNode[]` from the static 1.0.1 tree bundle and a compact list of
 * GGG Build Planner `passives[]` entries, enforcing Weapon Set rules on Keystones & Jewel sockets.
 */
export function materializeOfficialPassiveTree(
  bundle: OfficialPassiveTreeBundle,
  className: string,
  ascendancy: string,
  passives: BuildPlannerPassiveEntry[] = [],
): PassiveNode[] {
  const allocMap = new Map<string, PassiveNode['weaponSet']>();
  for (const entry of passives) {
    const id = String(entry.id).trim();
    if (!id) continue;
    allocMap.set(id, weaponSetCodeToName(entry.weapon_set));
  }

  const classStartId = resolveClassStartNodeId(bundle, className);
  if (classStartId) {
    allocMap.set(classStartId, 'Shared');
  }
  const ascStartId = resolveAscendancyStartNodeId(bundle, ascendancy);
  if (ascStartId && passives.some((p) => String(p.id) === ascStartId)) {
    allocMap.set(ascStartId, 'Shared');
  }

  return bundle.nodes.map((n) => {
    const allocated = allocMap.has(n.id);
    const requestedSet = allocMap.get(n.id) ?? 'Shared';
    const weaponSet: PassiveNode['weaponSet'] =
      n.kind === 'Start' || isWeaponSetRestrictedNode(n) ? 'Shared' : requestedSet;

    return {
      id: n.id,
      name: n.name,
      kind: n.kind,
      x: n.x,
      y: n.y,
      allocated,
      weaponSet,
      category: n.category,
      stats: n.stats,
      connections: n.connections,
      pointCost: n.kind === 'Start' ? 0 : 1,
      group: n.group,
      orbit: n.orbit,
      orbitIndex: n.orbitIndex,
      ascendancyName: n.ascendancyName,
      recipe: n.recipe,
      classStartNames: n.classStartNames,
    };
  });
}

/**
 * Extracts compact passive ids from a full `PassiveNode[]` array for a Path of Mastery JSON file.
 */
export function extractCompactPassives(passiveNodes: PassiveNode[]): BuildPlannerPassiveEntry[] {
  const out: BuildPlannerPassiveEntry[] = [];
  for (const node of passiveNodes) {
    if (!node.allocated) continue;
    const ws = isWeaponSetRestrictedNode(node) || node.kind === 'Start' ? 0 : weaponSetNameToCode(node.weaponSet);
    const entry: BuildPlannerPassiveEntry = { id: node.id };
    if (ws !== 0) entry.weapon_set = ws;
    out.push(entry);
  }
  return out;
}

/**
 * Hydrates a build onto the official 1.0.1 passive tree bundle when the build carries compact
 * `passives[]` entries, is tagged with an official `treePatchVersion`, or has no inline `passiveNodes`.
 * Leaves custom synthetic/test trees untouched when `passiveNodes` is already populated without `treePatchVersion`.
 */
export function hydrateBuildWithOfficialTree(
  build: Poe2Build,
  bundle: OfficialPassiveTreeBundle | null,
): Poe2Build {
  if (!bundle) return build;

  const hasCompactPassives = Array.isArray(build.passives) && build.passives.length > 0;
  const isOfficialTagged = Boolean(build.treePatchVersion);
  const alreadyFullOfficial =
    build.passiveNodes.length === bundle.nodes.length && build.treePatchVersion === bundle.patchVersion;

  if (alreadyFullOfficial) {
    return build;
  }

  if (hasCompactPassives || isOfficialTagged || build.passiveNodes.length === 0) {
    const seedPassives: BuildPlannerPassiveEntry[] = hasCompactPassives
      ? build.passives!
      : extractCompactPassives(build.passiveNodes);

    const hydratedNodes = materializeOfficialPassiveTree(
      bundle,
      build.className,
      build.ascendancy,
      seedPassives,
    );

    return {
      ...build,
      treePatchVersion: bundle.patchVersion,
      passives: extractCompactPassives(hydratedNodes),
      passiveNodes: hydratedNodes,
    };
  }

  return build;
}

/**
 * Produces a lightweight copy of a build for server persistence or `?b=` share links:
 * when bound to the official 1.0.1 passive tree, strips the 5,629-node static graph and keeps
 * only the compact `passives[]` selection list (~2 KB).
 */
export function compactBuildForTransport(build: Poe2Build): Poe2Build {
  const isOfficial = Boolean(build.treePatchVersion) || build.passiveNodes.length > 2000;
  if (!isOfficial) return build;
  const compactPassives =
    build.passiveNodes.length > 0
      ? extractCompactPassives(build.passiveNodes)
      : build.passives || [];
  return {
    ...build,
    treePatchVersion: build.treePatchVersion || '1.0.1',
    passives: compactPassives,
    passiveNodes: [],
  };
}

/**
 * Looks up a real 1.0.1 Distilled Emotion / Liquid anoint recipe for a Notable by name.
 */
export function lookupAnointRecipe(
  bundle: OfficialPassiveTreeBundle | null,
  notableName: string,
): { id: string; name: string; recipe: string[]; stats: string[] } | null {
  if (!bundle || !notableName.trim()) return null;
  const target = notableName.trim().toLowerCase();
  const match = bundle.nodes.find(
    (n) => n.recipe && n.recipe.length > 0 && n.name.toLowerCase() === target,
  );
  if (!match || !match.recipe) return null;
  return {
    id: match.id,
    name: match.name,
    recipe: match.recipe,
    stats: match.stats,
  };
}
