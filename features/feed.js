import { name1 } from '../../../../../script.js';
import { FEED_PROMPT, FEED_REPLY_PROMPT } from '../core/prompts.js';
import { cleanLine, escapeHtml, isLocalEndpoint, readJsonLoose, shuffled } from '../core/utils.js';
import { FEED_MAX, byAlias, feedMissed, feedPeople, feedStore, feedTies, hooks, imgCfg, isPhoneSkin, notify, saveSettings, settings, timeContext, uiState, whenShort, worldLine } from '../core/state.js';
import { genLang, t } from '../core/i18n.js';
import { apiKey, apiModel, apiUrl } from '../core/api.js';
import { cardOf, diaryBlock, mainChatContext } from '../core/diary-bridge.js';
import { drawErrText, drawWithRetry, dropImages, imageUrl, imgReady, lensExtras, photoPrompt, preloadImageKeys, referenceFor, saveImage } from './images.js';
import { avatarHtml, imgTag, phoneTucked } from '../ui/ui-helpers.js';

export function feedName(raw, allowed) {
    const v = String(raw || '').trim().replace(/^@/, '');
    if (!v) return '';
    const hit = allowed.find(n => n.toLowerCase() === v.toLowerCase()) || byAlias(v, allowed);
    return typeof hit === 'string' ? hit : '';
}
// a model's JSON, tolerantly: fences, a leading remark, single quotes, trailing commas

export async function feedCall(system, user) {
    if (!apiKey()) throw new Error('no api key');
    const ctrl = new AbortController();
    uiState.feedAbort = ctrl;
    const timer = setTimeout(() => { try { ctrl.abort(new DOMException('The model did not answer in time', 'TimeoutError')); } catch (e) { ctrl.abort(); } }, isLocalEndpoint(apiUrl()) ? 300000 : 120000);
    try {
        const res = await fetch(apiUrl() + '/chat/completions', {
            method: 'POST', signal: ctrl.signal,
            headers: { 'Authorization': `Bearer ${apiKey().trim()}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ model: apiModel(), messages: [{ role: 'system', content: system }, { role: 'user', content: user }], temperature: settings.temperature, max_tokens: 3000, max_completion_tokens: 3000 })   // (2.1.8) a thinking model spends part of it before it writes
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const data = await res.json();
        const c = data.choices?.[0]?.message?.content;
        // (2.1.8) some providers send the text as a list of parts
        return String(Array.isArray(c) ? c.map(x => (x && typeof x === 'object') ? (x.text || '') : String(x || '')).join('') : (c || '')).trim();
    } finally { clearTimeout(timer); if (uiState.feedAbort === ctrl) uiState.feedAbort = null; }
}

export function feedFill(tpl, n) { return tpl.split('{{user}}').join(name1 || 'the player').split('{{lang}}').join(genLang()).split('{{n}}').join(String(n)); }

export function feedRecent(k = 6) {
    return feedStore().posts.slice(-k).map(x => `${x.author}: ${x.text}${x.photo ? ` [photo: ${x.photo}]` : ''}`).join('\n');
}

export const postShown = p => !p.at || p.at <= Date.now();

const RE_FEED_PHOTO_TAG = /(?:[\p{Extended_Pictographic}\u{FE0F}\u{200D}]\s*)*\[\s*(?:(?:sent|sends|sending|shares?|sharing|attach(?:es|ed)?|отправил[аи]?|отправляю|скинул[аи]?|скидываю|прислал[аи]?|присылаю)\s+)?(?:a\s+|an\s+)?(?:photo(?:graph)?|foto|pics?|picture|image|selfie|snapshot|фото(?:графи\p{L}*|чк\p{L}*)?|фотк\p{L}*|снимок|картинк\p{L}*)\s*[:：\-–—]\s*([^\]\n]*)(?:\]|$)/giu;

export function cleanFeedText(rawText, existingPhoto = '') {
    let photo = String(existingPhoto || '').trim();
    const cleaned = String(rawText || '').replace(RE_FEED_PHOTO_TAG, (_, cap) => {
        const c = String(cap || '').trim();
        if (!photo && c) photo = c.slice(0, 200);
        return '';
    }).replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    return { text: cleaned, photo };
}

export async function makeFeedBatch(manual) {
    if (uiState.feedBusy) return 0;
    const people = feedPeople();
    if (!people.length) { if (manual) toastr.info(t('feed_nobody')); return 0; }
    uiState.feedBusy = true; ((...a) => hooks.onRenderBubbles?.(...a))();
    try {
        const who = shuffled(people).slice(0, 4);
        const n = settings.feedPosts;
        const cards = [];
        for (const nm of who) cards.push(await cardOf(nm));
        const sys = `${feedFill(FEED_PROMPT, n)}\n\nPEOPLE WHO POST (write only as these):\n${cards.join('\n\n')}`;
        const usr = [timeContext(0), worldLine(), diaryBlock(who, null, true), mainChatContext(who, settings.mainChatMessages),
            feedRecent() ? `[RECENT POSTS — do not repeat them]\n${feedRecent()}` : '', feedTies(people), feedMissed()].filter(Boolean).join('\n\n');
        const raw = await feedCall(sys, usr);
        const data = readJsonLoose(raw);
        const list = data && Array.isArray(data.posts) ? data.posts : [];
        const f = feedStore();
        const now = Date.now();
        let added = 0;
        let readyNow = 0;
        for (const x of list.slice(0, 3)) {
            const author = feedName(x && x.author, who.concat(people));
            const rawText = cleanLine(x && x.text, 400);
            const rawPhoto = cleanLine(x && x.photo, 200) || '';
            const norm = cleanFeedText(rawText, rawPhoto);
            const text = norm.text || (norm.photo ? '' : rawText);
            if (!author || (!text && !norm.photo)) continue;
            // (2.6.0) stagger posts like chat messages & comments: first post arrives immediately, later ones follow
            const delayMs = added === 0 ? 0
                : manual ? Math.round((added * 12 + 4 + Math.random() * 8) * 1000)
                : Math.round((added * 5 + 2 + Math.random() * 5) * 60000);
            const at = delayMs ? now + delayMs : 0;
            const post = {
                id: (now + added).toString(36) + Math.random().toString(36).slice(2, 7),
                author,
                text,
                photo: norm.photo,
                ts: at || (now + added),
                at,
                told: delayMs ? 0 : 1,
                liked: false,
                comments: [],
            };
            // (2.1.2) who liked it — known people only, never the author, each once
            post.likes = (Array.isArray(x.likes) ? x.likes : []).map(l => feedName(l, people)).filter((l, i, a) => l && l !== author && a.indexOf(l) === i).slice(0, 8);
            for (const c of (Array.isArray(x.comments) ? x.comments : []).slice(0, 4)) {
                const ca = feedName(c && c.author, people);
                const ct = cleanLine(c && c.text, 240);
                // (2.1.1) the comments of a new post come in one by one over the next hour, as on
                // a real feed — the same answer, nothing more is asked of the model
                if (ca && ct && ca !== author || (ca && ct && post.comments.length)) { const k = post.comments.length; post.comments.push({ who: 'char', author: ca, text: ct, ts: post.ts, at: post.ts + Math.round((2 + k * 9 + Math.random() * (6 + k * 8)) * 60000) }); }
            }
            f.posts.push(post); added++;
            if (!delayMs) readyNow++;
            else if (manual) setTimeout(feedArrivals, delayMs + 350);
            if (post.photo && imgCfg().enabled && imgCfg().auto && imgReady()) setTimeout(() => drawFeedPhoto(post.id), 0);
        }
        if (f.posts.length > FEED_MAX) { const gone = f.posts.splice(0, f.posts.length - FEED_MAX); dropImages(gone.map(x => x.imgKey).filter(Boolean)); }
        if (!added) { console.warn('[Phone] feed: nothing readable in the answer —', raw.slice(0, 400)); if (manual) toastr.warning(t('feed_bad')); return 0; }
        const viewing = isPhoneSkin() && settings.phoneView === 'feed' && !uiState.phoneLocked && !phoneTucked();
        if (!viewing && readyNow) f.unseen = (f.unseen || 0) + readyNow;
        saveSettings();
        const first = f.posts.slice(-added).find(postShown);
        if (!viewing && first) notify(first.author, t('feed_note', { name: first.author }) + ' ' + first.text, null);
        ((...a) => hooks.onRenderButton?.(...a))();
        return added;
    } catch (e) {
        if (manual) toastr.warning(e && e.name === 'TimeoutError' ? t('timeout') : t('err'));
        console.warn('[Phone] feed failed', e);
        return 0;
    } finally { uiState.feedBusy = false; ((...a) => hooks.onRenderBubbles?.(...a))(); }
}

export const cmtShown = c => !c.at || c.at <= Date.now();
// comments whose time has come: a badge on the Feed while it is not open

export function feedArrivals() {
    const f = feedStore(); let n = 0; let firstPost = null;
    for (const x of f.posts) {
        if (x.at && !x.told && x.at <= Date.now()) { x.told = 1; n++; if (!firstPost) firstPost = x; }
        for (const c of x.comments) if (c.at && !c.told && c.at <= Date.now()) { c.told = 1; n++; }
    }
    if (!n) return;
    const viewing = isPhoneSkin() && settings.phoneView === 'feed' && !uiState.phoneLocked && !phoneTucked();
    if (!viewing) {
        f.unseen = (f.unseen || 0) + n;
        if (firstPost) notify(firstPost.author, t('feed_note', { name: firstPost.author }) + ' ' + firstPost.text, null);
    }
    saveSettings(); ((...a) => hooks.onRenderButton?.(...a))(); ((...a) => hooks.onRenderBubbles?.(...a))();
}

export function feedTick() {
    if (settings.enabled) feedArrivals();
    if (!settings.enabled || !settings.feedOn || !apiKey() || uiState.feedBusy || phoneTucked()) return;
    const hour = new Date().getHours(), qf = settings.quietFrom, qt = settings.quietTo;
    if (qf !== qt && (qf < qt ? (hour >= qf && hour < qt) : (hour >= qf || hour < qt))) return;
    const f = feedStore();
    const day = new Date().toDateString();
    if (f.dayStamp !== day) { f.dayStamp = day; f.todayCount = 0; }
    if (f.todayCount >= settings.feedPerDay) return;
    if (Date.now() - (f.lastAt || 0) < settings.feedEvery * 60000) return;
    f.lastAt = Date.now(); f.todayCount++;
    saveSettings();
    makeFeedBatch(false);
}

export async function feedComment(postId, text) {
    const f = feedStore();
    const post = f.posts.find(x => x.id === postId);
    const clean = String(text || '').trim().slice(0, 300);
    if (!post || !clean) return;
    post.comments.push({ who: 'user', author: name1 || 'You', text: clean, ts: Date.now() });
    saveSettings(); ((...a) => hooks.onRenderBubbles?.(...a))();
    if (!apiKey()) { toastr.warning(t('nokey')); return; }
    post.waiting = true; ((...a) => hooks.onRenderBubbles?.(...a))();
    try {
        const people = feedPeople();
        const involved = [post.author, ...post.comments.filter(c => c.who !== 'user' && cmtShown(c)).map(c => c.author)].filter((n, i, a) => n && a.indexOf(n) === i).slice(0, 4);
        const cards = [];
        for (const nm of involved) cards.push(await cardOf(nm));
        const sys = `${feedFill(FEED_REPLY_PROMPT, 1)}\n\nPEOPLE (write only as these):\n${cards.join('\n\n')}`;
        const usr = [timeContext(0), worldLine(), diaryBlock(involved, null, true),
            `[THE POST]\n${post.author}: ${post.text}${post.photo ? ` [photo: ${post.photo}]` : ''}`,
            `[COMMENTS]\n${post.comments.filter(cmtShown).map(c => `${c.who === 'user' ? (name1 || 'You') : c.author}: ${c.text}`).join('\n')}`].filter(Boolean).join('\n\n');
        const data = readJsonLoose(await feedCall(sys, usr));
        const live = feedStore().posts.find(x => x.id === postId);
        if (!live) return;
        let k = 0;
        for (const c of (data && Array.isArray(data.comments) ? data.comments : []).slice(0, 3)) {
            const ca = feedName(c && c.author, involved.concat(people));
            const ct = cleanLine(c && c.text, 240);
            if (ca && ct) { live.comments.push({ who: 'char', author: ca, text: ct, ts: Date.now() + k++ }); }
        }
        if (!k) toastr.info(t('feed_bad'));
        saveSettings();
    } catch (e) {
        toastr.warning(e && e.name === 'TimeoutError' ? t('timeout') : t('err'));
        console.warn('[Phone] feed reply failed', e);
    } finally { const live = feedStore().posts.find(x => x.id === postId); if (live) delete live.waiting; ((...a) => hooks.onRenderBubbles?.(...a))(); }
}
// a post's photo, drawn with the phone's own photo engine (one at a time)

export const feedDrawing = new Set();

export async function drawFeedPhoto(postId) {
    const post = feedStore().posts.find(x => x.id === postId);
    if (!post || !post.photo || feedDrawing.has(postId) || !imgReady()) return;
    feedDrawing.add(postId); ((...a) => hooks.onRenderBubbles?.(...a))();
    try {
        let ref = null;
        try { ref = await referenceFor(post.author); } catch (e) { ref = null; }
        const data = await drawWithRetry(photoPrompt({ name: post.author, text: `[photo: ${post.photo}]` }), (a, b) => toastr.info(t('img_retrying', { a, b })), ref, lensExtras(post.author));
        const imgRef = await saveImage(data, 'feed');
        const live = feedStore().posts.find(x => x.id === postId);
        if (live && imgRef) { if (live.imgKey) dropImages([live.imgKey]); live.imgKey = imgRef; saveSettings(); }
        else if (imgRef) dropImages([imgRef]);
    } catch (e) { toastr.warning(drawErrText(e)); console.warn('[Phone] feed photo failed', e); }
    finally { feedDrawing.delete(postId); ((...a) => hooks.onRenderBubbles?.(...a))(); }
}

export function likedBy(x) {
    const l = (x.likes || []).slice();
    if (!l.length) return '';
    const first = x.liked ? t('feed_you') : l[0], more = l.length - (x.liked ? 0 : 1);
    return `<div class="rph-fd-liked"><span class="rph-fd-stack" aria-hidden="true">${l.slice(0, 3).map(avatarHtml).join('')}</span><small>${escapeHtml(more > 0 ? t('feed_liked_more', { name: first, n: more }) : t('feed_liked_one', { name: first }))}</small></div>`;
}

const FEED_REACTS = ['❤️', '😂', '😮', '🔥'];

export function feedPostHtml(x) {
    const cm = x.comments.filter(cmtShown);
    const justNow = c => c.at && Date.now() - c.at < 70000;
    const imgOn = imgReady() && !!imgCfg().enabled;
    const norm = cleanFeedText(x.text, x.photo);
    const displayText = norm.text;
    const displayPhoto = norm.photo;
    const photo = displayPhoto ? `<div class="rph-fd-photo">${x.imgKey ? imgTag(x.imgKey) : `<span class="rph-fd-ph"><i class="fa-solid fa-camera" aria-hidden="true"></i><small>${escapeHtml(displayPhoto)}</small></span>${imgOn ? `<button type="button" class="rph-fd-draw" data-fd="draw" data-id="${escapeHtml(x.id)}"${feedDrawing.has(x.id) ? ' disabled' : ''}>${escapeHtml(t(feedDrawing.has(x.id) ? 'feed_drawing' : 'feed_draw'))}</button>` : ''}`}</div>` : '';
    const reacts = `<span class="rph-fd-reacts" role="group">${FEED_REACTS.map(e => `<button type="button" class="rph-fd-rbtn${x.userReact === e ? ' on' : ''}" data-fd="react" data-id="${escapeHtml(x.id)}" data-e="${escapeHtml(e)}" aria-pressed="${x.userReact === e}" aria-label="${escapeHtml(t('feed_react', { e }))}">${escapeHtml(e)}</button>`).join('')}</span>`;
    return `<article class="rph-fd-post" data-id="${escapeHtml(x.id)}">
        <header class="rph-fd-head">${avatarHtml(x.author)}<span class="rph-fd-who"><b>${escapeHtml(x.author)}</b><small>${escapeHtml(whenShort(x.ts))}</small></span><button type="button" class="rph-fd-del${uiState.feedSure === 'p:' + x.id ? ' sure' : ''}" data-fd="del" data-id="${escapeHtml(x.id)}" aria-label="${escapeHtml(t(uiState.feedSure === 'p:' + x.id ? 'msg_del_sure' : 'feed_del'))}" title="${escapeHtml(t(uiState.feedSure === 'p:' + x.id ? 'msg_del_sure' : 'feed_del'))}"><i class="fa-solid fa-trash-can" aria-hidden="true"></i></button></header>
        ${displayText ? `<p class="rph-fd-text">${escapeHtml(displayText)}</p>` : ''}
        ${photo}
        <div class="rph-fd-acts">
            <button type="button" class="rph-fd-like${x.liked ? ' on' : ''}" data-fd="like" data-id="${escapeHtml(x.id)}" aria-pressed="${!!x.liked}" aria-label="${escapeHtml(t('feed_like'))}"><i class="fa-solid fa-heart" aria-hidden="true"></i><span class="rph-fd-n">${(x.likes || []).length + (x.liked ? 1 : 0)}</span></button>
            <button type="button" class="rph-fd-cbtn${uiState.feedReplyOpen === x.id ? ' on' : ''}" data-fd="reply" data-id="${escapeHtml(x.id)}" aria-expanded="${uiState.feedReplyOpen === x.id}" aria-label="${escapeHtml(t('feed_comment_ph'))}"><i class="fa-solid fa-comment" aria-hidden="true"></i><span class="rph-fd-n">${cm.length}</span></button>
            ${reacts}
        </div>
        ${likedBy(x)}
        ${cm.length || x.waiting ? `<ul class="rph-fd-cmts">${cm.length > 2 ? `<li class="rph-fd-cmore"><button type="button" data-fd="cmore" data-id="${escapeHtml(x.id)}" aria-expanded="${feedCmtOpen.has(x.id)}">${escapeHtml(feedCmtOpen.has(x.id) ? t('feed_cless') : t('feed_cmore', { n: cm.length - 2 }))}</button></li>` : ''}${(cm.length > 2 && !feedCmtOpen.has(x.id) ? cm.slice(-2) : cm).map(c => { const k = x.comments.indexOf(c), sure = uiState.feedSure === 'c:' + x.id + ':' + k; return `<li class="${c.who === 'user' ? 'mine' : ''}${justNow(c) ? ' fresh' : ''}">${c.who === 'user' ? '' : avatarHtml(c.author)}<span><b>${escapeHtml(c.who === 'user' ? t('pv_you') : c.author)}</b> ${escapeHtml(c.text)}</span><button type="button" class="rph-fd-cdel${sure ? ' sure' : ''}" data-fd="cdel" data-id="${escapeHtml(x.id)}" data-k="${k}" aria-label="${escapeHtml(t(sure ? 'msg_del_sure' : 'feed_cdel'))}" title="${escapeHtml(t(sure ? 'msg_del_sure' : 'feed_cdel'))}"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></li>`; }).join('')}${x.waiting ? `<li class="rph-fd-typing">•••</li>` : ''}</ul>` : ''}
        <div class="rph-fd-reply"${uiState.feedReplyOpen === x.id || x.waiting ? '' : ' hidden'}><input type="text" class="rph-fd-in" maxlength="300" placeholder="${escapeHtml(t('feed_comment_ph'))}" aria-label="${escapeHtml(t('feed_comment_ph'))}"${x.waiting ? ' disabled' : ''}><button type="button" class="rph-fd-send" data-fd="send" data-id="${escapeHtml(x.id)}" aria-label="${escapeHtml(t('feed_send'))}"${x.waiting ? ' disabled' : ''}><i class="fa-solid fa-paper-plane" aria-hidden="true"></i></button></div>
    </article>`;
}
// (2.1.1) a row of faces over the feed: who posted in the last day; a ring until you look.
// A tap brings their newest post into view. Built from the posts already there — no request.

export function feedStories(f) {
    const day = Date.now() - 86400000, seen = f.storySeen && typeof f.storySeen === 'object' ? f.storySeen : {};
    const latest = new Map();
    for (const x of f.posts) if (postShown(x) && x.ts >= day) latest.set(x.author, x);
    if (latest.size < 1) return '';
    const row = [...latest.values()].sort((a, b) => b.ts - a.ts).slice(0, 10);
    return `<div class="rph-fd-stories" role="list" aria-label="${escapeHtml(t('feed_stories'))}">${row.map(x => {
        const fresh = !(Object.prototype.hasOwnProperty.call(seen, x.author) && seen[x.author] >= x.ts);
        return `<button type="button" role="listitem" class="rph-fd-story${fresh ? ' fresh' : ''}" data-fd="story" data-id="${escapeHtml(x.id)}" aria-label="${escapeHtml(x.author + (fresh ? ' · ' + t('feed_story_new') : ''))}">${avatarHtml(x.author)}<small>${escapeHtml(String(x.author).split(/\s+/)[0])}</small></button>`;
    }).join('')}</div>`;
}

export function renderFeedApp(box) {
    const f = feedStore();
    const posts = f.posts.filter(postShown).slice().reverse();
    const head = `<div class="rph-apphead feed"><button type="button" class="rph-tbtn" data-act="home" aria-label="${escapeHtml(t('lk_home'))}" data-focus><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button><b>${escapeHtml(t('app_feed'))}</b>
        <button type="button" class="rph-tbtn" data-fd="more" aria-label="${escapeHtml(t('feed_more'))}" title="${escapeHtml(t('feed_more'))}"${!settings.feedOn || uiState.feedBusy ? ' disabled' : ''}><i class="fa-solid ${uiState.feedBusy ? 'fa-spinner fa-spin' : 'fa-rotate-right'}" aria-hidden="true"></i></button></div>`;
    const off = !settings.feedOn ? `<div class="rph-fd-off"><i class="fa-solid fa-newspaper" aria-hidden="true"></i><b>${escapeHtml(t('feed_off_h'))}</b><p>${escapeHtml(t('feed_off_p'))}</p><button type="button" class="rph-gbtn main" data-fd="on">${escapeHtml(t('feed_turn_on'))}</button></div>` : '';
    const empty = settings.feedOn && !posts.length ? `<div class="rph-fd-off"><i class="fa-solid fa-newspaper" aria-hidden="true"></i><p>${escapeHtml(t(uiState.feedBusy ? 'feed_loading' : 'feed_empty'))}</p></div>` : '';
    const items = posts.map(x => [x.id, feedPostHtml(x)]);
    const clearAll = posts.length ? `<button type="button" class="rph-fd-clear${uiState.feedSure === 'all' ? ' sure' : ''}" data-fd="clear">${escapeHtml(t(uiState.feedSure === 'all' ? 'feed_clear_sure' : 'feed_clear'))}</button>` : '';
    const html = head + `<div class="rph-appbody rph-fd">${off}${empty}${settings.feedOn ? feedStories(f) : ''}${items.map(x => x[1]).join('')}${clearAll}</div>`;
    if (box.dataset.sig === html) return;
    // the comment being typed survives a redraw
    const typing = box.querySelector('.rph-fd-in:focus');
    const keepId = typing && typing.closest('.rph-fd-post')?.dataset.id, keepVal = typing && typing.value;
    const sc = box.querySelector('.rph-appbody.rph-fd');
    // (2.1.1) a like or opening the comments re-drew the whole feed, every card replaying
    // its entrance — the feed twitched. Same head and no notice: only the cards that
    // changed are swapped (without the entrance), new ones come in, gone ones leave.
    const frameSig = head + off + empty + (settings.feedOn ? feedStories(f) : '') + clearAll;
    if (sc && box.querySelector('.rph-apphead.feed') && box.dataset.frame === frameSig) {
        const old = new Map([...sc.querySelectorAll(':scope > .rph-fd-post')].map(el => [el.dataset.id, el]));
        let prev = null;
        for (const [id, h] of items) {
            let el = old.get(id);
            if (el) old.delete(id);
            if (!el || el.dataset.sig !== h) {
                const tpl = document.createElement('template'); tpl.innerHTML = h.trim();
                const fresh = tpl.content.firstElementChild; fresh.dataset.sig = h;
                if (el) { fresh.classList.add('still'); el.replaceWith(fresh); }
                el = fresh;
            }
            // the cards go after the stories row (and before «Clear the feed»)
            const lead = sc.querySelector(':scope > .rph-fd-stories');
            const want = prev ? prev.nextElementSibling : (lead ? lead.nextElementSibling : sc.firstElementChild);
            if (want !== el) sc.insertBefore(el, want);
            prev = el;
        }
        old.forEach(el => el.remove());
    } else {
        const top = sc ? sc.scrollTop : 0;
        box.innerHTML = html; box.dataset.frame = frameSig;
        box.querySelectorAll('.rph-fd-post').forEach((el, k) => { if (items[k]) el.dataset.sig = items[k][1]; });
        const nsc = box.querySelector('.rph-appbody'); if (nsc) nsc.scrollTop = top;
    }
    box.dataset.sig = html;
    if (keepId) { const inp = box.querySelector(`.rph-fd-post[data-id="${CSS.escape(keepId)}"] .rph-fd-in`); if (inp && inp !== document.activeElement) { inp.value = keepVal; inp.focus(); } }
    preloadImageKeys(posts.slice(0, 8).map(x => x.imgKey).filter(Boolean));
    box.querySelectorAll('img.rph-img[data-key]:not([src])').forEach(async im => { im.decoding = 'async'; const u = await imageUrl(im.dataset.key); if (u && im.isConnected) im.src = u; });
}

export const feedCmtOpen = new Set();   // (2.1.6) posts whose every comment is shown (otherwise the last two)

export function armFeedSure(tag) { uiState.feedSure = tag; clearTimeout(uiState.feedSureT); uiState.feedSureT = setTimeout(() => { uiState.feedSure = ''; ((...a) => hooks.onRenderBubbles?.(...a))(); }, 3000); ((...a) => hooks.onRenderBubbles?.(...a))(); }

export function onFeedClick(e) {
    const el = e.target.closest('[data-fd]');
    if (!el || el.disabled) return;
    const id = el.dataset.id, act = el.dataset.fd;
    if (act === 'on') { settings.feedOn = true; saveSettings(); $('#rph-feed-on').prop('checked', true); makeFeedBatch(true); return; }
    if (act === 'more') { makeFeedBatch(true); return; }
    if (act === 'cmore') { const pid = String(el.dataset.id || ''); if (feedCmtOpen.has(pid)) feedCmtOpen.delete(pid); else feedCmtOpen.add(pid); ((...a) => hooks.onRenderBubbles?.(...a))(); return; }
    // (2.1.3) the player cleans the feed: a post, a comment, or everything — each asks for a second tap
    if (act === 'clear') {
        if (uiState.feedSure !== 'all') { armFeedSure('all'); return; }
        const f = feedStore(); dropImages(f.posts.map(x => x.imgKey).filter(Boolean));
        f.posts = []; f.unseen = 0; f.storySeen = {}; uiState.feedSure = ''; uiState.feedReplyOpen = '';
        saveSettings(); ((...a) => hooks.onRenderButton?.(...a))(); ((...a) => hooks.onRenderBubbles?.(...a))(); toastr.info(t('feed_cleared')); return;
    }
    const post = feedStore().posts.find(x => x.id === id);
    if (!post) return;
    if (act === 'story') {
        const f = feedStore();
        if (!f.storySeen || typeof f.storySeen !== 'object' || Array.isArray(f.storySeen)) f.storySeen = {};
        if (!['__proto__', 'constructor', 'prototype'].includes(post.author)) f.storySeen[post.author] = post.ts;
        saveSettings(); ((...a) => hooks.onRenderBubbles?.(...a))();
        const card = document.querySelector(`#rph-layer .rph-fd-post[data-id="${CSS.escape(id)}"]`);
        if (card) { card.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); card.classList.remove('flash'); requestAnimationFrame(() => card.classList.add('flash')); }
        return;
    }
    if (act === 'del') {
        if (uiState.feedSure !== 'p:' + id) { armFeedSure('p:' + id); return; }
        const f = feedStore(); if (post.imgKey) dropImages([post.imgKey]);
        f.posts = f.posts.filter(x => x.id !== id); uiState.feedSure = ''; if (uiState.feedReplyOpen === id) uiState.feedReplyOpen = '';
        saveSettings(); ((...a) => hooks.onRenderBubbles?.(...a))(); return;
    }
    if (act === 'cdel') {
        const k = Number(el.dataset.k), tag = 'c:' + id + ':' + k;
        if (!Number.isInteger(k) || !post.comments[k]) return;
        if (uiState.feedSure !== tag) { armFeedSure(tag); return; }
        post.comments.splice(k, 1); uiState.feedSure = ''; saveSettings(); ((...a) => hooks.onRenderBubbles?.(...a))(); return;
    }
    if (act === 'like') { post.liked = !post.liked; saveSettings(); ((...a) => hooks.onRenderBubbles?.(...a))(); }
    else if (act === 'react') {
        const em = String(el.dataset.e || '');
        if (!FEED_REACTS.includes(em)) return;
        post.userReact = post.userReact === em ? '' : em;
        saveSettings();
        ((...a) => hooks.onRenderBubbles?.(...a))();
    }
    else if (act === 'reply') { uiState.feedReplyOpen = uiState.feedReplyOpen === id ? '' : id; ((...a) => hooks.onRenderBubbles?.(...a))(); const inp = document.querySelector(`#rph-layer .rph-fd-post[data-id="${CSS.escape(id)}"] .rph-fd-in`); if (inp && uiState.feedReplyOpen) inp.focus(); }
    else if (act === 'draw') drawFeedPhoto(id);
    else if (act === 'send') { const inp = el.closest('.rph-fd-reply').querySelector('.rph-fd-in'); const v = inp.value; inp.value = ''; feedComment(id, v); }
}

/* ============================================================
   CALLS (2.1.0). Sometimes, instead of writing first, someone calls:
   a ringing screen with their face — pick up, and the talk goes as
   spoken lines (read out by Tavern's TTS when it is set up); let it
   ring 20 s, and it is a missed call (and, if enabled, a short voice
   message). The player can call too, from a contact's card or the
   «Phone» app, which keeps the call log. The talk stays in the
   conversation, so they remember it. Phone skins only; no groups.
   ============================================================ */
