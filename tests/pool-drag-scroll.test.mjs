import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const code = await readFile(new URL('../js/pool.js', import.meta.url), 'utf8');
const functions = code.slice(code.indexOf('function stopDragScroll()'), code.indexOf('\nnativeVias.addEventListener("dragover"'));

test('desplaza las vías cerca de los bordes al arrastrar y se detiene al salir', () => {
    let queued, canceled = false;
    const nativeVias = { scrollTop: 100, getBoundingClientRect: () => ({ top: 100, bottom: 500 }) };
    const context = { nativeVias, draggedPi: { uuid: 'pi' }, dragScrollFrame: 0, dragScrollSpeed: 0,
        requestAnimationFrame: callback => { queued = callback; return 7; },
        cancelAnimationFrame: () => { canceled = true; } };
    vm.runInNewContext(functions, context);
    let prevented = false;
    context.updateDragScroll({ clientY: 495, preventDefault() { prevented = true; } });
    assert.equal(prevented, true);
    queued();
    assert.ok(nativeVias.scrollTop > 100, 'el borde inferior desplaza hacia la última vía');
    context.updateDragScroll({ clientY: 300, preventDefault() {} });
    assert.equal(context.dragScrollSpeed, 0);
    assert.equal(canceled, true);
    assert.ok(context.dragScrollVelocity(105, 100, 500) < 0, 'el borde superior desplaza hacia arriba');
    assert.equal(context.dragScrollVelocity(501, 100, 500), 0);
});
