import { name1 } from '../../../../../script.js';
import { CATCHUP_PROMPT, GROUP_IDLE_LINE, MOMENTS_PROMPT, PAIR_PROMPT, WARM_GROUP_PROMPT } from '../core/prompts.js';
import { cleanLine, clip, escapeHtml, readJsonLoose, shuffled, textHash } from '../core/utils.js';
import { FEED_MAX, MOMENT_KINDS, callDur, callLog, castList, castOfContact, contactLabel, contactList, contactMembers, createGroup, currentContact, feedStore, feedTies, hooks, isGroup, isPhoneSkin, isUnknown, notify, openContact, pairKey, pairOf, pairStamp, phonePeople, pickResponders, pushMsg, pushRaw, relData, relFill, saveSettings, settings, shownInLists, talkOf, talkWord, threadOf, timeContext, uiState, worldLine } from '../core/state.js';
import { genLang, t } from '../core/i18n.js';
import { apiKey, beginRequest, deliverReply, finishRequest, isCurrent } from '../core/api.js';
import { cardOf } from '../core/diary-bridge.js';
import { dropImages } from './images.js';
import { GEMINI_VOICES, VOICE_MANNERS, voicePin } from '../voice/voice.js';
import { avatarHtml, cardPortrait, imgTag, phoneTucked } from '../ui/ui-helpers.js';
import { feedCall, feedFill, feedName } from './feed.js';

export function relationHtml(n) {
    const d = relData(n);
    const fmtDay = ts => ts ? new Date(ts).toLocaleDateString(settings.language === 'en' ? 'en-GB' : 'ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
    const stat = (ic, txt) => `<span class="rph-rel-stat"><i class="fa-solid ${ic}" aria-hidden="true"></i>${escapeHtml(txt)}</span>`;
    const stats = [d.met ? stat('fa-seedling', t('rel_met', { d: fmtDay(d.met) })) : '', d.msgs ? stat('fa-comment', t('rel_msgs', { n: d.msgs })) : '',
        d.calls ? stat('fa-phone', t('rel_calls', { n: d.calls, d: callDur(d.talk) })) : '', d.trust !== null ? stat('fa-heart', t('rel_trust', { n: Math.round(d.trust) })) : ''].filter(Boolean).join('');
    const pairs = phonePeople().filter(x => x !== n);
    const busyHere = uiState.relBusy === n;
    return `<div class="rph-rel">
        ${stats ? `<div class="rph-rel-stats">${stats}</div>` : `<p class="rph-card-p">${escapeHtml(t('rel_none'))}</p>`}
        ${d.trust !== null ? `<div class="rph-rel-bar" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(d.trust)}" aria-label="${escapeHtml(t('rel_trust', { n: Math.round(d.trust) }))}"><span style="width:${Math.max(0, Math.min(100, d.trust))}%"></span></div>` : ''}
        ${d.photos.length ? `<div class="rph-card-h">${escapeHtml(t('rel_photos'))}</div><div class="rph-rel-photos">${d.photos.map(k => imgTag(k)).join('')}</div>` : ''}
        <div class="rph-card-h">${escapeHtml(t('rel_moments'))}</div>
        ${d.moments.length || d.gifts.length || d.events.length ? `<ul class="rph-rel-list">
            ${d.moments.map(m => `<li><i class="fa-solid ${MOMENT_KINDS[m.kind] || MOMENT_KINDS.other}" aria-hidden="true"></i><span>${escapeHtml(m.text)}${m.when ? `<small>${escapeHtml(m.when)}</small>` : ''}</span></li>`).join('')}
            ${d.gifts.map(g => `<li><i class="fa-solid fa-gift" aria-hidden="true"></i><span>${escapeHtml(clip(g.item, 80))}${g.who ? `<small>${escapeHtml(clip(g.who, 60))}${g.when ? ' · ' + escapeHtml(clip(g.when, 30)) : ''}</small>` : ''}</span></li>`).join('')}
            ${d.events.map(e => `<li><i class="fa-solid fa-book" aria-hidden="true"></i><span>${escapeHtml(clip(e.title, 90))}${e.when || e.where ? `<small>${escapeHtml([clip(e.when, 30), clip(e.where, 40)].filter(Boolean).join(' · '))}</small>` : ''}</span></li>`).join('')}
        </ul>` : `<p class="rph-card-p">${escapeHtml(t('rel_no_moments'))}</p>`}
        <button type="button" class="rph-gbtn quiet rph-rel-recall" data-name="${escapeHtml(n)}" title="${escapeHtml(t('cost_one'))}"${busyHere || !threadOf(n).length ? ' disabled' : ''}><i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i> ${escapeHtml(t(busyHere ? 'rel_recalling' : 'rel_recall'))}</button>
        ${pairs.length ? `<div class="rph-card-h">${escapeHtml(t('rel_pairs'))}</div>
        ${d.pairs.length ? `<ul class="rph-rel-list rph-rel-pairs-list">${d.pairs.map(x => `<li>${avatarHtml(x.who)}<span><b>${escapeHtml(x.who)}</b>${x.rel.bond ? ` <em>${escapeHtml(x.rel.bond)}</em>` : ''}<small>${escapeHtml(n)} → ${escapeHtml(x.who)}: ${escapeHtml(x.rel.mine || '—')}</small><small>${escapeHtml(x.who)} → ${escapeHtml(n)}: ${escapeHtml(x.rel.theirs || '—')}</small></span></li>`).join('')}</ul>` : ''}
        ${d.pairs.length < pairs.length ? `<button type="button" class="rph-gbtn quiet rph-rel-pairs" data-name="${escapeHtml(n)}" title="${escapeHtml(t('cost_n', { n: Math.min(5, pairs.length - d.pairs.length) }))}"${busyHere ? ' disabled' : ''}><i class="fa-solid fa-people-arrows" aria-hidden="true"></i> ${escapeHtml(t('rel_pairs_btn'))}</button>` : ''}` : ''}
    </div>`;
}

export async function recallMoments(n) {
    if (uiState.relBusy || !apiKey()) { if (!apiKey()) toastr.warning(t('nokey')); return; }
    const th = threadOf(n);
    if (!th.length) return;
    uiState.relBusy = n; ((...a) => hooks.onRenderRoster?.(...a))();
    try {
        const you = name1 || 'You';
        const text = th.slice(-120).map(m => `${m.who === 'user' ? you : m.name}: ${String(m.text).replace(/\s+/g, ' ').slice(0, 400)}`).join('\n');
        const data = readJsonLoose(await feedCall(relFill(MOMENTS_PROMPT, n), `[THE CONVERSATION]\n${text}`));
        const list = (data && Array.isArray(data.moments) ? data.moments : []).map(m => ({ kind: MOMENT_KINDS[m && m.kind] ? m.kind : 'other', text: cleanLine(m && m.text, 200), when: cleanLine(m && m.when, 40) || '' })).filter(m => m.text).slice(0, 20);
        if (!list.length) { toastr.info(t('rel_nothing')); return; }
        settings.moments[n] = { list, upto: th[th.length - 1].ts };
        saveSettings();
    } catch (e) { toastr.warning(e && e.name === 'TimeoutError' ? t('timeout') : t('err')); console.warn('[Phone] moments failed', e); }
    finally { uiState.relBusy = ''; ((...a) => hooks.onRenderRoster?.(...a))(); }
}

export async function learnPairs(n) {
    if (uiState.relBusy || !apiKey()) { if (!apiKey()) toastr.warning(t('nokey')); return; }
    const todo = phonePeople().filter(x => x !== n && !pairOf(n, x)).slice(0, 5);
    if (!todo.length) return;
    uiState.relBusy = n; ((...a) => hooks.onRenderRoster?.(...a))();
    try {
        for (const x of todo) {
            const [a, b] = [n, x].sort();
            const data = readJsonLoose(await feedCall(relFill(PAIR_PROMPT, a), `A — ${await cardOf(a)}\n\nB — ${await cardOf(b)}`));
            if (!data) continue;
            settings.pairs[pairKey(a, b)] = { a_to_b: cleanLine(data.a_to_b, 160) || '', b_to_a: cleanLine(data.b_to_a, 160) || '', bond: cleanLine(data.bond, 40) || '', stamp: pairStamp(a, b) };
            saveSettings(); ((...a) => hooks.onRenderRoster?.(...a))();
        }
    } catch (e) { toastr.warning(e && e.name === 'TimeoutError' ? t('timeout') : t('err')); console.warn('[Phone] pairs failed', e); }
    finally { uiState.relBusy = ''; ((...a) => hooks.onRenderRoster?.(...a))(); }
}
// (2.1.3) the card shows the whole picture, not a cropped circle; a tap opens it at full size

export const voiceWho = {};   // (2.1.0) whose voice the card is showing: the card itself or someone living in it

export function contactCardHtml(n) {
    const on = !!settings.active[n];
    const vw = voiceWho[n] && castList(n).includes(voiceWho[n]) ? voiceWho[n] : n;
    return `<div class="rph-card">
        <div class="rph-card-head">
            <button type="button" class="rph-card-back" aria-label="${escapeHtml(t('card_back'))}"><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button>
            ${cardPortrait(n)}
            <span class="rph-card-who"><b>${escapeHtml(n)}</b><small>${escapeHtml(on ? t('card_status_on') : t('card_status_off'))}</small></span>
        </div>
        <div class="rph-card-acts">
            <span class="rph-card-btns"><button type="button" class="rph-gbtn main rph-card-write" data-name="${escapeHtml(n)}"><i class="fa-solid fa-comment" aria-hidden="true"></i> ${escapeHtml(t('card_write'))}</button>${isPhoneSkin() ? `<button type="button" class="rph-gbtn quiet rph-card-call" data-name="${escapeHtml(n)}" aria-label="${escapeHtml(t('call_call'))}: ${escapeHtml(n)}"><i class="fa-solid fa-phone" aria-hidden="true"></i> ${escapeHtml(t('call_call'))}</button>` : ''}</span>
            <span class="rph-card-sw"><span>${escapeHtml(t('card_on'))}</span><div class="rph-toggle ${on ? 'on' : ''}" data-name="${escapeHtml(n)}" role="switch" tabindex="0" aria-checked="${on}" aria-label="${escapeHtml(t('card_on'))}"><div class="rph-knob"></div></div></span>
        </div>
        <div class="rph-card-tabs" role="tablist">
            <button type="button" role="tab" class="rph-card-tab" data-tab="history" aria-selected="${uiState.rosterTab !== 'setup'}">${escapeHtml(t('rel_tab'))}</button>
            <button type="button" role="tab" class="rph-card-tab" data-tab="setup" aria-selected="${uiState.rosterTab === 'setup'}">${escapeHtml(t('rel_setup'))}</button>
        </div>
        ${uiState.rosterTab !== 'setup' ? relationHtml(n) : `
        <div class="rph-castrow rph-card-sec" data-name="${escapeHtml(n)}">
            <label class="rph-card-h" for="rph-cast-${escapeHtml(textHash(n))}">${escapeHtml(t('card_cast_h'))}</label>
            <p class="rph-card-p">${escapeHtml(t('card_cast_p'))}</p>
            <input type="text" id="rph-cast-${escapeHtml(textHash(n))}" class="text_pole rph-cast-in" maxlength="400" placeholder="${escapeHtml(t('card_cast_ph'))}" value="${escapeHtml(String(settings.cast[n] || ''))}">
            <label class="rph-card-h" for="rph-alias-${escapeHtml(textHash(n))}">${escapeHtml(t('card_alias_h'))}</label>
            <p class="rph-card-p">${escapeHtml(t('card_alias_p'))}</p>
            <input type="text" id="rph-alias-${escapeHtml(textHash(n))}" class="text_pole rph-cast-in rph-alias-in" maxlength="600" placeholder="${escapeHtml(t('card_alias_ph'))}" value="${escapeHtml(String(settings.aliases[n] || ''))}">
        </div>
        <div class="rph-card-sec">
            <div class="rph-card-h">${escapeHtml(t('look_title'))}</div>
            <p class="rph-card-p">${escapeHtml(t('card_look_p'))}</p>
            <div class="rph-lookrow" data-name="${escapeHtml(n)}"></div>
        </div>
        <div class="rph-card-sec rph-card-voice" data-name="${escapeHtml(vw)}" data-card="${escapeHtml(n)}">
            <div class="rph-card-h">${escapeHtml(t('voice_h'))}</div>
            <p class="rph-card-p">${escapeHtml(t('voice_p'))}</p>
            ${castList(n).length ? `<select class="text_pole rph-voice-who" aria-label="${escapeHtml(t('voice_who'))}">${[n].concat(castList(n)).map(x => `<option value="${escapeHtml(x)}"${x === vw ? ' selected' : ''}>${escapeHtml(x)}</option>`).join('')}</select>` : ''}
            <div class="rph-voice-row">
                <select class="text_pole rph-voice-sel" aria-label="${escapeHtml(t('voice_h'))}"><option value="">${escapeHtml(t('voice_none'))}</option>${GEMINI_VOICES.map(v => `<option value="${v}"${voicePin(vw)?.voice === v ? ' selected' : ''}>${v}</option>`).join('')}</select>
                <button type="button" class="rph-gbtn quiet rph-voice-try"${voicePin(vw) ? '' : ' disabled'}><i class="fa-solid fa-play" aria-hidden="true"></i> ${escapeHtml(t('voice_try'))}</button>
            </div>
            <select class="text_pole rph-voice-manner" aria-label="${escapeHtml(t('voice_manner'))}"${voicePin(vw) ? '' : ' disabled'}>
                <option value="">${escapeHtml(t('voice_m_none'))}</option>
                ${Object.keys(VOICE_MANNERS).map(k => `<option value="${k}"${settings.voices[vw]?.manner === k ? ' selected' : ''}>${escapeHtml(t('voice_m_' + k))}</option>`).join('')}
                <option value="own"${settings.voices[vw]?.manner && !VOICE_MANNERS[settings.voices[vw].manner] ? ' selected' : ''}>${escapeHtml(t('voice_m_own'))}</option>
            </select>
            <input type="text" class="text_pole rph-voice-own" maxlength="200" placeholder="${escapeHtml(t('voice_own_ph'))}" aria-label="${escapeHtml(t('voice_m_own'))}" value="${escapeHtml(settings.voices[vw]?.manner && !VOICE_MANNERS[settings.voices[vw].manner] ? settings.voices[vw].manner : '')}"${settings.voices[vw]?.manner && !VOICE_MANNERS[settings.voices[vw].manner] ? '' : ' hidden'}>
        </div>
        <div class="rph-card-sec rph-card-talk">
            <div class="rph-card-h">${escapeHtml(t('talk_title'))}</div>
            <p class="rph-card-p">${escapeHtml(t('talk_p'))}</p>
            ${[n].concat(castList(n)).map(x => `<label class="rph-talk-row"><span>${escapeHtml(x)}</span><input type="range" class="rph-talk" min="0" max="100" step="5" data-who="${escapeHtml(x)}" value="${talkOf(x)}" aria-label="${escapeHtml(t('talk_title') + ': ' + x)}"><small class="rph-talk-v">${escapeHtml(talkWord(talkOf(x)))}</small></label>`).join('')}
        </div>
        <div class="rph-card-sec rph-card-secret">
            <div class="rph-card-h">${escapeHtml(t('sec_title'))}</div>
            <p class="rph-card-p">${escapeHtml(t('sec_p'))}</p>
            <span class="rph-card-btns"><button type="button" class="rph-gbtn quiet rph-mute-tg" data-id="${escapeHtml(n)}" aria-pressed="${!!settings.muted[n]}"><i class="fa-solid ${settings.muted[n] ? 'fa-bell' : 'fa-bell-slash'}" aria-hidden="true"></i> ${escapeHtml(t(settings.muted[n] ? 'mute_off' : 'mute_on'))}</button>
            <button type="button" class="rph-gbtn quiet rph-hide-tg" data-id="${escapeHtml(n)}" aria-pressed="${!!settings.hidden[n]}">${escapeHtml(t(settings.hidden[n] ? 'hid_off' : 'hid_on'))}</button>
            <button type="button" class="rph-gbtn danger rph-blk-tg" data-id="${escapeHtml(n)}" aria-pressed="${!!settings.blocked[n]}">${escapeHtml(t(settings.blocked[n] ? 'blk_off' : 'blk_on'))}</button>
            <button type="button" class="rph-gbtn danger rph-card-clear" data-id="${escapeHtml(n)}"><i class="fa-solid fa-broom" aria-hidden="true"></i> ${escapeHtml(t('card_clear'))}</button></span>
        </div>`}
    </div>`;
}

export const CATCHUP_AWAY_MS = 6 * 3600000;

export function seenHeartbeat() {
    if (!settings.enabled) return;
    // the computer slept with Tavern open: the gap counts as being away too
    if (settings.lastSeen && Date.now() - settings.lastSeen > CATCHUP_AWAY_MS && !uiState.awayFrom) uiState.awayFrom = settings.lastSeen;
    settings.lastSeen = Date.now(); saveSettings();
}

export function chatOfName(raw) {
    const v = String(raw || '').trim().toLowerCase();
    if (!v) return '';
    return contactList().find(id => !isUnknown(id) && shownInLists(id) && !settings.blocked[id] && !settings.muted[id] && (contactLabel(id).toLowerCase() === v || (!isGroup(id) && id.toLowerCase() === v))) || '';
}

export async function catchupTick() {
    if (!settings.enabled || !settings.catchupOn || !apiKey() || uiState.catchupBusy || uiState.busy || uiState.call) return;
    const day = new Date().toDateString();
    if (!uiState.awayFrom || Date.now() - uiState.awayFrom < CATCHUP_AWAY_MS || settings.catchupDay === day) return;
    const chats = contactList().filter(id => !isUnknown(id) && shownInLists(id) && !settings.blocked[id] && !settings.muted[id]);
    const people = phonePeople().filter(n => n !== name1).slice(0, 6);
    if (!chats.length || !people.length) return;
    settings.catchupDay = day; saveSettings();
    uiState.catchupBusy = true;
    const from = uiState.awayFrom, to = Date.now() - 4 * 60000;
    uiState.awayFrom = 0;
    try {
        const cards = [];
        for (const nm of people) cards.push(await cardOf(nm));
        const hours = Math.round((Date.now() - from) / 3600000);
        const sys = `${feedFill(CATCHUP_PROMPT, 1).split('{{hours}}').join(String(hours))}\n\nPEOPLE (write only as these):\n${cards.join('\n\n')}`;
        const chatLines = chats.slice(0, 8).map(id => {
            const last = threadOf(id).slice(-3).map(m => `  ${m.who === 'user' ? (name1 || 'You') : m.name}: ${clip(m.text, 140)}`).join('\n');
            return `- ${contactLabel(id)}${isGroup(id) ? ` (group: ${contactMembers(id).join(', ')})` : ''}${last ? '\n' + last : ''}`;
        }).join('\n');
        const usr = [timeContext(0), worldLine(), `[CHATS]\n${chatLines}`, `[FEED] ${settings.feedOn ? 'on' : 'off'}`, feedTies(people)].filter(Boolean).join('\n\n');
        const data = readJsonLoose(await feedCall(sys, usr));
        if (!data || typeof data !== 'object') { console.warn('[Phone] catch-up: nothing readable'); return; }
        const span = Math.max(60000, to - from);
        const at = () => Math.round(from + span * (0.15 + Math.random() * 0.8));
        const events = [];
        for (const x of (Array.isArray(data.messages) ? data.messages : []).slice(0, 6)) {
            const id = chatOfName(x && x.chat);
            if (!id) continue;
            const author = feedName(x.author, contactMembers(id));
            const text = cleanLine(x.text, 400);
            if (author && text && author !== name1) events.push({ ts: at(), kind: 'msg', id, author, text });
        }
        const mc = data.missed_call && typeof data.missed_call === 'object' ? data.missed_call : null;
        const callFrom = mc ? chatOfName(mc.from) : '';
        if (callFrom && !isGroup(callFrom)) events.push({ ts: at(), kind: 'call', id: callFrom, text: cleanLine(mc.voicemail, 300) });
        events.sort((a, b) => a.ts - b.ts);
        let n = 0, firstNote = null;
        for (const e of events) {
            if (e.kind === 'msg') {
                pushRaw(e.id, { who: 'char', name: e.author, text: e.text, ts: e.ts });
                settings.unread[e.id] = (settings.unread[e.id] || 0) + 1; n++;
                if (!firstNote) firstNote = e;
            } else {
                callLog({ id: e.id, dir: 'in', ts: e.ts, dur: 0, missed: true });
                settings.callsUnseen = (settings.callsUnseen || 0) + 1;
                pushRaw(e.id, { who: 'char', name: e.id, text: `[SYSTEM: ${t('call_missed_sys')}]`, ts: e.ts });
                settings.unread[e.id] = (settings.unread[e.id] || 0) + 1;
                if (e.text && settings.voicemail) { pushRaw(e.id, { who: 'char', name: e.id, text: `[voice message: "${e.text.replace(/"/g, "'")}"]`, ts: e.ts + 30000 }); settings.unread[e.id]++; }
                n++;
            }
        }
        let posts = 0;
        if (settings.feedOn) {
            const f = feedStore();
            for (const x of (Array.isArray(data.posts) ? data.posts : []).slice(0, 2)) {
                const author = feedName(x && x.author, people);
                const text = cleanLine(x && x.text, 400);
                if (!author || !text) continue;
                const ts = at();
                const post = { id: ts.toString(36) + Math.random().toString(36).slice(2, 7), author, text, photo: cleanLine(x.photo, 200) || '', ts, liked: false, comments: [] };
                post.likes = (Array.isArray(x.likes) ? x.likes : []).map(l => feedName(l, people)).filter((l, i, a) => l && l !== author && a.indexOf(l) === i).slice(0, 8);
                for (const c of (Array.isArray(x.comments) ? x.comments : []).slice(0, 3)) {
                    const ca = feedName(c && c.author, people), ct = cleanLine(c && c.text, 240);
                    if (ca && ct) post.comments.push({ who: 'char', author: ca, text: ct, ts: ts + 60000 });
                }
                f.posts.push(post); posts++;
            }
            f.posts.sort((a, b) => a.ts - b.ts);
            if (f.posts.length > FEED_MAX) { const gone = f.posts.splice(0, f.posts.length - FEED_MAX); dropImages(gone.map(x => x.imgKey).filter(Boolean)); }
            f.unseen = (f.unseen || 0) + posts;
        }
        saveSettings(); ((...a) => hooks.onRenderButton?.(...a))(); ((...a) => hooks.onRenderBubbles?.(...a))();
        if (n + posts) notify(firstNote ? firstNote.author : (name1 || ''), t('catchup_note', { n: n + posts }), firstNote ? firstNote.id : null);
    } catch (e) {
        if (!(e && (e.name === 'AbortError' || e.name === 'TimeoutError'))) console.warn('[Phone] catch-up failed', e);
    } finally { uiState.catchupBusy = false; }
}

export async function chatterTick() {
    if (!settings.enabled || !settings.chatterOn || !apiKey() || uiState.busy || uiState.call || uiState.catchupBusy) return;
    const hour = new Date().getHours(), qf = settings.quietFrom, qt = settings.quietTo;
    if (qf !== qt && (qf < qt ? (hour >= qf && hour < qt) : (hour >= qf || hour < qt))) return;
    const day = new Date().toDateString();
    if (settings.chatterDay !== day) { settings.chatterDay = day; settings.chatterCount = 0; }
    if (settings.chatterCount >= (settings.chatterPerDay || 2)) return;
    const groups = contactList().filter(id => isGroup(id) && shownInLists(id) && !settings.blocked[id] && !settings.muted[id] && contactMembers(id).length >= 2);
    const quiet = groups.filter(id => { const th = threadOf(id); const last = th.length ? th[th.length - 1].ts : 0; return Date.now() - last > 3 * 3600000; });
    if (!quiet.length || Math.random() > 0.15) return;   // not on the dot: about once in a few quiet minutes
    const id = quiet[Math.floor(Math.random() * quiet.length)];
    settings.chatterCount++; saveSettings();
    const rq = beginRequest(id); ((...a) => hooks.onRenderBubbles?.(...a))();
    try {
        // (2.1.7) two or three of them, chosen the same way as for a reply — the talkative more often
        const people = contactMembers(id).filter((x, i, a) => x && a.indexOf(x) === i && x !== name1);
        const who = [];
        while (who.length < Math.min(people.length, 2 + (Math.random() < 0.4 ? 1 : 0))) { const pick = pickResponders(id, '')?.who || []; const nx = pick.find(n => !who.includes(n)) || people.find(n => !who.includes(n)); if (!nx) break; who.push(nx); }
        const msgs = await ((...a) => hooks.onGenerateReply?.(...a))(contactMembers(id), '\n' + GROUP_IDLE_LINE.split('{{user}}').join(name1 || 'the player').split('{{who}}').join(who.join(', ')), true, id, { director: { who, chime: null }, directorInLine: true });
        if (msgs.length && isCurrent(rq)) {
            const looking = currentContact() === id && !phoneTucked() && (!isPhoneSkin() || (settings.phoneView === 'chat' && !uiState.phoneLocked));
            if (looking) await deliverReply(id, msgs, rq);
            else { msgs.forEach(m => pushMsg(id, 'char', m.text, m.name)); settings.unread[id] = (settings.unread[id] || 0) + msgs.length; }
            saveSettings(); ((...a) => hooks.onRenderButton?.(...a))();
            if (!looking) notify(msgs[0].name, msgs[0].text, id);
        }
    } catch (e) { if (isCurrent(rq) && !(e && (e.name === 'AbortError' || e.name === 'TimeoutError'))) console.warn('[Phone] group chatter failed', e); }
    if (!isCurrent(rq)) return;
    finishRequest(rq); ((...a) => hooks.onRenderBubbles?.(...a))();
}

export const WARM_GROUP_HOOKS = {
    banter: 'A playful everyday debate about something tiny (food, habits, music, errands), and they pull the player in to settle it.',
    accidental: 'They were briefly chatting about the player or planning a small surprise/favor and accidentally added the player mid-sentence.',
    sos: 'One member has a minor comical predicament or small everyday task and gathers everyone for help.',
    insomnia: 'Late-night or quiet-hour boredom — chatting about random thoughts and deciding to rope the player in.',
};

export async function makeWarmGroupInvite(manual = false) {
    if (uiState.warmGroupBusy) return null;
    if (!apiKey()) { if (manual) toastr.warning(t('nokey')); return null; }
    const pool = phonePeople().filter(n => n && n !== name1 && !settings.blocked[n] && !settings.muted[n]);
    if (pool.length < 2) { if (manual) toastr.info(t('warm_group_need2')); return null; }
    uiState.warmGroupBusy = true;
    try {
        const take = Math.min(pool.length, pool.length >= 4 ? 2 + Math.floor(Math.random() * 3) : pool.length);
        const members = shuffled(pool).slice(0, take);
        const hookKeys = Object.keys(WARM_GROUP_HOOKS);
        const h = new Date().getHours();
        const hookKey = (h >= 22 || h < 6) && Math.random() < 0.55 ? 'insomnia' : hookKeys[Math.floor(Math.random() * hookKeys.length)];
        const cards = [];
        for (const nm of members) cards.push(await cardOf(nm));
        const sys = WARM_GROUP_PROMPT
            .split('{{user}}').join(name1 || 'the player')
            .split('{{lang}}').join(genLang())
            .split('{{members}}').join(members.join(', '))
            .split('{{hook}}').join(WARM_GROUP_HOOKS[hookKey])
            + `\n\nMEMBERS:\n${cards.join('\n\n')}`;
        const usr = [timeContext(0), worldLine(), feedTies(members)].filter(Boolean).join('\n\n');
        const data = readJsonLoose(await feedCall(sys, usr));
        if (!data || typeof data !== 'object') { if (manual) toastr.warning(t('feed_bad')); return null; }
        const cleanLines = (arr, max) => (Array.isArray(arr) ? arr : [])
            .map(x => ({ author: feedName(x && x.author, members), text: cleanLine(x && x.text, 280) }))
            .filter(x => x.author && x.text && x.author !== name1)
            .slice(0, max);
        const before = cleanLines(data.before, 4);
        const after = cleanLines(data.after, 2);
        if (!before.length || !after.length) { if (manual) toastr.warning(t('feed_bad')); return null; }
        const addedBy = feedName(data.added_by, members) || members[0];
        const groupName = cleanLine(data.group_name, 40) || members.join(', ').slice(0, 40);
        const initGoal = [groupName, after[0].text].filter(Boolean).join(' — ').slice(0, 200);
        const gid = createGroup(groupName, members, initGoal);
        if (!gid) return null;
        let ts = Date.now() - (before.length + after.length + 1) * 28000;
        for (const line of before) {
            pushRaw(gid, { who: 'char', name: line.author, text: line.text, ts });
            ts += 22000;
        }
        pushRaw(gid, { who: 'char', name: addedBy, text: `[SYSTEM: ${t('warm_group_added', { who: addedBy, you: name1 || 'You' })}]`, ts });
        ts += 15000;
        for (const line of after) {
            pushRaw(gid, { who: 'char', name: line.author, text: line.text, ts });
            ts += 12000;
        }
        settings.warmGroupDay = new Date().toDateString();
        settings.unread[gid] = before.length + after.length;
        saveSettings();
        ((...a) => hooks.onRenderButton?.(...a))();
        if (manual) {
            openContact(gid);
            toastr.success(t('warm_group_done', { name: groupName }));
        } else {
            notify(addedBy, after[0].text, gid);
        }
        ((...a) => hooks.onRenderBubbles?.(...a))();
        return gid;
    } catch (e) {
        if (manual) toastr.warning(e && e.name === 'TimeoutError' ? t('timeout') : t('err'));
        console.warn('[Phone] warm group invite failed', e);
        return null;
    } finally {
        uiState.warmGroupBusy = false;
    }
}

/* ============================================================
   INIT
   ============================================================ */
