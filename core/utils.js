export function safeImg(src) {
    const s = String(src || '');
    return /^data:image\/(png|jpe?g|webp|gif);base64,[a-z0-9+/=\s]+$/i.test(s) ? escapeHtml(s) : '';
}

export function escapeHtml(x) {
    return String(x ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function cleanLine(x, max = 400) {
    const s = String(x ?? '').trim();
    if (s.length < 1 || !/\p{L}|\[/u.test(s)) return null;
    if (/^(null|undefined|n\/?a|none|нет|-?\d+)$/i.test(s)) return null;
    return s.slice(0, max);
}

/* ============================================================
   MEDIA + NAME PREFIX
   The model writes "Name: ..." on every line (the prompt asks for
   it) — the name already sits in the bubble header, so repeating it
   inside the text is noise. It also sends media as bracket tags,
   which deserve to LOOK like media instead of raw brackets.
   ============================================================ */

export function dateLabel(ts) {
    const d = new Date(ts);
    return d.toLocaleDateString() + ', ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

// EVERY phone conversation is its own diary "chat" inside RPG Diary — its own
// entries, NPCs, memory — exactly like a normal chat has one. It is never mixed
// with the diary of the character's main-story chat.

export function clip(x, n) { return String(x || '').replace(/\s+/g, ' ').trim().slice(0, n); }

// BUG FIX (1.9.0). The phone-conversation memory below used currentContact() — the
// thread OPEN on screen. A background initiative for another contact then got the
// open conversation's diary. The conversation is now passed in explicitly.

export function estTokens(x) { return Math.ceil(String(x || '').length / 3); }
/* LONG CARDS (2.1.0). A card used to be cut off at 1200 characters — whatever stood after that (often
   the relationships, the looks, how they talk) never reached the phone. Now a long card is condensed
   once, with the same instructions RPG Map and Living Scene use, and the brief is kept until the card's
   text changes. A brief Living Scene or RPG Map already made of exactly this text is used as it is
   (read, never written), so a card is not condensed twice. Condensing off: the old cut, as before. */

export function textHash(x) {
    let h = 2166136261 >>> 0;
    const v = String(x || '');
    for (let i = 0; i < v.length; i++) { h ^= v.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h.toString(36) + ':' + v.length;
}

export const cardNorm = d => String(d || '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
// the brief out of a model's answer: {"brief":"…"} (fenced or not), or plain text when it ignored the JSON

export function normalizeBase(url) {
    let u = String(url || '').trim().replace(/\s+/g, '');
    if (!u) return u;
    u = u.replace(/\/+$/, '');
    u = u.replace(/\/(chat\/completions|completions|images|images\/generations|embeddings)$/i, '');
    if (!/\/v\d+($|\/)/i.test(u)) u += '/v1';
    return u;
}

export function isLocalEndpoint(url) {
    const u = String(url || '').toLowerCase();
    if (!u) return false;
    return /(^|\/\/)(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|host\.docker\.internal)([:/]|$)/.test(u)
        || /:(5001|5000|8080|8000|1234|11434|5002)(\/|$)/.test(u)
        || /192\.168\.|10\.\d+\.|172\.(1[6-9]|2\d|3[01])\./.test(u);
}

export function cleanReplyText(raw) {
    let s = String(raw ?? '').replace(/\r/g, '');
    if (/<\/(?:think|thinking|reasoning|reflection)\s*>/i.test(s)) s = s.replace(/<(think|thinking|reasoning|reflection)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
    const close = s.search(/<\/(?:think|thinking|reasoning|reflection)\s*>/i);
    if (close >= 0) s = s.slice(s.indexOf('>', close) + 1);
    const open = s.search(/<(?:think|thinking|reasoning|reflection)\b[^>]*>/i);
    if (open >= 0) s = s.slice(0, open);
    return s.replace(/^[ \t]*```[\w-]*[ \t]*$/gm, '');
}

export function unquote(x) {
    const m = /^(["“„«])([^"“”„«»]+)(["”“»])$/.exec(x);
    return m ? m[2].trim() : x;
}

// the model answers in "Name: line" form — split it into separate bubbles

export function shuffled(list) { const a = list.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

export function fmtSize(n) {
    if (!Number.isFinite(n)) return '';
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(0) + ' KB';
    return (n / 1048576).toFixed(1) + ' MB';
}

export function readJsonLoose(raw) {
    const s = String(raw || '').replace(/<(think|thinking|reasoning)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '').trim();
    // (2.1.8) some models answer with a bare list «[{…},{…}]» — cutting from the first «{» to the last «}»
    // then gave «{…},{…}», which is not JSON, and the answer was lost. Both cuts are tried, the earlier one first.
    const a = s.indexOf('{'), b = s.lastIndexOf('}'), la = s.indexOf('['), lb = s.lastIndexOf(']');
    const cuts = [];
    if (a >= 0 && b > a) cuts.push([a, s.slice(a, b + 1)]);
    if (la >= 0 && lb > la) cuts.push([la, s.slice(la, lb + 1)]);
    cuts.sort((x, y) => x[0] - y[0]);
    const parse = (x) => { let v = JSON.parse(x); for (let i = 0; i < 2 && typeof v === 'string'; i++) { try { v = JSON.parse(v.trim()); } catch (e) { break; } } return v; };
    for (const [, c] of cuts) {
        try { return parse(c); } catch (e) { /* try a gentler reading */ }
        try { return parse(c.replace(/,\s*([}\]])/g, '$1').replace(/[“”]/g, '"')); } catch (e) { /* the next cut */ }
    }
    return null;
}

export function ymd(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

export function seedOf(str) { let h = 2166136261; for (const ch of String(str)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

export function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export function whoHue(name) { let h = 0; for (const ch of String(name || '').toLowerCase()) h = (h * 31 + ch.codePointAt(0)) >>> 0; return h % 6; }
