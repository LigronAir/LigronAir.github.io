import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const code=await readFile(new URL('../js/deviceDisplay.js',import.meta.url),'utf8');
const {deviceDisplayAlias}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
test('conserva alias asignados y distingue identidades genéricas',()=>{
 assert.equal(deviceDisplayAlias({tipo:'LigronPi',alias:'LigronPi_de7',uuid:'abc123456'}),'LigronPi_de7');
 assert.equal(deviceDisplayAlias({tipo:'LigronPi',alias:'LigronPi',uuid:'abc123456'}),'LigronPi · 123456');
 assert.equal(deviceDisplayAlias({tipo:'LigronPi',alias:'',uuid:'xyz654321'}),'LigronPi · 654321');
 assert.equal(deviceDisplayAlias({tipo:'LigronAir',alias:'Control',uuid:'x'}),'Control');
});
