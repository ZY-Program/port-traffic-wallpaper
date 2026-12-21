import {readFileSync, statSync} from 'node:fs';
import {resolve, join} from 'node:path';
import assert from 'node:assert/strict';

const root = resolve(process.argv[2] ?? 'dist/wallpaper');
const manifest = JSON.parse(readFileSync(join(root,'project.json'),'utf8'));
assert.equal(manifest.file, 'index.html');
assert.equal(manifest.type, 'web');
const html = readFileSync(join(root,manifest.file),'utf8');
assert.doesNotMatch(html,/type="module"|crossorigin|\/src\//);
const files = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(m=>m[1]);
assert.ok(files.some(p=>p.endsWith('.js')) && files.some(p=>p.endsWith('.css')));
for (const file of files) {
  assert.match(file,/^\.\/assets\/[\w-]+\.(css|js)$/);
  assert.ok(statSync(join(root,file)).size > 0);
}
console.log('PASS | local wallpaper entry, manifest and all assets');
