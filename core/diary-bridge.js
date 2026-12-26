import { characters, name1 } from '../../../../../script.js';
import { extension_settings, getContext } from '../../../../extensions.js';
import { BRIEF_PROMPT } from './prompts.js';
import { cardNorm, cleanLine, cleanReplyText, clip, dateLabel, escapeHtml, estTokens, textHash } from './utils.js';
import { contactLabel, contactList, contactMembers, currentContact, saveSettings, settings, threadOf, timeContext, uiState } from './state.js';
import { genLang, t } from './i18n.js';
import { apiKey, beginRequest, callAI, callAIComplete, finishRequest, isCurrent, requestFailed } from './api.js';

export function phoneDiary(id) {
    if (!Array.isArray(settings.diaries[id])) settings.diaries[id] = [];
    return settings.diaries[id];
}

export function diaryKeyOf(contactId) { return contactId ? 'phone::' + contactId : null; }

export function diaryApi() {
    const d = (typeof window !== 'undefined') && window.RPG && window.RPG.diary;
    return (d && d.available && d.supportsExternal) ? d : null;
}
// The diary summarizes whatever transcript it is given; for a phone diary that is
// the conversation itself, formatted the same way ("Name: line").

export function transcriptOf(contactId) {
    const you = name1 || 'You';
    return threadOf(contactId).map(m => {
        const who = m.who === 'user' ? you : (m.name || contactLabel(contactId));
        return `${who}: ${String(m.text || '').replace(/\s+/g, ' ').trim()}`;
    }).filter(l => l.length > 3);
}

export function registerDiarySources() {
    const api = diaryApi();
    if (!api || typeof api.setExternalSource !== 'function') return;
    const ids = new Set(Object.keys(settings.threads || {}));
    contactList().forEach(id => ids.add(id));
    ids.forEach(id => api.setExternalSource(diaryKeyOf(id), () => transcriptOf(id)));
}


export function phoneDiaryState(contactId) {
    const api = diaryApi();
    if (!api) return null;
    try { return api.getExternal(diaryKeyOf(contactId)); } catch (e) { return null; }
}


export async function writeDiaryEntry() {
    const cur = currentContact();
    if (!cur || uiState.busy) return;
    if (!apiKey()) { toastr.warning(t('nokey')); return; }
    const names = contactMembers(cur);
    const author = names[0];
    if (!author) return;

    const rq = beginRequest(cur); renderDiaryPanel();
    try {
        const sys = `You ARE "${author}". Write a SHORT private diary entry (about 60-120 words) about your recent text conversation with "${name1 || 'them'}" — what was said, what you felt, what you did not say out loud. First person, intimate, in character. No greetings, no headers, no quotes around it. Write in ${genLang()}.
${await cardOf(author)}`;
        const usr = [
            timeContext(0),
            diaryBlock([author], cur),
            `[YOUR RECENT TEXTS]
${threadContext(cur, 30)}`
        ].filter(Boolean).join('\n\n');
        const raw = await callAIComplete(sys, usr);
        if (!isCurrent(rq)) return;    // cancelled while writing
        // (2.0.1) a leaked <think> block went into the diary along with the entry
        const text = cleanLine(cleanReplyText(raw).trim().replace(/^["'«]+|["'»]+$/g, ''), 1800);
        if (text) {
            const api = diaryApi();
            const wrote = api && typeof api.addEntryTo === 'function' && api.addEntryTo(diaryKeyOf(cur), {
                text, tags: ['📱'], source: 'phone',
                seed: { author, label: contactLabel(cur) + ' 📱' }
            });
            if (wrote) toastr.success(t('diary_saved', { name: author }));
            else {
                // RPG Diary missing/old — keep it locally so nothing is lost
                phoneDiary(cur).unshift({ ts: Date.now(), date: dateLabel(Date.now()), author, text });
                if (phoneDiary(cur).length > 60) phoneDiary(cur).length = 60;
                saveSettings();
                toastr.info(t('diary_no_ext'));
            }
        } else toastr.info(t('err'));
    } catch (e) {
        requestFailed(e, rq, 'diary');
    }
    finishRequest(rq);
    renderDiaryPanel();
}

// Open the RPG Diary extension itself — its book, its UI, its data. Only its own
// floating button knows how to toggle the modal, so we click it. When that chat is
// not the open one (or the extension is absent) we fall back to the local list.

export function openRealDiary() {
    const cur = currentContact();
    if (!cur) return;
    registerDiarySources();
    const api = diaryApi();
    const label = contactLabel(cur) + ' 📱';
    if (api) {
        // opens the real diary book ON this conversation's own diary chat
        const ok = api.openExternal(diaryKeyOf(cur), label, { author: contactMembers(cur)[0], label });
        if (ok) return;
        toastr.info(t('diary_no_ext'));
    } else if (window.RPG && window.RPG.diary) {
        toastr.info(t('diary_old_ext'));
    } else {
        toastr.info(t('diary_no_ext'));
    }
    renderDiaryPanel();
    $('#rph-diary-panel').addClass('visible');
}


export function renderDiaryPanel() {
    let box = document.getElementById('rph-diary-panel');
    if (!box) {
        box = document.createElement('div');
        box.id = 'rph-diary-panel';
        document.body.appendChild(box);
        box.addEventListener('wheel', e => e.stopPropagation());
    }
    const cur = currentContact();
    if (!cur) { box.innerHTML = ''; return; }
    const own = phoneDiary(cur).map(e => ({ ...e, src: 'phone' }));
    // entries the character wrote in the chat-bound RPG Diary, shown read-only
    let linked = [];
    {
        const author = contactMembers(cur)[0];
        const st = phoneDiaryState(cur) || (settings.useDiary ? diaryStateFor(author) : null);
        if (st && Array.isArray(st.entries)) {
            linked = st.entries.filter(e => e && e.text).slice(-20).map(e => ({
                ts: e.ts || 0, date: e.date || '', author, text: e.text, mood: e.mood || '',
                src: e.source === 'phone' ? 'phone' : 'chat'
            }));
        }
    }
    const all = own.concat(linked).sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, 60);

    const oldList = box.querySelector('.rph-diary-list');
    const keepTop = oldList ? oldList.scrollTop : 0;   // a redraw (writing, deleting) keeps your place
    box.innerHTML = `
        <div class="rph-diary-head">
            <span><i class="fa-solid fa-book"></i> ${escapeHtml(t('diary_title'))} — ${escapeHtml(contactLabel(cur))}</span>
            <i class="fa-solid fa-xmark rph-diary-close"></i>
        </div>
        <div class="rph-diary-list">
            ${all.length ? all.map((e, i) => `
                <div class="rph-entry ${e.src === 'chat' ? 'linked' : ''} ${e.src === 'phone' ? 'fromphone' : ''}">
                    <div class="rph-entry-head">
                        <span>${escapeHtml(e.date || dateLabel(e.ts))}${e.mood ? ' · ' + escapeHtml(e.mood) : ''}</span>
                        ${e.src === 'phone' ? `<span class="rph-entry-src">📱</span>`
                            : e.src === 'chat' ? `<span class="rph-entry-src">${escapeHtml(t('diary_from_chat'))}</span>`
                            : `<i class="fa-solid fa-trash rph-entry-del" data-ts="${escapeHtml(e.ts)}" title="${escapeHtml(t('diary_del'))}"></i>`}
                    </div>
                    <div class="rph-entry-text">${escapeHtml(e.text)}</div>
                </div>`).join('')
            : `<div class="rph-hint">${escapeHtml(t('diary_empty'))}</div>`}
        </div>
        <button class="menu_button rph-diary-write" ${uiState.busy ? 'disabled' : ''}>
            <i class="fa-solid fa-feather"></i> ${escapeHtml(uiState.busy ? t('diary_writing') : t('diary_write'))}
        </button>`;

    const newList = box.querySelector('.rph-diary-list');
    if (newList && keepTop) newList.scrollTop = keepTop;
    box.querySelector('.rph-diary-close').onclick = () => box.classList.remove('visible');
    box.querySelector('.rph-diary-write').onclick = writeDiaryEntry;
    box.querySelectorAll('.rph-entry-del').forEach(el => el.onclick = () => {
        const ts = Number(el.dataset.ts);
        settings.diaries[cur] = phoneDiary(cur).filter(x => x.ts !== ts);
        saveSettings();
        renderDiaryPanel();
    });
}

/* ============================================================
   CONTACTS
   Every character is a SEPARATE conversation (its own history,
   its own initiative), plus one optional group thread where the
   whole party of the open group chat texts together.
   ============================================================ */

export function diaryStates() {
    try { return extension_settings['rpg_diary']?.chatStates || {}; } catch (e) { return {}; }
}
// Is this character actually part of the chat that is open right now? (Only the OPEN
// chat's membership is knowable from here.)

export function openChatHas(name) {
    try {
        const ctx = getContext();
        if (ctx.groupId) {
            const g = (ctx.groups || []).find(x => String(x.id) === String(ctx.groupId));
            return (g?.members || []).some(m => {
                const ch = characters.find(c => c.avatar === m) || characters.find(c => c.name === m);
                return ch?.name === name;
            });
        }
        return ctx.characterId !== undefined && characters[ctx.characterId]?.name === name;
    } catch (e) { return false; }
}

// The diary that genuinely belongs to THIS character — and nothing else. An earlier
// build fell back to "whatever chat is open", which could feed one character another
// story's memory entirely. Now: no match → no diary block at all.

export function diaryStateFor(name) {
    const all = diaryStates();
    const keys = Object.keys(all);
    if (!keys.length || !name) return null;
    let curId = null;
    try { curId = getContext().chatId; } catch (e) { }

    // 1) the open chat — only if this character is really in it (most up to date)
    if (curId && all[curId] && openChatHas(name)) return all[curId];

    // 2) a diary written BY this character (richest one wins)
    const byAuthor = keys.filter(k => all[k] && all[k].author === name);
    if (byAuthor.length) {
        byAuthor.sort((a, b) => (all[b].entries?.length || 0) - (all[a].entries?.length || 0));
        return all[byAuthor[0]];
    }

    // 3) a diary whose NPC dossier lists them (they are a side character there)
    const mention = keys.filter(k => (all[k]?.npcs || []).some(n => n && n.name === name));
    if (mention.length) {
        mention.sort((a, b) => (all[b].entries?.length || 0) - (all[a].entries?.length || 0));
        return all[mention[0]];
    }

    return null;   // deliberately nothing: better no memory than someone else's
}

export function diaryBlock(names, contactId, sharedOnly) {   // sharedOnly (2.1.0): the feed is public — no private phone diary
    if (!settings.useDiary) return '';
    const parts = [];
    const seenStates = new Set();
    for (const n of names.slice(0, 3)) {
        const st = diaryStateFor(n);
        if (!st) continue;
        const bits = [];
        // the shared long-term memory is the same object for everyone in that chat —
        // include it once, not per character
        if (st.summary && !seenStates.has(st)) {
            seenStates.add(st);
            bits.push(`What has happened between you so far: ${clip(st.summary, 1400)}`);
        }
        const ents = Array.isArray(st.entries) ? st.entries.filter(e => e && e.text).slice(-Math.max(0, settings.diaryEntries)) : [];
        if (ents.length && st.author === n) {
            bits.push(`Your own recent private diary entries (your true feelings — never quote them aloud, just let them colour how you write): ` +
                ents.map(e => `[${clip(e.date || '', 40)}${e.mood ? ', ' + clip(e.mood, 30) : ''}] "${clip(e.text, 320)}"`).join(' / '));
        }
        if (st.bond && (st.bond.status || typeof st.bond.trust === 'number')) {
            bits.push(`Your bond with them: ${clip(st.bond.status || '', 160)}${typeof st.bond.trust === 'number' ? ` (trust ${st.bond.trust})` : ''}`);
        }
        if (bits.length) parts.push(`— ${n}:\n${bits.join('\n')}`);
    }
    // the diary of THIS conversation (its own diary chat in RPG Diary)
    const cur = sharedOnly ? null : (contactId || currentContact());
    if (cur) {
        const own = [];
        const st = phoneDiaryState(cur);
        if (st) {
            if (st.summary) own.push(`Memory of your texting: ${clip(st.summary, 900)}`);
            const ents = Array.isArray(st.entries) ? st.entries.filter(e => e && e.text).slice(-Math.max(0, settings.diaryEntries)) : [];
            if (ents.length) own.push(`Your private entries about this conversation: ` +
                ents.map(e => `[${clip(e.date, 40)}] "${clip(e.text, 320)}"`).join(' / '));
        }
        // local fallback when RPG Diary is not installed
        const loc = phoneDiary(cur).slice(0, Math.max(0, settings.diaryEntries));
        if (!st && loc.length) own.push(`Your private entries about this conversation: ` +
            loc.map(e => `[${clip(e.date, 40)}] "${clip(e.text, 320)}"`).join(' / '));
        if (own.length) parts.push(`— ${contactMembers(cur)[0] || ''} (this phone conversation):\n${own.join('\n')}`);
    }
    return parts.length ? `[MEMORY (you remember all of this; it is your shared past):\n${parts.join('\n\n')}\n]` : '';
}

// a phone contact with no character card can still have a Diary dossier

export function diaryPersonaOf(name) {
    const st = diaryStateFor(name);
    const n = (st?.npcs || []).find(x => x && x.name === name);
    if (!n) return null;
    return [n.role, n.note, n.look].filter(Boolean).join('; ').replace(/\s+/g, ' ').slice(0, 300);
}

/* ============================================================
   CONTEXT from the main chat + the character card
   ============================================================ */
// BUG FIX (1.9.0). The open chat's tail went to EVERY contact: text Alex while
// Nina's chat is open, and Alex got Nina's story as "what is happening right
// now". The story is now passed only to characters who are really in the open chat —
// the same check the diary already used (openChatHas).

export function mainChatContext(names, count) {
    try {
        if (!Array.isArray(names) || !names.some(openChatHas)) return '';
        const ctx = getContext();
        const chat = ctx.chat || [];
        if (!chat.length) return '';
        const n = Math.max(0, count === undefined ? settings.mainChatMessages : count);
        if (!n) return '';
        const tail = chat.slice(-n).filter(m => !m.is_system)
            .map(m => `${m.name}: ${String(m.mes || '').replace(/\s+/g, ' ').slice(0, 500)}`).join('\n');
        return tail ? `[WHAT IS HAPPENING IN THE STORY RIGHT NOW (the main roleplay, for context — the phone chat is separate):\n${tail}\n]` : '';
    } catch (e) { return ''; }
}
// rough and deliberately pessimistic: ~3 characters per token (Cyrillic is denser)

export function readBrief(raw) {
    let s = String(raw || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    try { const o = JSON.parse(s); const v = o && (o.brief || o.text || o.summary); if (typeof v === 'string') return v.trim(); } catch (e) { /* not clean JSON */ }
    const m = s.match(/"brief"\s*:\s*"((?:[^"\\]|\\.)*)"/);
    if (m) { try { return JSON.parse('"' + m[1] + '"').trim(); } catch (e) { return m[1].replace(/\\n/g, '\n').trim(); } }
    if (/^[{\[]/.test(s)) return '';
    return s.length > 40 ? s : '';
}
// a brief someone else already made of exactly this text

export function borrowedBrief(ch, text) {
    if (!ch.avatar) return '';
    try {
        const ls = extension_settings.rpg_living_scene?.briefs?.[`card:${ch.avatar}`];
        if (ls && typeof ls.text === 'string' && ls.text.trim() && ls.stamp === textHash(text)) return ls.text.trim();
        const mb = extension_settings.rpg_map_engine?.overhear?.briefs?.[`card:${ch.avatar}`];
        if (mb && typeof mb.text === 'string' && mb.text.trim() && mb.stamp === textHash(text) + ':v2') return mb.text.trim();
    } catch (e) { /* not there */ }
    return '';
}

export const briefBusy = new Map();
const briefFail = new Map();
const BRIEF_FAIL_COOLDOWN_MS = 10 * 60000;

export async function cardBrief(ch, text) {
    const key = `card:${ch.avatar || ch.name}`;
    const stamp = textHash(text);
    const own = settings.briefs[key];
    if (own && own.stamp === stamp && own.text) return own.text;
    const other = borrowedBrief(ch, text);
    if (other) return other;
    const failed = briefFail.get(key);
    if (failed && failed.stamp === stamp && Date.now() - failed.ts < BRIEF_FAIL_COOLDOWN_MS) return '';
    if (briefBusy.has(key)) return briefBusy.get(key);
    const job = (async () => {
        try {
            const v = readBrief(await callAI(BRIEF_PROMPT, `CHARACTER: ${ch.name}\n\n${text}`, { maxTokens: 2000 }));
            if (!v) {
                briefFail.set(key, { stamp, ts: Date.now() });
                console.warn('[Phone] brief: no text in the answer');
                return '';
            }
            briefFail.delete(key);
            settings.briefs[key] = { text: v, stamp, name: ch.name, date: new Date().toISOString() };
            const keys = Object.keys(settings.briefs);   // the 80 most recent cards are kept; the rest are made again when needed
            if (keys.length > 80) keys.sort((a, b) => String(settings.briefs[a].date || '').localeCompare(String(settings.briefs[b].date || ''))).slice(0, keys.length - 80).forEach(k => delete settings.briefs[k]);
            saveSettings();
            return v;
        } catch (e) {
            if (e && (e.name === 'AbortError' || e.name === 'TimeoutError')) throw e;   // ✕ pressed or no answer: the reply stops too
            briefFail.set(key, { stamp, ts: Date.now() });
            console.warn('[Phone] brief failed', e); return '';
        }
        finally { briefBusy.delete(key); }
    })();
    briefBusy.set(key, job);
    return job;
}

export async function cardOf(name, opts = {}) {
    const compact = !!(opts && opts.compact);
    const ch = characters.find(c => c.name === name);
    const unk = !ch && Object.values(settings.unknown || {}).find(u => u && (u.from || t('unk_unknown')) === name);
    if (unk) return `${name}: the sender of a message from an unknown number (${unk.kind || 'unknown'}).`;
    if (!ch) {
        const dp = diaryPersonaOf(name);   // no card, but the Diary knows them
        return dp ? `${name}: ${dp}` : `${name}: a character of this story.`;
    }
    if (settings.compress === false) {
        const parts = [ch.description, ch.personality, ch.scenario].filter(Boolean).join('\n').replace(/\s+/g, ' ');
        return `${name}: ${parts.slice(0, compact ? 550 : 1200)}`;
    }
    // description + personality are condensed the way Living Scene does it (so its brief can be shared);
    // the scenario follows, condensed on its own when it is long too
    const main = cardNorm([ch.description, ch.personality].filter(Boolean).join('\n'));
    const scen = cardNorm(ch.scenario);
    const over = settings.compressOver || 400;
    let a = main, b = scen;
    if (estTokens(main) > over) a = (await cardBrief(ch, main)) || main;   // condensing failed: the whole card, not a cut-off half
    if (scen && estTokens(scen) > over) b = (await cardBrief({ name: ch.name, avatar: ch.avatar ? ch.avatar + '#scenario' : '' }, scen)) || scen;
    let combined = [a, b].filter(Boolean).join('\n').replace(/\s+/g, ' ');
    if (compact && combined.length > 900) combined = combined.slice(0, 900).trimEnd() + '…';
    return `${name}: ${combined}`;
}

export function stripCallCues(text) {
    return String(text || '')
        .replace(/\[\s*(?:whisper\w*|laughs?|laughing|chuckl\w*|sigh\w*|shyly|softly|gasp\w*|moan\w*|groan\w*|murmur\w*|pant\w*|breathy|teasingly|nervously|hesitant)\s*\]/gi, '')
        .replace(/\(\s*\.{2,}\s*\)/g, '')
        .replace(/\(\s*…\s*\)/g, '')
        .replace(/[ \t]{2,}/g, ' ')
        .trim();
}

export function threadContext(name, limit = Math.max(2, settings.threadMemory || 24), opts = {}) {
    const raw = threadOf(name);
    if (!raw.length) return '';
    const you = name1 || 'You';
    const fmt = (m, label = '') => {
        const mr = (m.who !== 'user' && Array.isArray(m.reacts)) ? m.reacts.find(r => r && r.mine && r.e) : null;
        const reactNote = mr ? ` [${you} reacted ${mr.e}]` : '';
        return `${m.who === 'user' ? you : m.name}${label}: ${m.text}${reactNote}`;
    };

    if (opts && opts.forCall) {
        const callId = opts.callStarted || 0;
        const callLines = callId ? raw.filter(m => m.call === callId) : [];
        const preLines = raw.filter(m => m.call !== callId).slice(-6).map(m => ({
            ...m,
            text: clip(m.call ? stripCallCues(m.text) : m.text, 220),
        })).filter(m => m.text);
        const sections = [];
        if (preLines.length) {
            sections.push(`[PREVIOUS TEXT CHAT]\n${preLines.map(m => fmt(m, m.call ? ' (earlier call)' : '')).join('\n')}`);
        }
        if (callLines.length) {
            sections.push(`[CURRENT LIVE PHONE CALL — ALREADY IN PROGRESS, CONTINUE NATURALLY WITHOUT RE-GREETING]\n${callLines.slice(-limit).map(m => fmt(m)).join('\n')}`);
        }
        return sections.join('\n\n');
    }

    // Normal text chat: cap finished call bursts to last 6 lines and strip spoken cues so voice style never bleeds into texts
    const slice = raw.slice(-limit);
    const out = [];
    const callCounts = new Map();
    for (let i = slice.length - 1; i >= 0; i--) {
        const m = slice[i];
        if (m.call) {
            const cnt = callCounts.get(m.call) || 0;
            if (cnt >= 6) continue;
            callCounts.set(m.call, cnt + 1);
            const cleaned = stripCallCues(m.text);
            if (!cleaned) continue;
            out.push(fmt({ ...m, text: cleaned }, ' (earlier phone call)'));
        } else {
            out.push(fmt(m));
        }
    }
    return out.reverse().join('\n');
}

/* ============================================================
   API
   ============================================================ */
// A hung request used to leave "typing…" forever with no way out: no timeout, no
// abort, and `busy` stayed true so nothing could be sent or regenerated again.
