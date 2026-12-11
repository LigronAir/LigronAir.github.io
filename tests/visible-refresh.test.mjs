import test from "node:test";
import assert from "node:assert/strict";
import { installVisibleRefresh } from "../js/visibleRefresh.js";

test("el panel oculto no sondea y se actualiza al volver a ser visible", () => {
    const listeners = {};
    const document = { visibilityState: "visible", addEventListener: (key, fn) => { listeners[key] = fn; } };
    let tick, interval, calls = 0;
    installVisibleRefresh(document, () => { calls++; }, (fn, ms) => { tick = fn; interval = ms; });
    assert.equal(interval, 60_000);
    tick();
    assert.equal(calls, 1);
    document.visibilityState = "hidden";
    tick(); tick(); listeners.visibilitychange();
    assert.equal(calls, 1);
    document.visibilityState = "visible";
    listeners.visibilitychange();
    assert.equal(calls, 2);
    tick();
    assert.equal(calls, 3);
});
