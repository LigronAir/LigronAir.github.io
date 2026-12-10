import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const code = (await readFile(new URL('../js/thumbnails.js', import.meta.url), 'utf8'))
    .replace('import { getAccessToken } from "./session.js";', 'const getAccessToken = () => "test";');
const { createThumbnails } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
const target = { kind: 'native_box', device_uuid: 'native', source_id: 1 };
function node() { return { children: [], replaceChildren(...children) { this.children = children; }, append(n) { this.children.push(n); } }; }
function card(eligible) { return { target, eligible, alias: 'Caja 1', node: node() }; }
let imageLoad = image => queueMicrotask(() => image.onload?.());
globalThis.document = { createElement: tag => {
    const element = { tag };
    if (tag === 'img') Object.defineProperty(element, 'src', {
        get() { return this.value; }, set(value) { this.value = value; imageLoad(this); }
    });
    return element;
} };
globalThis.sessionStorage = { getItem() { return null; }, setItem() {}, removeItem() {} };
let blobCounter = 0;
const revoked = [];
globalThis.URL.createObjectURL = () => 'blob:test-' + ++blobCounter;
globalThis.URL.revokeObjectURL = url => revoked.push(url);
const batch = { batch_id: 'batch', created_at: new Date().toISOString(), targets: [{ ...target, capture_id: 'id' }], captures: [{ capture_id: 'id', state: 'READY' }] };
function mockFetch(image) {
    globalThis.fetch = async url => url.endsWith('/image') ? image() : new Response(JSON.stringify(batch), { status: 200 });
}
const jpeg = () => new Response(new Blob(['jpeg'], { type: 'image/jpeg' }), { status: 200 });

test('elimina la imagen en cuanto la caja queda libre', async () => {
    const thumbs = createThumbnails({ textContent: '' });
    const busy = card(true);
    thumbs.bind([busy]);
    mockFetch(async () => jpeg());
    await thumbs.refresh(thumbs.begin());
    assert.equal(busy.node.children[0].tag, 'img');
    const free = card(false);
    thumbs.bind([free]);
    assert.equal(free.node.children.some(child => child.tag === 'img'), false);
    assert.equal(free.node.children[0].textContent, 'Sin miniatura');
    thumbs.dispose();
});

test('una captura que llega tarde no reaparece tras liberar la caja', async () => {
    const thumbs = createThumbnails({ textContent: '' });
    const busy = card(true);
    thumbs.bind([busy]);
    let release, requested;
    const started = new Promise(resolve => { requested = resolve; });
    mockFetch(() => { requested(); return new Promise(resolve => { release = resolve; }); });
    const work = thumbs.refresh(thumbs.begin());
    await started;
    const free = card(false);
    thumbs.bind([free]);
    release(jpeg());
    await work;
    const freeAgain = card(false);
    thumbs.bind([freeAgain]);
    assert.equal(freeAgain.node.children.some(child => child.tag === 'img'), false);
    thumbs.dispose();
});

test('reutiliza una captura reciente y solicita las cajas restantes tras un 429', async () => {
    const thumbs = createThumbnails({ textContent: '' });
    const first = card(true);
    const second = { ...card(true), target: { ...target, source_id: 2 } };
    thumbs.bind([first, second]);
    let posts = 0;
    globalThis.fetch = async (url, options = {}) => {
        if (url.endsWith('/image')) return jpeg();
        if (url.endsWith('/latest')) return new Response(JSON.stringify({
            targets: [{ ...target, capture_id: 'shared' }],
            captures: [{ capture_id: 'shared', state: 'READY', received_at_ms: Date.now() }]
        }));
        posts++;
        if (posts === 1) return new Response('', { status: 429 });
        assert.deepEqual(JSON.parse(options.body).targets, [second.target]);
        return new Response(JSON.stringify({ batch_id: 'new', created_at: new Date().toISOString(),
            targets: [{ ...second.target, capture_id: 'new-image' }],
            captures: [{ capture_id: 'new-image', state: 'READY' }] }));
    };
    await thumbs.refresh(thumbs.begin());
    assert.equal(first.node.children[0].tag, 'img');
    assert.equal(second.node.children[0].tag, 'img');
    assert.equal(posts, 2);
    thumbs.dispose();
});

test('mantiene el fotograma anterior hasta que el navegador carga el siguiente', async () => {
    const thumbs = createThumbnails({ textContent: '' });
    const active = card(true);
    thumbs.bind([active]);
    let batchNumber = 0;
    globalThis.fetch = async url => {
        if (url.endsWith('/image')) return jpeg();
        const id = 'image-' + ++batchNumber;
        return new Response(JSON.stringify({ batch_id: id, created_at: new Date().toISOString(),
            targets: [{ ...target, capture_id: id }], captures: [{ capture_id: id, state: 'READY' }] }));
    };
    await thumbs.refresh(thumbs.begin());
    const first = active.node.children[0];
    assert.equal(first.tag, 'img');
    let secondImage;
    imageLoad = image => { secondImage = image; };
    const now = Date.now;
    Date.now = () => now() + 91000;
    try {
        await thumbs.refresh(thumbs.begin());
        assert.equal(active.node.children[0], first);
        assert.equal(revoked.includes(first.src), false);
        assert.ok(secondImage);
        secondImage.onload();
        assert.equal(active.node.children[0], secondImage);
        assert.equal(revoked.includes(first.src), true);
    } finally {
        Date.now = now;
        imageLoad = image => queueMicrotask(() => image.onload?.());
        thumbs.dispose();
    }
});

test('una imagen que se termina de cargar no resucita una caja ya liberada', async () => {
    const thumbs = createThumbnails({ textContent: '' });
    const busy = card(true);
    thumbs.bind([busy]);
    let loading;
    imageLoad = image => { loading = image; };
    mockFetch(async () => jpeg());
    try {
        await thumbs.refresh(thumbs.begin());
        assert.ok(loading);
        const free = card(false);
        thumbs.bind([free]);
        loading.onload();
        assert.equal(free.node.children.some(child => child.tag === 'img'), false);
    } finally {
        imageLoad = image => queueMicrotask(() => image.onload?.());
        thumbs.dispose();
    }
});

test('solicita un segundo lote sin esperar 90 segundos y respeta el límite por destino', async () => {
    const thumbs = createThumbnails({ textContent: '' });
    const cards = Array.from({ length: 15 }, (_, i) => ({
        ...card(true), target: { ...target, source_id: i + 1 }
    }));
    thumbs.bind(cards);
    const seen = [];
    globalThis.fetch = async (url, options = {}) => {
        if (url.endsWith('/image')) return jpeg();
        const targets = JSON.parse(options.body).targets;
        seen.push(targets.map(item => item.source_id));
        return new Response(JSON.stringify({ batch_id: 'batch-' + seen.length,
            created_at: new Date().toISOString(),
            targets: targets.map(item => ({ ...item, capture_id: 'image-' + item.source_id })),
            captures: targets.map(item => ({ capture_id: 'image-' + item.source_id, state: 'READY' })) }));
    };
    const signal = thumbs.begin();
    await thumbs.refresh(signal);
    assert.equal(seen[0].length, 10);
    assert.equal(thumbs.nextDelayMs(), 3000);
    await thumbs.refresh(signal);
    assert.equal(seen[1].length, 5);
    assert.equal(new Set(seen.flat()).size, 15);
    assert.ok(thumbs.nextDelayMs() > 80000);
    thumbs.dispose();
});
