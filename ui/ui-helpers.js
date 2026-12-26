import { characters } from '../../../../../script.js';
import { escapeHtml, safeImg } from '../core/utils.js';
import { IMG_PREFIX, PHONE_PAGE, currentThread, groupMemberNames, hooks, isDiskImg, isGroup, isPhoneSkin, isUnknown, settings, uiState } from '../core/state.js';
import { t } from '../core/i18n.js';
import { cardFor, genState, imgUrlCache, photoId } from '../features/images.js';

export function groupAvaHtml(id) {
    const m = groupMemberNames(id).slice(0, 3);
    if (!m.length) return `<span class="rph-ava rph-ava-npc rph-ava-grp"><i class="fa-solid fa-users"></i></span>`;
    return `<span class="rph-ava-stack n${m.length}">${m.map(avatarHtml).join('')}</span>`;
}

export function avatarHtml(name) {
    if (!characters.some(c => c.name === name) && Object.values(settings.unknown || {}).some(u => u && (u.from || t('unk_unknown')) === name)) return UNKNOWN_AVA;
    const ch = cardFor(name);
    if (ch && ch.avatar) return `<img class="rph-ava" src="/thumbnail?type=avatar&file=${encodeURIComponent(ch.avatar)}" alt="${escapeHtml(name)}" draggable="false">`;
    let hue = 0; for (const c of String(name)) hue = (hue * 31 + c.charCodeAt(0)) % 360;
    const ini = escapeHtml(String(name).trim().split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase());
    return `<span class="rph-ava rph-ava-npc" style="background:hsl(${hue},45%,40%)">${ini}</span>`;
}


export function phoneTucked() { return isPhoneSkin() && !!settings.phoneMin; }

// Phone skins: drag the phone by its status bar / header. The position is the same
// offsetRight / offsetTop the panel already has, so both stay in sync.

export function contactAva(id) { return isGroup(id) ? groupAvaHtml(id) : isUnknown(id) ? UNKNOWN_AVA : avatarHtml(id); }

export const UNKNOWN_AVA = '<span class="rph-ava rph-ava-npc rph-ava-unk"><i class="fa-solid fa-user-secret" aria-hidden="true"></i></span>';
// (2.1.0) with something unread, the list shows the newest message FROM them (not your own words or a call line)

export function imgTag(ref, allowLink) {
    if (isDiskImg(ref)) {
        return `<img class="rph-img loaded instant" src="${escapeHtml(ref)}" alt="" draggable="false" decoding="async">`;
    }
    if (typeof ref === 'string' && ref.startsWith(IMG_PREFIX)) {
        const u = imgUrlCache.get(ref) || '';
        return `<img class="rph-img${u ? ' loaded instant' : ''}" data-key="${escapeHtml(ref)}"${u ? ` src="${escapeHtml(u)}"` : ''} alt="" draggable="false" decoding="async">`;
    }
    const src = allowLink && /^https:\/\/[^\s"'<>]+$/i.test(String(ref || '')) ? escapeHtml(ref) : safeImg(ref);
    return `<img class="rph-img" src="${src}" draggable="false" decoding="async">`;
}
// a photo the character only described: an icon — and, with generation on, a way to develop it

export function photoPlaceholder(cur, m, mine, imgOn) {
    if (!imgOn || mine) return `<div class="rph-photo"><i class="fa-regular fa-image"></i></div>`;
    const st = genState.get(photoId(cur, m));
    if (st === 'queued' || st === 'busy') {
        return `<div class="rph-photo busy" data-ts="${escapeHtml(m.ts)}"><i class="fa-solid fa-spinner fa-spin"></i><span class="rph-develop">${escapeHtml(t('img_drawing'))}</span>` +
            `<i class="fa-solid fa-xmark rph-photo-stop" title="${escapeHtml(t('img_cancel'))}"></i></div>`;
    }
    if (st && st.err) {
        return `<div class="rph-photo err" data-ts="${escapeHtml(m.ts)}" title="${escapeHtml(st.err)}"><i class="fa-solid fa-rotate-right"></i><span class="rph-develop">${escapeHtml(t('img_retry'))}</span></div>`;
    }
    return `<div class="rph-photo can-gen" data-ts="${escapeHtml(m.ts)}"><i class="fa-regular fa-image"></i><span class="rph-develop"><i class="fa-solid fa-camera"></i> ${escapeHtml(t('img_develop'))}</span></div>`;
}
// (2.1.6) on a call a «[voice message: "words"]» is just the words said — the tag leaked onto the call screen

export function loadEarlier(stack) {
    if (uiState.loadingEarlier || !isPhoneSkin()) return;
    const th = currentThread();
    if (uiState.phoneWindow >= th.length) return;
    uiState.loadingEarlier = true;
    try {
        const before = stack.scrollHeight - stack.scrollTop;
        uiState.phoneWindow = Math.min(th.length, uiState.phoneWindow + PHONE_PAGE);
        ((...a) => hooks.onRenderBubbles?.(...a))();
        stack.scrollTop = stack.scrollHeight - before;
    } finally { uiState.loadingEarlier = false; }
}

export function cardPortrait(n) {
    const ch = cardFor(n);
    if (!ch || !ch.avatar) return avatarHtml(n);
    return `<button type="button" class="rph-card-pic" data-full="/characters/${escapeHtml(encodeURIComponent(ch.avatar))}" aria-label="${escapeHtml(t('pic_full', { name: n }))}"><img src="/thumbnail?type=avatar&file=${escapeHtml(encodeURIComponent(ch.avatar))}" alt="" draggable="false"></button>`;
}

export function openPicView(url, from) {
    const host = from.closest('.rph-view, #rph-roster') || document.body;
    host.querySelector('.rph-pic-view')?.remove();
    const v = document.createElement('div');
    v.className = 'rph-pic-view'; v.setAttribute('role', 'dialog'); v.setAttribute('aria-modal', 'true'); v.tabIndex = -1;
    v.setAttribute('aria-label', from.getAttribute('aria-label') || '');
    const close = document.createElement('button'); close.type = 'button'; close.className = 'rph-tbtn rph-pic-x'; close.setAttribute('aria-label', t('gal_close')); close.innerHTML = '<i class="fa-solid fa-xmark" aria-hidden="true"></i>';
    const im = new Image(); im.alt = ''; im.src = url;
    v.append(im, close);
    const done = () => { v.remove(); document.removeEventListener('keydown', key, true); from.focus({ preventScroll: true }); };
    const key = e => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); done(); } };
    v.addEventListener('click', done); document.addEventListener('keydown', key, true);
    host.appendChild(v); v.focus({ preventScroll: true });
}
document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('.rph-card-pic'); if (b && b.dataset.full && b.dataset.full.startsWith('/characters/')) { e.preventDefault(); e.stopPropagation(); openPicView(b.dataset.full, b); } }, true);
