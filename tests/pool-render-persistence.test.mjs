import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const code = await readFile(new URL('../js/pool.js', import.meta.url), 'utf8');
const nativeFunction = code.slice(code.indexOf('function renderNatives('), code.indexOf('\nasync function postClaim('));

test('mantiene la selección y no reconstruye las cajas al recibir un pulso sin cambios', () => {
    let writes = 0, html = '', viaWrites = 0, viaHtml = '';
    const nativeList = {
        querySelectorAll() { return []; },
        set innerHTML(value) { writes++; html = value; }, get innerHTML() { return html; }
    };
    const nativeVias = {
        querySelectorAll() { return []; },
        set innerHTML(value) { viaWrites++; viaHtml = value; }, get innerHTML() { return viaHtml; }
    };
    const context = {
        nativeList, nativeVias, selectedNativeLabel: {}, selectedNativeUuid: 'native',
        nativeCount: {}, lastNativeRenderSignature: null,
        isNative: () => true, present: d => d.estado === 'ONLINE',
        receiverStatus: r => r.state, receiverOwner: () => '', receiverLabel: s => s,
        escapeHtml: String, preview: '<div class="pool-preview"></div>'
    };
    vm.runInNewContext(nativeFunction, context);
    const native = { uuid: 'native', alias: 'Equipo', estado: 'ONLINE', srt_receivers: { free: 0 },
        srt_receiver_list: [{ source_id: 1, name: 'Caja 1', state: 'BUSY', port: 11000 }] };
    context.renderNatives([native]);
    assert.equal(writes, 1);
    assert.match(html, /pool-native selected/);
    assert.match(viaHtml, /Caja 1/);
    assert.equal(viaWrites, 1);
    context.renderNatives([{ ...native, ultima_conexion: 'nueva fecha' }]);
    assert.equal(writes, 1, 'el pulso no debe borrar el DOM ni la imagen');
    assert.equal(viaWrites, 1, 'el pulso no debe reconstruir las vías');
    context.renderNatives([{ ...native, srt_receiver_list: [{ ...native.srt_receiver_list[0], state: 'FREE' }] }]);
    assert.equal(writes, 2, 'un cambio real de estado debe actualizarse');
    assert.equal(viaWrites, 2);
    assert.match(html, /pool-native selected/);
});
