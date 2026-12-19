#!/usr/bin/env node
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { execSync } from 'child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const target = process.argv[2]; // 'chrome' | 'firefox'
const distDir = path.resolve(__dirname, '../dist');
const targetDir = path.resolve(__dirname, `../dist-${target}`);

if (!['chrome', 'firefox'].includes(target)) {
  console.error('Usage: node finalize-build.js chrome|firefox');
  process.exit(1);
}

// 1. Copy correct manifest
const manifestSrc =
  target === 'firefox'
    ? path.resolve(__dirname, '../public/manifest.firefox.json')
    : path.resolve(__dirname, '../public/manifest.json');

fs.copyFileSync(manifestSrc, path.join(distDir, 'manifest.json'));
console.log(`✓ Copied ${target} manifest`);

// 2. Remove the other browser's manifest if accidentally copied
const wrongManifest = path.join(distDir, 'manifest.firefox.json');
if (fs.existsSync(wrongManifest)) fs.unlinkSync(wrongManifest);

// 3. Move dist → dist-{target}
if (fs.existsSync(targetDir)) fs.rmSync(targetDir, { recursive: true });
fs.renameSync(distDir, targetDir);

// Remove non-runtime developer README from packaged icons directory
const iconsReadme = path.join(targetDir, 'icons', 'README.md');
if (fs.existsSync(iconsReadme)) fs.unlinkSync(iconsReadme);
console.log(`✓ Output → dist-${target}/`);

// 4. Create clean zip (delete any existing archive first so old hashed chunks never accumulate)
const packageJson = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../package.json'), 'utf8'));
const version = packageJson.version;
const zipName = `a11y-simulator-${target}-v${version}.zip`;
const zipPath = path.resolve(__dirname, '..', zipName);
if (fs.existsSync(zipPath)) {
  fs.unlinkSync(zipPath);
}

execSync(`zip -r ../${zipName} .`, {
  cwd: targetDir,
  stdio: 'inherit',
});
console.log(`✓ Created ${zipName}`);
