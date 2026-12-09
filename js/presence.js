export function parseLinkTime(value) {
    const text = String(value || '').trim();
    if (!text) return Number.NaN;
    const normalized = text.includes('T') ? text : text.replace(' ', 'T');
    return Date.parse(/[zZ]|[+-]\d\d:\d\d$/.test(normalized) ? normalized : normalized + 'Z');
}

export function markSnapshotPresence(devices, serverTimeMs, localNow = Date.now()) {
    const serverNow = Number(serverTimeMs);
    return devices.map(device => {
        const remoteSeen = parseLinkTime(device.ultima_conexion);
        const seen = Number.isFinite(serverNow) && serverNow > 0 && Number.isFinite(remoteSeen)
            ? localNow - Math.max(0, serverNow - remoteSeen)
            : localNow; // Compatibilidad con Link anterior: su estado ONLINE ya ha sido comprobado.
        return { ...device, poolSeenAtMs: seen };
    });
}

export function markHeartbeat(device, localNow = Date.now()) {
    device.poolSeenAtMs = localNow;
}

export function receiverLabel(state) {
    return ({ BUSY: 'OCUPADO', FREE: 'LIBRE', RESERVED: 'RESERVADO',
        OFFLINE: 'SIN CONEXIÓN', ARMING: 'INICIANDO' })[state] || state;
}
