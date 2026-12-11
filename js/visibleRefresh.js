// El control operativo y las órdenes no dependen de este temporizador:
// sólo limita la fotografía periódica del panel mientras no está visible.
export function installVisibleRefresh(doc, refresh, schedule = setInterval) {
    const timer = schedule(() => {
        if (doc.visibilityState === "visible") refresh();
    }, 60_000);
    doc.addEventListener("visibilitychange", () => {
        if (doc.visibilityState === "visible") refresh();
    });
    return timer;
}
