/* ============================================================
   RPG Phone — Live Voice Call Engine (Stage 2, v2.4.0)
   Full-duplex real-time voice pipeline (audio only):
     Browser Mic -> Energy VAD (pre-roll, ~450ms silence cutoff,
     instant barge-in) -> STT (Whisper / SenseVoiceSmall / Hybrid
     Russian text + emotion tags) -> Streaming LLM (sentence-by-
     sentence splitter, <think> stripped) -> Parallel pipelined TTS
     (NagaAI Gemini 3.8 Flash TTS / Fish Audio S2 Pro with voice
     cloning ref & inline tags / ST Gemini TTS) -> Web Audio output.
   Voice reference clips live in localforage (never in settings.json).
   ============================================================ */
import { extension_settings, getContext } from '../../../../extensions.js';
import { VREF_PREFIX, hooks, settings, stripNamePrefix, uiState, vcCfg } from '../core/state.js';
import { t } from '../core/i18n.js';
import { apiKey, apiModel, apiUrl } from '../core/api.js';
import { isLocalEndpoint, normalizeBase } from '../core/utils.js';
import { GEMINI_VOICES, mannerText, speakVoice, stopVoices } from './voice.js';
import { imgStore } from '../features/images.js';

const MAX_VREF_BYTES = 15 * 1024 * 1024;

/* ---------- Voice reference storage (IndexedDB via localforage) ---------- */

export async function saveVoiceRef(file) {
    if (!file) throw new Error('no file');
    if (file.size > MAX_VREF_BYTES) throw new Error('too big');
    const store = imgStore();
    if (!store) throw new Error('no storage');
    const refKey = VREF_PREFIX + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    await store.setItem(refKey, file);
    return { refKey, refName: String(file.name || 'ref.wav').slice(0, 120) };
}

export async function getVoiceRefBlob(refKey) {
    if (!refKey || !String(refKey).startsWith(VREF_PREFIX)) return null;
    const store = imgStore();
    if (!store) return null;
    try {
        const v = await store.getItem(refKey);
        return v instanceof Blob ? v : null;
    } catch (e) {
        return null;
    }
}

const _vrefB64Cache = new Map();

export async function dropVoiceRef(refKey) {
    if (!refKey || !String(refKey).startsWith(VREF_PREFIX)) return;
    _vrefB64Cache.delete(refKey);
    const store = imgStore();
    if (!store) return;
    try { await store.removeItem(refKey); } catch (e) { /* already gone */ }
}

export function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
        const fr = new FileReader();
        fr.onerror = () => reject(fr.error || new Error('read failed'));
        fr.onload = () => {
            const s = String(fr.result || '');
            const idx = s.indexOf(',');
            resolve(idx >= 0 ? s.slice(idx + 1) : s);
        };
        fr.readAsDataURL(blob);
    });
}

/* ---------- Pure testable helpers ---------- */

export function encodeWav16k(float32Samples, sampleRate) {
    const src = float32Samples instanceof Float32Array ? float32Samples : new Float32Array(float32Samples || []);
    const targetRate = 16000;
    let pcm;
    if (!sampleRate || sampleRate === targetRate) {
        pcm = src;
    } else {
        const ratio = sampleRate / targetRate;
        const outLen = Math.max(1, Math.floor(src.length / ratio));
        pcm = new Float32Array(outLen);
        for (let i = 0; i < outLen; i++) {
            const start = Math.floor(i * ratio);
            const end = Math.min(src.length, Math.floor((i + 1) * ratio));
            let sum = 0, cnt = 0;
            for (let j = start; j < end; j++) { sum += src[j]; cnt++; }
            pcm[i] = cnt ? sum / cnt : (src[start] || 0);
        }
    }
    const buf = new ArrayBuffer(44 + pcm.length * 2);
    const dv = new DataView(buf);
    const writeStr = (off, str) => { for (let i = 0; i < str.length; i++) dv.setUint8(off + i, str.charCodeAt(i)); };
    writeStr(0, 'RIFF');
    dv.setUint32(4, 36 + pcm.length * 2, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    dv.setUint32(16, 16, true);
    dv.setUint16(20, 1, true);          // PCM
    dv.setUint16(22, 1, true);          // mono
    dv.setUint32(24, targetRate, true);
    dv.setUint32(28, targetRate * 2, true);
    dv.setUint16(32, 2, true);
    dv.setUint16(34, 16, true);
    writeStr(36, 'data');
    dv.setUint32(40, pcm.length * 2, true);
    for (let i = 0; i < pcm.length; i++) {
        const s = Math.max(-1, Math.min(1, pcm[i]));
        dv.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
    }
    return buf;
}

const SV_EMOTION_MAP = {
    happy: 'happy',
    sad: 'sad',
    angry: 'angry',
    fearful: 'fearful',
    disgusted: 'disgusted',
    surprised: 'surprised',
    laughter: 'laughter',
    applause: 'applause',
    crying: 'crying',
    sigh: 'sigh',
    cough: 'cough',
    sneeze: 'sneeze',
};

export function parseSenseVoiceOutput(rawText) {
    const tags = [];
    const seen = new Set();
    const cleaned = String(rawText || '').replace(/<\|([^|>]+)\|>/g, (_, tok) => {
        const key = String(tok || '').trim().toLowerCase();
        if (SV_EMOTION_MAP[key] && !seen.has(key)) {
            seen.add(key);
            tags.push(SV_EMOTION_MAP[key]);
        }
        return '';
    }).replace(/\s+/g, ' ').trim();
    return { text: cleaned, tags };
}

const PAUSE_TAG_RE = /[\[(]\s*(?:\.{2,}|…+|(?:short|long|brief|quiet|soft|small|awkward|dramatic)?\s*pause|silence|beat|короткая\s+пауза|долгая\s+пауза|небольшая\s+пауза|пауза|тишина|молчание)\s*[\])]/gi;

const FISH_RU_CUE_MAP = [
    [/^(?:смех|смеётся|смеется|рассмеялся|рассмеялась|хихикает|посмеивается)$/i, 'laugh'],
    [/^(?:усмешка|усмехается|хмыкает|хмыкнул|хмыкнула)$/i, 'chuckle'],
    [/^(?:вздох|вздыхает|вздохнул|вздохнула|выдох|выдыхает)$/i, 'sigh'],
    [/^(?:шёпот|шепот|шёпотом|шепотом|тихо|полушёпотом|полушепотом)$/i, 'whisper'],
    [/^(?:всхлип|всхлипывает|плачет|плача)$/i, 'sob'],
    [/^(?:кашель|кашляет|покашливает)$/i, 'cough'],
    [/^(?:зевок|зевает)$/i, 'yawn'],
    [/^(?:вскрик|ах|охает|тяжёлый\s+вздох|тяжелый\s+вздох)$/i, 'gasp'],
];

const FISH_INLINE_ALLOWED_RE = /^(?:laughs?|laughing|chuckles?|chuckling|sighs?|sighing|whispers?|whispering|giggles?|giggling|gasps?|gasping|sobs?|sobbing|crying|groans?|yawns?|coughs?|pants?|panting|softly|shyly|excited|sad|angry|nervous|calm|warmly|teasingly|breathless)$/i;

export function hasSpeakableText(text) {
    const bare = String(text || '')
        .replace(/\[[^\]]*\]/g, ' ')
        .replace(/\([^)]*\)/g, ' ');
    return /[\p{L}\p{N}]/u.test(bare);
}

function mapFishCue(rawCue) {
    const c = String(rawCue || '').trim().toLowerCase();
    if (!c) return '';
    if (FISH_INLINE_ALLOWED_RE.test(c)) return `[${c}]`;
    for (const [re, tag] of FISH_RU_CUE_MAP) {
        if (re.test(c)) return `[${tag}]`;
    }
    return '';
}

export function prepareTextForProvider(text, provider, speakerName = '') {
    let s = stripNamePrefix(String(text || '').trim(), speakerName ? [speakerName] : []);
    s = s.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/<think>[\s\S]*$/gi, '').trim();
    // Convert explicit pause/ellipsis brackets into a natural spoken ellipsis BEFORE provider rules
    s = s.replace(PAUSE_TAG_RE, ' ... ');
    if (provider === 'fish_local') {
        const kept = [];
        const mapTag = (_, cue) => {
            const mapped = mapFishCue(cue);
            if (!mapped) return ' ';
            const tok = `\u0000${kept.length}\u0000`;
            kept.push(mapped);
            return ` ${tok} `;
        };
        s = s.replace(/\[([^\]]*)\]/g, mapTag);
        s = s.replace(/\(([^)]*)\)/g, mapTag);
        // Strip any stray unmatched square brackets so Fish S2 Pro never stalls on broken tags
        s = s.replace(/[\[\]]/g, ' ');
        s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => kept[Number(i)] || '');
        s = s.replace(/\s+([,.!?…])/g, '$1').replace(/\s+/g, ' ').trim();
        return { text: hasSpeakableText(s) ? s : '', cues: [] };
    }
    const cues = [];
    s = s.replace(/\[([^\]]*)\]/g, (_, cue) => {
        const c = String(cue || '').trim();
        if (c) cues.push(c);
        return ' ';
    });
    s = s.replace(/\(([^)]*)\)/g, (_, cue) => {
        const c = String(cue || '').trim();
        if (c && /^[a-zA-Zа-яА-ЯёЁ ,.'-]+$/.test(c)) cues.push(c);
        return ' ';
    });
    s = s.replace(/[\[\]]/g, ' ');
    s = s.replace(/(?:\.\s*){4,}/g, '... ').replace(/\s+([,.!?…])/g, '$1').replace(/\s+/g, ' ').trim();
    if (!hasSpeakableText(s)) return { text: '', cues: [] };
    return { text: s, cues };
}

export class SentenceSplitter {
    constructor(opts = {}) {
        this._raw = '';
        this._inThink = false;
        this._buf = '';
        this._minChunkChars = Number.isFinite(opts.minChunkChars) ? Math.max(0, opts.minChunkChars) : 55;
    }

    feed(delta) {
        if (!delta) return [];
        this._raw += String(delta);
        const emitted = [];
        // Strip <think>...</think> safely even when split across SSE chunks
        while (this._raw.length) {
            if (this._inThink) {
                const close = this._raw.search(/<\/(?:think|thinking|reasoning)>/i);
                if (close < 0) {
                    // keep tail in case closing tag is split across chunks
                    if (this._raw.length > 16) this._raw = this._raw.slice(-16);
                    break;
                }
                const m = this._raw.slice(close).match(/^<\/(?:think|thinking|reasoning)>/i);
                this._raw = this._raw.slice(close + (m ? m[0].length : 8));
                this._inThink = false;
            } else {
                const open = this._raw.search(/<(?:think|thinking|reasoning)>/i);
                if (open >= 0) {
                    this._buf += this._raw.slice(0, open);
                    const m = this._raw.slice(open).match(/^<(?:think|thinking|reasoning)>/i);
                    this._raw = this._raw.slice(open + (m ? m[0].length : 7));
                    this._inThink = true;
                } else {
                    // Hold back a potential partial opening tag "<th..."
                    const lt = this._raw.lastIndexOf('<');
                    if (lt >= 0 && this._raw.length - lt < 14 && !this._raw.slice(lt).includes('>')) {
                        this._buf += this._raw.slice(0, lt);
                        this._raw = this._raw.slice(lt);
                        break;
                    }
                    this._buf += this._raw;
                    this._raw = '';
                }
            }
        }
        this._drain(emitted, false);
        return emitted;
    }

    _inOpenBracket(idx) {
        let sq = 0, rd = 0;
        for (let i = 0; i < idx; i++) {
            const ch = this._buf[i];
            if (ch === '[') sq++;
            else if (ch === ']' && sq > 0) sq--;
            else if (ch === '(') rd++;
            else if (ch === ')' && rd > 0) rd--;
        }
        return sq > 0 || rd > 0;
    }

    _drain(out, force) {
        // Emit cohesive chunks on . ! ? … followed by whitespace/newline, never inside [...] or (...)
        const re = /([.!?…]+)(?=\s|\n)/g;
        while (true) {
            re.lastIndex = 0;
            let cut = -1;
            let m;
            while ((m = re.exec(this._buf)) !== null) {
                if (this._inOpenBracket(m.index)) continue;
                const end = m.index + m[0].length;
                const sep = this._buf[end] || '';
                const len = end;
                if (!force && sep !== '\n' && len < this._minChunkChars) continue;
                if (!force && sep !== '\n' && end < 12) continue;
                cut = end;
                break;
            }
            if (cut < 0) break;
            const s = this._buf.slice(0, cut).trim();
            this._buf = this._buf.slice(cut).replace(/^\s+/, '');
            if (s) out.push(s);
        }
    }

    flush() {
        const out = [];
        if (!this._inThink && this._raw) {
            this._buf += this._raw;
            this._raw = '';
        }
        this._drain(out, true);
        const tail = this._buf.trim();
        this._buf = '';
        if (tail) out.push(tail);
        return out;
    }
}

/* ---------- Streaming Call LLM ---------- */

export function callLlmConf() {
    const vc = vcCfg();
    const ownUrl = String(vc.llmUrl || '').trim();
    const ownKey = String(vc.llmKey || '').trim();
    const ownModel = String(vc.llmModel || '').trim();
    if (ownUrl || ownKey || ownModel) {
        const base = normalizeBase(ownUrl) || apiUrl();
        const local = isLocalEndpoint(base);
        return {
            url: base,
            key: ownKey || (local ? 'local' : apiKey()),
            model: ownModel || apiModel(),
        };
    }
    return { url: apiUrl(), key: apiKey(), model: apiModel() };
}

export async function streamCallAI(system, user, { signal, onDelta, onSentence } = {}) {
    const conf = callLlmConf();
    if (!conf.key) throw new Error('no api key');
    const url = conf.url.replace(/\/+$/, '') + '/chat/completions';
    const maxTok = Math.max(120, settings.maxTokens || 900);
    const res = await fetch(url, {
        method: 'POST',
        signal,
        headers: {
            'Authorization': `Bearer ${conf.key.trim()}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            model: conf.model,
            messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
            temperature: settings.temperature,
            max_tokens: maxTok,
            stream: true,
        }),
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);

    const splitter = new SentenceSplitter();
    let full = '';
    const ctype = String(res.headers?.get?.('content-type') || '').toLowerCase();

    // Graceful fallback if provider ignores stream:true and returns JSON
    if (ctype.includes('application/json') || !res.body || typeof res.body.getReader !== 'function') {
        const data = await res.json();
        const content = String(data?.choices?.[0]?.message?.content || '').trim();
        full = content;
        if (onDelta) onDelta(content, full);
        if (onSentence) {
            for (const s of [...splitter.feed(content), ...splitter.flush()]) onSentence(s);
        }
        return full.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/<think>[\s\S]*$/gi, '').trim();
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let lineBuf = '';
    try {
        while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            lineBuf += decoder.decode(value, { stream: true });
            const lines = lineBuf.split(/\r?\n/);
            lineBuf = lines.pop() || '';
            for (const rawLine of lines) {
                const line = rawLine.trim();
                if (!line || !line.startsWith('data:')) continue;
                const payload = line.slice(5).trim();
                if (payload === '[DONE]') continue;
                let obj;
                try { obj = JSON.parse(payload); } catch (e) { continue; }
                const delta = obj?.choices?.[0]?.delta?.content ?? obj?.choices?.[0]?.text ?? '';
                if (!delta) continue;
                full += delta;
                if (onDelta) onDelta(delta, full);
                if (onSentence) {
                    for (const s of splitter.feed(delta)) onSentence(s);
                }
            }
        }
    } finally {
        try { reader.releaseLock(); } catch (e) { /* released */ }
    }
    if (onSentence) {
        for (const s of splitter.flush()) onSentence(s);
    }
    return full.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/<think>[\s\S]*$/gi, '').trim();
}

/* ---------- TTS synthesis adapters ---------- */

export function voiceSeedFor(name) {
    let h = 2166136261 >>> 0;
    const s = String(name || 'default');
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
    }
    return (h & 0x7fffffff) || 42;
}

export function contactProvider(name) {
    const vCfg = (settings.voices && typeof settings.voices[name] === 'object') ? settings.voices[name] : null;
    if (!vCfg) return 'default';
    if (vCfg.provider) return vCfg.provider;
    return GEMINI_VOICES.includes(vCfg.voice) ? 'gemini_st' : 'default';
}

export async function synthesizeForContact(name, rawText, contactId, signal) {
    const vCfg = (settings.voices && typeof settings.voices[name] === 'object') ? settings.voices[name] : {};
    const prov = contactProvider(name);
    const prep = prepareTextForProvider(rawText, prov, name);
    if (!prep.text) return null;

    const vc = vcCfg();

    if (prov === 'naga_gemini') {
        const base = normalizeBase(vc.nagaUrl || 'https://api.naga.ac/v1');
        const key = String(vc.nagaKey || vc.llmKey || apiKey() || '').trim();
        if (!key) throw new Error('missing TTS API key');
        const model = String(vc.nagaModel || 'google/gemini-3.8-flash-tts:free').trim();
        const voice = String(vCfg.voice || 'Zephyr').trim();
        // Keep voice instructions stable across sentences so the speaker timbre does not drift mid-call
        const style = mannerText(vCfg);
        const headers = { 'Authorization': `Bearer ${key}`, 'Content-Type': 'application/json' };
        const postSpeech = (payload) => fetch(base.replace(/\/+$/, '') + '/audio/speech', {
            method: 'POST', signal, headers, body: JSON.stringify(payload),
        });
        const body = { model, voice, input: prep.text, response_format: 'mp3' };
        if (style) body.instructions = `Say ${style}`;
        let res = await postSpeech(body);
        if (!res.ok && body.instructions && (res.status === 400 || res.status === 422)) {
            res = await postSpeech({ model, voice, input: prep.text, response_format: 'mp3' });
        }
        if (!res.ok && (res.status === 429 || res.status >= 500) && !(signal && signal.aborted)) {
            await new Promise(r => {
                const tm = setTimeout(r, 450);
                if (signal) signal.addEventListener('abort', () => { clearTimeout(tm); r(); }, { once: true });
            });
            if (!(signal && signal.aborted)) {
                res = await postSpeech(body);
                if (!res.ok && body.instructions && (res.status === 400 || res.status === 422)) {
                    res = await postSpeech({ model, voice, input: prep.text, response_format: 'mp3' });
                }
            }
        }
        if (!res.ok) throw new Error('OpenAI-compatible TTS HTTP ' + res.status);
        return await res.arrayBuffer();
    }

    if (prov === 'fish_local') {
        const base = String(vc.fishUrl || 'http://127.0.0.1:8080').trim().replace(/\/+$/, '');
        const key = String(vc.fishKey || '').trim();
        const model = String(vc.fishModel || 's2-pro').trim();
        const headers = { 'Content-Type': 'application/json' };
        if (key) headers['Authorization'] = `Bearer ${key}`;
        const references = [];
        if (vCfg.refKey) {
            let audio = _vrefB64Cache.get(vCfg.refKey);
            if (!audio) {
                const blob = await getVoiceRefBlob(vCfg.refKey);
                if (blob) {
                    audio = await blobToBase64(blob);
                    if (_vrefB64Cache.size >= 12) _vrefB64Cache.delete(_vrefB64Cache.keys().next().value);
                    _vrefB64Cache.set(vCfg.refKey, audio);
                }
            }
            if (audio) references.push({ audio, text: String(vCfg.refText || '').trim() });
        }
        const nativeBody = {
            text: prep.text,
            format: 'wav',
            model,
            seed: voiceSeedFor(name),
            temperature: 0.7,
            top_p: 0.7,
            use_memory_cache: 'on',
        };
        if (vCfg.ref) nativeBody.reference_id = String(vCfg.ref).trim();
        if (references.length) nativeBody.references = references;

        let res = await fetch(`${base}/v1/tts`, {
            method: 'POST', signal, headers, body: JSON.stringify(nativeBody),
        });
        if (!res.ok && (res.status === 400 || res.status === 422) && /\[[^\]]+\]/.test(prep.text)) {
            const plain = prep.text.replace(/\[[^\]]+\]/g, ' ').replace(/\s+/g, ' ').trim();
            if (hasSpeakableText(plain)) {
                res = await fetch(`${base}/v1/tts`, {
                    method: 'POST', signal, headers, body: JSON.stringify({ ...nativeBody, text: plain }),
                });
            }
        }
        if (!res.ok && (res.status === 404 || res.status === 405)) {
            // SGLang-Omni / vLLM-Omni OpenAI-compatible route
            res = await fetch(`${base}/v1/audio/speech`, {
                method: 'POST', signal, headers,
                body: JSON.stringify({ model, input: prep.text, voice: String(vCfg.ref || 'default').trim(), response_format: 'wav' }),
            });
        }
        if (!res.ok) throw new Error('Fish Audio HTTP ' + res.status);
        return await res.arrayBuffer();
    }

    if (prov === 'gemini_st') {
        const voice = GEMINI_VOICES.includes(vCfg.voice) ? vCfg.voice : 'Zephyr';
        // Keep voice instructions strictly constant across chunks so speaker timbre/gender does not flip
        const style = mannerText(vCfg);
        const text = style ? `Say ${style}: ${prep.text}` : prep.text;
        const tts = extension_settings.tts || {};
        const model = tts['Google Gemini TTS']?.model || 'gemini-2.5-flash-preview-tts';
        const headers = (getContext().getRequestHeaders || (() => ({ 'Content-Type': 'application/json' })))();
        const res = await fetch('/api/google/generate-native-tts', {
            method: 'POST', signal, headers,
            body: JSON.stringify({ text, voice, model, api: 'makersuite' }),
        });
        if (!res.ok) throw new Error('Gemini TTS HTTP ' + res.status);
        return await res.arrayBuffer();
    }

    return { fallback: true, text: prep.text, name, contactId };
}

/* ---------- Parallel pipelined audio playback + instant barge-in ---------- */

class CallAudioPipeline {
    constructor() {
        this._gen = 0;
        this._queue = [];
        this._running = false;
        this._ac = null;
        this._src = null;
        this._gain = null;
        this._audioEl = null;
        this._ttsAbort = null;
        this._streamAbort = null;
    }

    setStreamAbort(ctrl) {
        this._streamAbort = ctrl;
    }

    isPlaying() {
        return this._running || this._queue.length > 0;
    }

    _ensureCtx() {
        if (!this._ac || this._ac.state === 'closed') {
            const AC = window.AudioContext || window.webkitAudioContext;
            if (AC) this._ac = new AC();
        }
        if (this._ac && this._ac.state === 'suspended') {
            this._ac.resume().catch(() => { });
        }
        return this._ac;
    }

    _ensureAbort() {
        if (!this._ttsAbort || this._ttsAbort.signal.aborted) {
            this._ttsAbort = new AbortController();
        }
        return this._ttsAbort.signal;
    }

    _setSpeaking(on) {
        uiState.callSpeaking = !!on;
        const el = document.querySelector('#rph-layer .rph-call');
        if (el) el.classList.toggle('speaking', !!on);
    }

    enqueue(name, sentence, contactId) {
        const clean = String(sentence || '').trim();
        if (!clean || !hasSpeakableText(clean)) return;
        const gen = this._gen;
        const startTask = () => {
            const parentSig = this._ensureAbort();
            const chunkCtrl = new AbortController();
            const onParentAbort = () => chunkCtrl.abort();
            parentSig.addEventListener('abort', onParentAbort, { once: true });
            const tm = setTimeout(() => chunkCtrl.abort(), 25000);
            return synthesizeForContact(name, clean, contactId, chunkCtrl.signal)
                .catch(err => {
                    if (err?.name === 'AbortError' || gen !== this._gen) return null;
                    console.warn('[Phone] call TTS chunk failed', err);
                    return null;
                })
                .finally(() => {
                    clearTimeout(tm);
                    parentSig.removeEventListener('abort', onParentAbort);
                });
        };
        const item = { gen, task: null, startTask, name, contactId };
        // Start at most 2 concurrent fetches (current + 1 prefetch) to prevent 429 bursts & voice drift
        if (this._queue.filter(q => q.task).length < 2) item.task = startTask();
        this._queue.push(item);
        if (!this._running) this._drain();
    }

    _detectMime(buf) {
        try {
            const h = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
            if (h[0] === 0x52 && h[1] === 0x49 && h[2] === 0x46 && h[3] === 0x46) return 'audio/wav';
            if (h[0] === 0x4f && h[1] === 0x67 && h[2] === 0x67 && h[3] === 0x53) return 'audio/ogg';
        } catch (e) { /* default to mp3 */ }
        return 'audio/mpeg';
    }

    async _playBuffer(buf, gen) {
        if (gen !== this._gen || !buf || !buf.byteLength) return;
        const ac = this._ensureCtx();
        if (ac) {
            try {
                const decoded = await ac.decodeAudioData(buf.slice(0));
                if (gen !== this._gen) return;
                await new Promise(resolve => {
                    const src = ac.createBufferSource();
                    const gain = ac.createGain();
                    src.buffer = decoded;
                    gain.gain.setValueAtTime(0.001, ac.currentTime);
                    gain.gain.linearRampToValueAtTime(1.0, ac.currentTime + 0.02);
                    src.connect(gain);
                    gain.connect(ac.destination);
                    this._src = src;
                    this._gain = gain;
                    const cap = setTimeout(() => {
                        if (this._src === src) {
                            try { src.stop(); } catch (e) { }
                            this._src = null; this._gain = null;
                        }
                        resolve();
                    }, Math.max(4000, Math.round(((decoded.duration || 5) + 3) * 1000)));
                    src.onended = () => {
                        clearTimeout(cap);
                        if (this._src === src) { this._src = null; this._gain = null; }
                        resolve();
                    };
                    src.start(0);
                });
                return;
            } catch (e) { /* fall through to HTMLAudioElement */ }
        }
        if (gen !== this._gen) return;
        const blob = new Blob([buf], { type: this._detectMime(buf) });
        const url = URL.createObjectURL(blob);
        const a = new Audio(url);
        this._audioEl = a;
        await new Promise(resolve => {
            let cap = setTimeout(resolve, 30000);
            a.onloadedmetadata = () => {
                if (Number.isFinite(a.duration) && a.duration > 0) {
                    clearTimeout(cap);
                    cap = setTimeout(resolve, Math.round((a.duration + 4) * 1000));
                }
            };
            a.onended = a.onerror = a.onpause = () => { clearTimeout(cap); resolve(); };
            a.play().catch(() => { clearTimeout(cap); resolve(); });
        });
        if (this._audioEl === a) this._audioEl = null;
        URL.revokeObjectURL(url);
    }

    async _drain() {
        this._running = true;
        const gen = this._gen;
        try {
            while (this._queue.length && gen === this._gen) {
                const item = this._queue.shift();
                if (item.gen !== this._gen) continue;
                if (!item.task && item.startTask) item.task = item.startTask();
                // Prefetch the very next sentence while this one decodes/plays
                const next = this._queue[0];
                if (next && !next.task && next.startTask) next.task = next.startTask();
                const result = await item.task;
                if (gen !== this._gen || !result) continue;
                this._setSpeaking(true);
                if (result.fallback) {
                    await speakVoice(result.name, result.text, result.contactId);
                } else {
                    await this._playBuffer(result, gen);
                }
                if (gen === this._gen && !this._queue.length) this._setSpeaking(false);
            }
        } finally {
            if (gen === this._gen) {
                this._running = false;
                this._setSpeaking(false);
                uiState.lastBotEndTs = Date.now();
            }
        }
    }

    bargeInStop() {
        this._gen++;
        this._queue.length = 0;
        this._running = false;
        this._setSpeaking(false);
        if (this._streamAbort) { try { this._streamAbort.abort(); } catch (e) { } this._streamAbort = null; }
        if (this._ttsAbort) { try { this._ttsAbort.abort(); } catch (e) { } this._ttsAbort = null; }
        if (this._gain && this._ac) {
            try {
                const t0 = this._ac.currentTime;
                this._gain.gain.cancelScheduledValues(t0);
                this._gain.gain.setValueAtTime(Math.max(0.0001, this._gain.gain.value), t0);
                this._gain.gain.linearRampToValueAtTime(0.0001, t0 + 0.015);
            } catch (e) { }
        }
        if (this._src) { try { this._src.stop(); } catch (e) { } this._src = null; }
        this._gain = null;
        if (this._audioEl) { try { this._audioEl.pause(); } catch (e) { } this._audioEl = null; }
        stopVoices();
        uiState.callStreamText = '';
    }
}

export const callPipeline = new CallAudioPipeline();

export async function testContactVoice(name) {
    const prov = contactProvider(name);
    const sample = t('voice_sample', { name });
    if (prov === 'default') {
        await speakVoice(name, sample, name, true);
        return;
    }
    const ctrl = new AbortController();
    const res = await synthesizeForContact(name, sample, name, ctrl.signal);
    if (!res || res.fallback) {
        await speakVoice(name, sample, name, true);
        return;
    }
    await callPipeline._playBuffer(res, callPipeline._gen);
}

/* ---------- STT adapters (Whisper / SenseVoiceSmall / Hybrid) ---------- */

async function callWhisperStt(wavBlob, signal) {
    const vc = vcCfg();
    const base = normalizeBase(vc.whisperUrl || 'https://api.naga.ac/v1');
    const key = String(vc.whisperKey || vc.nagaKey || vc.llmKey || apiKey() || '').trim();
    const local = isLocalEndpoint(base);
    if (!key && !local) throw new Error('missing Whisper API key');
    const fd = new FormData();
    fd.append('file', wavBlob, 'speech.wav');
    fd.append('model', String(vc.whisperModel || 'whisper-large-v3').trim());
    if (vc.sttLang && vc.sttLang !== 'auto') fd.append('language', vc.sttLang);
    const headers = key ? { 'Authorization': `Bearer ${key}` } : {};
    const res = await fetch(base.replace(/\/+$/, '') + '/audio/transcriptions', {
        method: 'POST', signal, headers, body: fd,
    });
    if (!res.ok) throw new Error('Whisper HTTP ' + res.status);
    const data = await res.json();
    return String(data?.text || '').trim();
}

async function callSenseVoiceStt(wavBlob, signal) {
    const vc = vcCfg();
    const base = String(vc.senseVoiceUrl || 'http://127.0.0.1:8081').trim().replace(/\/+$/, '');
    const fd = new FormData();
    fd.append('file', wavBlob, 'speech.wav');
    fd.append('files', wavBlob, 'speech.wav');
    fd.append('lang', vc.sttLang === 'en' ? 'en' : 'auto');
    let res = await fetch(`${base}/api/v1/asr`, { method: 'POST', signal, body: fd });
    if (!res.ok && (res.status === 404 || res.status === 405)) {
        const fd2 = new FormData();
        fd2.append('file', wavBlob, 'speech.wav');
        res = await fetch(`${base}/transcribe`, { method: 'POST', signal, body: fd2 });
    }
    if (!res.ok) throw new Error('SenseVoice HTTP ' + res.status);
    const data = await res.json();
    const raw = data?.result?.[0]?.text || data?.text || data?.raw_text || '';
    return parseSenseVoiceOutput(raw);
}

export async function transcribeAudio(wavBlob, signal) {
    const mode = vcCfg().sttMode;
    if (mode === 'off') return { text: '', tags: [] };
    if (mode === 'whisper') {
        const text = await callWhisperStt(wavBlob, signal);
        return { text, tags: [] };
    }
    if (mode === 'sensevoice') {
        return await callSenseVoiceStt(wavBlob, signal);
    }
    // Hybrid mode: Whisper provides accurate Russian/multilingual text, SenseVoice adds emotion/sound tags
    const [wRes, sRes] = await Promise.allSettled([
        callWhisperStt(wavBlob, signal),
        callSenseVoiceStt(wavBlob, signal),
    ]);
    const text = wRes.status === 'fulfilled' ? wRes.value : (sRes.status === 'fulfilled' ? sRes.value.text : '');
    const tags = sRes.status === 'fulfilled' ? (sRes.value.tags || []) : [];
    if (wRes.status === 'rejected' && sRes.status === 'rejected') {
        throw wRes.reason || sRes.reason || new Error('STT failed');
    }
    return { text: String(text || '').trim(), tags };
}

/* ---------- Browser Microphone + Energy VAD + Hesitation detection ---------- */

let _mic = null;

export function toggleCallMicMute() {
    if (!uiState.micActive) return false;
    uiState.micMuted = !uiState.micMuted;
    if (uiState.micMuted) uiState.micSpeaking = false;
    hooks.onRenderBubbles?.();
    return uiState.micMuted;
}

export async function startCallMic({ onSpeechStart, onTranscript } = {}) {
    if (_mic) return true;
    if (!navigator?.mediaDevices?.getUserMedia) {
        toastr.warning(t('call_mic_https'));
        return false;
    }
    let stream;
    try {
        stream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
        });
    } catch (e) {
        toastr.warning(t('call_mic_err', { m: String(e?.message || e).slice(0, 120) }));
        return false;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    const ac = new AC();
    const src = ac.createMediaStreamSource(stream);
    const proc = ac.createScriptProcessor(4096, 1, 1);
    const sr = ac.sampleRate || 48000;

    let speaking = false;
    let onsetMs = 0;
    let silenceMs = 0;
    let speechMs = 0;
    let speechStartTs = 0;
    const preRollMax = Math.max(2, Math.round(sr * 0.28 / 4096));
    let preRoll = [];
    let chunks = [];

    const flushUtterance = async (pcmChunks, startTs) => {
        const total = pcmChunks.reduce((n, c) => n + c.length, 0);
        if (total < sr * 0.22) return;
        const merged = new Float32Array(total);
        let off = 0;
        for (const c of pcmChunks) { merged.set(c, off); off += c.length; }
        const wav = new Blob([encodeWav16k(merged, sr)], { type: 'audio/wav' });
        const vc = vcCfg();
        const hesMs = uiState.lastBotEndTs ? (startTs - uiState.lastBotEndTs) : 0;
        uiState.micBusy = true;
        hooks.onRenderBubbles?.();
        try {
            const { text, tags } = await transcribeAudio(wav);
            if (!text) return;
            const cues = tags.map(tg => `[${tg}]`);
            if (hesMs >= vc.hesitationMs && hesMs < 30000) cues.push('[player hesitated before answering]');
            if (onTranscript) onTranscript(text, cues.join(' '));
        } catch (e) {
            if (e?.name !== 'AbortError') toastr.warning(t('call_stt_err', { m: String(e?.message || e).slice(0, 120) }));
        } finally {
            uiState.micBusy = false;
            hooks.onRenderBubbles?.();
        }
    };

    proc.onaudioprocess = ev => {
        if (!_mic || uiState.micMuted || uiState.micBusy) {
            uiState.micLevel = 0;
            return;
        }
        const input = ev.inputBuffer.getChannelData(0);
        const copy = new Float32Array(input.length);
        copy.set(input);
        let sum = 0;
        for (let i = 0; i < copy.length; i++) sum += copy[i] * copy[i];
        const rms = Math.sqrt(sum / copy.length);
        uiState.micLevel = Math.min(1, rms * 10);
        const frameMs = (copy.length / sr) * 1000;
        const vc = vcCfg();

        if (!speaking) {
            preRoll.push(copy);
            if (preRoll.length > preRollMax) preRoll.shift();
            if (rms >= vc.vadThreshold) {
                onsetMs += frameMs;
                if (onsetMs >= 110) {
                    speaking = true;
                    onsetMs = 0;
                    silenceMs = 0;
                    speechMs = frameMs;
                    speechStartTs = Date.now();
                    chunks = preRoll.slice();
                    preRoll = [];
                    uiState.micSpeaking = true;
                    if (vc.bargeIn && (callPipeline.isPlaying() || uiState.busy)) {
                        if (onSpeechStart) onSpeechStart();
                    }
                    hooks.onRenderBubbles?.();
                }
            } else {
                onsetMs = 0;
            }
        } else {
            chunks.push(copy);
            speechMs += frameMs;
            if (rms >= vc.vadThreshold * 0.72) {
                silenceMs = 0;
            } else {
                silenceMs += frameMs;
                if (silenceMs >= vc.vadSilenceMs) {
                    const out = chunks;
                    const sTs = speechStartTs;
                    speaking = false;
                    chunks = [];
                    silenceMs = 0;
                    speechMs = 0;
                    uiState.micSpeaking = false;
                    hooks.onRenderBubbles?.();
                    if (out.length) flushUtterance(out, sTs);
                }
            }
        }
    };

    src.connect(proc);
    proc.connect(ac.destination);
    _mic = { stream, ac, src, proc };
    uiState.micActive = true;
    uiState.micMuted = false;
    uiState.micSpeaking = false;
    uiState.micBusy = false;
    hooks.onRenderBubbles?.();
    return true;
}

export function stopCallMic() {
    if (!_mic) {
        uiState.micActive = false;
        uiState.micMuted = false;
        uiState.micSpeaking = false;
        uiState.micBusy = false;
        uiState.micLevel = 0;
        return;
    }
    const { stream, ac, src, proc } = _mic;
    _mic = null;
    try { proc.onaudioprocess = null; proc.disconnect(); } catch (e) { }
    try { src.disconnect(); } catch (e) { }
    try { stream.getTracks().forEach(tr => tr.stop()); } catch (e) { }
    try { ac.close(); } catch (e) { }
    uiState.micActive = false;
    uiState.micMuted = false;
    uiState.micSpeaking = false;
    uiState.micBusy = false;
    uiState.micLevel = 0;
}
