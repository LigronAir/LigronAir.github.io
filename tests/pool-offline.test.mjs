import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
const code = await readFile(new URL('../js/pool.js', import.meta.url), 'utf8');
const functions = code.slice(code.indexOf('function piTelemetry('), code.indexOf('function renderPis('));
test('una Pi sin presencia nunca anuncia emisión ni posibilidad de reclamar', () => {
 const c = {present: d => d.estado === 'ONLINE', lastDevices: [], locallyPresent: () => false};
 vm.runInNewContext(functions, c);
 const stale = {estado:'OFFLINE', runtime_status:{streaming:true,target_label:'Caja 4',telemetry:{system:{cpu_percent:50}}}};
 assert.match(c.piRoute(stale), /Sin presencia/);
 assert.doesNotMatch(c.piRoute(stale), /Emitiendo|Disponible para ser reclamada/);
 assert.match(c.piTelemetry(stale), /Sin telemetría actual/);
 assert.match(c.piRoute({estado:'ONLINE'}), /Disponible para ser reclamada/);
 assert.match(c.piRoute({estado:'ONLINE',runtime_status:{streaming:true,target_label:'Caja 4'}}), /Emitiendo/);
});
