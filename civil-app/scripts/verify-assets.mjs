import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(await readFile(resolve(root, 'scripts/asset-lock.json'), 'utf8'));
assert.equal(manifest.version, 1);
assert.ok(manifest.assets.length >= 25);
const seen = new Set();
for (const asset of manifest.assets) {
  assert.match(asset.path, /^public\/assets\/[A-Za-z0-9._-]+$/);
  assert.ok(!seen.has(asset.path), 'Duplicate asset: '+asset.path);
  seen.add(asset.path);
  const bytes = await readFile(resolve(root,asset.path));
  assert.equal(bytes.length,asset.bytes,'Asset size changed: '+asset.path);
  const sha = createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
  assert.equal(sha,asset.gitBlobSha1,'Asset content changed: '+asset.path);
}
console.log('PASS '+seen.size+' repository-pinned assets; no network import or write-back');
