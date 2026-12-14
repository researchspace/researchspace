/**
 * Copyright (c) 2026 ResearchSpace contributors.
 *
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

// Knowledge map export cannot use the icon font, so it looks icons up as
// shipped SVG paths instead — see
// src/main/web/components/3-rd-party/ontodia/ExportIcons.ts.
// Only the styles knowledge map cards render are copied.

const fs = require('fs');
const path = require('path');

const STYLES = ['rounded'];
const PACKAGE = '@material-symbols/svg-400';

const ROOT_DIR = path.join(__dirname, '..');
const TARGET_DIR = path.join(ROOT_DIR, 'src', 'main', 'webapp', 'assets', 'material-symbols');

let sourceDir;
try {
  sourceDir = path.dirname(require.resolve(`${PACKAGE}/package.json`, {paths: [ROOT_DIR]}));
} catch (err) {
  console.warn(`${PACKAGE} is not installed, skipping icon SVGs for knowledge map export`);
  process.exit(0);
}

// Copy only what changed. `npm i` runs this on every install, and `./gradlew runAll` runs `npm i`
// on every Gretty redeploy: rewriting all the files each time made Gretty see a change, redeploy,
// install again and so on, every few seconds.
const wanted = new Set();
let written = 0;
for (const style of STYLES) {
  const from = path.join(sourceDir, style);
  const to = path.join(TARGET_DIR, style);
  fs.mkdirSync(to, {recursive: true});
  for (const name of fs.readdirSync(from)) {
    if (!name.endsWith('.svg') || name.endsWith('-fill.svg')) {
      continue;
    }
    const target = path.join(to, name);
    wanted.add(target);
    const content = fs.readFileSync(path.join(from, name));
    if (!fs.existsSync(target) || !content.equals(fs.readFileSync(target))) {
      fs.writeFileSync(target, content);
      written++;
    }
  }
}

// Remove icons (and styles) no longer shipped.
let removed = 0;
for (const entry of fs.readdirSync(TARGET_DIR, {withFileTypes: true})) {
  const dir = path.join(TARGET_DIR, entry.name);
  if (!entry.isDirectory() || !STYLES.includes(entry.name)) {
    fs.rmSync(dir, {recursive: true, force: true});
    removed++;
    continue;
  }
  for (const name of fs.readdirSync(dir)) {
    const file = path.join(dir, name);
    if (!wanted.has(file)) {
      fs.rmSync(file, {recursive: true, force: true});
      removed++;
    }
  }
}
if (written || removed) {
  console.log(`material symbols: ${written} icon SVGs written, ${removed} removed`);
}
