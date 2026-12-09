import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const code = await readFile(new URL('../js/pool.js', import.meta.url), 'utf8');
const nativeFunction = code.slice(code.indexOf('function renderNatives('), code.indexOf('\nasync function postClaim('));

test('no reconstruye las cajas abiertas durante una actualización sin cambios', () => {
    let writes = 0, html = '';
    const nativeList = {
        querySelectorAll(selector) { return selector === '.open' ? [{ dataset: { nativeCard: 'native' } }] : []; },
        set innerHTML(value) { writes++; html = value; }, get innerHTML() { return html; }
    };
    const context = {
        nativeList, nativeCount: {}, lastNativeRenderSignature: null,
        isNative: () => true, present: d => d.estado === 'ONLINE',
        receiverStatus: r => r.state, receiverOwner: () => '', receiverLabel: s => s,
        escapeHtml: String, preview: '<div class="pool-preview"></div>'
    };
    vm.runInNewContext(nativeFunction, context);
    const native = { uuid: 'native', alias: 'Equipo', estado: 'ONLINE', srt_receivers: { free: 0 },
        srt_receiver_list: [{ source_id: 1, name: 'Caja 1', state: 'BUSY', port: 11000 }] };
    context.renderNatives([native]);
    assert.equal(writes, 1);
    assert.match(html, /pool-native open/);
    context.renderNatives([{ ...native, ultima_conexion: 'nueva fecha' }]);
    assert.equal(writes, 1, 'el pulso no debe borrar el DOM ni la imagen');
    context.renderNatives([{ ...native, srt_receiver_list: [{ ...native.srt_receiver_list[0], state: 'FREE' }] }]);
    assert.equal(writes, 2, 'un cambio real de estado debe actualizarse');
    assert.match(html, /pool-native open/);
});
