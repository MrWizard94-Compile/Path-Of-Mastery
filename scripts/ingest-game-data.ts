import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { extractStatsFromModLines } from '../src/lib/itemParser.ts';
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
  classes: CompendiumClass[];
}

export interface VersionedGameDataBundle {
  schemaVersion: string;
  bundleVersion: string;
  patchVersion: string;
  leagueName: string;
  sourceNote: string;
  checksum: string;
  generatedAt: string;
  modParserCheck: {
    checked: number;
    unrecognized: string[];
  };
  gems: CompendiumGem[];
  mechanics: CompendiumMechanic[];
  classes: CompendiumClass[];
}

const ROOT = process.cwd();
const SOURCE_PATH = path.resolve(ROOT, 'game-data/sources/poe2-source.json');
const OUTPUT_PATH = path.resolve(ROOT, 'public/game-data/poe2-bundle.json');

function main() {
  const raw = fs.readFileSync(SOURCE_PATH, 'utf8');
  const source = JSON.parse(raw) as RawGameDataSource;

  if (!source.schemaVersion || !source.bundleVersion || !Array.isArray(source.gems)) {
    throw new Error('Invalid game-data source schema.');
  }

  // Validate every mod text line against the decoupled pure item parser
  const unrecognized: string[] = [];
  for (const modLine of source.modCoverageChecks || []) {
    const parsed = extractStatsFromModLines([modLine]);
    const hasNonZero = Object.values(parsed).some((v) => typeof v === 'number' && v !== 0);
    if (!hasNonZero) {
      unrecognized.push(modLine);
    }
  }

  if (unrecognized.length > 0) {
    console.error('Unrecognized mod lines detected during ingestion:', unrecognized);
    process.exitCode = 1;
    return;
  }

  const canonicalPayload = JSON.stringify({
    schemaVersion: source.schemaVersion,
    bundleVersion: source.bundleVersion,
    patchVersion: source.patchVersion,
    leagueName: source.leagueName,
    gems: source.gems,
    mechanics: source.mechanics,
    classes: source.classes,
  });
  const checksum = crypto.createHash('sha256').update(canonicalPayload, 'utf8').digest('hex').slice(0, 16);

  const bundle: VersionedGameDataBundle = {
    schemaVersion: source.schemaVersion,
    bundleVersion: source.bundleVersion,
    patchVersion: source.patchVersion,
    leagueName: source.leagueName,
    sourceNote: source.sourceNote,
    checksum,
    generatedAt: new Date().toISOString(),
    modParserCheck: {
      checked: (source.modCoverageChecks || []).length,
      unrecognized,
    },
    gems: source.gems,
    mechanics: source.mechanics,
    classes: source.classes,
  };

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(bundle, null, 2), 'utf8');
  console.log(
    `Generated versioned game data bundle v${bundle.bundleVersion} (${bundle.gems.length} gems, ${bundle.mechanics.length} mechanics, ${bundle.classes.length} classes, ${bundle.modParserCheck.checked}/${bundle.modParserCheck.checked} mod patterns verified, sha256:${bundle.checksum}) -> public/game-data/poe2-bundle.json`,
  );
}

main();
