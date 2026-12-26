import { extension_settings } from '../../../../extensions.js';
import { isLocalEndpoint, normalizeBase } from './utils.js';
import { MODULE_NAME, hooks, isGroup, pushMsg, settings, uiState } from './state.js';
import { t } from './i18n.js';

export const REQUEST_TIMEOUT_MS = 90000;

// BUG FIX (1.9.0). Cancel freed `busy` at once, but the aborted request still ended
// later with its own finishRequest() — and if a new message had been sent meanwhile,
// that late call switched off the NEW request (no "typing…", no way to cancel it, a
// third request could start on top). Every request now carries a number; only the
// one that owns `busy` may release it, and a cancelled one never writes its answer.

export function beginRequest(contactId) { uiState.busy = true; uiState.busyFor = contactId || null; uiState.typingName = ''; return ++uiState.reqSeq; }

export function isCurrent(rq) { return rq === uiState.reqSeq; }

export function finishRequest(rq) {
    if (rq !== undefined && rq !== uiState.reqSeq) return;
    uiState.busy = false;
    uiState.typingName = '';
    uiState.busyFor = null;
    uiState.currentAbort = null;
    if (uiState.watchdog) { clearTimeout(uiState.watchdog); uiState.watchdog = null; }
}

export function cancelRequest() {
    if (uiState.currentAbort) { try { uiState.currentAbort.abort(); } catch (e) { } }
    uiState.reqSeq++;                      // whatever is in flight is stale from now on
    uiState.deliveringFor = null;
    uiState.deliveringSeq = 0;
    finishRequest();
    toastr.info(t('cancelled'));
    ((...a) => hooks.onRenderBubbles?.(...a))();
    if ($('#rph-diary-panel').hasClass('visible')) ((...a) => hooks.onRenderDiaryPanel?.(...a))();
}

// Quietly interrupt sequential bubble delivery (or in-flight reply) when the user starts typing or sends.
// Only bubbles already delivered before the interruption remain in the thread history.
export function interruptDelivery(contactId) {
    if (!uiState.busy) return false;
    if (contactId && uiState.busyFor !== contactId) return false;
    if (uiState.currentAbort) { try { uiState.currentAbort.abort(); } catch (e) { } }
    uiState.reqSeq++;
    uiState.deliveringFor = null;
    uiState.deliveringSeq = 0;
    finishRequest();
    ((...a) => hooks.onRenderBubbles?.(...a))();
    return true;
}
// BUG FIX (1.9.0): the watchdog's abort looked exactly like a press on ✕, so a hung
// model was reported as «Отменено». It now aborts with its own reason.

export function requestFailed(e, rq, tag) {
    if (!isCurrent(rq)) return;    // cancelled — already reported by cancelRequest
    if (e && e.name === 'TimeoutError') toastr.warning(t('timeout'));
    else if (e && e.name === 'AbortError') toastr.info(t('cancelled'));
    else { console.error('[Phone] ' + tag + ' error', e); toastr.warning(t('err')); }
}

/* GROUP REPLIES ONE BY ONE (2.1.0). A group's answer used to drop in all at once, like a block.
   Now the first message comes at once and the rest follow one after another, each after a short
   "<name> is typing…" that fits its length — the way a real group chat fills up. One-to-one
   threads are untouched. ✕ during the pause: nothing is lost, the rest arrives at once. */

export const wait = ms => new Promise(r => setTimeout(r, ms));

export async function deliverReply(cur, msgs, rq) {
    const grp = isGroup(cur);
    if (msgs.length < 2 || (!grp && settings.smoothChat === false)) {
        msgs.forEach(m => pushMsg(cur, 'char', m.text, m.name));
        return;
    }
    uiState.deliveringFor = cur;
    uiState.deliveringSeq = rq;
    try {
        for (let i = 0; i < msgs.length; i++) {
            const m = msgs[i];
            if (i > 0) {
                if (!isCurrent(rq)) break;
                uiState.typingName = grp ? (m.name || '') : '';
                ((...a) => hooks.onRenderBubbles?.(...a))();
                const len = String(m.text || '').length;
                let delayMs;
                if (grp) {
                    const same = msgs[i - 1] && msgs[i - 1].name === m.name;
                    const pause = same ? 450 + len * 14 + Math.random() * 500 : 1100 + len * 22 + Math.random() * 1400;
                    delayMs = Math.max(500, Math.min(same ? 2200 : 4200, pause));
                } else {
                    delayMs = Math.max(600, Math.min(3500, 600 + len * 35));
                }
                const until = Date.now() + delayMs;
                while (Date.now() < until && isCurrent(rq)) await wait(60);
                if (!isCurrent(rq)) break;   // interrupted: do not save or display remaining bubbles
            }
            if (!isCurrent(rq)) break;
            pushMsg(cur, 'char', m.text, m.name);
            uiState.scrollOffset = 0;
            ((...a) => hooks.onRenderBubbles?.(...a))();
        }
    } finally {
        if (uiState.deliveringSeq === rq) {
            uiState.deliveringFor = null;
            uiState.deliveringSeq = 0;
        }
    }
    if (isCurrent(rq)) uiState.typingName = '';
}

/* ------------------------------------------------------------
   ENDPOINT HANDLING — reaching the server only. Nothing about messages,
   contacts, initiative or any prompt changes here.
   1. An empty key falls back to Tavern RPG Engine's. An address YOU typed always
      wins: borrowing takes only what is missing, never the URL. A local backend
      needs no key, so a placeholder is used rather than a borrowed one.
   2. OpenAI-style backends live under /v1; without it LM Studio and KoboldCpp
      reject the path outright.
   There is no response_format anywhere in this module, so nothing needs gating
   for local backends — that is why the usual third helper is absent.
   ------------------------------------------------------------ */

export const KEY_SOURCES = ['tavern_rpg_engine'];

export function borrowedRaw() {
    for (const src of KEY_SOURCES) {
        if (src === MODULE_NAME) continue;
        try {
            const x = extension_settings[src];
            if (x && x.apiKey && x.model) return { url: x.baseUrl, key: x.apiKey, model: x.model, from: src };
        } catch (e) { /* a neighbour with broken settings must not break us */ }
    }
    return { url: '', key: '', model: '', from: null };
}

export function apiConf() {
    const own = String(settings.baseUrl || '').trim();
    const ownKey = String(settings.apiKey || '').trim();
    const ownModel = String(settings.model || '').trim();
    if (own) {
        const local = isLocalEndpoint(own);
        const b = (ownKey && ownModel) ? { key: '', model: '', from: null } : borrowedRaw();
        return {
            url: own,
            key: ownKey || (local ? 'local' : b.key),
            model: ownModel || (local ? '' : b.model),
            from: ownKey ? null : (local ? null : b.from)
        };
    }
    if (ownKey && ownModel) return { url: '', key: ownKey, model: ownModel, from: null };
    const b = borrowedRaw();
    return b.key ? b : { url: '', key: ownKey, model: ownModel, from: null };
}

export function apiKey() { return apiConf().key || ''; }

export function apiUrl() { return normalizeBase(apiConf().url) || 'https://openrouter.ai/api/v1'; }

export function apiModel() { return apiConf().model || ''; }

export function borrowedFrom() { return apiConf().from; }

/* ============================================================
   PICTURES LIVE OUTSIDE THE SETTINGS (2.0.0)
   Photo thumbnails used to sit in settings.json as base64 — up to 220 KB each, up to
   200 messages per contact — and SillyTavern rewrites and uploads the whole settings
   object on every save, i.e. on every single message. That was a real source of lag.
   The bytes now go to IndexedDB (localforage, already part of Tavern); the message
   keeps only a key. The key is written only AFTER the picture, so a reload in between
   can never leave a message pointing at nothing. No storage → the old way, unchanged.
   ============================================================ */

export async function callAI(system, user, opts = {}) {
    if (!apiKey()) throw new Error('no api key');
    const url = apiUrl() + '/chat/completions';
    const ctrl = new AbortController();
    uiState.currentAbort = ctrl;
    if (uiState.watchdog) clearTimeout(uiState.watchdog);
    uiState.watchdog = setTimeout(() => {
        try { ctrl.abort(new DOMException('The model did not answer in time', 'TimeoutError')); }
        catch (e) { try { ctrl.abort(); } catch (e2) { } }
    }, REQUEST_TIMEOUT_MS);
    let res, data;
    try {
        res = await fetch(url, {
            method: 'POST',
            signal: ctrl.signal,
            headers: { 'Authorization': `Bearer ${apiKey().trim()}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
                model: apiModel(),
                messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
                temperature: settings.temperature,
                // some providers ignore max_tokens and honour max_completion_tokens instead;
                // sending both keeps OpenAI-compatible back-ends happy
                max_tokens: Math.max(120, opts.maxTokens || settings.maxTokens || 900),
                max_completion_tokens: Math.max(120, opts.maxTokens || settings.maxTokens || 900)
            })
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        data = await res.json();       // the body can hang too — still under the watchdog
    } finally {
        if (uiState.watchdog && uiState.currentAbort === ctrl) { clearTimeout(uiState.watchdog); uiState.watchdog = null; }
    }
    uiState.lastFinish = data.choices?.[0]?.finish_reason || '';
    return (data.choices?.[0]?.message?.content || '').trim();
}

// A reply cut off mid-sentence (finish_reason "length") is asked to continue ONCE,
// then stitched back together — providers differ wildly in how much they allow, and
// reasoning models spend part of the same budget invisibly.

export async function callAIComplete(system, user) {
    let out = await callAI(system, user);
    if (uiState.lastFinish !== 'length' || !out) return out;
    try {
        const tail = out.slice(-400);
        const cont = await callAI(system,
            `${user}\n\n[Your previous reply was cut off. It ended with: "${tail}"\nContinue EXACTLY from where it stopped and output ONLY the continuation — no repetition, no preamble.]`);
        if (cont) {
            const glue = /[\s\n]$/.test(out) || /^[\s\n]/.test(cont) ? '' : (/[.!?…»"]$/.test(out) ? '\n' : '');
            out += glue + cont;
        }
        if (uiState.lastFinish === 'length') toastr.info(t('truncated'));
    } catch (e) {
        if (e && e.name === 'AbortError') throw e;   // ✕ pressed: not a truncation
        toastr.info(t('truncated'));
    }
    return out;
}

/* BUG FIX (2.0.1) — what models really wrap their lines in:
   • reasoning that leaked into the answer: <think>…</think> (also <thinking>, <reasoning>),
     a closing tag whose opening the provider ate, or one that never closed — each of its
     lines used to arrive as a text from the character;
   • code fences ``` / ```text around the whole reply;
   • "- Name: …", "> Name: …", "1. Name: …" — a list or quote marker before the name. */
