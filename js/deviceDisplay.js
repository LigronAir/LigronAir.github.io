// Diferencia los registros antiguos sin inventar un alias que Link desconoce.
export function deviceDisplayAlias(device) {
    const alias = String(device?.alias || '').trim();
    if (String(device?.tipo || '').toLowerCase().includes('ligronpi') &&
        (!alias || alias.toLowerCase() === 'ligronpi')) {
        const id = String(device?.uuid || '').replace(/[^a-z0-9]/gi, '').slice(-6).toUpperCase();
        return id ? 'LigronPi · ' + id : 'LigronPi · sin alias';
    }
    return alias || 'Sin alias';
}
