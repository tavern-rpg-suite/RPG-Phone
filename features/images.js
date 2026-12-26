import { characters } from '../../../../../script.js';
import { extension_settings, getContext } from '../../../../extensions.js';
import { cleanReplyText, clip } from '../core/utils.js';
import { COMFY_DEF, IMG_DEF, IMG_DISK_DIR, IMG_PREFIX, byAlias, cardChar, classify, comfyCfg, fuzzyName, hooks, imgCfg, isDiskImg, isStoredImg, phonePeople, saveSettings, settings, stripNamePrefix, threadOf, uiState } from '../core/state.js';
import { t } from '../core/i18n.js';
import { apiKey, apiModel, apiUrl } from '../core/api.js';
import { diaryStateFor } from '../core/diary-bridge.js';

export function imgStore() {
    try { return globalThis.SillyTavern?.libs?.localforage ?? globalThis.localforage ?? null; }
    catch (e) { return null; }
}

export function newImgKey() { return IMG_PREFIX + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

export function dataUrlToBlob(d) {
    const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(String(d || ''));
    if (!m) return null;
    const type = m[1] || 'application/octet-stream';
    if (!m[2]) return new Blob([decodeURIComponent(m[3])], { type });
    const bin = atob(m[3].replace(/\s+/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type });
}
// key → object URL; one decode per picture per session, and a short string in the DOM

export const imgUrlCache = new Map();
export const decodedImgUrls = new Set();
const _preloadInflight = new Map();

export function preloadImageUrl(url) {
    if (!url) return Promise.resolve(false);
    if (decodedImgUrls.has(url)) return Promise.resolve(true);
    if (_preloadInflight.has(url)) return _preloadInflight.get(url);
    const p = new Promise(resolve => {
        const im = new Image();
        im.decoding = 'async';
        const done = ok => {
            _preloadInflight.delete(url);
            if (ok) {
                decodedImgUrls.add(url);
                if (decodedImgUrls.size > 200) {
                    const oldest = decodedImgUrls.values().next().value;
                    decodedImgUrls.delete(oldest);
                }
            }
            resolve(ok);
        };
        im.onload = () => {
            if (typeof im.decode === 'function') im.decode().then(() => done(true), () => done(true));
            else done(true);
        };
        im.onerror = () => done(false);
        im.src = url;
    });
    _preloadInflight.set(url, p);
    return p;
}

export function preloadImageKeys(keys) {
    const list = [...new Set((keys || []).filter(k => isStoredImg(k)))].slice(0, 8);
    if (!list.length) return;
    let idx = 0;
    const worker = async () => {
        while (idx < list.length) {
            const k = list[idx++];
            try {
                const u = await imageUrl(k);
                if (u) await preloadImageUrl(u);
            } catch (e) { /* preload is best-effort */ }
        }
    };
    const count = Math.min(4, list.length);
    for (let i = 0; i < count; i++) worker();
}

export async function putImage(key, data) {
    const store = imgStore();
    if (!store) return false;
    let v = data;
    if (typeof data === 'string' && data.startsWith('data:')) v = dataUrlToBlob(data) || data;
    else if (typeof data === 'string' && /^https?:\/\//i.test(data)) {
        // a provider's link expires — keep the bytes when the provider lets us read them
        try { const r = await fetch(data); if (r.ok) v = await r.blob(); } catch (e) { /* keep the link */ }
    }
    await store.setItem(key, v);
    imgUrlCache.delete(key);
    return true;
}

function _stHeaders() {
    try {
        const fn = getContext().getRequestHeaders;
        if (typeof fn === 'function') return fn();
    } catch (e) { }
    return { 'Content-Type': 'application/json' };
}

export async function uploadImageToDisk(data, kind = 'img') {
    try {
        let dataUrl = '';
        if (data instanceof Blob) {
            dataUrl = await blobToDataUrl(data);
        } else if (typeof data === 'string' && data.startsWith('data:')) {
            dataUrl = data;
        } else if (typeof data === 'string' && /^https?:\/\//i.test(data)) {
            const r = await fetch(data);
            if (!r.ok) return '';
            dataUrl = await blobToDataUrl(await r.blob());
        } else {
            return '';
        }
        const m = /^data:image\/([a-z0-9+.-]+);base64,(.*)$/is.exec(String(dataUrl || ''));
        if (!m) return '';
        const sub = m[1].toLowerCase();
        const format = sub === 'jpeg' || sub === 'jpg' ? 'jpg'
            : sub === 'png' ? 'png'
                : sub === 'webp' ? 'webp'
                    : sub === 'gif' ? 'gif' : '';
        if (!format) return '';
        const base64 = m[2].replace(/\s+/g, '');
        if (!base64) return '';
        const prefix = String(kind || 'img').replace(/[^a-z0-9_-]/gi, '').slice(0, 12) || 'img';
        const filename = `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
        const res = await fetch('/api/images/upload', {
            method: 'POST',
            headers: _stHeaders(),
            body: JSON.stringify({ image: base64, format, ch_name: IMG_DISK_DIR, filename }),
        });
        if (!res.ok) return '';
        const body = await res.json();
        const p = body && typeof body.path === 'string' ? body.path.trim() : '';
        if (!p) return '';
        const norm = p.startsWith('/') ? p : '/' + p;
        return isDiskImg(norm) ? norm : '';
    } catch (e) {
        console.warn('[Phone] disk image upload failed', e);
        return '';
    }
}

export async function saveImage(data, kind = 'img') {
    const diskPath = await uploadImageToDisk(data, kind);
    if (diskPath) return diskPath;
    const key = newImgKey();
    try { if (await putImage(key, data)) return key; } catch (e) { }
    return '';
}

export async function imageUrl(key) {
    if (isDiskImg(key)) return key;
    if (imgUrlCache.has(key)) return imgUrlCache.get(key);
    const store = imgStore();
    if (!store) return '';
    let v = null;
    try { v = await store.getItem(key); } catch (e) { return ''; }
    let url = '';
    if (v instanceof Blob) url = URL.createObjectURL(v);
    else if (typeof v === 'string' && (/^data:image\//i.test(v) || /^https?:\/\//i.test(v))) url = v;
    if (url) {
        imgUrlCache.set(key, url);
        // (2.1.0) a long gallery session no longer keeps every picture alive: the oldest not on screen are let go
        if (imgUrlCache.size > 120) for (const [k, u] of imgUrlCache) {
            if (imgUrlCache.size <= 90) break;
            if (u.startsWith('blob:') && !document.querySelector(`img[src="${CSS.escape(u)}"]`)) { URL.revokeObjectURL(u); imgUrlCache.delete(k); }
        }
    }
    return url;
}

export function dropImages(keys) {
    const store = imgStore();
    for (const k of keys) {
        if (isDiskImg(k)) {
            decodedImgUrls.delete(k);
            fetch('/api/images/delete', {
                method: 'POST',
                headers: _stHeaders(),
                body: JSON.stringify({ path: k.replace(/^\/+/, '') }),
            }).catch(() => { });
            continue;
        }
        if (typeof k !== 'string' || !k.startsWith(IMG_PREFIX)) continue;
        const u = imgUrlCache.get(k);
        if (u && u.startsWith('blob:')) { try { URL.revokeObjectURL(u); } catch (e) { } }
        imgUrlCache.delete(k);
        if (store) store.removeItem(k).catch(() => { });
    }
}
// messages leaving a thread (trimmed, cleared, regenerated) take their pictures along

export function forgetMessages(list) {
    const keys = [];
    for (const m of list || []) { if (m && m.imgKey) keys.push(m.imgKey); if (m && m.gen) keys.push(m.gen); }
    if (keys.length) dropImages(keys);
}
// one-time move of the old base64 thumbnails out of settings.json

export async function migratePhotos() {
    let moved = 0;
    for (const id of Object.keys(settings.threads || {})) {
        for (const m of settings.threads[id] || []) {
            if (!m) continue;
            if (typeof m.img === 'string' && m.img.startsWith('data:image/')) {
                try {
                    const ref = await saveImage(m.img, 'att');
                    if (ref) { m.imgKey = ref; delete m.img; moved++; }
                } catch (e) { /* stays where it was — nothing is lost */ }
            }
            if (typeof m.gen === 'string' && m.gen.startsWith('data:image/')) {
                try {
                    const ref = await saveImage(m.gen, 'photo');
                    if (ref) { m.gen = ref; moved++; }
                } catch (e) { /* stays where it was — nothing is lost */ }
            }
        }
    }
    if (moved) { saveSettings(); uiState.lastSig = ''; ((...a) => hooks.onRenderBubbles?.(...a))(); }
    return moved;
}

/* ============================================================
   PHOTO GENERATION — the Rabbit Hole's engine, carried over
   openai:     POST /images/generations (NavyAI, OpenAI, SD proxies)
   openrouter: POST /images (nano-banana, grok)
   comfy:      a core-nodes graph, or your own API-format workflow
   ============================================================ */

export const IMG_TIMEOUT_S = 180;

export function imgBorrowed() {
    try {
        const d = extension_settings.rpg_dungeons?.images;
        if (d && String(d.apiUrl || '').trim()) return d;
    } catch (e) { }
    return null;
}
/* (2.1.8, Suite Hub 1.4) The Suite Hub can give the Phone its drawing connection: the cloud filled there, or the
   local ComfyUI. Only the connection — size, template and the ComfyUI checkpoint stay the Phone's own. «Own» in the
   hub (the default) changes nothing. */

export function hubImg() {
    try {
        const h = extension_settings.tavern_rpg_engine && extension_settings.tavern_rpg_engine.images;
        const use = h && h.use && h.use.rpg_phone;
        const c = h && h.cloud, l = h && h.local;
        if (use === 'cloud' && c && String(c.url || '').trim() && String(c.model || '').trim())
            return { kind: 'cloud', mode: c.mode === 'openai' || c.mode === 'openrouter' ? c.mode : 'auto', apiUrl: String(c.url).trim().replace(/\/+$/, ''), apiKey: String(c.key || '').trim(), model: String(c.model).trim() };
        if (use === 'local' && l && String(l.url || '').trim()) return { kind: 'local', mode: 'comfy', apiUrl: String(l.url).trim().replace(/\/+$/, ''), apiKey: '', model: '' };
    } catch (e) { /* a broken hub must not stop drawing */ }
    return null;
}

export function imgConn() {
    const own = imgCfg();
    const h = hubImg();
    if (h) return { mode: h.mode, apiUrl: h.apiUrl, apiKey: h.apiKey, model: h.model, comfy: comfyCfg(), from: 'hub' };
    if (String(own.apiUrl || '').trim() || own.mode === 'comfy') return { mode: own.mode, apiUrl: own.apiUrl, apiKey: own.apiKey, model: own.model, comfy: comfyCfg(), from: null };
    const b = imgBorrowed();
    if (b) return { mode: b.mode || 'auto', apiUrl: b.apiUrl, apiKey: b.apiKey, model: b.model, comfy: Object.assign({}, COMFY_DEF, b.comfy || {}), from: 'rpg_dungeons' };
    return { mode: own.mode, apiUrl: own.apiUrl, apiKey: own.apiKey, model: own.model, comfy: comfyCfg(), from: null };
}

export function aspectFromSize(size) {
    const m = /^(\d+)\s*[x×]\s*(\d+)$/.exec(String(size || '').trim());
    if (!m) return null;
    const w = +m[1], h = +m[2];
    const g = (a, b) => b ? g(b, a % b) : a;
    const d = g(w, h);
    return `${w / d}:${h / d}`;
}

export function detectImageMode() {
    const c = imgConn();
    if (c.mode === 'openai' || c.mode === 'openrouter' || c.mode === 'comfy') return c.mode;
    const url = String(c.apiUrl || '').toLowerCase();
    if (/:8188(\/|$)/.test(url) || url.includes('comfyui')) return 'comfy';
    if (!url && comfyBorrowed()) return 'comfy';
    return url.includes('openrouter') ? 'openrouter' : 'openai';
}

export function imgReady() {
    const c = imgConn();
    if (detectImageMode() === 'comfy') return !!comfyBaseUrl();
    return !!(c.apiUrl && c.model);
}

export function imgFetch(url, opts) {
    const ctrl = new AbortController();
    uiState.imgAbort = ctrl;
    uiState.imgCancelled = false;
    const timer = setTimeout(() => {
        try { ctrl.abort(new DOMException('timeout', 'TimeoutError')); } catch (e) { try { ctrl.abort(); } catch (e2) { } }
    }, IMG_TIMEOUT_S * 1000);
    return fetch(url, Object.assign({}, opts, { signal: ctrl.signal }))
        .finally(() => { clearTimeout(timer); if (uiState.imgAbort === ctrl) uiState.imgAbort = null; });
}

export function comfyBorrowed() {
    try {
        const l = extension_settings.character_lens;
        const u = String(l?.img?.apiUrl || '').trim().replace(/\/+$/, '');
        if (!u) return '';
        if (l.img.mode === 'comfy' || /:8188(\/|$)/.test(u.toLowerCase()) || u.toLowerCase().includes('comfyui')) return u;
    } catch (e) { }
    return '';
}

export function comfyBaseUrl() {
    const own = String(imgConn().apiUrl || '').trim().replace(/\/+$/, '');
    return own || comfyBorrowed();
}

export function comfySize() {
    const m = /^(\d+)\s*[x×]\s*(\d+)$/.exec(String(imgCfg().size || '').trim());
    const fit = n => Math.max(256, Math.min(2048, Math.round(n / 8) * 8));
    return m ? { w: fit(+m[1]), h: fit(+m[2]) } : { w: 768, h: 1024 };
}

export function comfyErr(code, msg, extra) { const e = new Error(msg); e.code = code; Object.assign(e, extra || {}); return e; }
// a character's own LoRA (from Character Lens) wins over the general one for their photo

export function comfyLora(v, c) {
    if (v && v.lora) return { lora: v.lora, strength: Number.isFinite(+v.loraStrength) ? +v.loraStrength : 1 };
    return { lora: c.lora, strength: +c.loraStrength || 0.8 };
}

export function comfyBuildGraph(v) {
    const c = imgConn().comfy;
    const g = {};
    g['4'] = { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: v.ckpt } };
    let model = ['4', 0], clip = ['4', 1];
    const L = comfyLora(v, c);
    if (L.lora) {
        const st = Number.isFinite(+L.strength) ? Math.max(-2, Math.min(2, +L.strength)) : 0.8;
        g['10'] = { class_type: 'LoraLoader', inputs: { lora_name: L.lora, strength_model: st, strength_clip: st, model, clip } };
        model = ['10', 0]; clip = ['10', 1];
    }
    g['6'] = { class_type: 'CLIPTextEncode', inputs: { text: v.prompt, clip } };
    g['7'] = { class_type: 'CLIPTextEncode', inputs: { text: v.negative, clip } };
    g['5'] = { class_type: 'EmptyLatentImage', inputs: { width: v.w, height: v.h, batch_size: 1 } };
    const steps = Math.max(1, Math.min(150, Math.round(+c.steps) || 26));
    const cfgv = Math.max(1, Math.min(30, +c.cfg || 6));
    const ks = (latent, denoise, nSteps) => ({
        class_type: 'KSampler',
        inputs: {
            seed: v.seed, steps: nSteps, cfg: cfgv, sampler_name: c.sampler || 'euler_ancestral',
            scheduler: c.scheduler || 'normal', denoise, model, positive: ['6', 0], negative: ['7', 0], latent_image: latent
        }
    });
    g['3'] = ks(['5', 0], 1, steps);
    let last = ['3', 0];
    if (c.hires) {
        g['11'] = { class_type: 'LatentUpscaleBy', inputs: { upscale_method: 'nearest-exact', scale_by: 1.5, samples: last } };
        g['12'] = ks(['11', 0], 0.45, Math.max(8, Math.round(steps * 0.6)));
        last = ['12', 0];
    }
    g['8'] = { class_type: 'VAEDecode', inputs: { samples: last, vae: ['4', 2] } };
    g['9'] = { class_type: 'SaveImage', inputs: { filename_prefix: 'rpg_phone', images: ['8', 0] } };
    return g;
}

export const COMFY_PH = ['%prompt%', '%negative%', '%seed%', '%width%', '%height%', '%ckpt%', '%lora%', '%lora_strength%', '%image%'];

export function comfyFillCustom(text, v) {
    let g;
    try { g = JSON.parse(text); } catch (e) { throw comfyErr('comfy-badjson', 'bad json'); }
    if (!g || typeof g !== 'object' || Array.isArray(g)) throw comfyErr('comfy-badjson', 'bad json');
    if (!JSON.stringify(g).includes('%prompt%')) throw comfyErr('comfy-noprompt', 'no %prompt%');
    const c = imgConn().comfy;
    const L = comfyLora(v, c);
    const map = {
        '%prompt%': v.prompt, '%negative%': v.negative, '%seed%': v.seed, '%width%': v.w, '%height%': v.h,
        '%ckpt%': v.ckpt, '%lora%': L.lora, '%lora_strength%': L.strength, '%image%': v.image || ''
    };
    if (!L.lora) {
        for (const [id, n] of Object.entries(g)) {
            if (!n || n.class_type !== 'LoraLoader' || n.inputs?.lora_name !== '%lora%') continue;
            const src = [n.inputs.model, n.inputs.clip];
            for (const m of Object.values(g)) {
                for (const [k, val] of Object.entries(m?.inputs || {})) {
                    if (Array.isArray(val) && String(val[0]) === id) m.inputs[k] = src[val[1]] ?? val;
                }
            }
            delete g[id];
        }
    }
    const sub = (val) => {
        if (typeof val !== 'string') return val;
        if (COMFY_PH.includes(val)) return map[val];
        let s = val;
        for (const p of COMFY_PH) if (s.includes(p)) s = s.split(p).join(String(map[p] ?? ''));
        return s;
    };
    for (const n of Object.values(g)) {
        if (!n || !n.inputs) continue;
        for (const k of Object.keys(n.inputs)) n.inputs[k] = sub(n.inputs[k]);
    }
    return g;
}

export async function comfyInfo(force) {
    if (uiState.comfyInfoCache && !force) return uiState.comfyInfoCache;
    const base = comfyBaseUrl();
    if (!base) throw comfyErr('comfy-noaddr', 'no address');
    const pick = async (node, field) => {
        try {
            const r = await fetch(`${base}/object_info/${node}`);
            if (!r.ok) return [];
            const j = await r.json();
            const opt = j?.[node]?.input?.required?.[field];
            return Array.isArray(opt?.[0]) ? opt[0].map(String) : [];
        } catch (e) { if (e instanceof TypeError) throw comfyErr('comfy-net', 'unreachable', { base }); return []; }
    };
    const [ckpts, loras, samplers, schedulers] = await Promise.all([
        pick('CheckpointLoaderSimple', 'ckpt_name'), pick('LoraLoader', 'lora_name'),
        pick('KSampler', 'sampler_name'), pick('KSampler', 'scheduler')
    ]);
    uiState.comfyInfoCache = { ckpts, loras, samplers, schedulers, base, at: Date.now() };
    return uiState.comfyInfoCache;
}
// the reference goes into ComfyUI's input folder, for a LoadImage node with %image% (IPAdapter)

export async function comfyUploadReference(base, dataUrl) {
    const blob = await (await fetch(dataUrl)).blob();
    const form = new FormData();
    form.append('image', blob, 'rpg-phone-reference.png');
    form.append('type', 'input');
    form.append('overwrite', 'true');   // one slot, reused, instead of littering input/
    const resp = await fetch(`${base}/upload/image`, { method: 'POST', body: form });
    if (!resp.ok) throw comfyErr('comfy-node', `reference upload HTTP ${resp.status}`, { status: resp.status });
    const data = await resp.json();
    if (!data?.name) throw comfyErr('comfy-node', 'reference upload: no name', { status: 500 });
    return data.subfolder ? `${data.subfolder}/${data.name}` : data.name;
}

export async function callComfy(prompt, ref, extras = {}) {
    const base = comfyBaseUrl();
    if (!base) throw comfyErr('comfy-noaddr', 'no address');
    const c = imgConn().comfy;
    const { w, h } = comfySize();
    const seed = Math.floor(Math.random() * 2 ** 32);
    const ctrl = new AbortController();
    uiState.imgAbort = ctrl; uiState.imgCancelled = false;
    const sig = ctrl.signal;
    let promptId = null;
    const giveUp = async () => {
        try { if (promptId) await fetch(`${base}/queue`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ delete: [promptId] }) }); } catch (e) { }
        try { await fetch(`${base}/interrupt`, { method: 'POST' }); } catch (e) { }
    };
    try {
        let ckpt = c.ckpt;
        if (!String(c.workflow || '').trim() && !ckpt) {
            const info = await comfyInfo();
            ckpt = info.ckpts[0] || '';
            if (!ckpt) throw comfyErr('comfy-nockpt', 'no checkpoints');
        }
        const v = { prompt, negative: c.negative || '', seed, w, h, ckpt, lora: extras.lora || '', loraStrength: extras.loraStrength };
        const custom = String(c.workflow || '').trim();
        if (custom && ref && custom.includes('%image%')) v.image = await comfyUploadReference(base, ref);
        const graph = custom ? comfyFillCustom(c.workflow, v) : comfyBuildGraph(v);
        let r;
        try {
            r = await fetch(`${base}/prompt`, {
                method: 'POST', signal: sig, headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ prompt: graph, client_id: 'rpg_phone' })
            });
        } catch (e) {
            if (e.name === 'AbortError') throw e;
            throw comfyErr('comfy-net', 'unreachable', { base });
        }
        if (!r.ok) {
            let j = null; try { j = await r.json(); } catch (e) { }
            const ne = j?.node_errors && Object.values(j.node_errors)[0];
            const first = ne?.errors?.[0];
            const msg = first ? `${ne.class_type || ''}: ${first.message}${first.details ? ' — ' + first.details : ''}` : (j?.error?.message || `HTTP ${r.status}`);
            throw comfyErr('comfy-node', msg.slice(0, 220), { status: r.status });
        }
        promptId = (await r.json())?.prompt_id;
        if (!promptId) throw comfyErr('comfy-node', 'no prompt_id', { status: 500 });
        // local generation: the first checkpoint load alone can take half a minute
        const limit = Math.max(IMG_TIMEOUT_S, 300) * 1000;
        const t0 = Date.now();
        let entry = null;
        while (Date.now() - t0 < limit) {
            await new Promise((res, rej) => {
                const tm = setTimeout(res, 1000);
                sig.addEventListener('abort', () => { clearTimeout(tm); rej(Object.assign(new Error('aborted'), { name: 'AbortError' })); }, { once: true });
            });
            let hr;
            try { hr = await fetch(`${base}/history/${encodeURIComponent(promptId)}`, { signal: sig }); }
            catch (e) { if (e.name === 'AbortError') throw e; continue; }
            if (!hr.ok) continue;
            const hj = await hr.json();
            entry = hj?.[promptId];
            if (!entry) continue;
            const st = entry.status;
            if (st?.status_str === 'error') {
                const m = (st.messages || []).find(x => x?.[0] === 'execution_error')?.[1];
                throw comfyErr('comfy-exec', `${m?.node_type || ''}: ${m?.exception_message || 'execution error'}`.trim().slice(0, 220), { status: 400 });
            }
            if (st?.completed || Object.keys(entry.outputs || {}).length) break;
        }
        if (!entry || !Object.keys(entry.outputs || {}).length) {
            await giveUp();
            throw comfyErr('comfy-timeout', 'timeout', { secs: Math.round(limit / 1000), status: 400 });
        }
        const outs = entry.outputs;
        const img = (outs['9']?.images || []).concat(...Object.values(outs).map(o => o?.images || []))[0];
        if (!img) throw comfyErr('comfy-exec', t('e_empty'), { status: 400 });
        const q = new URLSearchParams({ filename: img.filename, subfolder: img.subfolder || '', type: img.type || 'output' });
        const vr = await fetch(`${base}/view?${q}`, { signal: sig });
        if (!vr.ok) throw comfyErr('comfy-exec', `view HTTP ${vr.status}`, { status: vr.status });
        return await vr.blob();
    } catch (e) {
        if (e.name === 'AbortError') await giveUp();
        throw e;
    } finally {
        if (uiState.imgAbort === ctrl) uiState.imgAbort = null;
    }
}

export async function callImageAI(prompt, ref, extras) {
    if (detectImageMode() === 'comfy') return callComfy(prompt, ref, extras);
    const cfg = imgConn();
    if (!cfg.apiUrl || !cfg.model) throw new Error('no-img-cfg');
    const base = String(cfg.apiUrl).replace(/\/$/, '');
    const size = imgCfg().size;
    const mode = detectImageMode();
    /* With a reference picture, OpenRouter is asked the way Character Lens asks it:
       chat/completions with the picture in the message and image output switched on —
       the model then SEES the face instead of guessing it from words. */
    if (mode === 'openrouter' && ref) {
        const resp = await imgFetch(`${base}/chat/completions`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${(cfg.apiKey || '').trim()}`, 'Content-Type': 'application/json',
                'HTTP-Referer': (typeof location !== 'undefined' ? location.origin : 'https://sillytavern.app'),
                'X-Title': 'SillyTavern RPG Phone'
            },
            body: JSON.stringify({ model: cfg.model, messages: [{ role: 'user', content: [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: ref } }] }], modalities: ['image', 'text'] })
        });
        if (!resp.ok) {
            let d = ''; try { d = (await resp.json())?.error?.message || ''; } catch (e) { }
            const err = new Error(`Image API ${resp.status} ${d}`.trim());
            err.status = resp.status;
            throw err;
        }
        const data = await resp.json();
        const imgs = data?.choices?.[0]?.message?.images;
        const found = Array.isArray(imgs) ? imgs[0] : null;
        const u = found?.image_url?.url || found?.url;
        if (typeof u === 'string' && u) return u;
        throw new Error(t('e_empty'));
    }
    if (mode === 'openrouter') {
        const body = { model: cfg.model, prompt, n: 1 };
        const ar = aspectFromSize(size);
        if (ar) body.aspect_ratio = ar;
        const resp = await imgFetch(base + '/images', {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${(cfg.apiKey || '').trim()}`, 'Content-Type': 'application/json',
                'HTTP-Referer': (typeof location !== 'undefined' ? location.origin : 'https://sillytavern.app'),
                'X-Title': 'SillyTavern RPG Phone'
            },
            body: JSON.stringify(body)
        });
        if (!resp.ok) {
            let d = ''; try { d = (await resp.json())?.error?.message || ''; } catch (e) { }
            const err = new Error(`Image API ${resp.status} ${d}`.trim());
            err.status = resp.status;
            throw err;
        }
        const data = await resp.json();
        const item = data?.data?.[0] || {};
        if (item.b64_json) return `data:${item.media_type || 'image/png'};base64,${item.b64_json}`;
        if (item.url) return item.url;
        throw new Error(t('e_empty'));
    }
    // the reference rides along as image_url, as Character Lens sends it (NavyAI and
    // others read it); a provider that does not take it is asked again without it
    const doPost = (withSize, withRef) => imgFetch(base + '/images/generations', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${(cfg.apiKey || '').trim()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.assign({ model: cfg.model, prompt, n: 1 }, withSize && size ? { size } : {}, withRef && ref ? { image_url: ref } : {}))
    });
    let resp = await doPost(true, true);
    if (!resp.ok && ref && (resp.status === 400 || resp.status === 422)) resp = await doPost(true, false);
    if (!resp.ok && (resp.status === 400 || resp.status === 422)) {
        let txt = ''; try { txt = JSON.stringify(await resp.clone().json()); } catch (e) { }
        if (/size|dimension|resolution/i.test(txt)) resp = await doPost(false, false);
    }
    if (!resp.ok) {
        let d = '';
        try { const j = await resp.json(); d = j?.error?.message || j?.message || JSON.stringify(j).slice(0, 160); }
        catch (e) { try { d = (await resp.text()).slice(0, 160); } catch (_) { } }
        const err = new Error(`Image API ${resp.status} ${d}`.trim());
        err.status = resp.status;
        throw err;
    }
    const data = await resp.json();
    const item = (Array.isArray(data?.data) && data.data[0]) || (Array.isArray(data?.images) && data.images[0]) ||
        (Array.isArray(data?.output) && data.output[0]) || {};
    const b64 = item.b64_json || item.b64 || (typeof item === 'string' && item.startsWith('data:') ? item : null);
    const url = item.url || (item.image_url && (item.image_url.url || item.image_url)) || data.url ||
        (typeof item === 'string' && /^https?:\/\//.test(item) ? item : null);
    if (b64) return String(b64).startsWith('data:') ? b64 : 'data:image/png;base64,' + b64;
    if (url) return url;
    throw new Error(t('e_empty'));
}

export async function blobToDataUrl(blob) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return `data:${blob.type || 'image/png'};base64,${btoa(bin)}`;
}

export function isTransient(status) {
    return status === 408 || status === 409 || status === 425 || status === 429 || status >= 500;
}

export const sleep = (ms) => new Promise(r => setTimeout(r, ms));
// transient provider errors are retried with pauses; a wrong key or model is not

export async function drawWithRetry(prompt, onRetry, ref, extras) {
    const tries = 3;
    let lastErr = null;
    for (let attempt = 0; attempt < tries; attempt++) {
        try {
            return await callImageAI(prompt, ref, extras);
        } catch (e) {
            lastErr = e;
            if (uiState.imgCancelled) { const c = new Error('cancelled'); c.name = 'AbortError'; throw c; }
            const permanent = e.name === 'AbortError' || e.name === 'TimeoutError' || e.message === 'no-img-cfg'
                || String(e.code || '').startsWith('comfy-')
                || (e.status !== undefined && !isTransient(e.status));
            if (permanent || attempt === tries - 1) break;
            const wait = [1500, 4000, 10000][Math.min(attempt, 2)];
            if (typeof onRetry === 'function') onRetry(attempt + 1, tries - 1, wait);
            console.warn(`[Phone] photo: attempt ${attempt + 1}/${tries} failed (${e.message}) — retrying in ${wait}ms`);
            await sleep(wait);
        }
    }
    throw lastErr || new Error('failed');
}

export function drawErrText(e) {
    if (!e) return t('err');
    switch (e.code) {
        case 'comfy-noaddr': return t('e_noaddr');
        case 'comfy-net': return t('e_net', { base: e.base || '' });
        case 'comfy-nockpt': return t('e_nockpt');
        case 'comfy-node': return t('e_node', { m: e.message });
        case 'comfy-exec': return t('e_exec', { m: e.message });
        case 'comfy-timeout': return t('e_ctime', { s: e.secs });
        case 'comfy-badjson': return t('e_badjson');
        case 'comfy-noprompt': return t('e_noprompt');
    }
    if (e.message === 'no-img-cfg') return t('e_nocfg');
    if (e.name === 'TimeoutError' || e.name === 'AbortError') return t('e_time', { s: IMG_TIMEOUT_S });
    const st = e.status;
    if (st === 401 || st === 403) return t('e_key');
    if (st === 404) return t('e_404');
    if (st === 429) return t('e_429');
    if (st >= 500) return t('e_5xx', { n: st });
    return t('e_other', { m: e.message || '' });
}

/* What the sender looks like, for photos they might be in: the card's own appearance
   section (plain "Appearance: …" or W++ "Appearance(…)"), else the RPG Diary dossier.
   Nothing found → nothing said; the template drops the sentence. */

export function lookOf(name) {
    const ch = characters.find(c => c.name === name);
    const src = ch ? [ch.description, ch.personality].filter(Boolean).join('\n') : '';
    let look = '';
    if (src) {
        const KW = '(?:appearance|looks?|features|внешность|облик|внешний вид)';
        let m = new RegExp(KW + '\\s*[:=(]\\s*([^\\n)]{8,400})', 'i').exec(src);
        if (!m) m = new RegExp(KW + '\\s*:?\\s*\\n((?:.+\\n?){1,6})', 'i').exec(src);
        if (m) look = m[1];
    }
    if (!look) {
        const st = diaryStateFor(name);
        const n = (st?.npcs || []).find(x => x && x.name === name);
        if (n && n.look) look = n.look;
    }
    look = String(look).replace(/["+\[\]{}()]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 400);
    return look;
}

/* ============================================================
   WHO THEY LOOK LIKE (2.0.0)
   For each person — a card or someone living inside it — the photo gets:
     picture:      your own reference → Character Lens's reference → the card's avatar
                   (only while «Использовать аватарку» is on; people inside a card have none)
     description:  what you wrote → Character Lens's identity tags → the card's own
                   Appearance section / RPG Diary dossier
   Picture and description go together; without a picture, the description alone.
   Character Lens is only peeked at — nothing of it is required, nothing of it changes.
   ============================================================ */

export function lookCfg(name) { const l = settings.looks?.[name]; return l && typeof l === 'object' ? l : {}; }

export function lookEdit(name) {
    if (!settings.looks || typeof settings.looks !== 'object') settings.looks = {};
    if (!settings.looks[name] || typeof settings.looks[name] !== 'object') settings.looks[name] = { useAvatar: true, refKey: '', desc: '' };
    return settings.looks[name];
}

export const cardForMemo = new Map();

export function cardFor(name) {
    const key = characters.length + '|' + name;
    if (cardForMemo.has(key)) return cardForMemo.get(key);
    if (cardForMemo.size > 300) cardForMemo.clear();
    const c = cardForRaw(name); cardForMemo.set(key, c); return c;
}

export function cardForRaw(name) {
    const exact = characters.find(c => c && c.name === name);
    if (exact) return exact;
    const n = String(name || '').trim();
    if (!n) return null;
    const ci = characters.filter(c => c && String(c.name).toLowerCase() === n.toLowerCase());
    if (ci.length === 1) return ci[0];
    const via = byAlias(n, phonePeople()); if (via) { const c = characters.find(x => x && x.name === via); if (c) return c; }
    const f = fuzzyName(n, phonePeople()) || fuzzyName(n, characters.map(c => c && c.name));
    return f ? characters.find(c => c && c.name === f) || null : null;
}

export function lensProfile(name) {
    try {
        const ch = cardChar(name);
        const p = ch && extension_settings.character_lens?.cgProfiles?.[ch.avatar];
        return p && typeof p === 'object' ? p : null;
    } catch (e) { return null; }
}

export async function lensSprite(name) {
    const p = lensProfile(name);
    if (!p) return null;
    if (typeof p.sprite === 'string' && p.sprite.startsWith('data:image/')) return p.sprite;
    if (!p.spriteKey || !imgStore()) return null;
    try { const v = await imgStore().getItem(p.spriteKey); return typeof v === 'string' && v.startsWith('data:image/') ? v : null; }
    catch (e) { return null; }
}
// a picture squeezed to 640px JPEG — what Character Lens sends, small enough for any API

export function shrinkToDataUrl(src, maxDim = 640) {
    return new Promise(resolve => {
        const im = new Image();
        im.onerror = () => resolve(null);
        im.onload = () => {
            try {
                const k = Math.min(1, maxDim / Math.max(im.width, im.height));
                const cv = document.createElement('canvas');
                cv.width = Math.max(1, Math.round(im.width * k)); cv.height = Math.max(1, Math.round(im.height * k));
                cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
                resolve(cv.toDataURL('image/jpeg', 0.85));
            } catch (e) { resolve(null); }
        };
        im.src = src;
    });
}

export const avatarRefCache = new Map();

export async function avatarRef(name) {
    const ch = cardChar(name);
    if (!ch || !ch.avatar || ch.avatar === 'none') return null;
    if (avatarRefCache.has(ch.avatar)) return avatarRefCache.get(ch.avatar);
    let out = null;
    try {
        const r = await fetch(`/characters/${encodeURIComponent(ch.avatar)}`);
        if (r.ok) {
            const u = URL.createObjectURL(await r.blob());
            out = await shrinkToDataUrl(u);
            URL.revokeObjectURL(u);
        }
    } catch (e) { out = null; }
    avatarRefCache.set(ch.avatar, out);
    return out;
}

export async function ownRef(name) {
    const k = lookCfg(name).refKey;
    if (!k) return null;
    if (isDiskImg(k)) {
        try {
            const r = await fetch(k);
            if (r.ok) return await blobToDataUrl(await r.blob());
        } catch (e) { }
        return null;
    }
    if (!imgStore()) return null;
    try {
        const v = await imgStore().getItem(k);
        if (typeof v === 'string' && v.startsWith('data:image/')) return v;
        if (v instanceof Blob) return await blobToDataUrl(v);
    } catch (e) { }
    return null;
}
// which picture is used, and where it came from — for the photo and for the panel

export async function referenceInfo(name) {
    const own = await ownRef(name);
    if (own) return { ref: own, src: 'own' };
    const lens = await lensSprite(name);
    if (lens) return { ref: lens, src: 'lens' };
    if (lookCfg(name).useAvatar !== false) {
        const a = await avatarRef(name);
        if (a) return { ref: a, src: 'ava' };
    }
    return { ref: null, src: 'none' };
}

export async function referenceFor(name) { return (await referenceInfo(name)).ref; }

export function descFor(name) {
    const own = String(lookCfg(name).desc || '').trim();
    if (own) return own.slice(0, 600);
    const lp = lensProfile(name);
    const lens = String(lp?.tags || lp?.desc || '').trim();
    if (lens) return lens.slice(0, 600);
    return lookOf(name);
}
// Character Lens's per-character LoRA, used for ComfyUI when its identity source allows it

export function lensExtras(name) {
    const p = lensProfile(name);
    if (!p || !p.lora || !['auto', 'lora'].includes(p.identity || 'auto')) return {};
    return { lora: p.lora, loraStrength: Number.isFinite(+p.loraStrength) ? +p.loraStrength : 1 };
}

// the vision prompt is Character Lens's own, word for word — the same tags it writes

export const VISION_TAGGER_SYS = `Look at this character reference image and describe ONLY the character's permanent appearance as danbooru-style tags, for an anime image model.

Include, when visible: how many characters and their sex (1girl, 1boy, solo), hair colour, hair length and hairstyle, eye colour, distinctive features (hair ornaments, glasses, scars, animal ears), and their usual outfit piece by piece with its colours.

Do NOT include: the pose, the expression, the emotion, the background, the lighting, the framing, the art style, or any quality words like "masterpiece". Those are added separately and would fight with the scene.

Output one line of comma-separated lowercase tags and nothing else. No sentences, no explanation, no numbering.`;

export function cleanTags(text) {
    const seen = new Set();
    return String(text ?? '')
        .replace(/[\r\n]+/g, ',')
        .split(',')
        .map(x => x.trim().replace(/^[-*•]\s*/, ''))
        .filter(x => x && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase()))
        .join(', ');
}
// a model that can see reads the picture; it goes through the phone's own text API

export async function recognizeLook(dataUrl) {
    if (!apiKey()) throw new Error(t('nokey'));
    const resp = await fetch(apiUrl() + '/chat/completions', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${apiKey().trim()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
            model: apiModel(),
            messages: [{ role: 'user', content: [{ type: 'text', text: VISION_TAGGER_SYS }, { type: 'image_url', image_url: { url: dataUrl } }] }],
            temperature: 0.2,
            max_tokens: 300
        })
    });
    if (!resp.ok) {
        let d = ''; try { d = (await resp.json())?.error?.message || ''; } catch (e) { }
        throw new Error(`HTTP ${resp.status} ${d}`.trim());
    }
    const data = await resp.json();
    const c = data?.choices?.[0]?.message?.content;
    const text = typeof c === 'string' ? c : (Array.isArray(c) ? c.map(x => x?.text ?? '').join(' ') : '');
    // (2.0.1) a reasoning model's leaked <think> block is not the tags
    const tags = cleanTags(cleanReplyText(text).replace(/```/g, '').replace(/^\s*tags\s*:/i, ''));
    if (!tags) throw new Error(t('e_empty'));
    return tags;
}


export function photoPrompt(m) {
    const cfg = imgCfg();
    const kind = classify(m.text);
    const look = descFor(m.name);
    const map = {
        CAPTION: kind.caption || stripNamePrefix(kind.text, m.name) || 'a photo',
        NAME: m.name || '',
        LOOK: look ? `If ${m.name} is in the picture, they look like this: ${look}.` : '',
        STYLE: cfg.style ? `Style: ${String(cfg.style).trim()}.` : ''
    };
    return String(cfg.tpl || IMG_DEF.tpl).replace(/\{(\w+)\}/g, (x, k) => map[k] !== undefined ? map[k] : x)
        .replace(/\s+/g, ' ').replace(/\s+([.,])/g, '$1').trim();
}

/* Queue: one photo at a time, never in parallel with itself (the text side has its own
   lock and is not held up). A photo is identified by contact + time + text. */

export const genQueue = [];

export const genState = new Map();     // photoId -> 'queued' | 'busy' | { err }

export function photoId(contactId, m) { return contactId + '\u0001' + m.ts + '\u0001' + m.text; }

export function findMsg(contactId, ts, text) { return threadOf(contactId).find(m => m.ts === ts && m.text === text) || null; }

export function queuePhoto(contactId, m, manual, redo) {
    const cfg = imgCfg();
    if (!cfg.enabled) { if (manual) toastr.info(t('img_off')); return; }
    if (!imgReady()) { if (manual) toastr.warning(drawErrText(detectImageMode() === 'comfy' ? comfyErr('comfy-noaddr', '') : new Error('no-img-cfg'))); return; }
    if (!m || m.who === 'user' || (m.gen && !redo)) return;
    const id = photoId(contactId, m);
    const st = genState.get(id);
    if (st === 'queued' || st === 'busy') return;
    genState.set(id, 'queued');
    genQueue.push({ contactId, ts: m.ts, text: m.text, redo: !!redo });
    uiState.genRev++; ((...a) => hooks.onRenderBubbles?.(...a))();
    runGenQueue();
}

export async function runGenQueue() {
    if (uiState.genRunning) return;
    uiState.genRunning = true;
    try {
        while (genQueue.length) {
            const job = genQueue.shift();
            const id = photoId(job.contactId, job);
            const m = findMsg(job.contactId, job.ts, job.text);
            if (!m || (m.gen && !job.redo)) { genState.delete(id); continue; }
            genState.set(id, 'busy'); uiState.genRev++; ((...a) => hooks.onRenderBubbles?.(...a))();
            try {
                // who they look like: reference picture + description, or the description alone
                let ref = null;
                try { ref = await referenceFor(m.name); } catch (e) { ref = null; }
                const data = await drawWithRetry(photoPrompt(m), (a, b) => toastr.info(t('img_retrying', { a, b })), ref, lensExtras(m.name));
                const imgRef = await saveImage(data, 'photo');
                const live = findMsg(job.contactId, job.ts, job.text);   // the thread may have changed meanwhile
                if (live) {
                    const old = live.gen;                 // a redraw replaces the photo only once the new one is here
                    if (imgRef) live.gen = imgRef;
                    else live.gen = typeof data === 'string' ? data : await blobToDataUrl(data);  // no storage: the old way
                    saveSettings();
                    if (old && old !== live.gen) dropImages([old]);
                } else if (imgRef) dropImages([imgRef]);
                genState.delete(id);
            } catch (e) {
                if (uiState.imgCancelled || (e && e.name === 'AbortError' && uiState.imgCancelled)) genState.delete(id);
                else if (job.redo) { genState.delete(id); toastr.warning(drawErrText(e)); console.warn('[Phone] redraw failed', e); }   // the old photo stays
                else { genState.set(id, { err: drawErrText(e) }); console.warn('[Phone] photo failed', e); }
            }
            uiState.genRev++; ((...a) => hooks.onRenderBubbles?.(...a))();
        }
    } finally {
        uiState.genRunning = false;
    }
}

export function cancelPhotos() {
    uiState.imgCancelled = true;
    for (const j of genQueue.splice(0)) genState.delete(photoId(j.contactId, j));
    if (uiState.imgAbort) { try { uiState.imgAbort.abort(); } catch (e) { } }
    uiState.genRev++; ((...a) => hooks.onRenderBubbles?.(...a))();
}

/* ============================================================
   VOICE NOTES THROUGH TAVERN'S TTS
   The TTS extension registers /speak; its callback is called directly, so the text
   never goes through the slash-command parser (no | or {{…}} surprises). The voice
   is chosen by the character's name, exactly as Tavern's own voice map does it.
   ============================================================ */
