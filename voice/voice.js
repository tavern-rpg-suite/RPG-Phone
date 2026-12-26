import { extension_settings, getContext } from '../../../../extensions.js';
import { cardChar, contactMembers, hooks, settings, uiState } from '../core/state.js';
import { t } from '../core/i18n.js';

export function ttsCommand() {
    try {
        if (!extension_settings.tts) return null;
        const P = getContext().SlashCommandParser;
        const cmd = P?.commands?.speak || P?.commands?.narrate;
        return cmd && typeof cmd.callback === 'function' ? cmd : null;
    } catch (e) { return null; }
}
/* BUG FIX (2.0.0). Tavern's TTS speaks only names that are in its voice map; anyone
   else ("Rowan", a person inside a world card) ended in its red "not in voicemap"
   error. The voice is now picked from what the map really has: the speaker's own voice,
   else the voice of the card they live in, else the map's [Default Voice]. Nothing
   mapped at all → one quiet hint naming who needs a voice, instead of the error. */

export function ttsVoiceMap() {
    try {
        const tts = extension_settings.tts || {};
        let vm = tts[tts.currentProvider]?.voiceMap;
        if (typeof vm === 'string') {      // legacy "name:voice, name2:voice2"
            const o = {};
            vm.split(',').forEach(pair => { const i = pair.lastIndexOf(':'); if (i > 0) o[pair.slice(0, i).trim()] = pair.slice(i + 1).trim(); });
            vm = o;
        }
        return vm && typeof vm === 'object' ? vm : {};
    } catch (e) { return {}; }
}
/* How Tavern itself resolves a name (tts/index.js, initVoiceMap): every character CARD is
   in its runtime map — one never set up gets "[Default Voice]"; anyone else (a person
   living inside a card) is in it only if their name was added by hand. So: a card speaks
   under its own name and Tavern picks the voice; a person inside a card borrows a voice
   that really exists. */

export function ttsVoiceFor(name, contactId) {
    const vm = ttsVoiceMap();
    const DEF = '[Default Voice]';
    const defOk = typeof vm[DEF] === 'string' && vm[DEF] && vm[DEF] !== 'disabled';
    const speaks = n => {
        if (!n) return false;
        const v = vm[n];
        if (v === 'disabled') return false;
        if (typeof v === 'string' && v && v !== DEF) return true;       // its own voice
        if (v === DEF || cardChar(n)) return defOk || !Object.keys(vm).length;   // the default voice
        return false;
    };
    const tries = [name].concat(contactId ? contactMembers(contactId) : []);
    for (const n of tries) if (speaks(n)) return n;
    if (defOk) return DEF;
    return null;
}

export const ttsNoVoiceWarned = new Set();
/* A VOICE OF THEIR OWN (2.1.0). A person can be given a Google Gemini TTS voice right in their
   contact card — also someone living inside a card, whom Tavern's own voice list never shows — and a
   manner («softly, unhurried…»). It goes through Tavern's own Gemini TTS endpoint and its Google AI
   Studio key; the manner is put before the words the way Gemini TTS takes it ("Say …: words").
   Nobody pinned: Tavern's TTS speaks as before. */

export const GEMINI_VOICES = ['Zephyr', 'Puck', 'Charon', 'Kore', 'Fenrir', 'Leda', 'Orus', 'Aoede', 'Callirhoe', 'Autonoe', 'Enceladus', 'Iapetus', 'Umbriel', 'Algieba', 'Despina', 'Erinome', 'Algenib', 'Rasalgethi', 'Laomedeia', 'Achernar', 'Alnilam', 'Schedar', 'Gacrux', 'Pulcherrima', 'Achird', 'Zubenelgenubi', 'Vindemiatrix', 'Sadachbia', 'Sadaltager', 'Sulafat'];

export const VOICE_MANNERS = {
    aristocrat: 'in a soft, unhurried, velvety baritone, perfectly polite and composed, with a quiet hint of danger under the courtesy',
    butler: 'in a smooth, silky low voice, impeccably polite and precise, faintly amused and teasing',
    cutie: 'in a bright, sweet, slightly breathy voice, quick and cheerful, smiling as you speak',
    tsundere: 'in a sharp, huffy, fast voice, flustered and defensive, softening a little at the end',
};

export function voicePin(name) { const v = settings.voices[name]; return v && typeof v === 'object' && GEMINI_VOICES.includes(v.voice) ? v : null; }

export function mannerText(v) { if (!v || !v.manner) return ''; return VOICE_MANNERS[v.manner] || String(v.manner).replace(/[\r\n]+/g, ' ').slice(0, 200); }

export async function geminiSpeak(v, words, gen) {
    const m = mannerText(v);
    const text = m ? `Say ${m}: ${words}` : words;
    const tts = extension_settings.tts || {};
    const model = tts['Google Gemini TTS']?.model || 'gemini-2.5-flash-preview-tts';
    const headers = (getContext().getRequestHeaders || (() => ({ 'Content-Type': 'application/json' })))();
    // (2.1.5) a request that never answers no longer hangs the voice for good
    const ctrl = new AbortController(); const tm = setTimeout(() => ctrl.abort(), 45000);
    let res;
    try { res = await fetch('/api/google/generate-native-tts', { method: 'POST', headers, signal: ctrl.signal, body: JSON.stringify({ text, voice: v.voice, model, api: 'makersuite' }) }); }
    finally { clearTimeout(tm); }
    if (!res.ok) { let msg = 'HTTP ' + res.status; try { msg = (await res.json()).error || msg; } catch (e) { } throw new Error(msg); }
    const blob = await res.blob();
    if (gen !== undefined && gen !== uiState.voiceGen) return false;     // stopped while it was being made
    const url = URL.createObjectURL(blob);
    const a = uiState.voiceAudio = new Audio(url);
    // ends, fails, is stopped — or, at the latest, a little after its own length (a stalled stream)
    await new Promise(done => {
        let cap = setTimeout(done, 120000);
        a.onloadedmetadata = () => { if (Number.isFinite(a.duration) && a.duration > 0) { clearTimeout(cap); cap = setTimeout(done, (a.duration + 4) * 1000); } };
        a.onended = a.onerror = a.onpause = () => { clearTimeout(cap); done(); };
        a.play().catch(() => { clearTimeout(cap); done(); });
    });
    if (uiState.voiceAudio === a) uiState.voiceAudio = null;
    URL.revokeObjectURL(url);
    return true;
}
/* BUG FIX (2.1.5): voices jumped from line to line, read only the end, or stopped short. Each new
   voice note cut the one playing, and they started while Tavern was still writing (its own TTS
   resets its player when a new message begins). Now they wait in one line: one at a time, after
   Tavern has finished writing and its own voice is quiet. A press on a bubble goes first. */

export const voiceQueue = [];

export const tavernBusy = () => { try { const st = document.getElementById('mes_stop'); const au = document.getElementById('tts_audio'); return (st && getComputedStyle(st).display !== 'none') || (au && !au.paused && !au.ended && au.currentSrc && !/silence\.mp3/.test(au.currentSrc)); } catch (e) { return false; } };

export async function waitTavernQuiet(gen) {
    const until = Date.now() + 120000;
    while (tavernBusy() && Date.now() < until && gen === uiState.voiceGen) await new Promise(r => setTimeout(r, 400));
}

export function stopVoices() { uiState.voiceGen++; voiceQueue.splice(0).forEach(j => j.done(false)); try { uiState.voiceAudio?.pause(); } catch (e) { } }

export function speakVoice(name, text, contactId, now) {
    return new Promise(done => {
        if (now) stopVoices();
        voiceQueue.push({ name, text, contactId, done });
        runVoices();
    });
}

export async function runVoices() {
    if (uiState.voiceRunning) return;
    uiState.voiceRunning = true;
    try {
        while (voiceQueue.length) {
            const gen = uiState.voiceGen;
            const j = voiceQueue.shift();
            await waitTavernQuiet(gen);
            if (gen !== uiState.voiceGen) { j.done(false); continue; }
            let ok = false;
            try { ok = await speakVoiceNow(j.name, j.text, j.contactId, gen); } catch (e) { ok = false; }
            j.done(ok);
        }
    } finally { uiState.voiceRunning = false; }
}

function cleanPlainTts(text) {
    return String(text || '')
        .replace(/[\[(]\s*(?:\.{2,}|…+|(?:short|long|brief|quiet|soft|small|awkward|dramatic)?\s*pause|silence|beat|короткая\s+пауза|долгая\s+пауза|небольшая\s+пауза|пауза|тишина|молчание)\s*[\])]/gi, ' ... ')
        .replace(/\[[^\]]*\]/g, ' ')
        .replace(/\([^)]*\)/g, ' ')
        .replace(/[\[\]]/g, ' ')
        .replace(/(?:\.\s*){4,}/g, '... ')
        .replace(/\s+/g, ' ')
        .trim();
}

export async function speakVoiceNow(name, text, contactId, gen) {
    const words = String(text || '').trim();
    if (!words) return false;
    const prov = hooks.onContactProvider ? hooks.onContactProvider(name) : 'default';
    if ((prov === 'naga_gemini' || prov === 'fish_local') && hooks.onSynthesizeVoice) {
        try {
            const ctrl = new AbortController();
            const tm = setTimeout(() => ctrl.abort(), 45000);
            let buf;
            try { buf = await hooks.onSynthesizeVoice(name, words, contactId, ctrl.signal); }
            finally { clearTimeout(tm); }
            if (gen !== undefined && gen !== uiState.voiceGen) return false;
            if (buf && !buf.fallback && buf.byteLength) {
                const url = URL.createObjectURL(new Blob([buf]));
                const a = uiState.voiceAudio = new Audio(url);
                await new Promise(done => {
                    let cap = setTimeout(done, 120000);
                    a.onloadedmetadata = () => { if (Number.isFinite(a.duration) && a.duration > 0) { clearTimeout(cap); cap = setTimeout(done, (a.duration + 4) * 1000); } };
                    a.onended = a.onerror = a.onpause = () => { clearTimeout(cap); done(); };
                    a.play().catch(() => { clearTimeout(cap); done(); });
                });
                if (uiState.voiceAudio === a) uiState.voiceAudio = null;
                URL.revokeObjectURL(url);
                return true;
            }
        } catch (e) {
            console.warn('[Phone] Custom voice failed', e);
            toastr.warning(t('voice_err', { m: String(e.message || e).slice(0, 160) }));
            return false;
        }
    }
    const cleanWords = cleanPlainTts(words);
    if (!/[\p{L}\p{N}]/u.test(cleanWords)) return false;
    const pin = voicePin(name);
    if (pin) {
        try { return await geminiSpeak(pin, cleanWords, gen); }
        catch (e) { console.warn('[Phone] Gemini voice failed', e); toastr.warning(t('voice_err', { m: String(e.message || e).slice(0, 160) })); return false; }
    }
    const cmd = ttsCommand();
    if (!cmd) {
        if (!uiState.ttsWarned) { uiState.ttsWarned = true; toastr.info(t('tts_none')); }
        return false;
    }
    let voice = ttsVoiceFor(name, contactId);
    if (!voice) {
        // a map we cannot read is no reason to stay silent: hand Tavern the name, as before
        if (!Object.keys(ttsVoiceMap()).length) voice = name;
        else {
            if (!ttsNoVoiceWarned.has(name)) { ttsNoVoiceWarned.add(name); toastr.info(t('tts_novoice', { name })); }
            return false;
        }
    }
    try {
        await cmd.callback({ voice }, cleanWords);
        // Tavern queues it and returns at once: wait until its player has started and finished,
        // so the next note does not land on top of this one
        const au = document.getElementById('tts_audio');
        if (au) {
            const start = Date.now(), cap = Math.min(90000, 4000 + cleanWords.length * 90);
            while (Date.now() - start < 2500 && au.paused && gen === uiState.voiceGen) await new Promise(r => setTimeout(r, 150));
            while (Date.now() - start < cap && !au.paused && !au.ended && gen === uiState.voiceGen) await new Promise(r => setTimeout(r, 250));
        }
        return true;
    }
    catch (e) { console.warn('[Phone] TTS failed', e); return false; }
}
