import { characters, name1 } from '../../../../../script.js';
import { CALL_LINE, PROMPT_VOICE_CALL, RUMOUR_PROMPT, UNKNOWN_PROMPT, VOICEMAIL_LINE } from '../core/prompts.js';
import { cleanLine, clip, escapeHtml, readJsonLoose } from '../core/utils.js';
import { UNKNOWN_PREFIX, actx, calNews, callDur, callLog, callSpoken, classify, contactLabel, contactList, hooks, inviteKept, isGroup, isPhoneSkin, isUnknown, notify, phonePeople, presenceOf, pushMsg, pushRaw, saveSettings, settings, stateOf, statusOf, storyEvent, stripNamePrefix, threadOf, timeContext, uiState, vcCfg, whenShort, worldLine } from '../core/state.js';
import { genLang, t } from '../core/i18n.js';
import { apiKey, beginRequest, cancelRequest, finishRequest, interruptDelivery, isCurrent, requestFailed } from '../core/api.js';
import { cardOf, diaryBlock, mainChatContext } from '../core/diary-bridge.js';
import { forgetMessages } from '../features/images.js';
import { speakVoice } from './voice.js';
import { callPipeline, contactProvider, startCallMic, stopCallMic, streamCallAI, synthesizeForContact, toggleCallMicMute } from './voice-call-engine.js';
import { avatarHtml } from '../ui/ui-helpers.js';
import { feedCall, feedName } from '../features/feed.js';

export const RING_MS = 20000;

export function callFill(x) { return x.split('{{user}}').join(name1 || 'the player'); }

export function ringTone() {
    if (!settings.sound) return;
    const ac = actx(); if (!ac) return;
    const t0 = ac.currentTime + 0.02;
    for (let k = 0; k < 2; k++) {
        const o = ac.createOscillator(), g = ac.createGain();
        o.type = 'sine'; o.frequency.value = k ? 660 : 523;
        g.gain.setValueAtTime(0.0001, t0 + k * .42); g.gain.exponentialRampToValueAtTime(0.22, t0 + k * .42 + .03); g.gain.exponentialRampToValueAtTime(0.0001, t0 + k * .42 + .38);
        o.connect(g); g.connect(ac.destination); o.start(t0 + k * .42); o.stop(t0 + k * .42 + .4);
    }
}

export function startCall(id, dir, reason) {
    if (uiState.call || isGroup(id) || isUnknown(id) || settings.blocked[id] || !isPhoneSkin()) return false;
    uiState.call = { id, dir, phase: 'ringing', started: 0, reason: reason || '' };
    settings.enabled = true;
    if (settings.phoneMin) settings.phoneMin = false;   // a call comes to the front, like on a real phone
    uiState.phoneLocked = false;
    if (dir === 'in') {
        const st = stateOf(id);
        st.lastInitiative = Date.now(); st.todayCount = (st.todayCount || 0) + 1;
        ringTone(); uiState.call.ringSound = setInterval(ringTone, 2400);
        uiState.call.ringT = setTimeout(() => missCall(), RING_MS);
        notify(id, t('call_incoming'), id);
    } else {
        uiState.call.ringT = setTimeout(() => answerCall(), 1800 + Math.random() * 1600);   // it rings on their side, then they pick up
        uiState.call.ringSound = setInterval(ringTone, 2400); ringTone();
    }
    saveSettings(); ((...a) => hooks.onRenderBubbles?.(...a))(); ((...a) => hooks.onRenderButton?.(...a))();
    return true;
}

export function stopRinging() { if (!uiState.call) return; clearTimeout(uiState.call.ringT); clearInterval(uiState.call.ringSound); uiState.call.ringT = uiState.call.ringSound = null; }

export async function callTalk(rq, extra, isInitiative) {
    const id = uiState.call.id;
    const baseCallRule = settings.liveCallPrompt ? PROMPT_VOICE_CALL : CALL_LINE;
    const reasonLine = `\n${callFill(baseCallRule)}${extra ? '\n' + extra : ''}`;
    try {
        const useStream = vcCfg().streamLlm !== false && typeof hooks.onBuildCallPrompt === 'function';
        if (useStream) {
            const { sys, user } = await hooks.onBuildCallPrompt(id, reasonLine, isInitiative);
            if (!isCurrent(rq) || !uiState.call || uiState.call.id !== id) return;
            const ctrl = new AbortController();
            uiState.currentAbort = ctrl;
            callPipeline.setStreamAbort(ctrl);
            uiState.callStreamText = '';
            const full = await streamCallAI(sys, user, {
                signal: ctrl.signal,
                onDelta: (_d, accum) => {
                    if (!isCurrent(rq) || !uiState.call || uiState.call.id !== id) return;
                    const shown = accum.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/<think>[\s\S]*$/gi, '').trim();
                    uiState.callStreamText = shown;
                    const live = document.querySelector('#rph-layer .rph-call-live');
                    if (live) live.textContent = callSpoken(stripNamePrefix(shown, id));
                    else ((...a) => hooks.onRenderBubbles?.(...a))();
                },
                onSentence: sent => {
                    if (!isCurrent(rq) || !uiState.call || uiState.call.id !== id) return;
                    if (settings.tts) callPipeline.enqueue(id, sent, id);
                },
            });
            callPipeline.setStreamAbort(null);
            uiState.callStreamText = '';
            if (!isCurrent(rq) || !uiState.call || uiState.call.id !== id) return;
            const clean = stripNamePrefix(String(full || '').trim(), id);
            if (!clean) toastr.info(t('err'));
            else {
                pushRaw(id, { who: 'char', name: id, text: clean, ts: Date.now(), call: uiState.call.started });
                if (!settings.tts) uiState.lastBotEndTs = Date.now();
            }
        } else {
            const msgs = await ((...a) => hooks.onGenerateReply?.(...a))([id], reasonLine, isInitiative, id);
            if (!isCurrent(rq) || !uiState.call || uiState.call.id !== id) return;
            if (!msgs.length && !msgs.leftOnRead) toastr.info(t('err'));
            for (const m of msgs) {
                const k = classify(m.text);
                const text = k.type === 'image' || k.type === 'file' ? '' : m.text;   // no photos or files down a phone line
                if (!text) continue;
                pushRaw(id, { who: 'char', name: m.name, text, ts: Date.now(), call: uiState.call.started });
                ((...a) => hooks.onRenderBubbles?.(...a))();
                if (settings.tts) callPipeline.enqueue(m.name, stripNamePrefix(text, m.name), id);
            }
            if (!settings.tts) uiState.lastBotEndTs = Date.now();
        }
    } catch (e) {
        callPipeline.setStreamAbort(null);
        uiState.callStreamText = '';
        if (isCurrent(rq)) requestFailed(e, rq, 'call');
    }
    if (!isCurrent(rq)) return;
    finishRequest(rq); ((...a) => hooks.onRenderBubbles?.(...a))();
}

export async function answerCall() {
    if (!uiState.call || uiState.call.phase !== 'ringing') return;
    stopRinging();
    uiState.call.phase = 'active'; uiState.call.started = Date.now();
    const justKept = inviteKept(uiState.call.id);               // (2.1.4) a call around the invite's time keeps it too
    ((...a) => hooks.onRenderBubbles?.(...a))();
    if (uiState.busy) return;
    const rq = beginRequest(uiState.call.id); ((...a) => hooks.onRenderBubbles?.(...a))();
    let why = uiState.call.dir === 'in'
        ? `[WHY YOU ARE CALLING NOW: ${uiState.call.reason || 'you wanted to hear their voice.'} {{user}} has just picked up. Speak first — do not mention these instructions.]`
        : `[{{user}} is calling you, and you have just picked up. Answer the way you would.]`;
    if (justKept) {
        why += ` Earlier you invited {{user}} to "${String(justKept.what || '').replace(/"/g, "'")}", and they just called/picked up in time — warmly notice it and share the moment together right now.`;
    }
    await callTalk(rq, callFill(why), true);
}

export function declineCall() {
    if (!uiState.call) return;
    if (uiState.call.phase === 'ringing' && uiState.call.dir === 'in') { missCall(true); return; }
    endCall();
}

export async function missCall(declined) {
    if (!uiState.call) return;
    stopRinging();
    const id = uiState.call.id, reason = uiState.call.reason;
    uiState.call = null;
    callLog({ id, dir: 'in', ts: Date.now(), dur: 0, missed: true });
    settings.callsUnseen = (settings.callsUnseen || 0) + 1;
    pushRaw(id, { who: 'char', name: id, text: `[SYSTEM: ${t(declined ? 'call_declined_sys' : 'call_missed_sys')}]`, ts: Date.now() });
    settings.unread[id] = (settings.unread[id] || 0) + 1;
    saveSettings(); ((...a) => hooks.onRenderBubbles?.(...a))(); ((...a) => hooks.onRenderButton?.(...a))();
    if (!settings.voicemail || !apiKey() || uiState.busy) return;
    const rq = beginRequest(id); ((...a) => hooks.onRenderBubbles?.(...a))();
    try {
        const msgs = await ((...a) => hooks.onGenerateReply?.(...a))([id], `\n${callFill(VOICEMAIL_LINE)}\n[WHY YOU CALLED: ${reason || 'you wanted to hear their voice.'}]`, true, id);
        if (isCurrent(rq)) {
            let saved = 0;
            for (const m of msgs.slice(0, 2)) {
                const k = classify(m.text);
                if (m.name === 'SYSTEM' || k.type === 'system' || k.type === 'note') continue;
                const words = k.type === 'voice' ? m.text : `[voice message: "${stripNamePrefix(k.text || m.text, m.name).replace(/"/g, "'")}"]`;
                if (!words.trim()) continue;
                pushMsg(id, 'char', words, id);
                saved++;
            }
            if (saved) { settings.unread[id] = (settings.unread[id] || 0) + saved; saveSettings(); ((...a) => hooks.onRenderButton?.(...a))(); }
        }
    } catch (e) { if (isCurrent(rq)) console.warn('[Phone] voicemail failed', e); }
    if (!isCurrent(rq)) return;
    finishRequest(rq); ((...a) => hooks.onRenderBubbles?.(...a))();
}

export function endCall() {
    if (!uiState.call) return;
    stopRinging();
    stopCallMic();
    callPipeline.bargeInStop();
    const c = uiState.call; uiState.call = null;
    uiState.callStreamText = '';
    if (uiState.busy && uiState.busyFor === c.id) cancelRequest();
    const dur = c.started ? Math.max(1, Math.round((Date.now() - c.started) / 1000)) : 0;
    callLog({ id: c.id, dir: c.dir, ts: Date.now(), dur, missed: false });
    if (c.started) pushRaw(c.id, { who: 'char', name: c.id, text: `[SYSTEM: ${t('call_ended_sys', { d: callDur(dur) })}]`, ts: Date.now() });
    settings.phoneView = 'chat'; settings.current = c.id;
    saveSettings(); ((...a) => hooks.onRenderBubbles?.(...a))(true); ((...a) => hooks.onRenderButton?.(...a))();
}

export function sayInCall(text, emotionCue = '') {
    const clean = String(text || '').trim().slice(0, 600);
    if (!uiState.call || uiState.call.phase !== 'active' || !clean) return;
    // Allow instant interruption (both voice barge-in and typing mid-sentence)
    if (callPipeline.isPlaying() || (uiState.busy && uiState.busyFor === uiState.call.id)) {
        callPipeline.bargeInStop();
        interruptDelivery(uiState.call.id);
    }
    pushRaw(uiState.call.id, { who: 'user', name: name1 || 'You', text: clean, ts: Date.now(), call: uiState.call.started });
    const rq = beginRequest(uiState.call.id); ((...a) => hooks.onRenderBubbles?.(...a))();
    const extra = emotionCue ? `[USER VOICE CUE: ${emotionCue}]` : '';
    callTalk(rq, extra, false);
}

export function renderCall(box) {
    if (!uiState.call) return;
    const lines = uiState.call.started ? threadOf(uiState.call.id).filter(m => m.call === uiState.call.started).slice(-6) : [];
    const ring = uiState.call.phase === 'ringing';
    const status = ring ? t(uiState.call.dir === 'in' ? 'call_incoming' : 'call_calling') : callDur(Math.round((Date.now() - uiState.call.started) / 1000));
    const liveHtml = !ring && uiState.callStreamText ? `<p class="rph-call-live">${escapeHtml(callSpoken(stripNamePrefix(uiState.callStreamText, uiState.call.id)))}</p>` : '';
    const micPill = !ring && uiState.micActive ? `<div class="rph-call-vad-pill${uiState.micSpeaking ? ' speak' : uiState.micBusy ? ' think' : uiState.micMuted ? ' muted' : ''}"><i class="fa-solid ${uiState.micMuted ? 'fa-microphone-slash' : uiState.micBusy ? 'fa-spinner fa-spin' : 'fa-microphone'}" aria-hidden="true"></i><span>${escapeHtml(uiState.micMuted ? t('call_mic_off') : uiState.micBusy ? t('call_mic_think') : uiState.micSpeaking ? t('call_mic_speak') : t('call_mic_listen'))}</span></div>` : '';
    const html = `<div class="rph-call${ring ? ' ringing' : ' active'}${uiState.callSpeaking ? ' speaking' : ''}">
        <div class="rph-call-who clickable" data-call="sheet" role="button" tabindex="0" title="${escapeHtml(t('sheet_hdr_tip'))}"><span class="rph-call-ava"><span class="rph-call-halo" aria-hidden="true"></span>${avatarHtml(uiState.call.id)}</span><b>${escapeHtml(uiState.call.id)}</b><small class="rph-call-st" aria-live="polite">${escapeHtml(status)}</small>${ring ? '' : '<span class="rph-call-eq" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>'}</div>
        ${micPill}
        <div class="rph-call-lines">${lines.map(m => `<p class="${m.who === 'user' ? 'mine' : ''}">${escapeHtml(m.who === 'user' ? m.text : callSpoken(stripNamePrefix(m.text, m.name)))}</p>`).join('')}${liveHtml}${!ring && !uiState.callStreamText && uiState.busy && uiState.busyFor === uiState.call.id ? '<p class="rph-call-dots">•••</p>' : ''}</div>
        ${ring ? '' : `<div class="rph-call-say"><input type="text" class="rph-call-in" maxlength="600" placeholder="${escapeHtml(t('call_say_ph'))}" aria-label="${escapeHtml(t('call_say_ph'))}"><button type="button" class="rph-call-send" data-call="say" aria-label="${escapeHtml(t('feed_send'))}"><i class="fa-solid fa-paper-plane" aria-hidden="true"></i></button></div>`}
        <div class="rph-call-btns">
            ${ring && uiState.call.dir === 'in' ? `<button type="button" class="rph-call-b no" data-call="decline" aria-label="${escapeHtml(t('call_decline'))}"><i class="fa-solid fa-phone-slash" aria-hidden="true"></i><span>${escapeHtml(t('call_decline'))}</span></button><button type="button" class="rph-call-b yes" data-call="answer" aria-label="${escapeHtml(t('call_answer'))}" data-focus><i class="fa-solid fa-phone" aria-hidden="true"></i><span>${escapeHtml(t('call_answer'))}</span></button>`
            : `<button type="button" class="rph-call-b mic${uiState.micActive && !uiState.micMuted ? ' on' : ''}${uiState.micSpeaking ? ' speak' : ''}" data-call="mic" aria-label="${escapeHtml(t('call_mic_on'))}"><i class="fa-solid ${uiState.micActive && !uiState.micMuted ? 'fa-microphone' : 'fa-microphone-slash'}" aria-hidden="true"></i><span>${escapeHtml(uiState.micActive ? (uiState.micMuted ? t('call_mic_off') : t('call_mic_on')) : t('call_mic_on'))}</span></button>${uiState.micActive ? `<button type="button" class="rph-call-b mute${uiState.micMuted ? ' on' : ''}" data-call="mute" aria-label="${escapeHtml(t('call_mic_off'))}"><i class="fa-solid ${uiState.micMuted ? 'fa-volume-xmark' : 'fa-wave-square'}" aria-hidden="true"></i><span>${escapeHtml(uiState.micMuted ? t('call_mic_on') : t('call_mic_off'))}</span></button>` : ''}<button type="button" class="rph-call-b no" data-call="end" aria-label="${escapeHtml(t('call_end'))}" data-focus><i class="fa-solid fa-phone-slash" aria-hidden="true"></i><span>${escapeHtml(t('call_end'))}</span></button>`}
        </div>
    </div>`;
    if (box.dataset.sig === html) return;
    const typing = box.querySelector('.rph-call-in'); const val = typing ? typing.value : ''; const had = typing && document.activeElement === typing;
    box.innerHTML = html; box.dataset.sig = html;
    const inp = box.querySelector('.rph-call-in'); if (inp) { inp.value = val; if (had) inp.focus(); }
    const ls = box.querySelector('.rph-call-lines'); if (ls) ls.scrollTop = ls.scrollHeight;
    clearInterval(uiState.callTimer);
    if (uiState.call.phase === 'active') uiState.callTimer = setInterval(() => { if (!uiState.call || uiState.call.phase !== 'active') { clearInterval(uiState.callTimer); return; } const st = box.querySelector('.rph-call-st'); if (st) st.textContent = callDur(Math.round((Date.now() - uiState.call.started) / 1000)); }, 1000);
}

export function onCallClick(e) {
    const el = e.target.closest('[data-call]');
    if (!el) return;
    const a = el.dataset.call;
    if (a === 'answer') answerCall();
    else if (a === 'decline') declineCall();
    else if (a === 'end') endCall();
    else if (a === 'say') { const inp = el.closest('.rph-call-say').querySelector('.rph-call-in'); const v = inp.value; inp.value = ''; sayInCall(v); }
    else if (a === 'mic') {
        if (!uiState.micActive) {
            startCallMic({
                onSpeechStart: () => {
                    callPipeline.bargeInStop();
                    if (uiState.call) interruptDelivery(uiState.call.id);
                },
                onTranscript: (text, cue) => sayInCall(text, cue),
            });
        } else {
            stopCallMic();
            ((...a) => hooks.onRenderBubbles?.(...a))();
        }
    } else if (a === 'mute') {
        toggleCallMicMute();
    } else if (a === 'sheet' && uiState.call) {
        uiState.charSheet = uiState.charSheet === uiState.call.id ? '' : uiState.call.id;
        ((...a) => hooks.onRenderBubbles?.(...a))();
    }
}
// «Phone» app: the call log, a tap calls back

export function renderCallsApp(box) {
    const tab = uiState.callsTab === 'contacts' ? 'contacts' : 'log';
    const clearBtn = tab === 'log' && settings.calls.length
        ? `<button type="button" class="rph-tbtn rph-calls-clear${uiState.callsClearSure ? ' sure' : ''}" data-act="calls-clear" title="${escapeHtml(t(uiState.callsClearSure ? 'calls_clear_sure' : 'calls_clear'))}" aria-label="${escapeHtml(t(uiState.callsClearSure ? 'calls_clear_sure' : 'calls_clear'))}"><i class="fa-solid ${uiState.callsClearSure ? 'fa-check' : 'fa-trash-can'}" aria-hidden="true"></i></button>`
        : '<span class="rph-tbtn-gap"></span>';
    let bodyHtml = '';
    if (tab === 'log') {
        const items = settings.calls.map((c, idx) => ({ c, idx })).reverse().slice(0, 60);
        bodyHtml = items.length ? items.map(({ c, idx }) => `<div class="rph-conv rph-callrow${c.missed ? ' missed' : ''}" role="button" tabindex="0" data-act="callback" data-id="${escapeHtml(c.id)}" aria-label="${escapeHtml(t('call_back', { name: c.id }))}">
            ${avatarHtml(c.id)}
            <span class="rph-conv-who"><b>${escapeHtml(contactLabel(c.id))}</b><small><i class="fa-solid ${c.missed ? 'fa-phone-slash' : c.dir === 'in' ? 'fa-phone-volume' : 'fa-phone'}" aria-hidden="true"></i> ${escapeHtml(c.missed ? t('call_missed') : t(c.dir === 'in' ? 'call_in' : 'call_out') + (c.dur ? ' · ' + callDur(c.dur) : ''))}</small></span>
            <span class="rph-conv-meta rph-call-meta"><span class="rph-call-meta-info"><small>${escapeHtml(whenShort(c.ts))}</small><i class="fa-solid fa-phone rph-callback-ic" aria-hidden="true"></i></span><button type="button" class="rph-call-del" data-act="call-del" data-idx="${idx}" title="${escapeHtml(t('call_del'))}" aria-label="${escapeHtml(t('call_del'))}"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></span>
        </div>`).join('') : `<div class="rph-fd-off"><i class="fa-solid fa-phone" aria-hidden="true"></i><p>${escapeHtml(t('calls_empty'))}</p></div>`;
    } else {
        const people = contactList().filter(id => !isGroup(id) && !isUnknown(id) && !settings.blocked[id]);
        bodyHtml = people.length ? people.map(id => {
            const sub = statusOf(id) || presenceOf(id)?.label || t('card_status_on');
            return `<div class="rph-conv rph-callrow" role="button" tabindex="0" data-act="callback" data-id="${escapeHtml(id)}" aria-label="${escapeHtml(t('call_back', { name: contactLabel(id) }))}">
                ${avatarHtml(id)}
                <span class="rph-conv-who"><b>${escapeHtml(contactLabel(id))}</b><small>${escapeHtml(sub)}</small></span>
                <span class="rph-conv-meta"><i class="fa-solid fa-phone rph-callback-ic" aria-hidden="true"></i></span>
            </div>`;
        }).join('') : `<button type="button" class="rph-wg-empty" data-act="app" data-app="contacts">${escapeHtml(t('wg_nobody'))}</button>`;
    }
    const html = `<div class="rph-apphead calls"><button type="button" class="rph-tbtn" data-act="home" aria-label="${escapeHtml(t('lk_home'))}" data-focus><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button><b>${escapeHtml(t('app_calls'))}</b>${clearBtn}</div>
        <div class="rph-calls-tabs" role="tablist">
            <button type="button" class="rph-calls-tab" role="tab" data-act="calls-tab" data-tab="log" aria-selected="${tab === 'log'}">${escapeHtml(t('calls_tab_log'))}${settings.calls.length ? ` <small>(${settings.calls.length})</small>` : ''}</button>
            <button type="button" class="rph-calls-tab" role="tab" data-act="calls-tab" data-tab="contacts" aria-selected="${tab === 'contacts'}">${escapeHtml(t('calls_tab_contacts'))}</button>
        </div>
        <div class="rph-appbody">${bodyHtml}</div>`;
    if (box.dataset.sig !== html) { box.innerHTML = html; box.dataset.sig = html; }
}

/* ============================================================
   NOTIFICATIONS FROM THE SUITE (2.1.0). The other extensions already
   show a sign on their own button when something new is waiting (a
   new event, letters, a quest). The phone reads those signs — and the
   story's current event — and shows them on the lock screen and the
   home screen; a tap opens that extension. Nothing is asked of a model,
   nothing is written to the other extensions.
   ============================================================ */

export const SUITE_APPS = {
    'rpg-map-btn': ['Карта', 'Map'], 'rls-btn': ['Живая сцена', 'Living Scene'], 'rpg-quest-toggle-btn': ['Задания', 'Quests'],
    'rdg-btn': ['Кроличья нора', 'Rabbit Hole'], 'rpg-diary-btn': ['Дневник', 'Diary'], 'rpg-vit-btn': ['Состояние', 'Vitals'],
    'rpg-eq-btn': ['Экипировка', 'Outfit'], 'rpg-inventory-btn': ['Рюкзак', 'Backpack'], 'rpg-vnd-btn': ['Вендоры', 'Vendors'],
    'tbe-btn': ['Связи', 'Bonds'], 'codex-btn': ['Книга', 'Codex'], 'rpg-game-btn': ['Игры', 'Games'], 'rpg-hub-btn': ['Меню', 'Menu'],
};

export function suiteNews() {
    const out = [];
    const box = document.getElementById('rpg-buttons-container');
    if (box) for (const k of box.children) {
        if (!k.id || k.id === 'rph-btn' || !SUITE_APPS[k.id]) continue;
        const hot = k.hasAttribute('data-rpgs-hot') || [...k.querySelectorAll('[class*="badge"]')].some(x => !x.hidden && getComputedStyle(x).display !== 'none' && +getComputedStyle(x).opacity > 0.05 && String(x.textContent).trim() !== '0');
        if (!hot) continue;
        const ic = (k.querySelector('i')?.className || '').split(/\s+/).filter(c => /^fa-[a-z0-9-]+$/.test(c));
        out.push({ id: k.id, label: SUITE_APPS[k.id][settings.language === 'en' ? 1 : 0], icon: ic.length ? ic.join(' ') : 'fa-bell' });
    }
    const ev = storyEvent();
    if (ev && ev.title !== settings.eventSeen) out.unshift({ id: 'event', label: t('nt_event'), icon: 'fa-scroll', text: String(ev.title).slice(0, 80) });
    const um = settings.mail.filter(x => !x.read);
    if (um.length) out.unshift({ id: 'mail', label: t('app_mail'), icon: 'fa-envelope', text: um[um.length - 1].subject || um[um.length - 1].from });
    return calNews().concat(out);
}

export function newsSig(list) { return list.map(x => x.id + (x.text || '')).join('|'); }

export function newsRow(x, inLock) {
    return `<div class="${inLock ? 'rph-note' : 'rph-conv'} rph-newsrow" role="button" tabindex="0" data-act="suite" data-id="${escapeHtml(x.id)}">
        <span class="rph-app-ic rph-note-ic"><i class="fa-solid ${escapeHtml(x.icon.replace(/\bfa-solid\b/g, '').trim())}" aria-hidden="true"></i></span>
        <span class="${inLock ? 'rph-note-body' : 'rph-conv-who'}">${inLock ? `<span class="rph-note-top"><b>${escapeHtml(x.label)}</b></span>` : `<b>${escapeHtml(x.label)}</b>`}<small>${escapeHtml(x.text || t('nt_new'))}</small></span>
    </div>`;
}

export function openSuite(id) {
    if (id === 'cal') { uiState.phoneLocked = false; ((...a) => hooks.onSetView?.(...a))('calendar'); return; }   // the phone's own calendar
    if (id === 'mail') { uiState.phoneLocked = false; ((...a) => hooks.onSetView?.(...a))('mail'); return; }
    if (id === 'event') { const ev = storyEvent(); settings.eventSeen = ev ? ev.title : ''; saveSettings(); id = 'rpg-quest-toggle-btn'; }
    const btn = document.getElementById(id);
    uiState.phoneLocked = false;
    settings.phoneMin = true; saveSettings(); ((...a) => hooks.onRenderBubbles?.(...a))(); ((...a) => hooks.onRenderButton?.(...a))();   // the phone steps aside for the other window
    if (btn) btn.click();
}

/* ============================================================
   SECRETS (2.1.0). Block a contact (silent, in «Blocked»), hide a
   chat (out of every list, reachable from Contacts), and — when
   switched on — now and then an SMS from an unknown number: a hint
   tied to the story, a warning, a wrong number or this world's spam.
   At most one a day; replying is possible, the unknown answers.
   ============================================================ */

export async function makeUnknown(manual) {
    if (uiState.unknownBusy || !apiKey()) return null;
    uiState.unknownBusy = true;
    try {
        const people = phonePeople();
        // (2.1.4) about every second time the same number writes again: what it wrote before goes along
        const back = Object.keys(settings.unknown).filter(k => { const u = settings.unknown[k]; return u && (u.kind === 'hint' || u.kind === 'warning') && !settings.blocked[k] && (settings.threads[k] || []).length && (settings.threads[k] || []).length < 8; });
        const again = back.length && Math.random() < 0.5 ? back[Math.floor(Math.random() * back.length)] : '';
        const before = again ? `[THIS NUMBER WROTE BEFORE — write as the same sender, follow on from it]\n${(settings.threads[again] || []).slice(-4).map(m => `${m.who === 'user' ? (name1 || 'You') : 'Number'}: ${clip(m.text, 200)}`).join('\n')}` : '';
        const usr = [timeContext(0), worldLine(), diaryBlock(people.slice(0, 3), null, true), mainChatContext(people, settings.mainChatMessages), before].filter(Boolean).join('\n\n') || '[No story context yet.]';
        const data = readJsonLoose(await feedCall(UNKNOWN_PROMPT.split('{{user}}').join(name1 || 'the player').split('{{lang}}').join(genLang()), usr));
        const text = cleanLine(data && data.text, 400);
        if (!text) { if (manual) toastr.warning(t('feed_bad')); return null; }
        const kind = ['hint', 'warning', 'wrong', 'spam'].includes(data.kind) ? data.kind : 'hint';
        let from = String(data.from || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 28);
        if (characters.some(c => c.name === from)) from = '';   // never a known card's name; '' shows as «Unknown» in the phone's language
        const id = again || (UNKNOWN_PREFIX + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
        if (again) from = settings.unknown[again].from;
        else settings.unknown[id] = { from, kind };
        // a hint or a warning waits for its answer: one to three days later someone they know brings it up
        if ((kind === 'hint' || kind === 'warning') && !settings.unknown[id].rumour) settings.unknown[id].rumour = { text, at: Date.now(), payAt: Date.now() + Math.round((1 + Math.random() * 2) * 86400000), verdict: '' };
        settings.active[id] = true;
        settings.unknownLast = Date.now();
        pushRaw(id, { who: 'char', name: from || t('unk_unknown'), text, ts: Date.now() });
        settings.unread[id] = (settings.unread[id] || 0) + 1;
        saveSettings(); ((...a) => hooks.onRenderBubbles?.(...a))(); ((...a) => hooks.onRenderButton?.(...a))();
        notify(from || t('unk_unknown'), text, id);
        return id;
    } catch (e) { if (manual) toastr.warning(e && e.name === 'TimeoutError' ? t('timeout') : t('err')); console.warn('[Phone] unknown number failed', e); return null; }
    finally { uiState.unknownBusy = false; }
}

export function unknownTick() {
    if (!settings.enabled || !settings.unknownOn || !apiKey() || uiState.unknownBusy || !isPhoneSkin()) return;
    const hour = new Date().getHours(), qf = settings.quietFrom, qt = settings.quietTo;
    if (qf !== qt && (qf < qt ? (hour >= qf && hour < qt) : (hour >= qf || hour < qt))) return;
    if (Date.now() - (settings.unknownLast || 0) < 24 * 3600e3) return;
    if (Math.random() > 1 / 45) return;   // not on the dot: some time after the day has passed
    makeUnknown(false);
}
// (2.1.4, approved) RUMOURS THAT PAY OFF — the hint does not just hang there: when its day comes,
// someone the player knows brings it up — it came true, it did not, or nobody knows yet.

export function openRumours() { return Object.entries(settings.unknown || {}).filter(([, u]) => u && u.rumour); }

export async function rumourTick(force) {
    if (!settings.enabled || !apiKey() || uiState.rumourBusy || uiState.busy || uiState.call) return;
    const hour = new Date().getHours(), qf = settings.quietFrom, qt = settings.quietTo;
    if (!force && qf !== qt && (qf < qt ? (hour >= qf && hour < qt) : (hour >= qf || hour < qt))) return;
    const due = openRumours().find(([id, u]) => !u.rumour.verdict && u.rumour.payAt <= Date.now() && !settings.blocked[id]);
    if (!due) return;
    const people = phonePeople().filter(n => n !== name1 && !isGroup(n) && !settings.blocked[n] && !settings.muted[n]).slice(0, 4);
    if (!people.length) return;
    const [uid, u] = due;
    uiState.rumourBusy = true;
    try {
        const cards = []; for (const n of people) cards.push(await cardOf(n));
        const sys = `${RUMOUR_PROMPT.split('{{user}}').join(name1 || 'the player').split('{{hint}}').join(u.rumour.text.replace(/"/g, "'")).split('{{lang}}').join(genLang())}\n\nPEOPLE (write only as one of these):\n${cards.join('\n\n')}`;
        const usr = [timeContext(0), worldLine(), diaryBlock(people.slice(0, 3), null, true), mainChatContext(people, settings.mainChatMessages)].filter(Boolean).join('\n\n') || '[No story context yet.]';
        const data = readJsonLoose(await feedCall(sys, usr));
        const who = feedName(data && data.from, people);
        const text = cleanLine(data && data.text, 400);
        if (!who || !text) { u.rumour.payAt = Date.now() + 6 * 3600000; saveSettings(); return; }   // try again later
        const verdict = ['true', 'false', 'unclear'].includes(data.verdict) ? data.verdict : 'unclear';
        u.rumour.verdict = verdict; u.rumour.by = who; u.rumour.paidAt = Date.now();
        settings.active[who] = true;
        pushMsg(who, 'char', text, who);
        settings.unread[who] = (settings.unread[who] || 0) + 1;
        pushRaw(uid, { who: 'char', name: contactLabel(uid), text: `[SYSTEM: ${t('rum_' + verdict, { name: who })}]`, ts: Date.now() });
        saveSettings(); ((...a) => hooks.onRenderBubbles?.(...a))(); ((...a) => hooks.onRenderButton?.(...a))();
        notify(who, text, who);
    } catch (e) { if (!(e && (e.name === 'AbortError' || e.name === 'TimeoutError'))) console.warn('[Phone] rumour payoff failed', e); }
    finally { uiState.rumourBusy = false; }
}

export function deleteUnknown(id) {
    if (!isUnknown(id)) return;
    forgetMessages(settings.threads[id]);
    for (const k of ['threads', 'state', 'unread', 'active', 'diaries', 'unknown', 'hidden', 'blocked']) delete settings[k][id];
    if (settings.current === id) settings.current = '';
    saveSettings();
}

/* ============================================================
   GALLERY (2.1.0) — every photo on the phone: those they sent (once
   developed), yours, and the feed's. Filter by person or favourites,
   open one full screen, star it, go to its conversation, or delete
   it (the message stays; the picture becomes undeveloped again).
   Nothing is asked of a model.
   ============================================================ */
