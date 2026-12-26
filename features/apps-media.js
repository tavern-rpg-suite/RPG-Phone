import { name1 } from '../../../../../script.js';
import { BIRTHDAY_PROMPT, MAIL_PROMPT, SONGS_PROMPT } from '../core/prompts.js';
import { cardNorm, cleanLine, clip, escapeHtml, readJsonLoose, rng, seedOf, textHash, ymd } from '../core/utils.js';
import { MAIL_KINDS, cardChar, classify, contactLabel, contactList, contactMembers, conversations, feedStore, hooks, isPhoneSkin, isStoredImg, mapBridge, notify, openContact, phonePeople, pushRaw, saveSettings, settings, storyEvent, storyWorld, stripNamePrefix, timeContext, uiState, whenShort, worldLine } from '../core/state.js';
import { genLang, t } from '../core/i18n.js';
import { apiKey } from '../core/api.js';
import { cardOf, diaryBlock, mainChatContext } from '../core/diary-bridge.js';
import { cardFor, dropImages, imageUrl, preloadImageKeys } from './images.js';
import { avatarHtml, imgTag } from '../ui/ui-helpers.js';
import { enhanceSelects } from '../ui/picks.js';
import { feedCall } from './feed.js';

export function galleryItems() {
    const out = [];
    for (const id of Object.keys(settings.threads || {})) {
        for (const m of settings.threads[id] || []) {
            const key = m.who === 'char' ? m.gen : m.imgKey;
            if (!isStoredImg(key)) continue;
            const k = classify(m.text);
            out.push({ key, who: m.who === 'user' ? (name1 || t('pv_you')) : m.name, mine: m.who === 'user', ts: m.ts, caption: k.caption || stripNamePrefix(k.text || '', m.name), where: id, src: 'chat' });
        }
    }
    for (const x of feedStore().posts) if (x.imgKey) out.push({ key: x.imgKey, who: x.author, ts: x.ts, caption: x.photo || x.text, where: '', src: 'feed', post: x.id });
    return out.sort((a, b) => b.ts - a.ts);
}

export function galleryDelete(key) {
    for (const id of Object.keys(settings.threads || {})) for (const m of settings.threads[id] || []) {
        if (m.gen === key) delete m.gen;
        if (m.imgKey === key) delete m.imgKey;
    }
    for (const x of feedStore().posts) if (x.imgKey === key) delete x.imgKey;
    delete settings.favs[key];
    dropImages([key]);
    uiState.genRev++; uiState.lastSig = '';
    saveSettings();
}

export function renderGalleryApp(box) {
    const all = galleryItems();
    const people = [...new Set(all.map(x => x.who))];
    if (uiState.galFilter && uiState.galFilter !== '*' && !people.includes(uiState.galFilter)) uiState.galFilter = '';
    const list = all.filter(x => !uiState.galFilter || (uiState.galFilter === '*' ? settings.favs[x.key] : x.who === uiState.galFilter));
    const open = uiState.galOpen ? all.find(x => x.key === uiState.galOpen) : null;
    if (uiState.galOpen && !open) uiState.galOpen = '';
    const chip = (v, label) => `<button type="button" class="rph-gal-chip" data-gal="filter" data-v="${escapeHtml(v)}" aria-pressed="${uiState.galFilter === v}">${label}</button>`;
    const baseHtml = `<div class="rph-apphead gallery"><button type="button" class="rph-tbtn" data-act="home" aria-label="${escapeHtml(t('lk_home'))}" data-focus><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button><b>${escapeHtml(t('app_gallery'))}</b><span class="rph-tbtn-gap"></span></div>
        <div class="rph-appbody rph-gal">
            ${all.length ? `<div class="rph-gal-chips">${chip('', escapeHtml(t('gal_all')))}${chip('*', `<i class="fa-solid fa-star" aria-hidden="true"></i> ${escapeHtml(t('gal_favs'))}`)}${people.map(p => chip(p, escapeHtml(p))).join('')}</div>` : ''}
            ${list.length ? `<div class="rph-gal-grid">${list.map(x => `<button type="button" class="rph-gal-cell" data-gal="open" data-key="${escapeHtml(x.key)}" aria-label="${escapeHtml(t('gal_open', { name: x.who }))}">${imgTag(x.key)}${settings.favs[x.key] ? '<i class="fa-solid fa-star rph-gal-star" aria-hidden="true"></i>' : ''}</button>`).join('')}</div>`
            : `<div class="rph-fd-off"><i class="fa-solid fa-images" aria-hidden="true"></i><p>${escapeHtml(t(all.length ? 'gal_none_here' : 'gal_empty'))}</p></div>`}
        </div>`;

    let view = box.querySelector('.rph-gal-view');
    if (box.dataset.gridSig !== baseHtml) {
        const sc = box.querySelector('.rph-appbody'); const top = sc ? sc.scrollTop : 0;
        const keepChipsLeft = box.querySelector('.rph-gal-chips')?.scrollLeft || 0;
        // Detach existing open viewer so updating grid/fav badges never unmounts or replays animation
        const keptView = (open && view) ? view : null;
        if (keptView) keptView.remove();
        box.innerHTML = baseHtml;
        box.dataset.gridSig = baseHtml;
        if (keptView) box.appendChild(keptView);
        view = keptView;
        const nsc = box.querySelector('.rph-appbody'); if (nsc) nsc.scrollTop = top;
        const nc = box.querySelector('.rph-gal-chips'); if (nc && keepChipsLeft) nc.scrollLeft = keepChipsLeft;
        box.querySelectorAll('.rph-gal-grid img.rph-img[data-key]:not([src])').forEach(async im => { const u = await imageUrl(im.dataset.key); if (u && im.isConnected) im.src = u; });
    }

    if (!open) {
        if (view) view.remove();
        if (uiState.galLast) {
            box.querySelector(`.rph-gal-cell[data-key="${CSS.escape(uiState.galLast)}"]`)?.focus({ preventScroll: true });
            uiState.galLast = '';
        }
        return;
    }

    const viewInner = `<div class="rph-gal-top"><button type="button" class="rph-tbtn" data-gal="close" aria-label="${escapeHtml(t('gal_close'))}" data-focus><i class="fa-solid fa-xmark" aria-hidden="true"></i></button><span><b>${escapeHtml(open.who)}</b><small>${escapeHtml(whenShort(open.ts))}${open.src === 'feed' ? ' · ' + escapeHtml(t('app_feed')) : ''}</small></span></div>
            <div class="rph-gal-pic">${imgTag(open.key)}</div>
            ${open.caption ? `<p class="rph-gal-cap">${escapeHtml(String(open.caption).slice(0, 300))}</p>` : ''}
            <div class="rph-gal-acts">
                <button type="button" class="rph-gal-act" data-gal="prev" aria-label="${escapeHtml(t('gal_prev'))}"><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button>
                <button type="button" class="rph-gal-act${settings.favs[open.key] ? ' on' : ''}" data-gal="fav" aria-pressed="${!!settings.favs[open.key]}" aria-label="${escapeHtml(t('gal_fav'))}"><i class="fa-solid fa-star" aria-hidden="true"></i></button>
                ${open.where ? `<button type="button" class="rph-gal-act" data-gal="chat" aria-label="${escapeHtml(t('gal_chat'))}"><i class="fa-solid fa-comment" aria-hidden="true"></i></button>` : ''}
                <button type="button" class="rph-gal-act danger" data-gal="del" aria-label="${escapeHtml(t('gal_del'))}"><i class="fa-solid fa-trash" aria-hidden="true"></i></button>
                <button type="button" class="rph-gal-act" data-gal="next" aria-label="${escapeHtml(t('gal_next'))}"><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>
            </div>`;

    const isNewView = !view;
    if (!view) {
        view = document.createElement('div');
        view.className = 'rph-gal-view enter';
        view.setAttribute('role', 'dialog');
        view.setAttribute('aria-modal', 'true');
        view.tabIndex = -1;
        view.addEventListener('animationend', () => view.classList.remove('enter'), { once: true });
        setTimeout(() => { if (view.isConnected) view.classList.remove('enter'); }, 260);
        box.appendChild(view);
    }
    view.setAttribute('aria-label', t('gal_open', { name: open.who }));
    if (view.dataset.sig !== viewInner) {
        view.innerHTML = viewInner;
        view.dataset.sig = viewInner;
        view.querySelectorAll('img.rph-img[data-key]:not([src])').forEach(async im => { const u = await imageUrl(im.dataset.key); if (u && im.isConnected) im.src = u; });
    }
    if (isNewView) view.focus({ preventScroll: true });

    // Preload immediate neighbors so flipping prev/next is instant
    const idx = list.findIndex(x => x.key === open.key);
    if (idx >= 0 && list.length > 1) {
        const neighbors = [list[(idx + 1) % list.length]?.key, list[(idx - 1 + list.length) % list.length]?.key].filter(Boolean);
        preloadImageKeys(neighbors);
    }
}

export function onGalleryClick(e) {
    const el = e.target.closest('[data-gal]');
    if (!el) return;
    const a = el.dataset.gal;
    const all = galleryItems();
    const list = all.filter(x => !uiState.galFilter || (uiState.galFilter === '*' ? settings.favs[x.key] : x.who === uiState.galFilter));
    if (a === 'filter') { uiState.galFilter = el.dataset.v; }
    else if (a === 'open') { uiState.galOpen = el.dataset.key; }
    else if (a === 'close') { uiState.galLast = uiState.galOpen; uiState.galOpen = ''; }
    else if (a === 'prev' || a === 'next') { const i = list.findIndex(x => x.key === uiState.galOpen); if (i >= 0 && list.length > 1) uiState.galOpen = list[(i + (a === 'next' ? 1 : -1) + list.length) % list.length].key; }
    else if (a === 'fav') { if (settings.favs[uiState.galOpen]) delete settings.favs[uiState.galOpen]; else settings.favs[uiState.galOpen] = true; saveSettings(); }
    else if (a === 'chat') { const it = all.find(x => x.key === uiState.galOpen); uiState.galOpen = ''; if (it && it.where) { openContact(it.where); return; } }
    else if (a === 'del') {
        if (!el.classList.contains('armed')) { el.classList.add('armed'); el.setAttribute('aria-label', t('grp_del_sure')); clearTimeout(el._d); el._d = setTimeout(() => { if (el.isConnected) { el.classList.remove('armed'); el.setAttribute('aria-label', t('gal_del')); } }, 3000); return; }
        const i = list.findIndex(x => x.key === uiState.galOpen);
        galleryDelete(uiState.galOpen);
        const rest = list.filter(x => x.key !== uiState.galOpen);
        uiState.galOpen = rest.length ? rest[Math.min(i, rest.length - 1)].key : '';
    }
    ((...a) => hooks.onRenderBubbles?.(...a))();
}

/* ============================================================
   CALENDAR (2.1.0). The month, today, the story's own date (Scene
   Card), the story's event, your reminders (add, change, delete — they
   ring at their time) and birthdays. A birthday is looked for in a
   card on a button, one request per card, kept until the card changes;
   a card that does not say leaves it empty.
   ============================================================ */

export const MONTHS_RU = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

export function cardStamp(n) { const ch = cardChar(n); return ch ? textHash((ch.description || '') + '|' + (ch.personality || '')) : ''; }
// "12 March", "March 12", "12.03", "03/12" (day first when ambiguous) → { day, month }

export function parseBirthday(raw) {
    const s = String(raw || '').toLowerCase().trim();
    if (!s) return null;
    const EN = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
    const RU = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
    let month = -1;
    EN.forEach((m, i) => { if (month < 0 && new RegExp('\\b' + m).test(s)) month = i; });
    RU.forEach((m, i) => { if (month < 0 && s.includes(m)) month = i; });
    if (month < 0 && s.includes('май')) month = 4;
    const nums = (s.match(/\d{1,4}/g) || []).map(Number).filter(n => n < 1000);
    let day = 0;
    if (month >= 0) day = nums.find(n => n >= 1 && n <= 31) || 0;
    else if (nums.length >= 2) { day = nums[0]; month = nums[1] - 1; if (day <= 12 && month > 11) { const t2 = day; day = month + 1; month = t2 - 1; } }
    if (month < 0 || month > 11 || day < 1 || day > 31) return null;
    return { day, month: month + 1 };
}

export async function findBirthdays() {
    if (uiState.calBusy) return;
    if (!apiKey()) { toastr.warning(t('nokey')); return; }
    const todo = phonePeople().filter(n => cardChar(n) && settings.birthdays[n]?.stamp !== cardStamp(n)).slice(0, 8);
    if (!todo.length) { toastr.info(t('cal_bd_done')); return; }
    uiState.calBusy = true; ((...a) => hooks.onRenderBubbles?.(...a))();
    let found = 0;
    try {
        for (const n of todo) {
            const data = readJsonLoose(await feedCall(BIRTHDAY_PROMPT, `CHARACTER: ${n}\n\n${cardNorm([cardChar(n).description, cardChar(n).personality].filter(Boolean).join('\n'))}`));
            const bd = parseBirthday(data && data.birthday);
            settings.birthdays[n] = bd ? { day: bd.day, month: bd.month, stamp: cardStamp(n) } : { day: 0, month: 0, stamp: cardStamp(n) };
            if (bd) found++;
            saveSettings(); ((...a) => hooks.onRenderBubbles?.(...a))();
        }
        toastr.info(t('cal_bd_found', { n: found }));
    } catch (e) { toastr.warning(e && e.name === 'TimeoutError' ? t('timeout') : t('err')); console.warn('[Phone] birthdays failed', e); }
    finally { uiState.calBusy = false; ((...a) => hooks.onRenderBubbles?.(...a))(); }
}

export function fmtDayMonth(day, month) { return settings.language === 'en' ? new Date(2000, month - 1, day).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }) : `${day} ${MONTHS_RU[month - 1]}`; }

export function nextBirthday(b) { const now = new Date(); let d = new Date(now.getFullYear(), b.month - 1, b.day); if (ymd(d) < ymd(now)) d = new Date(now.getFullYear() + 1, b.month - 1, b.day); return d; }
// what is coming: reminders from today on, the year's birthdays — soonest first

export function calUpcoming() {
    const today = ymd(new Date());
    const items = settings.reminders.filter(r => r.date >= today).map(r => ({ kind: 'rem', date: r.date, time: r.time || '', text: r.text, id: r.id }));
    for (const n of Object.keys(settings.birthdays)) { const b = settings.birthdays[n]; if (b && b.day) items.push({ kind: 'bd', date: ymd(nextBirthday(b)), time: '', text: t('cal_bd_of', { name: n }), who: n }); }
    return items.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
}

export function remindersTick() {
    if (!settings.enabled) return;
    const now = new Date(), today = ymd(now), hm = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
    let changed = false;
    for (const r of settings.reminders) {
        if (r.fired) continue;
        if (r.date < today || (r.date === today && (!r.time || r.time <= hm))) { r.fired = true; r.unseen = true; changed = true; notify(t('app_calendar'), r.text, null); }
    }
    for (const n of Object.keys(settings.birthdays)) {
        const b = settings.birthdays[n];
        if (b && b.day && b.day === now.getDate() && b.month === now.getMonth() + 1 && b.rang !== today) { b.rang = today; b.unseen = true; changed = true; notify(n, t('cal_bd_today', { name: n }), null); }
    }
    if (changed) { saveSettings(); ((...a) => hooks.onRenderBubbles?.(...a))(); ((...a) => hooks.onRenderButton?.(...a))(); }
}

export function renderCalendarApp(box) {
    const now = new Date();
    if (!uiState.calMonth) uiState.calMonth = { y: now.getFullYear(), m: now.getMonth() };
    const first = new Date(uiState.calMonth.y, uiState.calMonth.m, 1);
    const days = new Date(uiState.calMonth.y, uiState.calMonth.m + 1, 0).getDate();
    const lead = (first.getDay() + 6) % 7;   // weeks start on Monday
    const loc = settings.language === 'en' ? 'en-GB' : 'ru-RU';
    const title = first.toLocaleDateString(loc, { month: 'long', year: 'numeric' });
    const wd = [...Array(7)].map((_, i) => new Date(2024, 0, 1 + i).toLocaleDateString(loc, { weekday: 'short' }).replace('.', ''));
    const marks = new Set(settings.reminders.map(r => r.date));
    for (const n of Object.keys(settings.birthdays)) { const b = settings.birthdays[n]; if (b && b.day) marks.add(uiState.calMonth.y + '-' + String(b.month).padStart(2, '0') + '-' + String(b.day).padStart(2, '0')); }
    const today = ymd(now);
    const ed = uiState.calEdit && uiState.calEdit !== 'new' ? settings.reminders.find(r => r.id === uiState.calEdit) : null;
    if (uiState.calEdit && uiState.calEdit !== 'new' && !ed) uiState.calEdit = null;
    const pickedDate = ed ? ed.date : ((uiState.calEdit === 'new' && box.dataset.pick) || today);
    const curTime = ed ? String(ed.time || '') : '';
    const [curHH, curMM] = /^\d\d:\d\d$/.test(curTime) ? curTime.split(':') : ['', '00'];
    const pickedLabel = (() => {
        const [py, pm, pd] = pickedDate.split('-').map(Number);
        const dt = (py && pm && pd) ? new Date(py, pm - 1, pd) : now;
        return dt.toLocaleDateString(loc, { day: 'numeric', month: 'long', year: 'numeric' });
    })();
    const mmOpts = ['00', '05', '10', '15', '20', '25', '30', '35', '40', '45', '50', '55'];
    if (curMM && /^\d\d$/.test(curMM) && !mmOpts.includes(curMM)) mmOpts.push(curMM);
    mmOpts.sort();
    const cells = [...Array(lead)].map(() => '<span class="rph-cal-d empty"></span>').join('') + [...Array(days)].map((_, i) => { const d = ymd(new Date(uiState.calMonth.y, uiState.calMonth.m, i + 1)); return `<button type="button" class="rph-cal-d${d === today ? ' today' : ''}${uiState.calEdit && d === pickedDate ? ' picked' : ''}${marks.has(d) ? ' mark' : ''}" data-cal="day" data-d="${d}" aria-label="${escapeHtml(new Date(uiState.calMonth.y, uiState.calMonth.m, i + 1).toLocaleDateString(loc, { day: 'numeric', month: 'long' }))}">${i + 1}</button>`; }).join('');
    const w = storyWorld(), ev = storyEvent();
    const up = calUpcoming().slice(0, 12);
    const people = phonePeople().filter(n => cardChar(n));
    const missingBd = people.filter(n => settings.birthdays[n]?.stamp !== cardStamp(n)).length;
    const html = `<div class="rph-apphead calendar"><button type="button" class="rph-tbtn" data-act="home" aria-label="${escapeHtml(t('lk_home'))}" data-focus><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button><b>${escapeHtml(t('app_calendar'))}</b>
        <button type="button" class="rph-tbtn" data-cal="new" aria-label="${escapeHtml(t('cal_add'))}" title="${escapeHtml(t('cal_add'))}"><i class="fa-solid fa-plus" aria-hidden="true"></i></button></div>
        <div class="rph-appbody rph-cal">
            ${w && (w.date || w.time) ? `<div class="rph-cal-story"><i class="fa-solid fa-book-open" aria-hidden="true"></i> ${escapeHtml(t('cal_story'))}: <b>${escapeHtml([w.date, w.time].filter(Boolean).join(', ').slice(0, 60))}</b></div>` : ''}
            <div class="rph-cal-head"><button type="button" class="rph-tbtn" data-cal="prev" aria-label="${escapeHtml(t('cal_prev'))}"><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button><b>${escapeHtml(title.charAt(0).toUpperCase() + title.slice(1))}</b><button type="button" class="rph-tbtn" data-cal="next" aria-label="${escapeHtml(t('cal_next'))}"><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button></div>
            <div class="rph-cal-grid">${wd.map(x => `<span class="rph-cal-wd">${escapeHtml(x)}</span>`).join('')}${cells}</div>
            ${uiState.calEdit ? `<div class="rph-cal-form">
                <input type="hidden" class="rph-cal-date" value="${escapeHtml(pickedDate)}">
                <div class="rph-cal-date-row" aria-label="${escapeHtml(t('cal_date'))}">
                    <i class="fa-regular fa-calendar" aria-hidden="true"></i>
                    <span class="rph-cal-date-val">${escapeHtml(pickedLabel)}</span>
                    <button type="button" class="rph-tbtn rph-cal-step" data-cal="day-prev" aria-label="${escapeHtml(t('cal_prev'))}"><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button>
                    <button type="button" class="rph-tbtn rph-cal-step" data-cal="day-next" aria-label="${escapeHtml(t('cal_next'))}"><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>
                </div>
                <div class="rph-cal-time-row" aria-label="${escapeHtml(t('cal_time'))}">
                    <i class="fa-regular fa-clock" aria-hidden="true"></i>
                    <select class="text_pole rph-cal-hh" aria-label="${escapeHtml(t('cal_time'))}">
                        <option value=""${!curHH ? ' selected' : ''}>—</option>
                        ${[...Array(24)].map((_, h) => { const hs = String(h).padStart(2, '0'); return `<option value="${hs}"${curHH === hs ? ' selected' : ''}>${hs}</option>`; }).join('')}
                    </select>
                    <span class="rph-cal-colon" aria-hidden="true">:</span>
                    <select class="text_pole rph-cal-mm" aria-label="${escapeHtml(t('cal_time'))}">
                        ${mmOpts.map(ms => `<option value="${ms}"${curMM === ms ? ' selected' : ''}>${ms}</option>`).join('')}
                    </select>
                </div>
                <input type="text" class="text_pole rph-cal-text" maxlength="160" placeholder="${escapeHtml(t('cal_text_ph'))}" aria-label="${escapeHtml(t('cal_text_ph'))}" value="${escapeHtml(ed ? ed.text : '')}">
                <div class="rph-grp-btns">${ed ? `<button type="button" class="rph-gbtn danger" data-cal="del">${escapeHtml(t('grp_del'))}</button>` : ''}<span class="rph-grp-gap"></span><button type="button" class="rph-gbtn quiet" data-cal="cancel">${escapeHtml(t('grp_cancel'))}</button><button type="button" class="rph-gbtn main" data-cal="save">${escapeHtml(t(ed ? 'grp_save' : 'grp_create'))}</button></div>
            </div>` : ''}
            ${ev ? `<div class="rph-card-h">${escapeHtml(t('wg_event'))}</div><div class="rph-cal-item now"><i class="fa-solid fa-scroll" aria-hidden="true"></i><span>${escapeHtml(String(ev.title).slice(0, 80))}</span></div>` : ''}
            <div class="rph-card-h">${escapeHtml(t('cal_soon'))}</div>
            ${up.length ? up.map(x => `<button type="button" class="rph-cal-item" data-cal="${x.kind === 'rem' ? 'edit' : 'none'}" data-id="${escapeHtml(x.id || '')}">
                <i class="fa-solid ${x.kind === 'bd' ? 'fa-cake-candles' : 'fa-bell'}" aria-hidden="true"></i>
                <span>${escapeHtml(x.text)}<small>${escapeHtml(new Date(x.date + 'T00:00').toLocaleDateString(loc, { weekday: 'short', day: 'numeric', month: 'long' }) + (x.time ? ', ' + x.time : ''))}</small></span>
            </button>`).join('') : `<p class="rph-card-p">${escapeHtml(t('cal_nothing'))}</p>`}
            ${((...a) => hooks.onOpenRumours?.(...a))().length ? `<div class="rph-card-h">${escapeHtml(t('rum_title'))}</div>${((...a) => hooks.onOpenRumours?.(...a))().slice(-6).reverse().map(([id, u]) => `<button type="button" class="rph-cal-item rumour${u.rumour.verdict ? ' v-' + u.rumour.verdict : ''}" data-cal="rumour" data-id="${escapeHtml(id)}">
                <i class="fa-solid ${u.rumour.verdict === 'true' ? 'fa-circle-check' : u.rumour.verdict === 'false' ? 'fa-circle-xmark' : u.rumour.verdict ? 'fa-circle-question' : 'fa-ear-listen'}" aria-hidden="true"></i>
                <span>${escapeHtml(clip(u.rumour.text, 90))}<small>${escapeHtml((u.from || t('unk_unknown')) + ' · ' + (u.rumour.verdict ? t('rum_v_' + u.rumour.verdict) + (u.rumour.by ? ' · ' + u.rumour.by : '') : t('rum_open')))}</small></span>
            </button>`).join('')}` : ''}
            ${people.length ? `<button type="button" class="rph-gbtn quiet rph-cal-bd" data-cal="bd" title="${escapeHtml(t('cost_n', { n: Math.min(8, missingBd) }))}"${uiState.calBusy || !missingBd ? ' disabled' : ''}>${escapeHtml(uiState.calBusy ? t('cal_bd_busy') : missingBd ? t('cal_bd_btn') : t('cal_bd_done'))}</button>` : ''}
        </div>`;
    if (box.dataset.sig === html) return;
    const keepVals = uiState.calEdit ? ['.rph-cal-hh', '.rph-cal-mm', '.rph-cal-text'].map(q => box.querySelector(q)?.value) : null;
    box.innerHTML = html; box.dataset.sig = html;
    if (keepVals && box.dataset.keep === String(uiState.calEdit)) ['.rph-cal-hh', '.rph-cal-mm', '.rph-cal-text'].forEach((q, i) => { const el = box.querySelector(q); if (el && keepVals[i] !== undefined) el.value = keepVals[i]; });
    box.dataset.keep = String(uiState.calEdit || '');
    if (uiState.calEdit) enhanceSelects(box);
}

export function onCalendarClick(e) {
    const el = e.target.closest('[data-cal]');
    if (!el || el.disabled) return;
    const a = el.dataset.cal, box = el.closest('.rph-v-app');
    if (a === 'rumour') { const id = String(el.dataset.id || ''); if (settings.unknown[id]) { const u = settings.unknown[id]; openContact(u.rumour && u.rumour.by && u.rumour.verdict ? u.rumour.by : id); } return; }
    if (a === 'prev' || a === 'next') { const d = new Date(uiState.calMonth.y, uiState.calMonth.m + (a === 'next' ? 1 : -1), 1); uiState.calMonth = { y: d.getFullYear(), m: d.getMonth() }; }
    else if (a === 'day-prev' || a === 'day-next') {
        const curD = box.querySelector('.rph-cal-date')?.value || ymd(new Date());
        const [py, pm, pd] = curD.split('-').map(Number);
        const nd = new Date(py, (pm || 1) - 1, (pd || 1) + (a === 'day-next' ? 1 : -1));
        box.dataset.pick = ymd(nd);
        uiState.calMonth = { y: nd.getFullYear(), m: nd.getMonth() };
        if (uiState.calEdit && uiState.calEdit !== 'new') {
            const r = settings.reminders.find(x => x.id === uiState.calEdit);
            if (r) r.date = box.dataset.pick;
        }
    }
    else if (a === 'new') { uiState.calEdit = 'new'; box.dataset.pick = ''; }
    else if (a === 'day') { if (uiState.calEdit !== 'new') box.dataset.keep = ''; uiState.calEdit = 'new'; box.dataset.pick = el.dataset.d; }
    else if (a === 'edit') { uiState.calEdit = el.dataset.id; box.dataset.keep = ''; }
    else if (a === 'cancel') { uiState.calEdit = null; }
    else if (a === 'bd') { findBirthdays(); return; }
    else if (a === 'save') {
        const date = box.querySelector('.rph-cal-date').value;
        const hh = box.querySelector('.rph-cal-hh')?.value || '';
        const mm = box.querySelector('.rph-cal-mm')?.value || '00';
        const time = /^\d\d$/.test(hh) ? `${hh}:${/^\d\d$/.test(mm) ? mm : '00'}` : '';
        const text = String(box.querySelector('.rph-cal-text').value).trim().slice(0, 160);
        if (!/^\d{4}-\d\d-\d\d$/.test(date) || !text) { toastr.info(t('cal_need')); return; }
        const tm = /^\d\d:\d\d$/.test(time) ? time : '';
        if (uiState.calEdit === 'new') settings.reminders.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), date, time: tm, text, fired: false });
        else { const r = settings.reminders.find(x => x.id === uiState.calEdit); if (r) Object.assign(r, { date, time: tm, text, fired: false, unseen: false }); }
        uiState.calEdit = null; saveSettings();
    }
    else if (a === 'del') {
        if (!el.classList.contains('armed')) { el.classList.add('armed'); el.textContent = t('grp_del_sure'); clearTimeout(el._d); el._d = setTimeout(() => { if (el.isConnected) { el.classList.remove('armed'); el.textContent = t('grp_del'); } }, 3000); return; }
        settings.reminders = settings.reminders.filter(r => r.id !== uiState.calEdit); uiState.calEdit = null; saveSettings();
    }
    else return;
    ((...a) => hooks.onRenderBubbles?.(...a))();
}

/* ============================================================
   MAPS (2.1.0) — RPG Map seen from the phone: where you are, every
   room of the active map with the faces of who is there now, and
   «who is where» for everyone on the phone. A room opens with its
   picture and who is there; «Share location» sends it into a chat.
   Read-only: nothing is moved or written on the Map, nothing asked
   of a model. Without RPG Map the app does not show.
   ============================================================ */

export function whereAll() {
    const m = mapBridge(); if (!m || !m.whereIs) return [];
    return phonePeople().map(n => { let w = null; try { w = m.whereIs(n); } catch (e) { w = null; } return w ? { n, ...w } : null; }).filter(Boolean);
}

/* ============================================================
   THE MAP ITSELF (2.1.2). The Map extension knows districts →
   places → rooms, but no coordinates — so the phone draws a city
   plan from them: each district a soft area, each place a cluster,
   each room a pin, roads between them. The layout is worked out
   from the names (the same map every time), drags and zooms like a
   real maps app, shows you and the people on the phone at their
   rooms. A pin opens the same room card as the list, which stays
   one tap away.
   ============================================================ */

export function mapLayout(rooms) {
    const blocks = [];
    for (const r of rooms) {
        let b = blocks.find(x => x.name === (r.block || '')); if (!b) blocks.push(b = { name: r.block || '', locs: [] });
        let l = b.locs.find(x => x.name === (r.location || '')); if (!l) b.locs.push(l = { name: r.location || '', rooms: [] });
        l.rooms.push(r);
    }
    const cols = Math.max(1, Math.ceil(Math.sqrt(blocks.length))), CW = 330, CH = 300;
    const pins = [], roads = [], areas = [], labels = [], houses = [], water = [];
    const blockCenters = [];
    blocks.forEach((b, bi) => {
        const R = rng(seedOf('b' + b.name + bi));
        const ox = (bi % cols) * CW + (R() - .5) * 40, oy = Math.floor(bi / cols) * CH + (R() - .5) * 40;
        const lc = Math.max(1, Math.ceil(Math.sqrt(b.locs.length))), lr = Math.ceil(b.locs.length / lc);
        const sw = (CW - 60) / lc, sh = (CH - 80) / lr;
        const pts = [], locCenters = [];
        b.locs.forEach((l, li) => {
            const Rl = rng(seedOf('l' + b.name + l.name + li));
            const cx = ox + 30 + (li % lc + .5) * sw + (Rl() - .5) * sw * .25, cy = oy + 55 + (Math.floor(li / lc) + .5) * sh + (Rl() - .5) * sh * .25;
            locCenters.push({ x: cx, y: cy });
            const k = l.rooms.length, rad = k === 1 ? 0 : Math.min(Math.min(sw, sh) / 2 - 14, 26 + k * 6);
            const a0 = Rl() * Math.PI * 2;
            l.rooms.forEach((r, ri) => {
                const a = a0 + ri * Math.PI * 2 / k, rr = rad * (k > 6 && ri % 2 ? .62 : 1);
                const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr * .82;
                pins.push({ r, x, y }); pts.push({ x, y });
                if (k > 1) roads.push({ kind: 'lane', x1: cx, y1: cy, x2: x, y2: y });
            });
            if (l.name && b.locs.length + k > 2) labels.push({ kind: 'loc', text: l.name, x: cx, y: cy - (rad ? rad * .82 : 0) - 14 });
        });
        // places of one district are joined by streets: each to its nearest earlier one
        locCenters.forEach((c, i) => { if (!i) return; let best = 0, bd = Infinity; for (let j = 0; j < i; j++) { const d = (locCenters[j].x - c.x) ** 2 + (locCenters[j].y - c.y) ** 2; if (d < bd) { bd = d; best = j; } } roads.push({ kind: 'street', x1: locCenters[best].x, y1: locCenters[best].y, x2: c.x, y2: c.y, bend: (R() - .5) * .4 }); });
        // the district's area: a soft closed shape around its rooms
        const minX = Math.min(...pts.map(p => p.x)), maxX = Math.max(...pts.map(p => p.x)), minY = Math.min(...pts.map(p => p.y)), maxY = Math.max(...pts.map(p => p.y));
        const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2 - 6, rx = (maxX - minX) / 2 + 48, ry = (maxY - minY) / 2 + 50;
        const ring = []; const N = 11;
        for (let i = 0; i < N; i++) { const a = i / N * Math.PI * 2, f = .9 + R() * .16; ring.push({ x: cx + Math.cos(a) * rx * f, y: cy + Math.sin(a) * ry * f }); }
        areas.push({ d: smoothClosed(ring), hue: seedOf(b.name) % 6 });
        // houses: small footprints scattered in the district, never on a pin — a city, not a diagram
        for (let i = 0, tries = 0; i < 14 && tries < 80; tries++) {
            const a = R() * Math.PI * 2, f = Math.sqrt(R()) * .86, x = cx + Math.cos(a) * rx * f, y = cy + Math.sin(a) * ry * f;
            if (pts.some(q => (q.x - x) ** 2 + (q.y - y) ** 2 < 26 ** 2)) continue;
            houses.push({ x, y, w: 8 + R() * 10, h: 6 + R() * 8, rot: (R() - .5) * 30 }); i++;
        }
        // a district by the water gets its shore
        if (/harbou?r|port|pier|dock|sea|lake|river|bay|shore|coast|beach|гаван|порт|пристан|причал|мор[еяю]|озер|рек[аи]|залив|берег|пляж/i.test(b.name + ' ' + b.locs.map(l => l.name).join(' '))) {
            const side = R() < .5 ? -1 : 1, wy = cy + side * (ry + 6);
            const f = v => v.toFixed(1), x0 = cx - rx * 1.6, x1 = cx + rx * 1.6;
            water.push(`M${f(x0 - 2000)},${f(wy - side * 40)} C${f(x0 - 600)},${f(wy - side * 40)} ${f(x0)},${f(wy)} ${f(x0)},${f(wy)} Q${f(cx)},${f(wy + side * 26)} ${f(x1)},${f(wy)} C${f(x1)},${f(wy)} ${f(x1 + 600)},${f(wy - side * 40)} ${f(x1 + 2000)},${f(wy - side * 40)} L${f(x1 + 2000)},${f(wy + side * 3000)} L${f(x0 - 2000)},${f(wy + side * 3000)}Z`);
        }
        if (b.name) labels.push({ kind: 'block', text: b.name, x: cx, y: cy - ry + 20 });
        blockCenters.push({ x: cx, y: cy });
    });
    // a place's name never sits on its district's name
    for (const l of labels) if (l.kind === 'loc') for (const bl of labels) if (bl.kind === 'block' && Math.abs(l.y - bl.y) < 16 && Math.abs(l.x - bl.x) < (bl.text.length + l.text.length) * 4.2) l.y = bl.y + 17;
    blockCenters.forEach((c, i) => { if (!i) return; let best = 0, bd = Infinity; for (let j = 0; j < i; j++) { const d = (blockCenters[j].x - c.x) ** 2 + (blockCenters[j].y - c.y) ** 2; if (d < bd) { bd = d; best = j; } } roads.unshift({ kind: 'road', x1: blockCenters[best].x, y1: blockCenters[best].y, x2: c.x, y2: c.y, bend: .18 }); });
    const all = pins.length ? pins : [{ x: 0, y: 0 }];
    const box = { x: Math.min(...all.map(p => p.x)) - 90, y: Math.min(...all.map(p => p.y)) - 90 };
    box.w = Math.max(...all.map(p => p.x)) + 90 - box.x; box.h = Math.max(...all.map(p => p.y)) + 90 - box.y;
    return { pins, roads, areas, labels, box, houses, water };
}

export function smoothClosed(p) {
    const n = p.length, f = v => v.toFixed(1);
    let d = `M${f((p[0].x + p[1].x) / 2)},${f((p[0].y + p[1].y) / 2)}`;
    for (let i = 1; i <= n; i++) { const a = p[i % n], b = p[(i + 1) % n]; d += ` Q${f(a.x)},${f(a.y)} ${f((a.x + b.x) / 2)},${f((a.y + b.y) / 2)}`; }
    return d + 'Z';
}

export function roadPath(r) {
    const f = v => v.toFixed(1);
    if (!r.bend) return `M${f(r.x1)},${f(r.y1)} L${f(r.x2)},${f(r.y2)}`;
    const mx = (r.x1 + r.x2) / 2 - (r.y2 - r.y1) * r.bend, my = (r.y1 + r.y2) / 2 + (r.x2 - r.x1) * r.bend;
    return `M${f(r.x1)},${f(r.y1)} Q${f(mx)},${f(my)} ${f(r.x2)},${f(r.y2)}`;
}

export function svgFace(name, x, y, rad, k) {
    const ch = cardFor(name);
    const id = 'rphc' + k;
    const inner = ch && ch.avatar
        ? `<clipPath id="${id}"><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${rad}"/></clipPath><image href="/thumbnail?type=avatar&amp;file=${escapeHtml(encodeURIComponent(ch.avatar))}" x="${(x - rad).toFixed(1)}" y="${(y - rad).toFixed(1)}" width="${rad * 2}" height="${rad * 2}" preserveAspectRatio="xMidYMin slice" clip-path="url(#${id})"/>`
        : `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${rad}" fill="hsl(${seedOf(name) % 360},45%,40%)"/><text x="${x.toFixed(1)}" y="${(y + rad * .36).toFixed(1)}" class="ini" font-size="${(rad * .9).toFixed(1)}">${escapeHtml(String(name).trim().split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase())}</text>`;
    return `<g class="face"><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${rad + 1.8}" class="ring"/>${inner}</g>`;
}

export function mapPlanHtml(rooms, cur, where) {
    const L = mapLayout(rooms);
    const at = name => where.filter(x => x.kind === 'room' && x.room && x.room.toLowerCase() === String(name).toLowerCase());
    let k = 0;
    const pins = L.pins.map(p => {
        const here = cur && cur.room === p.r.room, ppl = at(p.r.room).concat(here ? where.filter(x => x.kind === 'you') : []);
        const icon = p.r.locked ? '' : p.r.trial ? '' : '';
        const faces = ppl.slice(0, 3).map((x, i) => svgFace(x.n, p.x + 18 + i * 12, p.y, 7.5, k++)).join('') + (ppl.length > 3 ? `<text class="more" x="${(p.x + 18 + 3 * 12 - 4).toFixed(1)}" y="${(p.y + 3).toFixed(1)}">+${ppl.length - 3}</text>` : '');
        const label = p.r.room + (p.r.locked ? ' · ' + t('map_locked') : '') + (ppl.length ? ' · ' + ppl.map(x => x.n).join(', ') : '');
        return `<g class="pin${here ? ' here' : ''}${p.r.locked ? ' locked' : ''}" data-map="open" data-room="${escapeHtml(p.r.room)}" tabindex="0" role="button" aria-label="${escapeHtml(label)}" transform="translate(0,0)">
            ${here ? `<circle class="pulse" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="9"/>` : ''}
            <circle class="hit" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="16"/>
            <circle class="dot" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${here ? 8 : 6.5}"/>
            ${icon ? `<text class="ic" x="${p.x.toFixed(1)}" y="${(p.y + 2.6).toFixed(1)}">${icon}</text>` : here ? `<circle class="core" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3"/>` : ''}
            <text class="rn" x="${p.x.toFixed(1)}" y="${(p.y + 19).toFixed(1)}">${escapeHtml(clip(p.r.room, 22))}</text>
            ${faces}
        </g>`;
    }).join('');
    const key = rooms.map(r => r.block + '/' + r.location + '/' + r.room).join('|');
    if (uiState.mapVBKey !== key || !uiState.mapVB) {
        uiState.mapVBKey = key;
        const hp = cur && L.pins.find(p => p.r.room === cur.room);
        const w = Math.min(Math.max(L.box.w, 300), 330), h = w * 1.45;
        uiState.mapVB = hp ? { x: hp.x - w / 2, y: hp.y - h / 2, w, h } : { x: L.box.x + L.box.w / 2 - Math.max(L.box.w, L.box.h / 1.45) / 2, y: L.box.y + L.box.h / 2 - Math.max(L.box.w * 1.45, L.box.h) / 2, w: Math.max(L.box.w, L.box.h / 1.45), h: Math.max(L.box.w * 1.45, L.box.h) };
    }
    return `<svg class="rph-plan" xmlns="http://www.w3.org/2000/svg" role="group" aria-label="${escapeHtml(t('map_plan'))}" data-box="${[L.box.x, L.box.y, L.box.w, L.box.h].map(v => Math.round(v)).join(',')}">
        <defs><pattern id="rph-plan-grid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" class="grid"/></pattern></defs>
        <rect x="-5000" y="-5000" width="10000" height="10000" class="land"/><rect x="-5000" y="-5000" width="10000" height="10000" fill="url(#rph-plan-grid)"/>
        ${L.water.map(d => `<path d="${d}" class="water"/>`).join('')}
        ${L.areas.map(a => `<path d="${a.d}" class="area a${a.hue}"/>`).join('')}
        ${L.houses.map(h => `<rect class="house" x="${(h.x - h.w / 2).toFixed(1)}" y="${(h.y - h.h / 2).toFixed(1)}" width="${h.w.toFixed(1)}" height="${h.h.toFixed(1)}" rx="1.5" transform="rotate(${h.rot.toFixed(0)} ${h.x.toFixed(1)} ${h.y.toFixed(1)})"/>`).join('')}
        ${L.roads.map(r => `<path d="${roadPath(r)}" class="rd ${r.kind}"/>`).join('')}
        ${L.labels.filter(l => l.kind === 'block').map(l => `<text class="bl" x="${l.x.toFixed(1)}" y="${l.y.toFixed(1)}">${escapeHtml(clip(l.text, 30))}</text>`).join('')}
        ${L.labels.filter(l => l.kind === 'loc').map(l => `<text class="ll" x="${l.x.toFixed(1)}" y="${l.y.toFixed(1)}">${escapeHtml(clip(l.text, 28))}</text>`).join('')}
        ${pins}
    </svg>`;
}

export function applyMapVB(svg) {
    if (!svg || !uiState.mapVB) return;
    svg.setAttribute('viewBox', `${uiState.mapVB.x.toFixed(1)} ${uiState.mapVB.y.toFixed(1)} ${uiState.mapVB.w.toFixed(1)} ${uiState.mapVB.h.toFixed(1)}`);
    const sc = svg.clientWidth ? uiState.mapVB.w / svg.clientWidth : 1;   // map units per screen pixel
    svg.classList.toggle('far', sc > 2.4);
    svg.classList.toggle('mid', sc > 1.5 && sc <= 2.4);
}

export function zoomMap(svg, f, px, py) {
    if (!uiState.mapVB || !svg) return;
    const r = svg.getBoundingClientRect();
    const fx = px == null ? .5 : (px - r.left) / r.width, fy = py == null ? .5 : (py - r.top) / r.height;
    const [bx, by, bw, bh] = (svg.dataset.box || '0,0,800,800').split(',').map(Number);
    const w = Math.max(160, Math.min(Math.max(bw, bh) * 2.2, uiState.mapVB.w * f)), h = w * (uiState.mapVB.h / uiState.mapVB.w);
    uiState.mapVB = { x: uiState.mapVB.x + (uiState.mapVB.w - w) * fx, y: uiState.mapVB.y + (uiState.mapVB.h - h) * fy, w, h };
    clampMap(bx, by, bw, bh); applyMapVB(svg);
}

export function clampMap(bx, by, bw, bh) {
    const mx = uiState.mapVB.w * .6, my = uiState.mapVB.h * .6;
    uiState.mapVB.x = Math.max(bx - mx, Math.min(bx + bw - uiState.mapVB.w + mx, uiState.mapVB.x));
    uiState.mapVB.y = Math.max(by - my, Math.min(by + bh - uiState.mapVB.h + my, uiState.mapVB.y));
}

export function centerMapOn(svg, room) {
    const pin = svg && [...svg.querySelectorAll('.pin')].find(g => g.dataset.room === room);
    const dot = pin && pin.querySelector('.dot');
    if (!dot || !uiState.mapVB) return;
    const to = { x: +dot.getAttribute('cx') - uiState.mapVB.w / 2, y: +dot.getAttribute('cy') - uiState.mapVB.h / 2 };
    const from = { x: uiState.mapVB.x, y: uiState.mapVB.y }, t0 = performance.now(), dur = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 260;
    const step = (now) => { const k = dur ? Math.min(1, (now - t0) / dur) : 1, e = 1 - Math.pow(1 - k, 3); uiState.mapVB.x = from.x + (to.x - from.x) * e; uiState.mapVB.y = from.y + (to.y - from.y) * e; applyMapVB(svg); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
    pin.classList.remove('ping'); void pin.getBBox(); pin.classList.add('ping');
}

export function wireMap(box) {
    const svg = box.querySelector('.rph-plan');
    if (!svg) return;
    applyMapVB(svg);
    const pts = new Map(); let last = null, pinch = 0;
    svg.addEventListener('pointerdown', e => { pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); uiState.mapDragged = false; last = { x: e.clientX, y: e.clientY }; if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); } });
    svg.addEventListener('pointermove', e => {
        if (!pts.has(e.pointerId)) return;
        pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pts.size === 2) {
            const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
            if (pinch) zoomMap(svg, pinch / d, (a.x + b.x) / 2, (a.y + b.y) / 2);
            pinch = d; uiState.mapDragged = true; return;
        }
        const dx = e.clientX - last.x, dy = e.clientY - last.y;
        if (!uiState.mapDragged && Math.hypot(dx, dy) < 5) return;
        if (!uiState.mapDragged) { uiState.mapDragged = true; try { svg.setPointerCapture(e.pointerId); } catch (er) { /* fine */ } }
        const sc = uiState.mapVB.w / (svg.clientWidth || 1);
        uiState.mapVB.x -= dx * sc; uiState.mapVB.y -= dy * sc; last = { x: e.clientX, y: e.clientY };
        const [bx, by, bw, bh] = (svg.dataset.box || '0,0,800,800').split(',').map(Number); clampMap(bx, by, bw, bh);
        applyMapVB(svg);
    });
    const up = e => { pts.delete(e.pointerId); if (pts.size < 2) pinch = 0; if (pts.size === 1) last = [...pts.values()][0]; };
    svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up);
    svg.addEventListener('wheel', e => { e.preventDefault(); zoomMap(svg, e.deltaY > 0 ? 1.15 : 1 / 1.15, e.clientX, e.clientY); }, { passive: false });
    svg.addEventListener('keydown', e => { const g = e.target.closest && e.target.closest('.pin'); if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); uiState.mapOpen = g.dataset.room; uiState.mapShare = false; ((...a) => hooks.onRenderBubbles?.(...a))(); } });
}


export function renderMapsApp(box) {
    const m = mapBridge();
    const rooms = m ? (m.listRooms() || []) : [];
    let cur = null; try { cur = m && m.getCurrent ? m.getCurrent() : null; } catch (e) { cur = null; }
    const where = whereAll();
    const at = r => where.filter(x => x.kind === 'room' && x.room && x.room.toLowerCase() === String(r).toLowerCase());
    const blocks = [];
    for (const r of rooms) { let b = blocks.find(x => x.name === (r.block || '') + '\u0001' + (r.location || '')); if (!b) blocks.push(b = { name: (r.block || '') + '\u0001' + (r.location || ''), label: [r.location, r.block].filter(Boolean).join(' · '), rooms: [] }); b.rooms.push(r); }
    const open = uiState.mapOpen ? rooms.find(r => r.room === uiState.mapOpen) : null;
    if (uiState.mapOpen && !open) uiState.mapOpen = '';
    const faces = list => list.length ? `<span class="rph-map-faces">${list.slice(0, 4).map(x => avatarHtml(x.n)).join('')}${list.length > 4 ? `<b>+${list.length - 4}</b>` : ''}</span>` : '';
    const plan = settings.mapsMode !== 'list' && rooms.length > 0;
    const html = `<div class="rph-apphead maps"><button type="button" class="rph-tbtn" data-act="home" aria-label="${escapeHtml(t('lk_home'))}" data-focus><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button><b>${escapeHtml(t('app_maps'))}</b>${rooms.length ? `<button type="button" class="rph-tbtn" data-map="mode" aria-label="${escapeHtml(t(plan ? 'map_as_list' : 'map_as_plan'))}" title="${escapeHtml(t(plan ? 'map_as_list' : 'map_as_plan'))}"><i class="fa-solid ${plan ? 'fa-list' : 'fa-map-location-dot'}" aria-hidden="true"></i></button>` : '<span class="rph-tbtn-gap"></span>'}</div>
        ${plan ? `<div class="rph-appbody rph-map plan">
            ${mapPlanHtml(rooms, cur, where)}
            <div class="rph-plan-ctl"><button type="button" class="rph-tbtn" data-map="zin" aria-label="${escapeHtml(t('map_zin'))}"><i class="fa-solid fa-plus" aria-hidden="true"></i></button><button type="button" class="rph-tbtn" data-map="zout" aria-label="${escapeHtml(t('map_zout'))}"><i class="fa-solid fa-minus" aria-hidden="true"></i></button>${cur ? `<button type="button" class="rph-tbtn" data-map="me" aria-label="${escapeHtml(t('map_me'))}"><i class="fa-solid fa-location-crosshairs" aria-hidden="true"></i></button>` : ''}</div>
            ${cur || where.length ? `<div class="rph-plan-bar">${cur ? `<button type="button" class="rph-plan-here" data-map="me"><i class="fa-solid fa-location-dot" aria-hidden="true"></i><span><small>${escapeHtml(t('map_here').replace(/[:：]\s*$/, ''))}</small><b>${escapeHtml(cur.room)}</b></span></button>` : ''}${where.filter(x => x.kind === 'room' && x.room).slice(0, 8).map(x => `<button type="button" class="rph-plan-who" data-map="find" data-room="${escapeHtml(x.room)}" aria-label="${escapeHtml(x.n + ' · ' + x.room)}">${avatarHtml(x.n)}</button>`).join('')}</div>` : ''}
        </div>` : `<div class="rph-appbody rph-map">
            ${cur ? `<div class="rph-map-here"><i class="fa-solid fa-location-crosshairs" aria-hidden="true"></i><span>${escapeHtml(t('map_here'))}<b>${escapeHtml(cur.room)}</b>${cur.block ? `<small>${escapeHtml(cur.block)}</small>` : ''}</span></div>` : ''}
            ${where.length ? `<div class="rph-card-h">${escapeHtml(t('map_who'))}</div><ul class="rph-rel-list rph-map-who">${where.map(x => `<li>${avatarHtml(x.n)}<span><b>${escapeHtml(x.n)}</b><small>${escapeHtml(x.kind === 'you' ? t('map_with_you') : x.room || x.location || x.text || t('map_unknown'))}${x.doing ? ' · ' + escapeHtml(clip(x.doing, 70)) : ''}</small></span></li>`).join('')}</ul>` : ''}
            ${blocks.map(b => `<div class="rph-card-h">${escapeHtml(b.label || t('app_maps'))}</div><div class="rph-map-rooms">${b.rooms.map(r => `<button type="button" class="rph-map-room${r.locked ? ' locked' : ''}${cur && cur.room === r.room ? ' here' : ''}" data-map="open" data-room="${escapeHtml(r.room)}"${r.locked ? ` aria-label="${escapeHtml(r.room + ' · ' + t('map_locked'))}"` : ''}>
                <i class="fa-solid ${r.locked ? 'fa-lock' : cur && cur.room === r.room ? 'fa-location-dot' : r.trial ? 'fa-shield-halved' : 'fa-door-open'}" aria-hidden="true"></i><span>${escapeHtml(r.room)}</span>${faces(at(r.room))}
            </button>`).join('')}</div>`).join('') || `<div class="rph-fd-off"><i class="fa-solid fa-map" aria-hidden="true"></i><p>${escapeHtml(t('map_empty'))}</p></div>`}
        </div>`}
        ${open ? `<div class="rph-map-sheet" role="dialog" aria-modal="true" tabindex="-1" aria-label="${escapeHtml(open.room)}">
            <div class="rph-gal-top"><button type="button" class="rph-tbtn" data-map="close" aria-label="${escapeHtml(t('gal_close'))}"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button><span><b>${escapeHtml(open.room)}</b><small>${escapeHtml([open.location, open.block].filter(Boolean).join(' · '))}</small></span></div>
            <div class="rph-map-pic" data-room="${escapeHtml(open.room)}"><i class="fa-solid fa-image" aria-hidden="true"></i></div>
            <div class="rph-map-sheet-body">
                ${at(open.room).length ? `<ul class="rph-rel-list">${at(open.room).map(x => `<li>${avatarHtml(x.n)}<span><b>${escapeHtml(x.n)}</b>${x.doing ? `<small>${escapeHtml(clip(x.doing, 120))}</small>` : ''}</span></li>`).join('')}</ul>` : `<p class="rph-card-p">${escapeHtml(t(open.locked ? 'map_locked' : 'map_nobody'))}</p>`}
                ${!open.locked ? (uiState.mapShare ? `<div class="rph-card-h">${escapeHtml(t('map_share_to'))}</div><div class="rph-map-share">${conversations().map(c => `<button type="button" class="rph-gal-chip" data-map="send" data-id="${escapeHtml(c.id)}">${escapeHtml(contactLabel(c.id))}</button>`).join('') || `<p class="rph-card-p">${escapeHtml(t('wg_nobody'))}</p>`}</div>`
                    : `<button type="button" class="rph-gbtn main" data-map="share"><i class="fa-solid fa-location-arrow" aria-hidden="true"></i> ${escapeHtml(t('map_share'))}</button>`) : ''}
            </div>
        </div>` : ''}`;
    if (box.dataset.sig === html) return;
    const sc = box.querySelector('.rph-appbody'); const top = sc ? sc.scrollTop : 0;
    const keepChipsLeft = box.querySelector('.rph-gal-chips')?.scrollLeft || 0;
    box.innerHTML = html; box.dataset.sig = html;
    const nsc = box.querySelector('.rph-appbody'); if (nsc) nsc.scrollTop = top;
    const nc = box.querySelector('.rph-gal-chips'); if (nc && keepChipsLeft) nc.scrollLeft = keepChipsLeft;
    wireMap(box);
    const sheet = box.querySelector('.rph-map-sheet');
    if (sheet) {
        sheet.focus({ preventScroll: true });
        const pic = sheet.querySelector('.rph-map-pic');
        if (m && m.roomImage) m.roomImage(open.room).then(u => { const ok = typeof u === 'string' && (/^data:image\//i.test(u) || /^https?:\/\//i.test(u)); if (ok && pic.isConnected) { const im = new Image(); im.alt = ''; im.className = 'rph-img'; im.src = u; pic.replaceChildren(im); pic.classList.add('has'); } }).catch(() => { });
    }
}

export function onMapsClick(e) {
    const el = e.target.closest('[data-map]');
    if (!el) return;
    const a = el.dataset.map;
    const svg = document.querySelector('#rph-layer .rph-plan');
    if (a === 'open' && uiState.mapDragged && el.closest('.rph-plan')) { uiState.mapDragged = false; return; }   // the end of a drag is not a tap
    if (a === 'mode') { settings.mapsMode = settings.mapsMode === 'list' ? 'map' : 'list'; saveSettings(); ((...a) => hooks.onRenderBubbles?.(...a))(); return; }
    if (a === 'zin' || a === 'zout') { zoomMap(svg, a === 'zin' ? 1 / 1.35 : 1.35); return; }
    if (a === 'me') { let c = null; try { c = mapBridge()?.getCurrent(); } catch (er) { c = null; } if (c) centerMapOn(svg, c.room); return; }
    if (a === 'find') { centerMapOn(svg, el.dataset.room); return; }
    if (a === 'open') { uiState.mapOpen = el.dataset.room; uiState.mapShare = false; }
    else if (a === 'close') { uiState.mapOpen = ''; uiState.mapShare = false; }
    else if (a === 'share') { uiState.mapShare = true; }
    else if (a === 'send') {
        const room = uiState.mapOpen, id = el.dataset.id;
        const r = (mapBridge()?.listRooms() || []).find(x => x.room === room);
        if (!r) return;
        pushRaw(id, { who: 'user', name: name1 || 'You', text: `[${t('map_shared_tag')}: ${[r.room, r.location].filter(Boolean).join(', ')}]`, ts: Date.now() });
        saveSettings(); toastr.info(t('map_sent', { name: contactLabel(id) }));
        uiState.mapOpen = ''; uiState.mapShare = false;
        openContact(id);
        return;
    }
    else return;
    ((...a) => hooks.onRenderBubbles?.(...a))();
}

/* ============================================================
   MAIL (2.1.0) — now and then (off until switched on, at most once a
   day, never in quiet hours) a letter from someone of this world: an
   invitation, a bill, a notice, a document, an anonymous letter. Read,
   mark, delete. One request per letter.
   ============================================================ */

export async function makeMail(manual) {
    if (uiState.mailBusy || !apiKey()) { if (manual && !apiKey()) toastr.warning(t('nokey')); return; }
    uiState.mailBusy = true; ((...a) => hooks.onRenderBubbles?.(...a))();
    try {
        const people = phonePeople();
        const usr = [timeContext(0), worldLine(), diaryBlock(people.slice(0, 3), null, true), mainChatContext(people, settings.mainChatMessages)].filter(Boolean).join('\n\n') || '[No story context yet.]';
        const data = readJsonLoose(await feedCall(MAIL_PROMPT.split('{{user}}').join(name1 || 'the player').split('{{lang}}').join(genLang()), usr));
        const text = cleanLine(data && data.text, 2000);
        if (!text) { if (manual) toastr.warning(t('feed_bad')); return; }
        const kind = MAIL_KINDS[data.kind] ? data.kind : 'personal';
        settings.mail.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), from: cleanLine(data.from, 60) || t('unk_unknown'), subject: cleanLine(data.subject, 100) || '', text, kind, ts: Date.now(), read: false });
        if (settings.mail.length > 80) settings.mail.splice(0, settings.mail.length - 80);
        settings.mailLast = Date.now();
        saveSettings(); ((...a) => hooks.onRenderButton?.(...a))();
        notify(cleanLine(data.from, 60) || t('app_mail'), cleanLine(data.subject, 100) || text.slice(0, 80), null);
    } catch (e) { if (manual) toastr.warning(e && e.name === 'TimeoutError' ? t('timeout') : t('err')); console.warn('[Phone] mail failed', e); }
    finally { uiState.mailBusy = false; ((...a) => hooks.onRenderBubbles?.(...a))(); }
}

export function mailTick() {
    if (!settings.enabled || !settings.mailOn || !apiKey() || uiState.mailBusy || !isPhoneSkin()) return;
    const hour = new Date().getHours(), qf = settings.quietFrom, qt = settings.quietTo;
    if (qf !== qt && (qf < qt ? (hour >= qf && hour < qt) : (hour >= qf || hour < qt))) return;
    if (Date.now() - (settings.mailLast || 0) < 24 * 3600e3) return;
    if (Math.random() > 1 / 45) return;
    makeMail(false);
}

export function renderMailApp(box) {
    const list = settings.mail.slice().reverse();
    const open = uiState.mailOpen ? settings.mail.find(x => x.id === uiState.mailOpen) : null;
    if (uiState.mailOpen && !open) uiState.mailOpen = '';
    const html = `<div class="rph-apphead mail"><button type="button" class="rph-tbtn" data-act="home" aria-label="${escapeHtml(t('lk_home'))}" data-focus><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button><b>${escapeHtml(t('app_mail'))}</b>
        <button type="button" class="rph-tbtn" data-mail="fetch" aria-label="${escapeHtml(t('mail_fetch'))}" title="${escapeHtml(t('mail_fetch'))}"${!settings.mailOn || uiState.mailBusy ? ' disabled' : ''}><i class="fa-solid ${uiState.mailBusy ? 'fa-spinner fa-spin' : 'fa-rotate-right'}" aria-hidden="true"></i></button></div>
        <div class="rph-appbody rph-mail">
            ${!settings.mailOn ? `<div class="rph-fd-off"><i class="fa-solid fa-envelope" aria-hidden="true"></i><b>${escapeHtml(t('mail_off_h'))}</b><p>${escapeHtml(t('mail_off_p'))}</p><button type="button" class="rph-gbtn main" data-mail="on">${escapeHtml(t('mail_turn_on'))}</button></div>` : ''}
            ${list.map(x => `<button type="button" class="rph-mail-row${x.read ? '' : ' unread'}" data-mail="open" data-id="${escapeHtml(x.id)}">
                <i class="fa-solid ${MAIL_KINDS[x.kind] || MAIL_KINDS.personal}" aria-hidden="true"></i>
                <span><b>${escapeHtml(x.from)}</b><em>${escapeHtml(x.subject || t('mail_nosubj'))}</em><small>${escapeHtml(x.text.slice(0, 80))}</small></span>
                <small class="rph-mail-when">${escapeHtml(whenShort(x.ts))}</small>
            </button>`).join('')}
            ${settings.mailOn && !list.length ? `<div class="rph-fd-off"><i class="fa-solid fa-envelope-open" aria-hidden="true"></i><p>${escapeHtml(t(uiState.mailBusy ? 'feed_loading' : 'mail_empty'))}</p></div>` : ''}
        </div>
        ${open ? `<div class="rph-map-sheet rph-mail-sheet" role="dialog" aria-modal="true" tabindex="-1" aria-label="${escapeHtml(open.subject || open.from)}">
            <div class="rph-gal-top"><button type="button" class="rph-tbtn" data-mail="close" aria-label="${escapeHtml(t('gal_close'))}"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button><span><b>${escapeHtml(open.subject || t('mail_nosubj'))}</b><small>${escapeHtml(open.from)} · ${escapeHtml(whenShort(open.ts))}</small></span></div>
            <div class="rph-map-sheet-body"><div class="rph-mail-paper">${escapeHtml(open.text)}</div>
                <div class="rph-grp-btns"><button type="button" class="rph-gbtn quiet" data-mail="unread">${escapeHtml(t('mail_unread'))}</button><span class="rph-grp-gap"></span><button type="button" class="rph-gbtn danger" data-mail="del">${escapeHtml(t('grp_del'))}</button></div>
            </div>
        </div>` : ''}`;
    if (box.dataset.sig === html) return;
    box.innerHTML = html; box.dataset.sig = html;
    box.querySelector('.rph-mail-sheet')?.focus({ preventScroll: true });
}

export function onMailClick(e) {
    const el = e.target.closest('[data-mail]');
    if (!el || el.disabled) return;
    const a = el.dataset.mail;
    if (a === 'on') { settings.mailOn = true; saveSettings(); $('#rph-mail-on').prop('checked', true); makeMail(true); return; }
    if (a === 'fetch') { makeMail(true); return; }
    if (a === 'open') { uiState.mailOpen = el.dataset.id; const m = settings.mail.find(x => x.id === uiState.mailOpen); if (m && !m.read) { m.read = true; saveSettings(); ((...a) => hooks.onRenderButton?.(...a))(); } }
    else if (a === 'close') uiState.mailOpen = '';
    else if (a === 'unread') { const m = settings.mail.find(x => x.id === uiState.mailOpen); if (m) { m.read = false; saveSettings(); } uiState.mailOpen = ''; }
    else if (a === 'del') {
        if (!el.classList.contains('armed')) { el.classList.add('armed'); el.textContent = t('grp_del_sure'); clearTimeout(el._d); el._d = setTimeout(() => { if (el.isConnected) { el.classList.remove('armed'); el.textContent = t('grp_del'); } }, 3000); return; }
        settings.mail = settings.mail.filter(x => x.id !== uiState.mailOpen); uiState.mailOpen = ''; saveSettings();
    } else return;
    ((...a) => hooks.onRenderBubbles?.(...a))();
}

/* ============================================================
   MUSIC (2.1.0) — each person's playlist: 3 to 5 songs they would
   love (titles and artists only — never lyrics), found on a button,
   one request per person, kept until their card changes. A song can
   be looked up on YouTube or shared into their chat.
   ============================================================ */

export async function findSongs(n) {
    if (uiState.musicBusy || !apiKey()) { if (!apiKey()) toastr.warning(t('nokey')); return; }
    uiState.musicBusy = n; ((...a) => hooks.onRenderBubbles?.(...a))();
    try {
        const data = readJsonLoose(await feedCall(SONGS_PROMPT.split('{{char}}').join(n).split('{{lang}}').join(genLang()), await cardOf(n)));
        const list = (data && Array.isArray(data.songs) ? data.songs : []).map(x => ({ title: cleanLine(x && x.title, 80), artist: cleanLine(x && x.artist, 60) || '', why: cleanLine(x && x.why, 140) || '' })).filter(x => x.title).slice(0, 5);
        if (!list.length) { toastr.warning(t('feed_bad')); return; }
        settings.songs[n] = { list, stamp: cardStamp(n) || textHash(n) };
        saveSettings();
    } catch (e) { toastr.warning(e && e.name === 'TimeoutError' ? t('timeout') : t('err')); console.warn('[Phone] songs failed', e); }
    finally { uiState.musicBusy = ''; ((...a) => hooks.onRenderBubbles?.(...a))(); }
}

export function renderMusicApp(box) {
    const people = phonePeople();
    if (!uiState.musicWho || !people.includes(uiState.musicWho)) uiState.musicWho = people[0] || '';
    const pl = uiState.musicWho ? settings.songs[uiState.musicWho] : null;
    const fresh = pl && pl.stamp === (cardStamp(uiState.musicWho) || textHash(uiState.musicWho));
    const html = `<div class="rph-apphead music"><button type="button" class="rph-tbtn" data-act="home" aria-label="${escapeHtml(t('lk_home'))}" data-focus><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button><b>${escapeHtml(t('app_music'))}</b><span class="rph-tbtn-gap"></span></div>
        <div class="rph-appbody rph-music">
            ${people.length ? `<div class="rph-gal-chips">${people.map(n => `<button type="button" class="rph-gal-chip" data-mus="who" data-v="${escapeHtml(n)}" aria-pressed="${n === uiState.musicWho}">${escapeHtml(n)}</button>`).join('')}</div>` : `<div class="rph-fd-off"><i class="fa-solid fa-music" aria-hidden="true"></i><p>${escapeHtml(t('wg_nobody'))}</p></div>`}
            ${uiState.musicWho ? `<div class="rph-mus-head">${avatarHtml(uiState.musicWho)}<span><b>${escapeHtml(t('mus_of', { name: uiState.musicWho }))}</b><small>${escapeHtml(pl ? t('mus_n', { n: pl.list.length }) : t('mus_none'))}</small></span></div>
            ${pl ? `<ol class="rph-mus-list">${pl.list.map((x, i) => `<li><span class="rph-mus-num">${i + 1}</span><span class="rph-mus-t"><b>${escapeHtml(x.title)}</b><small>${escapeHtml(x.artist)}</small>${x.why ? `<em>${escapeHtml(x.why)}</em>` : ''}</span>
                <a class="rph-mus-yt" href="https://www.youtube.com/results?search_query=${encodeURIComponent((x.title + ' ' + x.artist).trim())}" target="_blank" rel="noopener noreferrer" aria-label="${escapeHtml(t('mus_yt', { t: x.title }))}" title="${escapeHtml(t('mus_yt', { t: x.title }))}"><i class="fa-brands fa-youtube" aria-hidden="true"></i></a>
                <button type="button" class="rph-mus-share" data-mus="share" data-i="${i}" aria-label="${escapeHtml(t('mus_share', { name: uiState.musicWho }))}" title="${escapeHtml(t('mus_share', { name: uiState.musicWho }))}"><i class="fa-solid fa-share" aria-hidden="true"></i></button></li>`).join('')}</ol>` : ''}
            ${!pl || !fresh ? `<button type="button" class="rph-gbtn quiet" data-mus="find" title="${escapeHtml(t('cost_one'))}"${uiState.musicBusy ? ' disabled' : ''}><i class="fa-solid fa-music" aria-hidden="true"></i> ${escapeHtml(t(uiState.musicBusy === uiState.musicWho ? 'mus_finding' : pl ? 'mus_refresh' : 'mus_find'))}</button>` : ''}` : ''}
        </div>`;
    if (box.dataset.sig !== html) {
        const keepChipsLeft = box.querySelector('.rph-gal-chips')?.scrollLeft || 0;
        box.innerHTML = html; box.dataset.sig = html;
        const nc = box.querySelector('.rph-gal-chips'); if (nc && keepChipsLeft) nc.scrollLeft = keepChipsLeft;
    }
}

export function onMusicClick(e) {
    const el = e.target.closest('[data-mus]');
    if (!el || el.disabled) return;
    const a = el.dataset.mus;
    if (a === 'who') uiState.musicWho = el.dataset.v;
    else if (a === 'find') { findSongs(uiState.musicWho); return; }
    else if (a === 'share') {
        const x = settings.songs[uiState.musicWho]?.list?.[+el.dataset.i]; if (!x) return;
        const id = contactList().includes(uiState.musicWho) ? uiState.musicWho : (contactList().find(c => contactMembers(c).includes(uiState.musicWho)) || uiState.musicWho);
        settings.active[id] = true;
        pushRaw(id, { who: 'user', name: name1 || 'You', text: `[${t('mus_tag')}: ${x.title}${x.artist ? ' — ' + x.artist : ''}]`, ts: Date.now() });
        saveSettings(); toastr.info(t('map_sent', { name: contactLabel(id) }));
        openContact(id); return;
    } else return;
    ((...a) => hooks.onRenderBubbles?.(...a))();
}

/* ============================================================
   SHOP (2.1.0) — gifts for the phone's own sparks (10 a day while
   the phone is used, up to 300; Vendors' coins are never touched).
   The window is written for this world on a button, once a day, one
   request; prices are kept between 5 and 200 whatever the model says.
   A bought gift goes into the chat as «[gift: …]» and they answer it.
   ============================================================ */
