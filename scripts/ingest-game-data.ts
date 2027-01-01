import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { extractStatsFromModLines } from '../src/lib/itemParser.ts';
import { assertPassiveTree, type PassiveTreeFile } from '../src/lib/passiveTree.ts';
import type { CompendiumClass, CompendiumGem, CompendiumMechanic } from '../src/types/poe2.ts';

interface RawGameDataSource {
  schemaVersion: string;
  bundleVersion: string;
  patchVersion: string;
  leagueName: string;
  sourceNote: string;
  modCoverageChecks: string[];
  gems: CompendiumGem[];
  mechanics: CompendiumMechanic[];
}

const PATCH = '1.0.1';
const ROOT = process.cwd();
const SOURCE_PATH = path.resolve(ROOT, 'game-data/sources/poe2-source.json');
const TREE_PATH = path.resolve(ROOT, 'game-data/sources/passive-tree-1.0.1.json');
const OUTPUT_PATH = path.resolve(ROOT, 'public/game-data/poe2-bundle.json');
const PUBLIC_TREE_PATH = path.resolve(ROOT, 'public/game-data/passive-tree.json');

function classesFromTree(tree: PassiveTreeFile): CompendiumClass[] {
  return tree.classes.map((entry) => ({
    name: entry.name,
    primaryAttributes: `${entry.baseStr} Strength / ${entry.baseDex} Dexterity / ${entry.baseInt} Intelligence`,
    playstyleIdentity: `Starting attributes from the official ${tree.patch} passive tree export. No class fantasy was added.`,
    ascendancies: entry.ascendancies.map((ascendancy) => ({
      name: ascendancy.name,
      signature: ascendancy.signature,
      published: ascendancy.published,
    })),
  }));
}

function main() {
  const source = JSON.parse(fs.readFileSync(SOURCE_PATH, 'utf8')) as RawGameDataSource;
  const tree = JSON.parse(fs.readFileSync(TREE_PATH, 'utf8')) as PassiveTreeFile;
  assertPassiveTree(tree);

  if (tree.patch !== PATCH) {
    throw new Error(`Refusing to ingest passive tree patch ${tree.patch}.`);
  }
  if (!source.schemaVersion || !Array.isArray(source.gems)) {
    throw new Error('Invalid game-data source schema.');
  }

  const unrecognized: string[] = [];
  for (const modLine of source.modCoverageChecks || []) {
    const parsed = extractStatsFromModLines([modLine]);
    const hasNonZero = Object.values(parsed).some((value) => typeof value === 'number' && value !== 0);
    if (!hasNonZero) unrecognized.push(modLine);
  }
  if (unrecognized.length > 0) {
    console.error('Unrecognized mod lines detected during ingestion:', unrecognized);
    process.exitCode = 1;
    return;
  }

  const classes = classesFromTree(tree);
  const mechanics = (source.mechanics || []).map((mechanic) => ({
    ...mechanic,
    patchTag: mechanic.patchTag.startsWith('0.') ? 'Curated note, not a datamine' : mechanic.patchTag,
  }));

  const canonicalPayload = JSON.stringify({
    schemaVersion: source.schemaVersion,
    bundleVersion: `${PATCH}-r1`,
    patchVersion: PATCH,
    gems: source.gems,
    mechanics,
    classes,
    passiveTreeCommit: tree.sourceCommit,
  });
  const checksum = crypto.createHash('sha256').update(canonicalPayload, 'utf8').digest('hex').slice(0, 16);

  const bundle = {
    schemaVersion: source.schemaVersion,
    bundleVersion: `${PATCH}-r1`,
    patchVersion: `${PATCH} passive tree`,
    leagueName: 'Pinned to the 1.0.1 passive tree export. Live leagues are not fetched.',
    sourceNote:
      'Classes and ascendancy names come from grindinggear/poe2-skilltree-export at 1.0.1. Gem and mechanic notes are curated and are not a datamine. Skill DPS is not in this bundle.',
    checksum,
    generatedAt: new Date().toISOString(),
    passiveTree: {
      patch: tree.patch,
      sourceCommit: tree.sourceCommit,
      sourceRepo: tree.sourceRepo,
      sourceSha256: tree.sourceSha256,
      nodeCount: tree.nodeCount,
    },
    modParserCheck: {
      checked: (source.modCoverageChecks || []).length,
      unrecognized,
    },
    gems: source.gems,
    mechanics,
    classes,
  };

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(bundle, null, 2), 'utf8');
  fs.copyFileSync(TREE_PATH, PUBLIC_TREE_PATH);
  console.log(
    `Bundle ${bundle.bundleVersion} (${bundle.gems.length} curated gems, ${classes.length} classes from tree ${tree.sourceCommit.slice(0, 8)}, ${tree.nodeCount} nodes) sha256:${checksum}`,
  );
}

main();
