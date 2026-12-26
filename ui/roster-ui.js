import { characters } from '../../../../../script.js';
import { getContext } from '../../../../extensions.js';
import { escapeHtml } from '../core/utils.js';
import { GROUP_MAX, GROUP_PREFIX, activeNames, cardChar, castList, contactLabel, createGroup, currentContact, deleteGroup, groupCandidates, groupContactId, hooks, isOwnGroup, openContact, ownGroup, saveSettings, settings, statusOf, talkWord, uiState, unreadOf, updateGroup } from '../core/state.js';
import { t } from '../core/i18n.js';
import { dropImages, forgetMessages, imageUrl, imgStore, lookCfg, lookEdit, newImgKey, recognizeLook, referenceInfo, saveImage, shrinkToDataUrl } from '../features/images.js';
import { geminiSpeak, voicePin } from '../voice/voice.js';
import { UNKNOWN_AVA, avatarHtml, contactAva, groupAvaHtml } from './ui-helpers.js';
import { contactCardHtml, learnPairs, recallMoments, voiceWho } from '../features/relationships.js';
import { deleteUnknown, endCall, startCall } from '../voice/calls.js';
import { enhanceSelects } from './picks.js';

export function renderLookEditor(row, card, who) {
    if (!row) return;
    const people = [card].concat(castList(card));
    if (!people.includes(who)) who = card;
    row.dataset.who = who;
    const L = lookCfg(who);
    const hasCard = !!cardChar(who)?.avatar;
    row.innerHTML = `
        ${people.length > 1 ? `<select class="text_pole rph-look-who">${people.map(p => `<option value="${escapeHtml(p)}"${p === who ? ' selected' : ''}>${escapeHtml(p)}</option>`).join('')}</select>` : ''}
        <div class="rph-look-ref">
            <span class="rph-look-thumb"><i class="fa-solid fa-user"></i></span>
            <div class="rph-look-side">
                <small class="rph-look-src"></small>
                <div class="rph-look-btns">
                    <span class="menu_button rph-look-up">${escapeHtml(t('look_upload'))}</span>
                    ${L.refKey ? `<span class="menu_button rph-look-clear">${escapeHtml(t('look_clear'))}</span>` : ''}
                </div>
                <input type="file" class="rph-look-file" accept="image/*" style="display:none">
            </div>
        </div>
        ${hasCard ? `<label class="checkbox_label rph-look-avalabel"><input type="checkbox" class="rph-look-ava"${L.useAvatar !== false ? ' checked' : ''}><span>${escapeHtml(t('look_ava'))}</span></label>` : ''}
        <textarea class="text_pole rph-look-desc" rows="3" maxlength="600" placeholder="${escapeHtml(t('look_ph'))}">${escapeHtml(L.desc || '')}</textarea>
        <span class="menu_button rph-look-scan">${escapeHtml(t('look_scan'))}</span>`;
    // the picture that will actually be used, and where it came from
    referenceInfo(who).then(({ ref, src }) => {
        if (row.dataset.who !== who || !row.isConnected) return;
        const th = row.querySelector('.rph-look-thumb');
        if (ref && th) th.innerHTML = `<img src="${escapeHtml(ref)}" alt="">`;
        const s = row.querySelector('.rph-look-src');
        if (s) s.textContent = t('look_src_' + src);
    });
}

/* the group editor inside «Кто на связи»: a name and the members, picked as chips */

export function groupEditorHtml(id) {
    const g = id ? ownGroup(id) : null;
    const sel = g ? g.members.slice() : [];
    const cands = groupCandidates();
    sel.forEach(n => { if (!cands.includes(n)) cands.unshift(n); });   // a member whose card is gone can still be taken out
    const full = sel.length >= GROUP_MAX;
    return `<div class="rph-grp-ed" data-gid="${escapeHtml(id || '')}">
        <input type="text" class="text_pole rph-grp-name" maxlength="40" placeholder="${escapeHtml(t('grp_name_ph'))}" aria-label="${escapeHtml(t('grp_name_ph'))}" value="${escapeHtml(g ? g.name : '')}">
        <input type="text" class="text_pole rph-grp-goal" maxlength="200" placeholder="${escapeHtml(t('grp_goal_ph'))}" aria-label="${escapeHtml(t('grp_goal_ph'))}" value="${escapeHtml(g?.goal || '')}">
        <div class="rph-grp-hint" aria-live="polite">${escapeHtml(sel.length ? t('grp_picked', { k: sel.length, n: GROUP_MAX }) : t('grp_pick', { n: GROUP_MAX }))}</div>
        <div class="rph-grp-chips" role="group" aria-label="${escapeHtml(t('grp_pick', { n: GROUP_MAX }))}">
            ${cands.map(n => { const on = sel.includes(n); return `<button type="button" class="rph-grp-chip" data-n="${escapeHtml(n)}" aria-pressed="${on}"${!on && full ? ' disabled' : ''}>${avatarHtml(n)}<span>${escapeHtml(n)}</span></button>`; }).join('')}
        </div>
        <div class="rph-grp-btns">
            ${g ? `<button type="button" class="rph-gbtn danger rph-grp-del">${escapeHtml(t('grp_del'))}</button>` : ''}
            <span class="rph-grp-gap"></span>
            <button type="button" class="rph-gbtn quiet rph-grp-cancel">${escapeHtml(t('grp_cancel'))}</button>
            <button type="button" class="rph-gbtn main rph-grp-save"${sel.length < 2 ? ' disabled' : ''}>${escapeHtml(t(g ? 'grp_save' : 'grp_create'))}</button>
        </div>
    </div>`;
}
/* ============================================================
   RELATIONSHIPS (2.1.0) — the «History» tab of a contact's card.
   Without any request: when you met, how much you have written, the
   photos they sent, your calls, gifts and moments the Diary recorded,
   trust from Bonds. With a request, on a button only: «Remember» reads
   your texts for promises, firsts, confessions, quarrels, dates; «Who
   is who» says how they relate to the others on the phone (once per
   pair, kept until a card changes).
   ============================================================ */

export function groupEditorPicked(ed) { return [...ed.querySelectorAll('.rph-grp-chip[aria-pressed="true"]')].map(b => b.dataset.n); }

export function groupEditorSync(ed) {
    const k = groupEditorPicked(ed).length;
    ed.querySelectorAll('.rph-grp-chip').forEach(b => { b.disabled = b.getAttribute('aria-pressed') !== 'true' && k >= GROUP_MAX; });
    ed.querySelector('.rph-grp-save').disabled = k < 2;
    ed.querySelector('.rph-grp-hint').textContent = k ? t('grp_picked', { k, n: GROUP_MAX }) : t('grp_pick', { n: GROUP_MAX });
}


export function renderRoster() {
    const body = $('#rph-roster-body');
    if (!body.length) return;
    const ctx = getContext();
    const seen = new Set();
    const list = [];
    // characters of the open chat first, then every card the user owns
    try {
        if (ctx.groupId) {
            const g = (ctx.groups || []).find(x => String(x.id) === String(ctx.groupId));
            (g?.members || []).forEach(m => {
                const ch = characters.find(c => c.avatar === m) || characters.find(c => c.name === m);
                if (ch && !seen.has(ch.name)) { seen.add(ch.name); list.push(ch.name); }
            });
        } else if (ctx.characterId !== undefined && characters[ctx.characterId]) {
            const n = characters[ctx.characterId].name;
            if (!seen.has(n)) { seen.add(n); list.push(n); }
        }
    } catch (e) { }
    characters.forEach(c => { if (c?.name && !seen.has(c.name)) { seen.add(c.name); list.push(c.name); } });

    if (uiState.rosterDetail && !list.includes(uiState.rosterDetail) && !characters.some(c => c?.name === uiState.rosterDetail)) uiState.rosterDetail = null;
    let html;
    if (uiState.rosterDetail) html = contactCardHtml(uiState.rosterDetail);
    else {
    html = `<div class="rph-roster-title"><i class="fa-solid fa-mobile-screen-button"></i> ${t('roster')}</div>`;
    // groups: the phone's own (made here), then the open Tavern group chat
    const own = Object.keys(settings.groups).filter(isOwnGroup);
    const gid = groupContactId();
    html += `<div class="rph-sub"><span>${escapeHtml(t('grp_groups'))}</span>${uiState.rosterEdit === 'new' ? '' : `<button type="button" class="rph-grp-new"><i class="fa-solid fa-plus" aria-hidden="true"></i> ${escapeHtml(t('grp_new'))}</button>`}</div>`;
    if (uiState.rosterEdit === 'new') html += groupEditorHtml(null);
    html += own.map(id => {
        const g = ownGroup(id);
        return `<div class="rph-row group own">
            ${groupAvaHtml(id)}
            <span class="rph-row-name rph-open" data-open="${escapeHtml(id)}" title="${escapeHtml(t('open_chat'))}"><span class="rph-row-n">${escapeHtml(g.name)}${settings.active[id] && unreadOf(id) ? ` <b class="rph-unread">•</b>` : ''}</span><small>${escapeHtml(g.members.join(', '))}</small></span>
            <button type="button" class="rph-grp-edit${uiState.rosterEdit === id ? ' on' : ''}" data-gid="${escapeHtml(id)}" title="${escapeHtml(t('grp_edit'))}" aria-label="${escapeHtml(t('grp_edit'))}: ${escapeHtml(g.name)}" aria-expanded="${uiState.rosterEdit === id}"><i class="fa-solid fa-pen" aria-hidden="true"></i></button>
            <div class="rph-toggle ${settings.active[id] ? 'on' : ''}" data-name="${escapeHtml(id)}"><div class="rph-knob"></div></div>
        </div>${uiState.rosterEdit === id ? groupEditorHtml(id) : ''}`;
    }).join('');
    // BUG FIX (2.1.0): only the Tavern group that is open RIGHT NOW had a row here — a group chat put on
    // the phone earlier stayed in Messages with no switch to take it off. Every Tavern group on the phone
    // is listed now (its Tavern chat is never touched; switching it off only hides the phone thread).
    const tavernGroups = [gid, ...activeNames().filter(id => String(id).startsWith(GROUP_PREFIX))].filter((id, i, a) => id && a.indexOf(id) === i);
    html += tavernGroups.map(id => `<div class="rph-row group">
            ${groupAvaHtml(id)}
            <span class="rph-row-name rph-open" data-open="${escapeHtml(id)}" title="${escapeHtml(t('open_chat'))}"><span class="rph-row-n">${escapeHtml(contactLabel(id))}${settings.active[id] && unreadOf(id) ? ` <b class="rph-unread">•</b>` : ''}</span><small>${escapeHtml(t(id === gid ? 'grp_tavern_open' : 'grp_tavern'))}</small></span>
            <div class="rph-toggle ${settings.active[id] ? 'on' : ''}" data-name="${escapeHtml(id)}" role="switch" tabindex="0" aria-checked="${!!settings.active[id]}" aria-label="${escapeHtml(t('card_on'))}: ${escapeHtml(contactLabel(id))}"><div class="rph-knob"></div></div>
        </div>`).join('');
    // (2.1.0) unknown numbers, then blocked people — each with a way out
    const unks = Object.keys(settings.unknown).filter(id => settings.threads[id] || settings.active[id]);
    if (unks.length) html += `<div class="rph-sub"><span>${escapeHtml(t('unk_title'))}</span></div>` + unks.map(id => `<div class="rph-row">
            ${UNKNOWN_AVA}
            <span class="rph-row-name rph-open" data-open="${escapeHtml(id)}" title="${escapeHtml(t('open_chat'))}"><span class="rph-row-n">${escapeHtml(contactLabel(id))}${unreadOf(id) ? ` <b class="rph-unread">•</b>` : ''}</span><small>${escapeHtml(t('unk_kind_' + (settings.unknown[id].kind || 'hint')))}</small></span>
            <button type="button" class="rph-unk-del" data-id="${escapeHtml(id)}" title="${escapeHtml(t('unk_del'))}" aria-label="${escapeHtml(t('unk_del'))}: ${escapeHtml(contactLabel(id))}"><i class="fa-solid fa-trash" aria-hidden="true"></i></button>
        </div>`).join('');
    const blk = Object.keys(settings.blocked).filter(id => settings.blocked[id]);
    if (blk.length) html += `<div class="rph-sub"><span>${escapeHtml(t('blk_title'))}</span></div>` + blk.map(id => `<div class="rph-row">
            ${contactAva(id)}
            <span class="rph-row-name rph-open" data-open="${escapeHtml(id)}" title="${escapeHtml(t('open_chat'))}"><span class="rph-row-n">${escapeHtml(contactLabel(id))}</span><small>${escapeHtml(t('blk_state'))}</small></span>
            <button type="button" class="rph-gbtn quiet rph-blk-off" data-id="${escapeHtml(id)}">${escapeHtml(t('blk_off'))}</button>
        </div>`).join('');
    html += `<div class="rph-sub"><span>${escapeHtml(t('grp_people'))}</span></div>`;
    if (!list.length) html += `<div class="rph-hint">${t('no_chars')}</div>`;
    html += list.slice(0, 60).map(n => {
        const castN = castList(n).length;
        const sub = [settings.active[n] ? (statusOf(n) || t('card_status_on')) : t('card_status_off'), settings.hidden[n] ? t('hid_state') : '', settings.muted[n] ? t('mute_state') : '', castN ? t('card_cast_n', { n: castN }) : ''].filter(Boolean).join(' · ');
        return `
        <div class="rph-row">
            ${avatarHtml(n)}
            <span class="rph-row-name rph-open" data-open="${escapeHtml(n)}" title="${escapeHtml(t('open_chat'))}"><span class="rph-row-n">${escapeHtml(n)}${settings.active[n] && unreadOf(n) ? ` <b class="rph-unread">•</b>` : ''}</span><small>${escapeHtml(sub)}</small></span>
            <button type="button" class="rph-card-btn" data-name="${escapeHtml(n)}" title="${escapeHtml(t('card_open'))}" aria-label="${escapeHtml(t('card_open'))}: ${escapeHtml(n)}"><i class="fa-solid fa-sliders" aria-hidden="true"></i></button>
            <div class="rph-toggle ${settings.active[n] ? 'on' : ''}" data-name="${escapeHtml(n)}" role="switch" tabindex="0" aria-checked="${!!settings.active[n]}" aria-label="${escapeHtml(t('card_on'))}: ${escapeHtml(n)}"><div class="rph-knob"></div></div>
        </div>`;
    }).join('');
    const curC = currentContact();
    html += curC ? `<div class="rph-roster-actions"><button class="menu_button" id="rph-clear" data-label="${escapeHtml(t('clear_of', { name: contactLabel(curC) }))}">${escapeHtml(t('clear_of', { name: contactLabel(curC) }))}</button></div>` : '';
    }
    // OPTIMIZATION (2.0.0): switching someone on at the bottom of a long list threw the list
    // back to the top — the scroll is kept now. Handlers are delegated: one per action for
    // the whole list instead of one per row on every redraw.
    // BUG FIX (2.1.3): every redraw of the phone (the minute tick, a new message) rebuilt this list —
    // a group name being typed, the members picked, the text in a card's field were wiped. Nothing
    // changed → nothing is touched.
    if (body[0].dataset.sig === html && body[0].childElementCount) return;
    body[0].dataset.sig = html;
    const scroller = body[0].closest('.rph-appbody') || document.getElementById('rph-roster');
    const keepTop = scroller ? scroller.scrollTop : 0;
    // a redraw must not take the field out from under the player: remember where they are typing
    const act = document.activeElement;
    let typing = null;
    if (act && body[0].contains(act) && act.matches('input[type="text"], input:not([type]), textarea') && uiState.rosterDetail === uiState.rosterShown) {
        const sel = act.tagName + [...act.classList].map(c => '.' + CSS.escape(c)).join('');
        typing = { sel, i: [...body[0].querySelectorAll(sel)].indexOf(act), v: act.value, dirty: act.value !== act.defaultValue, a: act.selectionStart, b: act.selectionEnd };
    }
    body.html(html);
    enhanceSelects(body[0]);
    // (2.1.5) the card slides in when it is opened — not again on every tab or field change
    if (uiState.rosterDetail && uiState.rosterDetail !== uiState.rosterShown) {
        clearTimeout(uiState.rosterSlideTimer);
        body[0].classList.remove('rph-roster-slide-back');
        body[0].querySelector('.rph-card')?.classList.add('enter');
    }
    if (!uiState.rosterDetail && uiState.rosterSlideBack) {
        uiState.rosterSlideBack = false;
        clearTimeout(uiState.rosterSlideTimer);
        if (body[0].classList.contains('rph-roster-slide-back')) {
            body[0].classList.remove('rph-roster-slide-back');
            void body[0].offsetWidth;
        }
        body[0].classList.add('rph-roster-slide-back');
        uiState.rosterSlideTimer = setTimeout(() => body[0].classList.remove('rph-roster-slide-back'), 230);
    }
    uiState.rosterShown = uiState.rosterDetail;
    if (scroller) scroller.scrollTop = keepTop;
    if (uiState.rosterDetail) { const lr = body[0].querySelector('.rph-lookrow'); if (lr) { renderLookEditor(lr, uiState.rosterDetail, uiState.rosterDetail); enhanceSelects(lr); } body[0].querySelectorAll('img.rph-img[data-key]:not([src])').forEach(async im => { const u = await imageUrl(im.dataset.key); if (u && im.isConnected) im.src = u; }); }
    if (typing) {
        const el = body[0].querySelectorAll(typing.sel)[typing.i];
        if (el) {
            if (typing.dirty) { el.value = typing.v; el.addEventListener('blur', () => $(el).trigger('change'), { once: true }); }
            el.focus({ preventScroll: true });
            try { el.setSelectionRange(typing.a, typing.b); } catch (e) { /* not a text field */ }
        }
    }
    if (body[0].dataset.wired) return;
    body[0].dataset.wired = '1';

    /* own group chats: new, edit, members, save, delete */
    const closeEditor = () => { uiState.rosterEdit = null; renderRoster(); };
    /* a contact's own page: what each field does, said in words */
    body.on('change.rph', '.rph-voice-who', function () { voiceWho[String(this.closest('.rph-card-voice').dataset.card)] = String(this.value); renderRoster(); });
    body.on('input.rph', '.rph-talk', function () { const v = Math.max(0, Math.min(100, Number(this.value) || 0)); const w = this.parentElement.querySelector('.rph-talk-v'); if (w) w.textContent = talkWord(v); });
    body.on('change.rph', '.rph-talk', function () { const who = String(this.dataset.who || ''); if (!who || ['__proto__', 'constructor', 'prototype'].includes(who)) return; const v = Math.max(0, Math.min(100, Number(this.value) || 0)); if (v === 50) delete settings.talk[who]; else settings.talk[who] = v; saveSettings(); });
    body.on('change.rph', '.rph-voice-sel', function () {
        const n = String(this.closest('.rph-card-voice').dataset.name);
        if (!this.value) delete settings.voices[n]; else settings.voices[n] = Object.assign({}, settings.voices[n], { voice: this.value });
        saveSettings(); renderRoster();
    });
    body.on('change.rph', '.rph-voice-manner', function () {
        const box = this.closest('.rph-card-voice'), n = String(box.dataset.name);
        if (!settings.voices[n]) return;
        if (this.value === 'own') { box.querySelector('.rph-voice-own').hidden = false; box.querySelector('.rph-voice-own').focus(); return; }
        settings.voices[n].manner = this.value; box.querySelector('.rph-voice-own').hidden = true; saveSettings();
    });
    body.on('keydown.rph', '.rph-voice-own', e => e.stopPropagation());
    body.on('change.rph', '.rph-voice-own', function () {
        const n = String(this.closest('.rph-card-voice').dataset.name);
        if (!settings.voices[n]) return;
        settings.voices[n].manner = String(this.value).replace(/[\r\n]+/g, ' ').trim().slice(0, 200);
        saveSettings();
    });
    body.on('click.rph', '.rph-voice-try', async function () {
        const n = String(this.closest('.rph-card-voice').dataset.name);
        const pin = voicePin(n); if (!pin || this.disabled) return;
        this.disabled = true;
        try { await geminiSpeak(pin, t('voice_sample', { name: n })); }
        catch (e) { toastr.warning(t('voice_err', { m: String(e.message || e).slice(0, 160) })); }
        finally { this.disabled = false; }
    });
    body.on('click.rph', '.rph-mute-tg', function () {
        const id = String(this.dataset.id);
        const nowMuted = !settings.muted[id];
        if (nowMuted) {
            settings.muted[id] = true;
            const v = (settings.invites || {})[id];
            if (v && v.state === 'open') delete settings.invites[id];
        } else {
            delete settings.muted[id];
        }
        saveSettings();
        uiState.lastTabSig = '';
        if (uiState.rosterDetail === id) {
            this.setAttribute('aria-pressed', String(nowMuted));
            this.innerHTML = `<i class="fa-solid ${nowMuted ? 'fa-bell' : 'fa-bell-slash'}" aria-hidden="true"></i> ${escapeHtml(t(nowMuted ? 'mute_off' : 'mute_on'))}`;
            if (settings.phoneView !== 'contacts') ((...a) => hooks.onRenderBubbles?.(...a))();
        } else {
            renderRoster();
            ((...a) => hooks.onRenderBubbles?.(...a))();
        }
        ((...a) => hooks.onRenderButton?.(...a))();
    });
    body.on('click.rph', '.rph-hide-tg', function () {
        const id = String(this.dataset.id);
        const nowHidden = !settings.hidden[id];
        if (nowHidden) settings.hidden[id] = true; else delete settings.hidden[id];
        saveSettings();
        uiState.lastTabSig = '';
        if (uiState.rosterDetail === id) {
            this.setAttribute('aria-pressed', String(nowHidden));
            this.textContent = t(nowHidden ? 'hid_off' : 'hid_on');
            if (settings.phoneView !== 'contacts') ((...a) => hooks.onRenderBubbles?.(...a))();
        } else {
            renderRoster();
            ((...a) => hooks.onRenderBubbles?.(...a))();
        }
    });
    body.on('click.rph', '.rph-blk-tg, .rph-blk-off', function (e) {
        e.stopPropagation();
        const id = String(this.dataset.id);
        const nowBlk = !settings.blocked[id];
        if (nowBlk) {
            settings.blocked[id] = true;
            if (uiState.call && uiState.call.id === id) endCall();
        } else {
            delete settings.blocked[id];
        }
        saveSettings();
        uiState.lastTabSig = '';
        if (uiState.rosterDetail === id && this.classList.contains('rph-blk-tg')) {
            this.setAttribute('aria-pressed', String(nowBlk));
            this.textContent = t(nowBlk ? 'blk_off' : 'blk_on');
            if (settings.phoneView !== 'contacts') ((...a) => hooks.onRenderBubbles?.(...a))();
        } else {
            renderRoster();
            ((...a) => hooks.onRenderBubbles?.(...a))();
        }
        ((...a) => hooks.onRenderButton?.(...a))();
    });
    body.on('click.rph', '.rph-card-clear', function (e) {
        e.stopPropagation();
        const id = String(this.dataset.id);
        if (!this.classList.contains('armed')) {
            this.classList.add('armed');
            this.innerHTML = `<i class="fa-solid fa-broom" aria-hidden="true"></i> ${escapeHtml(t('card_clear_sure'))}`;
            clearTimeout(this._disarm);
            this._disarm = setTimeout(() => {
                if (this.isConnected) {
                    this.classList.remove('armed');
                    this.innerHTML = `<i class="fa-solid fa-broom" aria-hidden="true"></i> ${escapeHtml(t('card_clear'))}`;
                }
            }, 3000);
            return;
        }
        clearTimeout(this._disarm);
        this.classList.remove('armed');
        this.innerHTML = `<i class="fa-solid fa-broom" aria-hidden="true"></i> ${escapeHtml(t('card_clear'))}`;
        forgetMessages(settings.threads[id]);
        settings.threads[id] = [];
        settings.state[id] = { lastInitiative: 0, todayCount: 0, dayStamp: '', ignored: 0 };
        delete settings.unread[id];
        uiState.msgNodesByChat?.delete(id);
        uiState.unreadMark = null;
        saveSettings();
        uiState.scrollOffset = 0;
        ((...a) => hooks.onRenderBubbles?.(...a))(true);
        ((...a) => hooks.onRenderButton?.(...a))();
        toastr.info(t('cleared'));
    });
    body.on('click.rph', '.rph-unk-del', function (e) {
        e.stopPropagation();
        if (!this.classList.contains('armed')) { this.classList.add('armed'); this.title = t('grp_del_sure'); clearTimeout(this._d); this._d = setTimeout(() => { if (this.isConnected) { this.classList.remove('armed'); this.title = t('unk_del'); } }, 3000); return; }
        deleteUnknown(String(this.dataset.id)); renderRoster(); ((...a) => hooks.onRenderBubbles?.(...a))(); ((...a) => hooks.onRenderButton?.(...a))();
    });
    body.on('click.rph', '.rph-card-tab', function () { uiState.rosterTab = this.dataset.tab; renderRoster(); if (uiState.kbNav) body.find(`.rph-card-tab[data-tab="${uiState.rosterTab}"]`).trigger('focus'); });
    body.on('click.rph', '.rph-rel-recall', function () { recallMoments(String(this.dataset.name)); });
    body.on('click.rph', '.rph-rel-pairs', function () { learnPairs(String(this.dataset.name)); });
    body.on('click.rph', '.rph-card-btn', function (e) { e.stopPropagation(); body[0].dataset.sig = ''; uiState.rosterEdit = null; uiState.rosterTab = 'history'; uiState.rosterDetail = String(this.dataset.name); renderRoster(); if (uiState.kbNav) body.find('.rph-card-back, .rph-card-tab[aria-selected="true"]').first().trigger('focus'); });
    body.on('click.rph', '.rph-card-back', function () { const n = uiState.rosterDetail; body[0].dataset.sig = ''; uiState.rosterSlideBack = true; uiState.rosterDetail = null; renderRoster(); if (uiState.kbNav) body.find(`.rph-card-btn[data-name="${CSS.escape(n || '')}"]`).trigger('focus'); });
    body.on('click.rph', '.rph-card-call', function () { const n = String(this.dataset.name); settings.active[n] = true; uiState.rosterDetail = null; if (!startCall(n, 'out')) toastr.info(t('call_busy')); renderRoster(); });
    body.on('click.rph', '.rph-card-write', function () { const n = String(this.dataset.name); settings.active[n] = true; uiState.rosterDetail = null; $('#rph-roster').removeClass('visible'); openContact(n); renderRoster(); });
    body.on('keydown.rph', '.rph-toggle', function (e) { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); $(this).trigger('click'); } });
    body.on('keydown.rph', '.rph-card', function (e) { if (e.key === 'Escape' && !e.target.closest('input, textarea, select')) { e.preventDefault(); e.stopPropagation(); $(this).find('.rph-card-back').trigger('click'); } });
    body.on('click.rph', '.rph-grp-new', () => { uiState.rosterEdit = 'new'; renderRoster(); body.find('.rph-grp-name').trigger('focus'); });
    body.on('click.rph', '.rph-grp-edit', function (e) {
        e.stopPropagation();
        const id = String(this.dataset.gid);
        uiState.rosterEdit = uiState.rosterEdit === id ? null : id;
        renderRoster();
        if (uiState.rosterEdit) body.find('.rph-grp-name').trigger('focus');
    });
    body.on('click.rph', '.rph-grp-chip', function () {
        if (this.disabled) return;
        this.setAttribute('aria-pressed', String(this.getAttribute('aria-pressed') !== 'true'));
        groupEditorSync(this.closest('.rph-grp-ed'));
    });
    body.on('click.rph', '.rph-grp-cancel', closeEditor);
    body.on('keydown.rph', '.rph-grp-ed', function (e) {
        e.stopPropagation();          // Tavern's own hotkeys stay out of the name field
        if (e.key === 'Escape') { e.preventDefault(); closeEditor(); }
        else if (e.key === 'Enter' && e.target.classList.contains('rph-grp-name')) { e.preventDefault(); $(this).find('.rph-grp-save').trigger('click'); }
    });
    body.on('click.rph', '.rph-grp-save', function () {
        const ed = this.closest('.rph-grp-ed');
        const id = ed.dataset.gid, name = ed.querySelector('.rph-grp-name').value, goal = ed.querySelector('.rph-grp-goal')?.value || '', picked = groupEditorPicked(ed);
        if (picked.length < 2) { toastr.info(t('grp_need2')); return; }
        if (id) { updateGroup(id, name, picked, goal); uiState.lastSig = ''; uiState.lastTabSig = ''; }
        else { const nid = createGroup(name, picked, goal); if (nid) { uiState.rosterEdit = null; $('#rph-roster').removeClass('visible'); openContact(nid); renderRoster(); return; } }
        uiState.rosterEdit = null;
        saveSettings(); renderRoster(); ((...a) => hooks.onRenderBubbles?.(...a))(true);
    });
    // two presses: the first arms the button for 3 s, the second deletes the group with its messages
    body.on('click.rph', '.rph-grp-del', function () {
        const id = this.closest('.rph-grp-ed').dataset.gid;
        if (!this.classList.contains('armed')) {
            this.classList.add('armed'); this.textContent = t('grp_del_sure');
            clearTimeout(this._disarm);
            this._disarm = setTimeout(() => { if (this.isConnected) { this.classList.remove('armed'); this.textContent = t('grp_del'); } }, 3000);
            return;
        }
        clearTimeout(this._disarm);
        const name = contactLabel(id);
        deleteGroup(id);
        uiState.rosterEdit = null;
        renderRoster(); ((...a) => hooks.onRenderBubbles?.(...a))(true); ((...a) => hooks.onRenderButton?.(...a))();
        toastr.info(t('grp_deleted', { name }));
    });

    body.on('click.rph', '.rph-toggle', function () {
        const n = $(this).data('name');
        settings.active[n] = !settings.active[n];
        if (!settings.active[n]) { delete settings.active[n]; if (settings.current === n) settings.current = ''; }
        else settings.current = n;      // switching someone on opens their thread
        saveSettings();
        uiState.scrollOffset = 0;
        renderRoster(); ((...a) => hooks.onRenderBubbles?.(...a))();
        if (uiState.kbNav) body.find(`.rph-toggle[data-name="${CSS.escape(String(n))}"]`).trigger('focus');
    });
    body.on('click.rph', '.rph-cast-btn', function (e) {
        e.stopPropagation();
        const row = body.find(`.rph-castrow[data-name="${CSS.escape(String($(this).data('name')))}"]`);
        row.toggle();
        if (row.is(':visible')) row.find('input').trigger('focus');
    });
    body.on('keydown.rph', '.rph-cast-in', e => e.stopPropagation());
    body.on('change.rph', '.rph-alias-in', function (e) {
        e.stopImmediatePropagation();           // not the cast list
        const n = String($(this).closest('.rph-castrow').data('name'));
        // "Алекс, Ал, Марк = Mark" — tidied; the card's own name is not an alias of itself
        const v = String($(this).val()).split(/[,;\n]/).map(x => {
            const i = x.indexOf('=');
            if (i < 0) return x.trim().slice(0, 32);
            const a = x.slice(0, i).trim().slice(0, 32), b = x.slice(i + 1).trim().slice(0, 32);
            return a && b ? `${a} = ${b}` : '';
        }).filter(x => x && x.split(' = ')[0].toLowerCase() !== n.toLowerCase()).slice(0, 20).join(', ');
        if (v) settings.aliases[n] = v; else delete settings.aliases[n];
        $(this).val(v);
        saveSettings();
        setTimeout(() => { uiState.lastSig = ''; hooks.onRenderBubbles?.(); }, 0);
    });
    body.on('change.rph', '.rph-cast-in:not(.rph-alias-in)', function () {
        const n = String($(this).closest('.rph-castrow').data('name'));
        const v = String($(this).val()).split(/[,;\n]/).map(x => x.trim().slice(0, 32)).filter(Boolean).slice(0, 20).join(', ');
        if (v) settings.cast[n] = v; else delete settings.cast[n];
        $(this).val(v);
        saveSettings();
        const b = body.find(`.rph-cast-btn[data-name="${CSS.escape(n)}"]`);
        const k = v ? v.split(', ').length : 0;
        b.toggleClass('has', !!k).html(k ? `<b>${k}</b>` : '');
        setTimeout(() => { uiState.lastSig = ''; hooks.onRenderBubbles?.(); }, 0);
    });
    /* «Внешность для фото»: one card, and the people living inside it */
    body.on('click.rph', '.rph-look-btn', function (e) {
        e.stopPropagation();
        const card = String($(this).data('name'));
        const row = body.find(`.rph-lookrow[data-name="${CSS.escape(card)}"]`);
        if (row.is(':visible')) { row.hide(); return; }
        renderLookEditor(row[0], card, card);
        enhanceSelects(row[0]);
        row.show();
    });
    body.on('change.rph', '.rph-look-who', function () {
        const row = this.closest('.rph-lookrow');
        renderLookEditor(row, row.dataset.name, String(this.value));
        enhanceSelects(row);
    });
    body.on('keydown.rph', '.rph-look-desc', e => e.stopPropagation());
    body.on('change.rph', '.rph-look-desc', function () {
        const who = this.closest('.rph-lookrow').dataset.who;
        lookEdit(who).desc = String(this.value).slice(0, 600);
        saveSettings();
    });
    body.on('change.rph', '.rph-look-ava', function () {
        const row = this.closest('.rph-lookrow');
        lookEdit(row.dataset.who).useAvatar = this.checked;
        saveSettings();
        renderLookEditor(row, row.dataset.name, row.dataset.who);
        enhanceSelects(row);
    });
    body.on('click.rph', '.rph-look-up', function () { this.closest('.rph-lookrow').querySelector('.rph-look-file').click(); });
    body.on('change.rph', '.rph-look-file', async function () {
        const row = this.closest('.rph-lookrow');
        const f = this.files && this.files[0];
        this.value = '';
        if (!f || !/^image\//.test(f.type || '')) return;
        const u = URL.createObjectURL(f);
        const data = await shrinkToDataUrl(u);
        URL.revokeObjectURL(u);
        if (!data) { toastr.warning(t('err')); return; }
        const L = lookEdit(row.dataset.who);
        const ref = await saveImage(data, 'ref');
        if (!ref) { toastr.warning(t('wall_nostore')); return; }
        if (L.refKey && L.refKey !== ref) dropImages([L.refKey]);
        L.refKey = ref;
        saveSettings();
        renderLookEditor(row, row.dataset.name, row.dataset.who);
        enhanceSelects(row);
    });
    body.on('click.rph', '.rph-look-clear', function () {
        const row = this.closest('.rph-lookrow');
        const L = lookEdit(row.dataset.who);
        if (L.refKey) dropImages([L.refKey]);
        L.refKey = '';
        saveSettings();
        renderLookEditor(row, row.dataset.name, row.dataset.who);
        enhanceSelects(row);
    });
    body.on('click.rph', '.rph-look-scan', async function () {
        const btn = this, row = this.closest('.rph-lookrow');
        if (btn.classList.contains('busy')) return;
        const { ref } = await referenceInfo(row.dataset.who);
        if (!ref) { toastr.info(t('look_noref')); return; }
        btn.classList.add('busy'); btn.textContent = t('look_scanning');
        try {
            const tags = await recognizeLook(ref);
            lookEdit(row.dataset.who).desc = tags.slice(0, 600);
            saveSettings();
        } catch (e) { toastr.warning(t('look_err', { m: e.message || '' })); }
        if (row.isConnected) renderLookEditor(row, row.dataset.name, row.dataset.who);
    });
    body.on('click.rph', '.rph-open', function () {
        const id = $(this).data('open');
        if (!settings.active[id]) { settings.active[id] = true; }
        openContact(id);
        renderRoster();
    });
    // two presses: the first arms the button for 3 s, the second wipes — one stray
    // click used to erase a whole conversation with no way back
    body.on('click.rph', '#rph-clear', function () {
        const cur = currentContact();
        if (!cur) return;
        if (!this.classList.contains('armed')) {
            this.classList.add('armed');
            this.textContent = t('clear_confirm', { name: contactLabel(cur) });
            clearTimeout(this._disarm);
            this._disarm = setTimeout(() => { this.classList.remove('armed'); this.textContent = this.dataset.label || t('clear'); }, 3000);
            return;
        }
        clearTimeout(this._disarm);
        this.classList.remove('armed'); this.textContent = this.dataset.label || t('clear');
        forgetMessages(settings.threads[cur]);
        settings.threads[cur] = [];
        settings.state[cur] = { lastInitiative: 0, todayCount: 0, dayStamp: '', ignored: 0 };
        delete settings.unread[cur];
        saveSettings(); uiState.scrollOffset = 0; ((...a) => hooks.onRenderBubbles?.(...a))(true);
        toastr.info(t('cleared'));
    });
}

/* ============================================================
   SETTINGS DRAWER
   ============================================================ */
