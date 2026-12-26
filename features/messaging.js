import { name1, substituteParams } from '../../../../../script.js';
import { getContext } from '../../../../extensions.js';
import { CHIME_LINE, DEFAULT_PROMPT, DIRECTOR_LINE, GIFT_RULE, INVITE_MISSED_LINE, INVITE_RULE, PROMPT_PRESETS, PROMPT_VOICE_CALL, REACT_RULE, REPLAY_LINE, WRONG_CHAT_PROMPT } from '../core/prompts.js';
import { cleanLine, cleanReplyText, clip, escapeHtml, estTokens, fmtSize, readJsonLoose, shuffled, unquote } from '../core/utils.js';
import { RE_NAME_HEAD, activeKeptInvite, aliasesOf, byAlias, castList, castOfContact, classify, contactList, contactMembers, currentContact, dailySparks, fuzzyName, hooks, inviteKept, isGroup, isPhoneSkin, isUnknown, msgByTs, nestedSender, notify, ownGroup, phonePeople, pickResponders, pushMsg, pushRaw, saveSettings, settings, splitNames, splitSender, stateOf, stripNamePrefix, threadOf, timeContext, uiState, voiceWords } from '../core/state.js';
import { genLang, t } from '../core/i18n.js';
import { apiKey, beginRequest, callAIComplete, cancelRequest, deliverReply, finishRequest, interruptDelivery, isCurrent, requestFailed } from '../core/api.js';
import { cardOf, diaryBlock, diaryStateFor, mainChatContext, openChatHas, threadContext } from '../core/diary-bridge.js';
import { cancelPhotos, forgetMessages, genState, photoId, queuePhoto, saveImage } from './images.js';
import { speakVoice, stopVoices } from '../voice/voice.js';
import { loadEarlier, phoneTucked } from '../ui/ui-helpers.js';
import { startCall } from '../voice/calls.js';
import { feedCall } from './feed.js';

export const LIST_MARK = /^(?:[-•–—>]|\*(?=\s)|\d{1,2}[.)])\s+/;
// a whole message in quotes — "…" «…» “…” — is just the message

export function parseReply(raw, allowed, extra = [], opts = {}) {
    const strictAllowed = !!(opts && opts.strictAllowed);
    const out = [];
    const you = String(name1 || '').trim().toLowerCase();
    const known = n => { const k = String(n || '').trim().toLowerCase(); return !!k && (k === you || /^(?:system|система)$/.test(k) || allowed.some(x => x.toLowerCase() === k) || extra.some(x => x.toLowerCase() === k) || !!byAlias(k, allowed)); };
    let last = null;        // who spoke the line before: a line without a name goes on in their voice
    for (const line of cleanReplyText(raw).split('\n')) {
        let s = line.trim();
        if (!s) continue;
        // "- Mark: …", "> Mark: …" — the marker goes, the line is Mark's
        if (LIST_MARK.test(s)) {
            const bare = s.replace(LIST_MARK, '');
            const h = RE_NAME_HEAD.exec(bare), sp = splitSender(bare);
            if ((h && known(h[1])) || (sp && /\s/.test(sp.name))) s = bare;
        }
        // (2.0.1) "[Alex: печатает…]" is a remark in brackets, not Alex saying "печатает…]" —
        // a name in front of a bracket needs its pair ("[Alex]: …"); "[SYSTEM: …]" stays an event
        const m = s[0] === '[' && !/^\[[^\]]*\]\s*[:：]/.test(s) && !/^\[\s*(?:system|система)(?!\p{L})/iu.test(s) ? null : RE_NAME_HEAD.exec(s);
        let who = null, text = s;
        if (m) {
            const cand = m[1].trim();
            const rest = s.slice(m[0].length).replace(/^(?:\*\*|__|\*|_)\s*(?=\S)/, '').trim();
            const via = byAlias(cand, allowed);      // «Ещё зовут»: the card, or someone inside it
            const same = x => n => n.toLowerCase() === String(x || '').toLowerCase();
            const hit = allowed.find(same(cand)) || (via && allowed.find(same(via))) || (cand.toLowerCase() !== you && fuzzyName(cand, allowed.filter(x => x !== 'SYSTEM')));
            // BUG FIX (2.0.0): "[SYSTEM: Sam went offline]" lost its opening bracket here and
            // showed up as an ordinary bubble ending in a stray "]" — the event is kept whole
            // (2.0.1: "СИСТЕМА:" too)
            if (/^(?:system|система)$/i.test(cand)) { who = 'SYSTEM'; text = s.startsWith('[') ? s : `[SYSTEM: ${rest}]`; }
            // BUG FIX (2.0.1): the model sometimes writes a line FOR the player ("Ari: hey!") —
            // it came out as a text from someone called Ari. It is not theirs to send.
            // A line after it with no name is not dropped — there is no telling whose it is,
            // and losing a real line of theirs would be worse; it goes to the card as before.
            else if (you && cand.toLowerCase() === you) { last = null; continue; }
            else if (!hit && splitNames(cand).length > 1 && splitNames(cand).every(known)) {
                // BUG FIX (2.1.1): "Ava, Bram: …" in a group showed the whole "Ava, Bram:" inside
                // the bubble — several known names head the line: it is the first of them
                // who is in the chat (not the player), and the names go
                const parts = splitNames(cand).filter(x => x !== you);
                const find = x => allowed.find(n => n.toLowerCase() === x) || byAlias(x, allowed) || extra.find(n => n.toLowerCase() === x);
                who = parts.map(find).find(Boolean) || last || allowed[0]; text = rest;
            }
            else if (hit) {
                who = hit; text = rest;
                // BUG FIX (2.0.0): "Академия…: Sam Lee: …" — the speaker's name stayed in the text
                const ns = nestedSender(text, extra);
                if (ns) { who = ns.name; text = ns.rest; }
            } else {
                // someone who lives inside the card ("Mark: …")
                const inCast = extra.find(same(cand)) || (via && (extra.find(same(via)) || via));
                if (inCast) { who = inCast; text = rest; }
            }
        }
        // BUG FIX (2.0.0): a world/group card speaks as people the card itself does not
        // name ("Sam Lee" inside "Академия …"). Their name stayed inside the text, so the
        // line showed "Sam Lee: [voice message …]" raw. A capitalised name of up to three
        // words is now taken as the sender.
        if (!who) { const sp = splitSender(s); if (sp && (!strictAllowed || known(sp.name))) { who = sp.name; text = sp.rest; } else if (sp && strictAllowed) { continue; } }
        if (!who) {
            // BUG FIX (2.0.1): a second line of Mark's went to the card's owner — a line with
            // no name now goes on in the voice of whoever spoke just before it
            who = last || allowed[0];
        }
        if (who !== 'SYSTEM') last = who;
        // BUG FIX (2.0.0): a bubble was silently cut at 400 characters and everything after
        // the 6th line was dropped — long replies and group threads lost their ending
        // (2.0.1: only the sender's own name repeated inside is taken off — "Note: …" stays)
        const clean = cleanLine(who === 'SYSTEM' ? text : unquote(stripNamePrefix(text, [who].concat(aliasesOf(who)))), 1500);
        if (clean) out.push({ name: who, text: clean });
        if (out.length >= 12) break;
    }
    return out;
}


export function castLine(names) {
    const c = [];
    for (const n of names) for (const x of castList(n)) if (!c.includes(x)) c.push(x);
    return c.length ? `People who live in this story and may text too, each under their own name: ${c.join(', ')}.\n` : '';
}

export async function buildSystem(names, reasonLine, opts = {}) {
    const isGrp = !!opts.isGroup;
    const forCall = !!opts.forCall;
    const speakerNames = (isGrp && Array.isArray(opts.activeSpeakers) && opts.activeSpeakers.length)
        ? opts.activeSpeakers
        : names;
    const silentNames = isGrp
        ? names.filter(n => !speakerNames.some(s => String(s).toLowerCase() === String(n).toLowerCase()))
        : [];
    const cards = [];
    for (const n of speakerNames) cards.push(await cardOf(n, { compact: isGrp }));   // compact cards in groups save tokens
    const you = name1 || 'the player';
    // BUG FIX (1.9.0): Tavern's substituteParams turns {{char}} into the character of
    // the OPEN chat — a phone contact from elsewhere was told it was someone else.
    // {{char}} is filled with the phone's own contacts first.
    const ovId = !isGrp && names.length === 1 && settings.charPrompt ? settings.charPrompt[names[0]] : '';
    const ov = ovId ? PROMPT_PRESETS.find(p => p.id === ovId) : null;
    const basePrompt = (forCall && settings.liveCallPrompt)
        ? PROMPT_VOICE_CALL
        : (ov ? ov.text : (String(settings.prompt || '').trim() ? settings.prompt : DEFAULT_PROMPT));
    const own = String(basePrompt).replace(/\{\{char\}\}/gi, names.join(', ') || 'the character');
    const base = substituteParams
        ? substituteParams(own).replace(/\{\{user\}\}/gi, you)
        : own.replace(/\{\{user\}\}/gi, you);
    const goalLine = isGrp && opts.groupGoal
        ? `\nGROUP TOPIC / GOAL: ${opts.groupGoal} (keep this objective in mind and move it forward naturally).\n`
        : '';
    const silentLine = silentNames.length
        ? `\nOther members in this group (do not write lines for them this turn): ${silentNames.join(', ')}.\n`
        : '';
    return `${base}

CHARACTERS ON THIS PHONE (write only as these):
${cards.join('\n\n')}
${silentLine}${isGrp ? '' : castLine(names)}${goalLine}
Language of every message: ${genLang()}.
${reasonLine || ''}`;
}


export async function generateReply(names, reasonLine, isInitiative, contactId, opts = {}) {
    const primary = contactId || names[0];
    const isGrp = isGroup(primary);
    const strictNames = isGrp ? contactMembers(primary).filter(n => n && n !== name1) : names;
    const activeNames = strictNames.length ? strictNames : names;
    const th = threadOf(primary);
    const lastTs = th.length ? th[th.length - 1].ts : 0;
    // (2.1.7) in a group the code decides who speaks; the model only writes their lines
    const cast = isGrp ? (opts.director || (isInitiative ? null : pickResponders(primary, lastUserText(primary)))) : null;
    const activeSpeakers = isGrp && cast
        ? cast.who.concat(cast.chime ? [cast.chime.second] : []).filter((n, i, a) => n && a.indexOf(n) === i)
        : activeNames;
    const grpGoal = isGrp ? (ownGroup(primary)?.goal || '') : '';
    // (2.1.0) a group's cards come in a new order every time: the model used to answer «first, second,
    // third» in the order the cards stood
    const sys = await buildSystem(isGrp ? shuffled(activeNames) : activeNames, reasonLine, {
        isGroup: isGrp,
        activeSpeakers: isGrp ? shuffled(activeSpeakers) : activeSpeakers,
        groupGoal: grpGoal,
    });
    const head = [timeContext(lastTs), diaryBlock(isGrp ? activeSpeakers.slice(0, 2) : activeNames, primary)];
    const tail = [
        isGrp && cast && !opts.directorInLine ? directorLine(cast) :
        isGrp && !cast ? `[This is a GROUP chat. Not everyone answers every time — only those who have a reason to: whoever was addressed, whoever cares about the topic, whoever is free right now. Members react to EACH OTHER too, not only to ${name1 || 'the player'}: reply, tease, agree, argue, pick up what someone else said. No fixed order and no "one line each in turn": someone may stay silent, someone may send two lines in a row.]` : '',
        inviteAllowed(primary) ? INVITE_RULE.split('{{user}}').join(name1 || 'the player') : '',
        isInitiative ? '' : REACT_RULE.split('{{user}}').join(name1 || 'the player'),
        giftAllowed(primary) ? GIFT_RULE.split('{{user}}').join(name1 || 'the player') : '',
        isInitiative
            ? '[Write the next message(s) NOW, on your own initiative. Do not greet formally; continue naturally from everything above.]'
            : '[Write your reply now.]'
    ];
    const build = (mainN, thN) => {
        const tc = threadContext(primary, thN);
        return head.concat([mainChatContext(activeNames, mainN), tc ? `[YOUR TEXT CONVERSATION SO FAR]\n${tc}` : ''], tail)
            .filter(Boolean).join('\n\n');
    };
    // BUG FIX (1.9.0): «Контекст (токенов)» was in the panel but used nowhere. It is now
    // the ceiling for the whole request: when prompt + reply would not fit, the oldest
    // story lines go first, then the oldest texts (the last few always stay).
    let mainN = Math.max(0, settings.mainChatMessages);
    let thN = Math.max(2, settings.threadMemory || 24);
    let user = build(mainN, thN);
    const budget = Math.max(1000, settings.contextTokens) - Math.max(120, settings.maxTokens || 900);
    while (estTokens(sys) + estTokens(user) > budget && (mainN > 0 || thN > 4)) {
        if (mainN > 0) mainN--; else thN--;
        user = build(mainN, thN);
    }

    const raw = await callAIComplete(sys, user);
    const parsed = parseReply(
        raw,
        activeNames.concat(['SYSTEM']),
        isGrp ? [] : castOfContact(primary),
        { strictAllowed: isGrp }
    );
    const got = takeGift(takeReacts(takeInvite(parsed, primary), primary), primary);
    return cast ? keepCast(got, cast) : got;
}

// Shared prompt builder for streaming live voice calls (reuses card, diary, world & token budget).
export async function buildCallPromptPair(contactId, reasonLine, isInitiative) {
    const names = [contactId];
    const th = threadOf(contactId);
    const lastTs = th.length ? th[th.length - 1].ts : 0;
    const sys = await buildSystem(names, reasonLine, { forCall: true });
    const head = [timeContext(lastTs), diaryBlock(names, contactId)];
    const tail = [isInitiative ? '[Speak first now, naturally.]' : '[Speak your next reply now.]'];
    const callStarted = uiState.call?.started || 0;
    const build = (mainN, thN) => {
        const tc = threadContext(contactId, thN, { forCall: true, callStarted });
        return head.concat([mainChatContext(names, mainN), tc], tail)
            .filter(Boolean).join('\n\n');
    };
    let mainN = Math.max(0, Math.min(4, settings.mainChatMessages));
    let thN = Math.max(2, Math.min(18, settings.threadMemory || 24));
    let user = build(mainN, thN);
    const budget = Math.max(1000, settings.contextTokens) - Math.max(120, settings.maxTokens || 900);
    while (estTokens(sys) + estTokens(user) > budget && (mainN > 0 || thN > 4)) {
        if (mainN > 0) mainN--; else thN--;
        user = build(mainN, thN);
    }
    return { sys, user };
}

/* ============================================================
   INVITES BETWEEN THE WORLDS (2.1.4, approved). Now and then someone
   asks the player to share a moment at a set time — «call me in 20
   minutes», «at nine look at the moon with me». They both know they
   can never meet. Write in that chat around the time (or call) and
   it is kept; miss it and they did it alone — they say so, and it
   may turn up in the feed. One open invite per person, two a day.
   ============================================================ */

export const RE_INVITE = /\[\s*invite\s*:\s*(\d{1,3})\s*(?:min\w*|мин\w*)?\s*\|\s*([^\]\n]{2,120})\]/i;
/* REACTIONS AND «READ» (2.1.6, approved). Someone may answer with an emoji on the player's message
   instead of (or besides) words, and now and then leave it read without a reply — silence says
   something too. Every answered message shows «Read». At most one emoji per person per reply;
   «left on read» at most once a day per contact (more is ignored). */

export const RE_REACT = /^\s*\[\s*(?:react|реакция)\s*:\s*([^\]\s]{1,16})\s*\]\s*$/i;
export const RE_REACT_INLINE = /\[\s*(?:react|реакция)\s*:\s*([^\]\s]{1,16})\s*\]/gi;

export const RE_READ = /^\s*\[\s*(?:read|seen|left on read|прочитано)\s*\]\s*$/i;

export function takeReacts(msgs, id) {
    const th = threadOf(id);
    let last = null;
    for (let k = th.length - 1; k >= 0; k--) if (th[k].who === 'user') { last = th[k]; break; } else if (th[k].who === 'char' && !/^\[SYSTEM:/.test(String(th[k].text || ''))) break;
    const out = [];
    let read = false;
    const addReact = (rawEmoji, by) => {
        const e = String(rawEmoji || '').trim();
        if (last && e && !/[\p{L}\p{N}]/u.test(e)) {
            if (!Array.isArray(last.reacts)) last.reacts = [];
            if (!last.reacts.some(x => x.by === by) && last.reacts.length < 4) last.reacts.push({ e, by });
        }
    };
    for (const m of msgs) {
        const t1 = String(m.text || '').trim();
        const r = RE_REACT.exec(t1);
        if (r) {
            addReact(r[1], m.name);
            continue;
        }
        if (RE_READ.test(t1)) { read = true; continue; }
        if (RE_REACT_INLINE.test(t1)) {
            RE_REACT_INLINE.lastIndex = 0;
            const stripped = t1.replace(RE_REACT_INLINE, (_, e) => { addReact(e, m.name); return ''; }).replace(/[ \t]{2,}/g, ' ').trim();
            if (stripped) out.push({ ...m, text: stripped });
            continue;
        }
        out.push(m);
    }
    if (last) {
        if (out.length || (last.reacts && last.reacts.length)) last.seen = 1;
        else if (read) {
            const day = new Date().toDateString(), st = stateOf(id);
            if (st.readDay !== day) { st.readDay = day; last.seen = 'noreply'; out.leftOnRead = true; }
            else last.seen = 1;
        }
    }
    if (!out.length && last && last.reacts && last.reacts.length) out.leftOnRead = true;   // an emoji alone is an answer
    uiState.editRev++;            // the bubble under it changes even when no new message comes
    saveSettings();
    return out;
}
/* WHO SPEAKS IN A GROUP (2.1.7, approved) — the way Tavern's own group chats do it: whoever was
   named answers; a message to everyone gets one or two people, the talkative and the idle more
   likely, the busy and the asleep less; sometimes a second one picks up what the first said.
   The model writes only their lines, and lines for anyone else are dropped. */

export function lastUserText(id) { const th = threadOf(id); for (let k = th.length - 1; k >= 0 && k >= th.length - 6; k--) if (th[k].who === 'user') return String(th[k].text || ''); return ''; }

export function directorLine(cast) {
    const u = name1 || 'the player';
    const chime = cast.chime ? CHIME_LINE.split('{{second}}').join(cast.chime.second).split('{{first}}').join(cast.chime.first).split('{{user}}').join(u) : '';
    return DIRECTOR_LINE.split('{{who}}').join(cast.who.join(', ')).split('{{chime}}').join(chime).split('{{user}}').join(u);
}
// lines for people who were not to speak are dropped; at most three lines each

export function keepCast(msgs, cast) {
    const ok = new Set(cast.who.concat(cast.chime ? [cast.chime.second] : []).map(x => x.toLowerCase()));
    const per = {};
    const out = msgs.filter(m => {
        if (m.name === 'SYSTEM') return true;
        const k = String(m.name || '').toLowerCase();
        if (!ok.has(k)) return false;
        per[k] = (per[k] || 0) + 1;
        return per[k] <= 3;
    });
    out.leftOnRead = msgs.leftOnRead;
    return out.length || msgs.leftOnRead ? out : msgs;      // nothing left — better their words than silence
}
/* GIFTS FOR THE PLAYER (2.1.7, approved). Now and then someone sends the player a little something
   that can travel through the phone. It arrives wrapped; a tap unwraps it; it is kept in the Shop
   under «My gifts» (to look at again or delete). At most one a day from anyone, one in three days
   from the same person — the rule goes to the model only then, and only sometimes. */

export const RE_GIFT_ME = /\[\s*gift\s+for\s+you\s*:\s*([^\]|\n]{2,80})(?:\|\s*([^\]\n]{0,200}))?\]/i;

export function giftOf(m, what) {
    const g = Array.isArray(settings.gifts) ? settings.gifts : [];
    return g.filter(x => x.what === what && (x.from === m.name || x.chat === m.name)).sort((a, b) => Math.abs(a.ts - m.ts) - Math.abs(b.ts - m.ts))[0] || null;
}

export function giftAllowed(id) {
    if (!id || isUnknown(id) || settings.muted[id] || settings.blocked[id]) return false;
    const g = Array.isArray(settings.gifts) ? settings.gifts : [];
    const now = Date.now();
    if (g.some(x => now - x.ts < 20 * 3600000)) return false;
    const members = isGroup(id) ? contactMembers(id) : [id];
    if (members.every(n => g.some(x => x.from === n && now - x.ts < 3 * 86400000))) return false;
    // decided once per request: about one in four replies even carries the rule
    if (uiState.giftRoll.id !== id || now - uiState.giftRoll.ts > 2000) uiState.giftRoll = { id, ts: now, ok: Math.random() < 0.25 };
    return uiState.giftRoll.ok;
}

export function takeGift(msgs, id) {
    const out = [];
    let taken = false;
    for (const m of msgs) {
        const mm = RE_GIFT_ME.exec(String(m.text || ''));
        if (!mm) { out.push(m); continue; }
        const what = cleanLine(mm[1], 80), note = cleanLine(mm[2] || '', 200);
        const from = m.name && m.name !== 'SYSTEM' ? m.name : (isGroup(id) ? contactMembers(id)[0] : id);
        if (!taken && what && Date.now() - (uiState.giftRoll.ts || 0) < 600000 && uiState.giftRoll.ok) {
            taken = true;
            if (!Array.isArray(settings.gifts)) settings.gifts = [];
            const gid = 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
            settings.gifts.push({ id: gid, what, note, from, ts: Date.now(), opened: false, chat: id });
            if (settings.gifts.length > 100) settings.gifts.splice(0, settings.gifts.length - 100);
            out.push({ ...m, text: `[gift for you: ${what}]`, gift: gid });
            setTimeout(() => notify(from, t('gift_wrapped', { name: from }), id), 1200);
            if (note) out.push({ ...m, text: note });
            uiState.giftRoll.ok = false;
        }
        const rest = String(m.text).replace(RE_GIFT_ME, '').trim();
        if (rest) out.push({ ...m, text: rest });
    }
    out.leftOnRead = msgs.leftOnRead;
    if (taken) saveSettings();
    return out;
}

export function invitesToday() { const d = new Date().toDateString(); return Object.values(settings.invites || {}).filter(v => v && new Date(v.made).toDateString() === d).length; }

export function inviteAllowed(id) {
    if (!id || isGroup(id) || isUnknown(id) || settings.muted[id]) return false;
    const v = (settings.invites || {})[id];
    return !(v && v.state === 'open') && invitesToday() < 2;
}

export function takeInvite(msgs, id) {
    let got = null;
    const out = [];
    for (const m of msgs) {
        const mm = RE_INVITE.exec(String(m.text || ''));
        if (!mm) { out.push(m); continue; }
        if (!got && inviteAllowed(id)) got = { mins: Math.max(5, Math.min(120, Number(mm[1]) || 20)), what: cleanLine(mm[2], 120), from: m.name };
        const rest = String(m.text).replace(RE_INVITE, '').trim();
        if (rest) out.push({ ...m, text: rest });
    }
    if (got && got.what) {
        if (!settings.invites || typeof settings.invites !== 'object') settings.invites = {};
        settings.invites[id] = { what: got.what, from: got.from || id, made: Date.now(), at: Date.now() + got.mins * 60000, state: 'open' };
        saveSettings();
    }
    return out;
}
// the player wrote in that chat or called around the time — the moment is shared

export async function inviteTick() {
    if (!settings.enabled || uiState.inviteBusy) return;
    for (const [id, v] of Object.entries(settings.invites || {})) {
        if (!v || v.state !== 'open') continue;
        if (!v.told && Date.now() >= v.at) {
            v.told = 1; saveSettings();
            notify(v.from, t('inv_now', { what: v.what }), id);
        }
        if (Date.now() < v.at + 15 * 60000) continue;
        v.state = 'missed'; v.missedAt = Date.now();
        pushRaw(id, { who: 'char', name: v.from, text: `[SYSTEM: ${t('inv_missed_sys', { what: v.what })}]`, ts: Date.now() });
        saveSettings(); ((...a) => hooks.onRenderBubbles?.(...a))();
        if (!apiKey() || uiState.busy || uiState.call || settings.blocked[id]) continue;
        uiState.inviteBusy = true;
        const rq = beginRequest(id);
        try {
            const msgs = await generateReply(contactMembers(id), '\n' + INVITE_MISSED_LINE.split('{{user}}').join(name1 || 'the player').split('{{what}}').join(v.what.replace(/"/g, "'")), true, id);
            if (msgs.length && isCurrent(rq)) {
                msgs.forEach(m => pushMsg(id, 'char', m.text, m.name));
                if (currentContact() !== id || phoneTucked()) settings.unread[id] = (settings.unread[id] || 0) + msgs.length;
                saveSettings(); ((...a) => hooks.onRenderButton?.(...a))(); notify(msgs[0].name, msgs[0].text, id);
            }
        } catch (e) { if (!(e && (e.name === 'AbortError' || e.name === 'TimeoutError'))) console.warn('[Phone] invite follow-up failed', e); }
        finally { uiState.inviteBusy = false; if (isCurrent(rq)) { finishRequest(rq); ((...a) => hooks.onRenderBubbles?.(...a))(); } }
        break;
    }
    // old invites leave after two days
    for (const [id, v] of Object.entries(settings.invites || {})) if (!v || (v.state !== 'open' && Date.now() - (v.missedAt || v.at) > 2 * 86400000)) delete settings.invites[id];
}
// (2.1.6, approved) a missed moment can be bought back with sparks: they tell how it was, as if you were there

export const REPLAY_COST = 15;

export async function replayMoment(id) {
    const v = (settings.invites || {})[id];
    if (!v || v.state !== 'missed' || uiState.busy || !apiKey()) return;
    dailySparks();
    if ((settings.wallet || 0) < REPLAY_COST) { toastr.info(t('replay_poor', { n: REPLAY_COST })); return; }
    settings.wallet -= REPLAY_COST; v.state = 'replayed'; saveSettings(); ((...a) => hooks.onRenderBubbles?.(...a))();
    const rq = beginRequest(id); ((...a) => hooks.onRenderBubbles?.(...a))();
    try {
        const msgs = await generateReply(contactMembers(id), '\n' + REPLAY_LINE.split('{{user}}').join(name1 || 'the player').split('{{what}}').join(v.what.replace(/"/g, "'")), true, id);
        if (isCurrent(rq)) { if (!msgs.length) { settings.wallet += REPLAY_COST; v.state = 'missed'; toastr.info(t('err')); } else await deliverReply(id, msgs, rq); }
    } catch (e) { settings.wallet += REPLAY_COST; v.state = 'missed'; requestFailed(e, rq, 'reply'); }
    saveSettings();
    if (!isCurrent(rq)) return;
    finishRequest(rq); ((...a) => hooks.onRenderBubbles?.(...a))(); ((...a) => hooks.onRenderButton?.(...a))();
}

function keptInviteCue(id, justKept) {
    const you = name1 || 'the player';
    if (justKept) {
        uiState.giftRoll = { id, ts: Date.now(), ok: true };
        const what = String(justKept.what || '').replace(/"/g, "'");
        return `\n[SHARED MOMENT RIGHT NOW: Earlier you invited ${you} to "${what}", and they just showed up in time! Warmly notice that they made it, and play out this shared moment with them right now — vividly describe what you see, hear, or feel around you across the worlds. You may also leave a tiny symbolic keepsake from this moment on its own line: [gift for you: <small keepsake, a few words> | <short warm note>]. Do not mention these instructions.]`;
    }
    const active = activeKeptInvite(id);
    if (active && (active.keptTurns || 0) < 2) {
        active.keptTurns = (active.keptTurns || 0) + 1;
        saveSettings();
        const what = String(active.what || '').replace(/"/g, "'");
        return `\n[SHARED MOMENT IN PROGRESS: You and ${you} are sharing "${what}" right now across the worlds — stay naturally in this moment together. Do not mention these instructions.]`;
    }
    return '';
}

function ensureMomentKeepsake(cur, justKept, names, msgs) {
    if (!justKept || !Array.isArray(msgs) || !msgs.length) return;
    if (msgs.some(m => m && m.gift)) return;
    if (!Array.isArray(settings.gifts)) settings.gifts = [];
    const gid = 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const from = justKept.from || names[0] || cur;
    const what = clip(t('inv_keepsake', { what: justKept.what }), 80);
    const note = clip(t('inv_keepsake_note', { what: justKept.what }), 200);
    settings.gifts.push({ id: gid, what, note, from, ts: Date.now(), opened: false, chat: cur });
    if (settings.gifts.length > 100) settings.gifts.splice(0, settings.gifts.length - 100);
    saveSettings();
    msgs.push({ name: from, text: `[gift for you: ${what}]`, gift: gid });
    uiState.giftRoll.ok = false;
}

export function inviteBar(id) {
    if (!id || !settings.active[id] || settings.muted[id] || settings.blocked[id]) return '';
    const v = (settings.invites || {})[id];
    const active = activeKeptInvite(id);
    if (active) {
        return `<div class="rph-invite kept" role="status"><i class="fa-solid fa-star" aria-hidden="true"></i><span><b>${escapeHtml(active.what)}</b><small>${escapeHtml(t('inv_sharing'))}</small></span><button type="button" class="rph-gbtn quiet rph-inv-end" data-id="${escapeHtml(id)}" title="${escapeHtml(t('inv_end'))}" aria-label="${escapeHtml(t('inv_end'))}">${escapeHtml(t('inv_end'))}</button></div>`;
    }
    if (v && v.state === 'missed') {
        const can = (settings.wallet || 0) >= REPLAY_COST;
        return `<div class="rph-invite missed" role="status"><i class="fa-solid fa-moon" aria-hidden="true"></i><span><b>${escapeHtml(v.what)}</b><small>${escapeHtml(t('replay_missed'))}</small></span><button type="button" class="rph-gbtn quiet rph-replay" data-id="${escapeHtml(id)}"${can && !uiState.busy ? '' : ' disabled'} title="${escapeHtml(can ? t('replay_tip') : t('replay_poor', { n: REPLAY_COST }))}" aria-label="${escapeHtml(t('replay_btn') + ' · ' + t('coin_balance', { n: REPLAY_COST }))}">${escapeHtml(t('replay_btn'))} <i class="fa-solid fa-star-of-life" aria-hidden="true"></i>${REPLAY_COST}</button></div>`;
    }
    if (!v || v.state !== 'open') return '';
    const mins = Math.round((v.at - Date.now()) / 60000);
    return `<div class="rph-invite${mins <= 0 ? ' now' : ''}" role="status"><i class="fa-solid fa-hourglass-half" aria-hidden="true"></i><span><b>${escapeHtml(v.what)}</b><small>${escapeHtml(mins > 0 ? t('inv_in', { n: mins }) : t('inv_go'))}</small></span></div>`;
}

/* ============================================================
   ATTACHMENTS
   The player can send several photos and files at once. Images are
   stored as SMALL thumbnails (threads live in settings.json — full
   base64 photos would bloat it); other files keep only name + size.
   The AI sees them as the same [photo: …] / [file: …] tags it uses
   itself, so they flow through context, diary and replies naturally.
   ============================================================ */

export const MAX_ATTACH = 8;

export function thumbOf(file) {
    return new Promise(resolve => {
        const fr = new FileReader();
        fr.onerror = () => resolve(null);
        fr.onload = () => {
            const im = new Image();
            im.onerror = () => resolve(null);
            im.onload = () => {
                try {
                    const MAX = 320;
                    const k = Math.min(1, MAX / Math.max(im.width, im.height));
                    const w = Math.max(1, Math.round(im.width * k)), h = Math.max(1, Math.round(im.height * k));
                    const cv = document.createElement('canvas');
                    cv.width = w; cv.height = h;
                    cv.getContext('2d').drawImage(im, 0, 0, w, h);
                    let out = cv.toDataURL('image/jpeg', 0.72);
                    if (out.length > 160000) out = cv.toDataURL('image/jpeg', 0.5);
                    resolve(out.length > 220000 ? null : out);   // pathological case: fall back to a file bubble
                } catch (e) { resolve(null); }
            };
            im.src = fr.result;
        };
        fr.readAsDataURL(file);
    });
}

export async function sendAttachments(fileList, onAccepted) {
    const cur = currentContact();
    if (!cur) { toastr.info(t('noactive')); return; }
    if (!apiKey()) { toastr.warning(t('nokey')); return; }
    if (uiState.busy) return;
    const all = Array.from(fileList || []);
    const files = all.slice(0, MAX_ATTACH);
    if (!files.length) return;
    if (all.length > MAX_ATTACH) toastr.info(t('attach_limit'));

    const names = contactMembers(cur);
    if (!names.length) { toastr.info(t('noactive')); return; }
    if (onAccepted) onAccepted();   // every check passed: the waiting tray can let them go

    const justKept = inviteKept(cur);
    const momentCue = keptInviteCue(cur, justKept);
    const rq = beginRequest(cur); ((...a) => hooks.onRenderBubbles?.(...a))();
    const you = name1 || 'You';
    const isRu = settings.language !== 'en';
    for (const f of files) {
        try {
            let img = null;
            if (/^image\//.test(f.type || '')) img = await thumbOf(f);
            if (img) {
                const text = (isRu ? '[фото: ' : '[photo: ') + f.name + ']';
                // the picture goes to the browser's storage FIRST; only then does a message
                // with its key appear. No storage → the thumbnail stays inline, as before.
                let ref = '';
                try { ref = await saveImage(img, 'att'); } catch (e) { ref = ''; }
                pushRaw(cur, ref ? { who: 'user', name: you, text, ts: Date.now(), imgKey: ref } : { who: 'user', name: you, text, ts: Date.now(), img });
            } else {
                const size = fmtSize(f.size);
                pushRaw(cur, { who: 'user', name: you, text: (isRu ? '[файл: ' : '[file: ') + f.name + (size ? ' (' + size + ')' : '') + ']', ts: Date.now(), file: { name: f.name, size: f.size } });
            }
            ((...a) => hooks.onRenderBubbles?.(...a))();
        } catch (e) { console.error('[Phone] attach error', e); }
    }
    // whatever is typed in the input goes along as the caption message
    const inp = document.getElementById('rph-input');
    const cap = inp ? String(inp.value).trim().slice(0, 800) : '';
    if (cap) { inp.value = ''; pushRaw(cur, { who: 'user', name: you, text: cap, ts: Date.now() }); }

    stateOf(cur).ignored = 0;
    if (uiState.unreadMark && uiState.unreadMark.id === cur) uiState.unreadMark = null;
    uiState.scrollOffset = 0;
    if (!isCurrent(rq)) { ((...a) => hooks.onRenderBubbles?.(...a))(true); return; }   // ✕ pressed while photos were being prepared
    ((...a) => hooks.onRenderBubbles?.(...a))(true);
    try {
        const msgs = await generateReply(names, momentCue, false, cur);
        if (isCurrent(rq)) {
            if (!msgs.length && !msgs.leftOnRead) toastr.info(t('err'));
            else ensureMomentKeepsake(cur, justKept, names, msgs);
            await deliverReply(cur, msgs, rq);
        }
    } catch (e) {
        requestFailed(e, rq, 'reply');
    }
    if (!isCurrent(rq)) return;
    finishRequest(rq);
    uiState.scrollOffset = 0;
    ((...a) => hooks.onRenderBubbles?.(...a))();
}

/* Picked photos and files wait above the input (2.0.3): write a caption, then send — the
   way a messenger does. ✕ takes one back. Sending goes through sendAttachments as before;
   what is typed in the input still goes along as the caption. */

export function renderPending() {
    const box = document.getElementById('rph-pend');
    if (!box) return;
    box.textContent = '';
    box.hidden = !uiState.pendingFiles.length;
    uiState.pendingFiles.forEach((p, i) => {
        const it = document.createElement('div');
        it.className = 'rph-pend-item' + (p.url ? '' : ' file');
        it.title = p.file.name;
        if (p.url) { const im = document.createElement('img'); im.src = p.url; im.alt = ''; im.draggable = false; it.appendChild(im); }
        else { const ic = document.createElement('i'); ic.className = 'fa-solid fa-file-lines'; const nm = document.createElement('span'); nm.textContent = p.file.name; it.append(ic, nm); }
        const x = document.createElement('button');
        x.type = 'button'; x.className = 'rph-pend-x'; x.textContent = '✕';
        x.title = t('pend_remove'); x.setAttribute('aria-label', t('pend_remove'));
        x.addEventListener('click', e => { e.stopPropagation(); dropPending(i); });
        it.appendChild(x);
        box.appendChild(it);
    });
    $('#rph-input').attr('placeholder', t(uiState.pendingFiles.length ? 'caption_ph' : 'ph'));
}

export function addPending(list) {
    const all = Array.from(list || []);
    const room = Math.max(0, MAX_ATTACH - uiState.pendingFiles.length);
    if (all.length > room) toastr.info(t('attach_limit'));
    for (const f of all.slice(0, room)) uiState.pendingFiles.push({ file: f, url: /^image\//.test(f.type || '') ? URL.createObjectURL(f) : '' });
    renderPending();
    const inp = document.getElementById('rph-input');
    if (inp) inp.focus();
}

export function dropPending(i) {
    const p = uiState.pendingFiles.splice(i, 1)[0];
    if (p && p.url) URL.revokeObjectURL(p.url);
    renderPending();
}

export function clearPending() {
    for (const p of uiState.pendingFiles) if (p.url) URL.revokeObjectURL(p.url);
    uiState.pendingFiles = [];
    renderPending();
}
// the send button and Enter: the waiting attachments with the caption, or just the text

export function sendFromBar() {
    if (uiState.pendingFiles.length) { sendAttachments(uiState.pendingFiles.map(p => p.file), clearPending); return; }
    sendUserText($('#rph-input').val());
}

/* ============================================================
   SENDING / RECEIVING
   ============================================================ */

export async function sendUserText(text) {
    const cur = currentContact();
    if (!cur) { toastr.info(t('noactive')); return; }
    if (!apiKey()) { toastr.warning(t('nokey')); return; }
    // User text is taken as-is: cleanLine() is a junk filter for AI lines and used to
    // swallow perfectly human messages like "нет" or "5".
    const clean = String(text || '').trim().slice(0, 800);
    if (!clean) return;
    if (uiState.busy && uiState.busyFor === cur && uiState.deliveringFor === cur) interruptDelivery(cur);
    if (uiState.busy) return;

    const names = contactMembers(cur);
    if (!names.length) { toastr.info(t('noactive')); return; }
    if (settings.blocked[cur]) { toastr.info(t('blk_cant')); return; }

    // clear the input only NOW, when the message is truly accepted — clearing it in the
    // click/keydown handler destroyed the text whenever a check above bailed out
    const inp = document.getElementById('rph-input');
    if (inp) inp.value = '';

    const justKept = inviteKept(cur);                   // (2.1.4) written around the invite's time — the moment is shared
    const momentCue = keptInviteCue(cur, justKept);
    pushMsg(cur, 'user', clean, name1 || 'You');
    stateOf(cur).ignored = 0;          // answering resets the back-off
    if (uiState.unreadMark && uiState.unreadMark.id === cur) uiState.unreadMark = null;
    uiState.scrollOffset = 0;
    ((...a) => hooks.onRenderBubbles?.(...a))();

    const rq = beginRequest(cur); ((...a) => hooks.onRenderBubbles?.(...a))();
    try {
        const msgs = await generateReply(names, momentCue, false, cur);
        if (isCurrent(rq)) {
            if (!msgs.length && !msgs.leftOnRead) toastr.info(t('err'));
            else ensureMomentKeepsake(cur, justKept, names, msgs);
            await deliverReply(cur, msgs, rq);
        }
    } catch (e) {
        requestFailed(e, rq, 'reply');
    }
    if (!isCurrent(rq)) return;
    finishRequest(rq);
    uiState.scrollOffset = 0;
    ((...a) => hooks.onRenderBubbles?.(...a))();
}

// re-ask for a reply to one of YOUR messages: everything they said after it is
// dropped and generated again (also the way out when nothing arrived at all)
// BUG FIX (1.9.0): the message is found by its timestamp, not by the index the bubble
// had when it was drawn — the thread is trimmed at 200 and grows while you look, so a
// stale index could cut the wrong place.

export async function regenerateAfter(ts) {
    const cur = currentContact();
    if (!cur || uiState.busy) return;
    if (!apiKey()) { toastr.warning(t('nokey')); return; }
    const names = contactMembers(cur);
    if (!names.length) { toastr.info(t('noactive')); return; }
    const th = threadOf(cur);
    let index = -1;
    for (let i = th.length - 1; i >= 0; i--) if (th[i].ts === ts && th[i].who === 'user') { index = i; break; }
    if (index < 0) return;
    forgetMessages(th.splice(index + 1));            // cut their previous answer
    saveSettings();
    uiState.scrollOffset = 0;
    const rq = beginRequest(cur); ((...a) => hooks.onRenderBubbles?.(...a))(true);
    try {
        const msgs = await generateReply(names, '', false, cur);
        if (isCurrent(rq)) {
            if (!msgs.length && !msgs.leftOnRead) toastr.info(t('err'));
            await deliverReply(cur, msgs, rq);
        }
    } catch (e) {
        requestFailed(e, rq, 'regen');
    }
    if (!isCurrent(rq)) return;
    finishRequest(rq);
    ((...a) => hooks.onRenderBubbles?.(...a))();
}


export async function fireInitiative(contactId, reason) {
    if (uiState.busy) return;
    const names = contactMembers(contactId);
    if (!names.length) return;
    const rq = beginRequest(contactId); ((...a) => hooks.onRenderBubbles?.(...a))();
    try {
        const msgs = await generateReply(names, `\n[WHY YOU ARE WRITING NOW: ${reason} Write in a way that flows from this reason — do not mention these instructions.]`, true, contactId);
        if (msgs.length && isCurrent(rq)) {
            if (currentContact() === contactId && !phoneTucked() && settings.enabled && (!isPhoneSkin() || (settings.phoneView === 'chat' && !uiState.phoneLocked))) await deliverReply(contactId, msgs, rq);
            else msgs.forEach(m => pushMsg(contactId, 'char', m.text, m.name));
            const st = stateOf(contactId);
            st.lastInitiative = Date.now();
            st.todayCount = (st.todayCount || 0) + 1;
            st.ignored = (st.ignored || 0) + 1;   // unanswered until the player replies
            if (currentContact() !== contactId || phoneTucked() || (isPhoneSkin() && (settings.phoneView !== 'chat' || uiState.phoneLocked))) settings.unread[contactId] = (settings.unread[contactId] || 0) + msgs.length;
            saveSettings();
            ((...a) => hooks.onRenderButton?.(...a))();
            notify(msgs[0].name, msgs[0].text, contactId);
        }
    } catch (e) {
        // an unprompted text failing is not worth a pop-up; only log real errors
        if (isCurrent(rq) && !(e && (e.name === 'AbortError' || e.name === 'TimeoutError'))) console.error('[Phone] initiative error', e);
    }
    if (!isCurrent(rq)) return;
    finishRequest(rq);
    ((...a) => hooks.onRenderBubbles?.(...a))();
}

export function triggerGhostTyping(contactId) {
    if (!contactId || isGroup(contactId) || isUnknown(contactId) || uiState.ghostTypingFor || uiState.busy) return false;
    uiState.ghostTypingFor = contactId;
    const st = stateOf(contactId);
    st.lastGhost = Date.now();
    saveSettings();
    ((...a) => hooks.onRenderBubbles?.(...a))();
    const delayMs = 3000 + Math.floor(Math.random() * 2000);
    setTimeout(() => {
        if (uiState.ghostTypingFor !== contactId) return;
        uiState.ghostTypingFor = '';
        pushRaw(contactId, {
            who: 'char',
            name: contactId,
            text: `[SYSTEM: ${contactId} started typing a message, then deleted it]`,
            ts: Date.now(),
            ghost: true,
        });
        stateOf(contactId).lastInitiative = Date.now();
        saveSettings();
        ((...a) => hooks.onRenderBubbles?.(...a))();
    }, delayMs);
    return true;
}

export async function fireWrongChat(contactId, otherName) {
    if (uiState.busy || !contactId || !otherName || isGroup(contactId) || isUnknown(contactId)) return false;
    const rq = beginRequest(contactId);
    ((...a) => hooks.onRenderBubbles?.(...a))();
    let ok = false;
    try {
        const card = await cardOf(contactId);
        const sys = WRONG_CHAT_PROMPT
            .split('{{char}}').join(contactId)
            .split('{{other}}').join(otherName)
            .split('{{user}}').join(name1 || 'the player')
            .split('{{lang}}').join(genLang())
            + `\n\nCHARACTER CARD:\n${card}`;
        const usr = [timeContext(0), threadContext(contactId, 8)].filter(Boolean).join('\n\n');
        const data = readJsonLoose(await feedCall(sys, usr));
        const wrong = cleanLine(data && data.wrong, 260);
        const oops = cleanLine(data && data.oops, 260);
        if (wrong && oops && isCurrent(rq)) {
            ok = true;
            const st = stateOf(contactId);
            st.lastInitiative = Date.now();
            st.todayCount = (st.todayCount || 0) + 1;
            settings.wrongChatDay = new Date().toDateString();
            const looking = currentContact() === contactId && !phoneTucked() && settings.enabled && (!isPhoneSkin() || (settings.phoneView === 'chat' && !uiState.phoneLocked));
            if (looking) {
                await deliverReply(contactId, [{ name: contactId, text: wrong }], rq);
                await new Promise(r => setTimeout(r, 2000 + Math.floor(Math.random() * 1200)));
                if (isCurrent(rq)) await deliverReply(contactId, [{ name: contactId, text: oops }], rq);
            } else {
                const now = Date.now();
                pushRaw(contactId, { who: 'char', name: contactId, text: wrong, ts: now });
                pushRaw(contactId, { who: 'char', name: contactId, text: oops, ts: now + 2500 });
                settings.unread[contactId] = (settings.unread[contactId] || 0) + 2;
            }
            saveSettings();
            ((...a) => hooks.onRenderButton?.(...a))();
            notify(contactId, wrong, contactId);
        }
    } catch (e) {
        if (isCurrent(rq) && !(e && (e.name === 'AbortError' || e.name === 'TimeoutError'))) console.warn('[Phone] wrong-chat event failed', e);
    }
    if (!isCurrent(rq)) return ok;
    finishRequest(rq);
    ((...a) => hooks.onRenderBubbles?.(...a))();
    return ok;
}

/* ============================================================
   INITIATIVE ENGINE
   Pressure builds from real signals instead of a coin flip:
   silence in the thread, the story stalling, an unanswered line,
   days of absence — and it backs off when the player ignores.
   ============================================================ */

export function markActivity() { uiState.lastUserActivity = Date.now(); }


export function initiativeTick() {
    if (!settings.enabled || !settings.initiative || !apiKey() || uiState.busy) return;
    const names = contactList();
    if (!names.length) return;

    const now = new Date();
    const hour = now.getHours();
    const qf = settings.quietFrom, qt = settings.quietTo;
    const quiet = qf === qt ? false : (qf < qt ? (hour >= qf && hour < qt) : (hour >= qf || hour < qt));
    if (quiet) return;

    const dayKey = now.toDateString();

    for (const name of names) {
        if (settings.blocked[name] || settings.muted[name] || isUnknown(name)) continue;   // (2.1.0) a blocked contact stays silent; an unknown number writes only once; (2.1.5) a muted one does not write first
        const st = stateOf(name);
        if (st.dayStamp !== dayKey) { st.dayStamp = dayKey; st.todayCount = 0; }
        if (st.todayCount >= settings.maxPerDay) continue;

        const th = threadOf(name);
        const last = th.length ? th[th.length - 1] : null;
        const lastTs = last ? last.ts : 0;
        const sinceMsgMin = lastTs ? (Date.now() - lastTs) / 60000 : 9999;
        const sinceInitMin = st.lastInitiative ? (Date.now() - st.lastInitiative) / 60000 : 9999;

        // being ignored → wait progressively longer (2 unanswered = 3x the gap)
        const backoff = 1 + Math.min(3, st.ignored || 0);
        const gap = settings.minGapMinutes * backoff;
        if (sinceMsgMin < gap || sinceInitMin < gap) continue;

        // --- pressure ---
        let pressure = sinceMsgMin / gap;                       // 1.0 exactly at the threshold
        const idleMin = (Date.now() - uiState.lastUserActivity) / 60000;
        if (idleMin > 20) pressure += 0.35;                     // the player stepped away
        if (idleMin > 120) pressure += 0.35;
        if (last && last.who === 'user') pressure += 0.5;       // the player spoke last: answer-ish urge
        if (last && last.who === 'char' && /[?？]\s*$/.test(last.text)) pressure -= 0.3; // they already asked; don't nag
        if (sinceMsgMin > 60 * 24) pressure += 0.6;             // a whole day of silence
        if (sinceMsgMin > 60 * 72) pressure += 0.6;

        // the main story stalling is a strong reason to poke ("where are you, let's continue")
        // BUG FIX (1.9.0): only for characters who are IN the open chat — a stranger
        // from another universe was told "the story you two share has paused".
        let storyIdle = 0;
        if (contactMembers(name).some(openChatHas)) try {
            const chat = getContext().chat || [];
            const lastMes = chat.length ? chat[chat.length - 1] : null;
            if (lastMes && lastMes.send_date) storyIdle = (Date.now() - new Date(lastMes.send_date).getTime()) / 60000;
        } catch (e) { }
        if (storyIdle > 45) pressure += 0.4;

        pressure += (Math.random() - 0.5) * 0.25;               // a little life, not a metronome

        if (pressure < 1.35) continue;

        // --- a concrete reason, so the message is logical and continues something ---
        let reason;
        if (last && last.who === 'user') reason = `${name1 || 'The player'} wrote to you last and you never answered; ${Math.round(sinceMsgMin)} minutes have passed.`;
        else if (sinceMsgMin > 60 * 48) reason = `You have not talked for ${Math.floor(sinceMsgMin / 1440)} days. You noticed the silence.`;
        else if (storyIdle > 45) reason = `The story you two share has been paused for ${Math.round(storyIdle)} minutes — it has been quiet and you miss them and want to hear from them.`;
        else if (idleMin > 120) reason = `${name1 || 'The player'} has been away for ${Math.round(idleMin / 60)} hours. You are thinking about them.`;
        else {
            reason = `It has been quiet for ${Math.round(sinceMsgMin)} minutes and something about the day made you want to write first.`;
            // sometimes what is on their mind is what they just wrote in their diary
            // (2.2.0) what they did today off-screen (RPG Map's chronicle) may be what is on their mind
            let lifeUsed = false;
            if (settings.useMapLife !== false && Math.random() < 0.45) {
                let life = null;
                try { const m = window.RPG && window.RPG.map; life = m && m.available && typeof m.lifeOf === 'function' ? m.lifeOf(contactMembers(name)[0] || name) : null; } catch (e) { life = null; }
                if (life && life.today && life.text) { reason = `Earlier today, off-screen, you: "${clip(life.text, 220)}". It is still on your mind — let it colour the message; never report it like news.`; lifeUsed = true; }
            }
            if (!lifeUsed && settings.useDiary && Math.random() < 0.45) {
                const st = diaryStateFor(contactMembers(name)[0]);
                const ents = Array.isArray(st?.entries) ? st.entries.filter(e => e && e.text) : [];
                const last = ents.length ? ents[ents.length - 1] : null;
                if (last) reason = `Something you wrote privately in your diary is still on your mind — "${clip(last.text, 220)}" — and it made you want to write to them. Never quote the diary; let it only colour the message.`;
            }
        }

        // (2.5.0) occasional warm group invite, ghost typing, or accidental wrong-chat message
        const otherPool = phonePeople().filter(n => n && n !== name1 && !settings.blocked[n] && !settings.muted[n]);
        if (settings.warmGroupOn && settings.warmGroupDay !== dayKey && !uiState.warmGroupBusy && !uiState.call && otherPool.length >= 2 && Math.random() < 0.12) {
            hooks.onWarmGroupInvite?.(false);
            break;
        }
        const sinceGhostMin = st.lastGhost ? (Date.now() - st.lastGhost) / 60000 : 9999;
        if (settings.microEvents && !isGroup(name) && !uiState.call && !uiState.ghostTypingFor && sinceGhostMin > 240 && Math.random() < 0.17) {
            triggerGhostTyping(name);
            break;
        }
        const otherChars = otherPool.filter(n => n !== name);
        if (settings.microEvents && !isGroup(name) && !uiState.call && settings.wrongChatDay !== dayKey && otherChars.length && Math.random() < 0.08) {
            const other = otherChars[Math.floor(Math.random() * otherChars.length)];
            fireWrongChat(name, other);
            break;
        }
        // (2.1.0) now and then they call instead of writing
        if (!isGroup(name) && !uiState.call && !settings.muted[name] && isPhoneSkin() && Math.random() * 100 < (settings.callChance || 0)) startCall(name, 'in', reason);
        else fireInitiative(name, reason);
        break;   // one initiative per tick — never a pile-up
    }
}

/* ============================================================
   UI — a floating arc of bubbles on the right, wheel-scrolled,
   older ones fading out
   ============================================================ */
// BUG FIX: right after a page reload the phone could draw before SillyTavern had loaded the
// cards, and the pictures stayed initials until another contact was opened. The picture each
// contact has now counts in the "did anything change" checks, so it shows once the cards load.

export function msgAt(cur, ts) { const th = threadOf(cur); const i = th.findIndex(x => x.ts === ts); return i < 0 ? null : { th, i, m: th[i] }; }

export function startEdit(cur, el, ts) {
    const f = msgAt(cur, ts);
    if (!f || !el) return;
    const body = el.querySelector(':scope > .rph-body');
    if (!body || body.querySelector('.rph-edit')) return;
    const box = document.createElement('div');
    box.className = 'rph-edit';
    box.innerHTML = `<textarea class="rph-edit-in" rows="1" maxlength="${f.m.who === 'user' ? 800 : 1500}"></textarea>
        <span class="rph-edit-bar"><i class="fa-solid fa-xmark rph-edit-no" title="${escapeHtml(t('msg_cancel'))}"></i><i class="fa-solid fa-check rph-edit-ok" title="${escapeHtml(t('msg_save'))}"></i></span>`;
    body.appendChild(box);
    el.classList.add('editing');
    const ta = box.querySelector('textarea');
    ta.value = f.m.text;
    const fit = () => { ta.style.height = 'auto'; ta.style.height = Math.min(220, ta.scrollHeight + 2) + 'px'; };
    const close = () => { box.remove(); el.classList.remove('editing'); };
    const save = () => {
        const g = msgAt(cur, ts);
        const v = ta.value.replace(/\r/g, '').trim().slice(0, g && g.m.who === 'user' ? 800 : 1500);
        if (!g || !v || v === g.m.text) { close(); return; }
        g.m.text = v;
        saveSettings();
        uiState.editRev++;
        close();
        ((...a) => hooks.onRenderBubbles?.(...a))();
    };
    ta.addEventListener('input', fit);
    ta.addEventListener('keydown', ev => {
        ev.stopPropagation();                   // Tavern's own hotkeys stay out of it
        if (ev.key === 'Escape') { ev.preventDefault(); close(); }
        else if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); save(); }
    });
    box.querySelector('.rph-edit-ok').addEventListener('click', ev => { ev.stopPropagation(); save(); });
    box.querySelector('.rph-edit-no').addEventListener('click', ev => { ev.stopPropagation(); close(); });
    fit();
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
}

export function askDelete(cur, btn, ts) {
    if (!btn.classList.contains('sure')) {
        btn.classList.add('sure');
        btn.title = t('msg_del_sure');
        clearTimeout(btn._sure);
        btn._sure = setTimeout(() => { btn.classList.remove('sure'); btn.title = t('msg_del'); }, 3000);
        return;
    }
    clearTimeout(btn._sure);
    const f = msgAt(cur, ts);
    if (!f) return;
    forgetMessages(f.th.splice(f.i, 1));        // a photo goes with its message
    saveSettings();
    uiState.editRev++;
    ((...a) => hooks.onRenderBubbles?.(...a))();
}

let _reactCleanup = null;

export function closeReactBar() {
    if (_reactCleanup) {
        const fn = _reactCleanup;
        _reactCleanup = null;
        fn();
    }
    document.querySelectorAll('.rph-react-bar').forEach(el => el.remove());
}

function applyReaction(cur, rts, em) {
    const f = msgAt(cur, rts);
    if (!f || !em) return;
    const stack = document.getElementById('rph-stack');
    const prevScrollTop = stack ? stack.scrollTop : 0;
    const prevScrollHeight = stack ? stack.scrollHeight : 0;
    const wasNearBottom = stack ? (prevScrollHeight - prevScrollTop - stack.clientHeight < 90) : false;

    if (!Array.isArray(f.m.reacts)) f.m.reacts = [];
    const idx = f.m.reacts.findIndex(r => r && r.mine);
    if (idx >= 0 && f.m.reacts[idx].e === em) f.m.reacts.splice(idx, 1);
    else {
        if (idx >= 0) f.m.reacts.splice(idx, 1);
        f.m.reacts.push({ e: em, by: name1 || 'You', mine: true });
    }
    saveSettings();
    uiState.editRev++;
    closeReactBar();
    ((...a) => hooks.onRenderBubbles?.(...a))(false);

    if (stack) {
        if (wasNearBottom) stack.scrollTop = stack.scrollHeight;
        else stack.scrollTop = prevScrollTop;
    }
}

// one click handler for the whole column — bubbles are reused, so no per-render binding

export function onStackClick(e) {
    const tgt = e.target;
    const cur = currentContact();
    const stack = document.getElementById('rph-stack');
    const cx = tgt.closest('.rph-cancel');
    if (cx) { e.stopPropagation(); cancelRequest(); return; }
    const rg = tgt.closest('.rph-regen');
    if (rg) { e.stopPropagation(); regenerateAfter(Number(rg.dataset.ts)); return; }
    const gb = tgt.closest('.rph-giftbox');
    if (gb) {
        e.stopPropagation();
        const g = (settings.gifts || []).find(x => x.id === gb.dataset.gift);
        if (g && !g.opened) { g.opened = true; saveSettings(); uiState.editRev++; gb.classList.add('unwrap'); setTimeout(() => ((...a) => hooks.onRenderBubbles?.(...a))(), matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 420); }
        else if (g) { uiState.shopTab = 'mine'; ((...a) => hooks.onSetView?.(...a))('shop'); }
        return;
    }
    const cf = tgt.closest('[data-callfold]');
    if (cf) {
        e.stopPropagation();
        const S = Number(cf.dataset.callfold);
        const oc = hooks.openCalls;
        if (oc) { if (oc.has(S)) oc.delete(S); else oc.add(S); ((...a) => hooks.onRenderBubbles?.(...a))(); }
        return;
    }
    const ed = tgt.closest('.rph-edit-btn');
    if (ed && cur) { e.stopPropagation(); startEdit(cur, ed.closest('.rph-msg'), Number(ed.dataset.ts)); return; }
    const dl = tgt.closest('.rph-del-btn');
    if (dl && cur) { e.stopPropagation(); askDelete(cur, dl, Number(dl.dataset.ts)); return; }
    // Player reactions on character messages (2.8.0: floating fixed popover on document.body)
    const rbtn = tgt.closest('.rph-react-btn');
    if (rbtn && cur) {
        e.stopPropagation();
        const rts = Number(rbtn.dataset.ts);
        const existing = document.querySelector('.rph-react-bar');
        const same = existing && Number(existing.dataset.ts) === rts;
        closeReactBar();
        if (same) return;
        const bar = document.createElement('div');
        bar.className = 'rph-react-bar';
        bar.dataset.ts = String(rts);
        bar.dataset.rphSkin = settings.skin || 'arc';
        bar.setAttribute('role', 'toolbar');
        bar.setAttribute('aria-label', t('msg_react'));
        const picks = ['❤️', '😂', '😮', '😢', '🔥', '👍'];
        const m = msgAt(cur, rts)?.m;
        const curMine = Array.isArray(m?.reacts) ? m.reacts.find(r => r && r.mine)?.e : '';
        bar.innerHTML = picks.map(em => `<button type="button" class="rph-react-pick${curMine === em ? ' on' : ''}" data-ts="${escapeHtml(rts)}" data-e="${escapeHtml(em)}" aria-label="${escapeHtml(em)}">${escapeHtml(em)}</button>`).join('');
        bar.addEventListener('click', ev => {
            const pk = ev.target.closest('.rph-react-pick');
            if (!pk) return;
            ev.stopPropagation();
            applyReaction(cur, rts, String(pk.dataset.e || '').trim());
        });
        document.body.appendChild(bar);

        // Position cleanly above the button (flipping below if near top), clamped inside phone/viewport bounds
        const btnRect = rbtn.getBoundingClientRect();
        const barRect = bar.getBoundingClientRect();
        const layer = document.getElementById('rph-layer');
        const lr = (layer && layer.offsetParent !== null) ? layer.getBoundingClientRect() : null;
        const minL = lr ? Math.max(8, lr.left + 8) : 8;
        const maxR = lr ? Math.min(window.innerWidth - 8, lr.right - 8) : window.innerWidth - 8;
        const minT = lr ? Math.max(8, lr.top + 8) : 8;
        let left = btnRect.left + btnRect.width / 2 - barRect.width / 2;
        left = Math.max(minL, Math.min(maxR - barRect.width, left));
        let top = btnRect.top - barRect.height - 6;
        if (top < minT) top = Math.min(window.innerHeight - barRect.height - 8, btnRect.bottom + 6);
        bar.style.left = `${Math.round(left)}px`;
        bar.style.top = `${Math.round(top)}px`;

        const startScrollTop = stack ? stack.scrollTop : 0;
        const onOutside = ev => { if (!bar.contains(ev.target) && !rbtn.contains(ev.target)) closeReactBar(); };
        const onKey = ev => { if (ev.key === 'Escape') closeReactBar(); };
        const onScroll = () => { if (!stack || Math.abs(stack.scrollTop - startScrollTop) >= 8) closeReactBar(); };
        setTimeout(() => {
            if (!bar.isConnected) return;
            document.addEventListener('pointerdown', onOutside, true);
            document.addEventListener('keydown', onKey, true);
            if (stack) stack.addEventListener('scroll', onScroll, { passive: true });
            _reactCleanup = () => {
                document.removeEventListener('pointerdown', onOutside, true);
                document.removeEventListener('keydown', onKey, true);
                if (stack) stack.removeEventListener('scroll', onScroll);
            };
        }, 0);
        return;
    }
    const rpick = tgt.closest('.rph-react.mine');
    if (rpick && cur) {
        e.stopPropagation();
        applyReaction(cur, Number(rpick.dataset.ts), String(rpick.dataset.e || '').trim());
        return;
    }
    if (!tgt.closest('.rph-react-bar')) closeReactBar();
    if (tgt.closest('.rph-edit')) return;      // typing in the editor is not a click on the bubble
    const stop = tgt.closest('.rph-photo-stop');
    if (stop) { e.stopPropagation(); cancelPhotos(); return; }
    const redo = tgt.closest('.rph-photo-redo');
    if (redo && cur) {
        e.stopPropagation();
        const w = redo.closest('.rph-imgwrap');
        const m = msgByTs(cur, Number(w.dataset.ts), 'image');
        if (m) { genState.delete(photoId(cur, m)); queuePhoto(cur, m, true, true); }
        return;
    }
    const ph = tgt.closest('.rph-photo.can-gen, .rph-photo.err');
    if (ph && cur) {
        const m = msgByTs(cur, Number(ph.dataset.ts), 'image');
        if (m) { genState.delete(photoId(cur, m)); queuePhoto(cur, m, true); }
        return;
    }
    const more = tgt.closest('.rph-more');
    if (more && stack) { loadEarlier(stack); return; }
    const vo = tgt.closest('.rph-voice');
    if (vo) {
        // which note plays is remembered by its time, not by the bubble — a redraw makes a new bubble
        const vts = Number(vo.dataset.ts);
        if (uiState.voiceNowTs === vts) { stopVoices(); uiState.voiceNowTs = 0; vo.classList.remove('playing'); return; }
        if (!settings.tts || !cur) return;
        vo.classList.add('playing');
        const m = msgByTs(cur, Number(vo.dataset.ts), 'voice');
        const ns = m ? nestedSender(m.text, castOfContact(cur)) : null;   // the same speaker the bubble shows
        const words = m ? stripNamePrefix(voiceWords(classify(m.text)), ns ? ns.name : m.name) : '';
        if (!words) { vo.classList.remove('playing'); return; }
        uiState.voiceNowTs = vts;
        speakVoice(ns ? ns.name : m.name, words, cur, true).then(ok => {
            if (uiState.voiceNowTs === vts) uiState.voiceNowTs = 0;
            document.querySelectorAll(`#rph-stack .rph-voice[data-ts="${vts}"]`).forEach(x => x.classList.remove('playing'));
            // the wave plays about as long as the words take to say; nothing said → it stops at once
            // (a bubble is reused between redraws, so a stuck "playing" made the next press a stop)
            // (2.1.5) the promise ends when the words have been said (or were stopped)
            vo.classList.remove('playing');
        });
    }
}

/* ============================================================
   ROSTER + BUTTON
   ============================================================ */
