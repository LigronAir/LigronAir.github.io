import { getAccessToken } from "./session.js";

const base = "https://api.ligronair.tv/api/v1/thumbnails";
const keyOf = t => JSON.stringify([t.kind, t.device_uuid, t.source_id ?? null]);
const batchStorageKey = "ligronPoolThumbnailBatch";
const THUMBNAIL_INTERVAL_MS = 90_000;
const labels = {
    PENDING: "Pendiente", FAILED: "Captura fallida", EXPIRED: "Captura caducada",
    INVALIDATED: "Captura invalidada", READY: ""
};

export function createThumbnails(notice) {
    let controller;
    let timer;
    let cards = new Map();
    const previous = new Map();
    const images = new Map();
    const requestedAt = new Map();
    const invalidation = new Map();
    let piOffset = 0;
    let boxOffset = 0;

    function savedBatch() {
        let value;
        try { value = sessionStorage.getItem(batchStorageKey); } catch { return null; }
        if (!value) return null;
        // También acepta el formato anterior (el UUID solo) para que una
        // pestaña abierta antes de esta versión pueda reanudar su lote.
        try {
            const saved = JSON.parse(value);
            if (typeof saved?.id === "string") return saved;
        } catch { /* valor de la versión anterior */ }
        return { id: value, createdAtMs: 0 };
    }

    function saveBatch(batch) {
        try {
            sessionStorage.setItem(batchStorageKey, JSON.stringify({
                id: batch.batch_id,
                createdAtMs: Date.parse(batch.created_at) || Date.now()
            }));
        } catch { /* sesión no persistente */ }
    }

    function forgetBatch() {
        try { sessionStorage.removeItem(batchStorageKey); } catch { /* sesión no persistente */ }
    }

    function prune() {
        const used = new Set(previous.values());
        for (const [id, image] of images) {
            if (used.has(image)) continue;
            URL.revokeObjectURL(image.url);
            images.delete(id);
        }
    }

    function draw(card, status = "") {
        const image = previous.get(keyOf(card.target));
        const lines = [];
        const node = card.node;
        node.replaceChildren();
        if (image) {
            const img = document.createElement("img");
            img.src = image.url;
            img.alt = "Miniatura de " + card.alias;
            img.draggable = false;
            node.append(img);
            const seconds = Math.max(0, Math.floor((Date.now() - image.time) / 1000));
            lines.push(card.alias, new Date(image.time).toLocaleTimeString() + " · hace " + seconds + " s");
        } else if (!status) {
            lines.push("Sin miniatura");
        }
        if (status) lines.push(status);
        const caption = document.createElement("span");
        caption.textContent = lines.join(" · ");
        node.append(caption);
    }

    function begin() {
        controller?.abort();
        clearTimeout(timer);
        controller = new AbortController();
        return controller.signal;
    }

    function bind(entries) {
        const oldCards = cards;
        cards = new Map(entries.map(card => [keyOf(card.target), card]));
        for (const key of oldCards.keys()) {
            if (!cards.has(key)) invalidation.set(key, (invalidation.get(key) || 0) + 1);
        }
        for (const [key, card] of cards) {
            if (!card.eligible) {
                previous.delete(key);
                invalidation.set(key, (invalidation.get(key) || 0) + 1);
            }
        }
        for (const key of previous.keys()) if (!cards.has(key)) previous.delete(key);
        prune();
        notice.textContent = "";
        cards.forEach(card => draw(card));
    }

    async function refresh(signal, resume = false, deviceUuid = "") {
        // Las vías Native comienzan plegadas. Su preview no tiene rectángulo
        // visible hasta abrir la caja, pero continúa siendo un destino válido
        // de una actualización solicitada desde Pool.
        const now = Date.now();
        const eligible = [...cards.values()].filter(card => card.eligible &&
            (!deviceUuid || card.target.device_uuid === deviceUuid) &&
            (resume || now - (requestedAt.get(keyOf(card.target)) || 0) >= THUMBNAIL_INTERVAL_MS));
        // Alternar Pi y cajas evita que diez Pi ocupen siempre todo el lote.
        // El límite global y el intervalo por destino siguen siendo los del
        // servicio; no se crean capturas adicionales por esta selección.
        const piList = eligible.filter(card => card.target.kind === "pi");
        const boxList = eligible.filter(card => card.target.kind === "native_box");
        const rotate = (list, offset) => list.length
            ? [...list.slice(offset % list.length), ...list.slice(0, offset % list.length)] : [];
        const pis = rotate(piList, piOffset);
        const boxes = rotate(boxList, boxOffset);
        const selected = [];
        let piCount = 0;
        let boxCount = 0;
        while (selected.length < 10 && (pis.length || boxes.length)) {
            if (pis.length) { selected.push(pis.shift()); piCount++; }
            if (selected.length < 10 && boxes.length) { selected.push(boxes.shift()); boxCount++; }
        }
        if (resume) selected.splice(0, selected.length, ...eligible);
        else {
            if (piList.length) piOffset = (piOffset + piCount) % piList.length;
            if (boxList.length) boxOffset = (boxOffset + boxCount) % boxList.length;
        }
        if (!selected.length) return { empty: true };
        const selectedEpoch = new Map(selected.map(card => [keyOf(card.target), invalidation.get(keyOf(card.target)) || 0]));
        const currentCard = card => {
            const key = keyOf(card.target);
            const current = cards.get(key);
            return current?.eligible && selectedEpoch.get(key) === (invalidation.get(key) || 0) ? current : null;
        };
        if (eligible.length > 10) notice.textContent = "Se solicitan hasta 10 destinos por turno, alternando Pi y cajas.";
        const deadline = performance.now() + 30000;
        let pending = new Set(selected);
        if (!resume) selected.forEach(card => draw(card, labels.PENDING));

        async function request(path, options = {}) {
            const response = await fetch(base + path, {
                ...options, signal, cache: "no-store", redirect: "error",
                headers: { ...options.headers, Authorization: "Bearer " + getAccessToken() }
            });
            if (!response.ok) throw Object.assign(new Error(), { status: response.status });
            return response;
        }

        function failure(error, affected) {
            if (signal.aborted) return;
            const unavailable = error.status === 503;
            const rateLimited = error.status === 429;
            if (unavailable) notice.textContent = "Miniaturas temporalmente no disponibles.";
            if (rateLimited) notice.textContent = "Límite de 90 s activo; no se creó una captura duplicada.";
            for (const card of affected) {
                const current = currentCard(card);
                if (current) draw(current, unavailable ? "" : rateLimited ? "Siguiente actualización en hasta 90 s" : labels.FAILED);
            }
        }

        async function apply(batch, targetSet = pending) {
            const targets = new Map(batch.targets.map(t => [keyOf(t), t.capture_id]));
            const groups = new Map();
            for (const card of targetSet) {
                const id = targets.get(keyOf(card.target));
                if (!groups.has(id)) groups.set(id, []);
                groups.get(id).push(card);
            }
            await Promise.all([...groups].map(async ([id, group]) => {
                const capture = batch.captures.find(item => item.capture_id === id);
                const state = capture?.state;
                if (state === "PENDING") return;
                group.forEach(card => targetSet.delete(card));
                try {
                    if (state === "READY") {
                        let image = images.get(id);
                        if (!image) {
                            const response = await request("/captures/" + encodeURIComponent(id) + "/image");
                            const blob = await response.blob();
                            if (signal.aborted) return;
                            if (blob.type !== "image/jpeg" || !blob.size) throw new Error();
                            // El UUID es identidad interna: las tarjetas del Pool siempre
                            // presentan el alias con el que trabaja el operador.
                            const producer = String(group[0]?.alias || (capture.producer === "native_box" ? "LigronAir Native" : "LigronPi"));
                            image = { url: URL.createObjectURL(blob), origin: producer,
                                time: capture.captured_at_ms ?? capture.received_at_ms ?? Date.now() };
                            images.set(id, image);
                        }
                        group.forEach(card => {
                            const current = currentCard(card);
                            if (current) previous.set(keyOf(current.target), image);
                        });
                    }
                    group.forEach(card => {
                        const current = currentCard(card);
                        if (!current) return;
                        if (state === "INVALIDATED") previous.delete(keyOf(current.target));
                        draw(current, labels[state] ?? labels.FAILED);
                    });
                } catch (error) {
                    failure(error, group);
                }
            }));
            if (!signal.aborted) prune();
        }

        async function reuseRecent() {
            const body = JSON.stringify({ targets: selected.map(card => card.target) });
            const latest = async () => (await request('/latest', {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body
            })).json();
            const shared = await latest();
            const sharedKeys = new Set(shared.targets.map(keyOf));
            const sharedPending = new Set(selected.filter(card => sharedKeys.has(keyOf(card.target))));
            for (const target of shared.targets) {
                const capture = shared.captures.find(item => item.capture_id === target.capture_id);
                const received = Number(capture?.received_at_ms);
                if (received > 0) requestedAt.set(keyOf(target), received);
            }
            await apply(shared, sharedPending);
            // Una captura compartida puede seguir en curso. Comprobarla no
            // crea otra escritura R2 y respeta el mismo límite de tiempo.
            const pollShared = async polls => {
                if (signal.aborted || !sharedPending.size || polls >= 3 || performance.now() >= deadline) return;
                try { await apply(await latest(), sharedPending); }
                catch (error) { failure(error, sharedPending); return; }
                if (sharedPending.size) setTimeout(() => void pollShared(polls + 1), 4000);
            };
            if (sharedPending.size) setTimeout(() => void pollShared(0), 4000);

            // Si sólo una parte del lote estaba limitada, las demás cajas
            // siguen teniendo derecho a su captura propia ahora mismo.
            const missing = selected.filter(card => !sharedKeys.has(keyOf(card.target)) && currentCard(card));
            if (!missing.length) return;
            pending = new Set(missing);
            const response = await request('/requests', {
                method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() },
                body: JSON.stringify({ targets: missing.map(card => card.target) })
            });
            const metadata = await response.clone().json();
            saveBatch(metadata);
            const createdAtMs = Date.parse(metadata.created_at) || Date.now();
            metadata.targets?.forEach(target => requestedAt.set(keyOf(target), createdAtMs));
            await consume(response, 0);
        }

        async function consume(response, polls) {
            const batch = await response.json();
            if (signal.aborted) return;
            if (resume && polls === 0) {
                const requested = new Set(batch.targets.map(keyOf));
                pending = new Set(selected.filter(card => requested.has(keyOf(card.target))));
                pending.forEach(card => draw(card, labels.PENDING));
            }
            await apply(batch);
            if (!pending.size) {
                forgetBatch();
                return;
            }
            if (signal.aborted || polls === 3) return;
            const delay = polls ? 10000 : 4000;
            if (performance.now() + delay >= deadline) return;
            timer = setTimeout(async () => {
                if (signal.aborted || performance.now() >= deadline) return;
                try {
                    await consume(await request("/requests/" + encodeURIComponent(batch.batch_id)), polls + 1);
                } catch (error) {
                    failure(error, pending);
                }
            }, delay);
        }

        try {
            const saved = resume ? savedBatch() : null;
            const batchId = saved?.id;
            if (resume && !batchId) return { missing: true };
            const response = batchId
                ? await request("/requests/" + encodeURIComponent(batchId))
                : await request("/requests", {
                    method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
                    body: JSON.stringify({ targets: selected.map(card => card.target) })
                });
            const metadata = await response.clone().json();
            if (!batchId) saveBatch(metadata);
            const createdAtMs = Date.parse(metadata.created_at) || now;
            metadata.targets?.forEach(target => requestedAt.set(keyOf(target), createdAtMs));
            await consume(response, 0);
            return { createdAtMs: createdAtMs || saved?.createdAtMs || 0 };
        } catch (error) {
            if (resume && error.status === 404) forgetBatch();
            if (!resume && error.status === 429 && !signal.aborted) {
                try { await reuseRecent(); return { reused: true }; }
                catch (retryError) { failure(retryError, pending); return; }
            }
            failure(error, pending);
        }
    }

    function dispose() {
        begin();
        previous.clear();
        prune();
        cards.forEach(card => draw(card));
        cards.clear();
    }

    return {
        begin, bind, refresh,
        resume: signal => refresh(signal, true),
        dispose,
        redraw: () => cards.forEach(card => draw(card))
    };
}
