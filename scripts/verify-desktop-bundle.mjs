import fs from 'node:fs';
import path from 'node:path';

const dist = path.resolve('dist');
const entry = path.join(dist, 'app.html');
if (!fs.existsSync(entry)) throw new Error('Missing dist/app.html; run the production build first.');

const html = fs.readFileSync(entry, 'utf8');
const assetReferences = [...html.matchAll(/(?:src|href)=["']([^"']*assets\/[^"']+)["']/g)].map((match) => match[1]);
if (assetReferences.length === 0) throw new Error('No bundled JavaScript or CSS assets were found in dist/app.html.');

for (const reference of assetReferences) {
  if (reference.startsWith('/') || reference.startsWith('http:') || reference.startsWith('https:')) {
    throw new Error(`Electron file:// entry has a non-relative asset path: ${reference}`);
  }
  const assetPath = path.resolve(dist, reference);
  if (!assetPath.startsWith(`${dist}${path.sep}`) || !fs.existsSync(assetPath)) {
    throw new Error(`Bundled asset is missing or outside dist: ${reference}`);
  }
}

console.log(`Verified ${assetReferences.length} relative Electron asset references in dist/app.html.`);
