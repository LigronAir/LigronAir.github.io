import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const code = await readFile(new URL('../js/presence.js', import.meta.url), 'utf8');
const { markSnapshotPresence, markHeartbeat, receiverLabel } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

test('la edad de presencia es correcta aunque los relojes difieran', () => {
    const serverNow = Date.parse('2026-12-09T00:30:00Z');
    const devices = [{ estado: 'ONLINE', ultima_conexion: '2026-12-09 00:29:30' }];
    for (const localNow of [serverNow - 300000, serverNow + 300000]) {
        const [device] = markSnapshotPresence(devices, serverNow, localNow);
        assert.equal(localNow - device.poolSeenAtMs, 30000);
        markHeartbeat(device, localNow + 1000);
        assert.equal(device.poolSeenAtMs, localNow + 1000);
    }
});

test('el pulso se fecha al recibirlo y los estados operativos se leen en español', () => {
    const device = { ultima_conexion: '2026-12-09 00:30:00' };
    markHeartbeat(device, 100000);
    assert.equal(device.poolSeenAtMs, 100000);
    assert.equal(receiverLabel('BUSY'), 'OCUPADO');
    assert.equal(receiverLabel('FREE'), 'LIBRE');
    assert.equal(receiverLabel('RESERVED'), 'RESERVADO');
});
