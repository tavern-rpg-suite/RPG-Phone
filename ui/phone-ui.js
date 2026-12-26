import { characters, name1 } from '../../../../../script.js';
import { escapeHtml, fmtSize, safeImg, whoHue } from '../core/utils.js';
import { PHONE_PAGE, PHONE_VIEWS, agoLabel, aliasesOf, avaKey, calNews, castOfContact, classify, contactLabel, contactList, contactMembers, conversations, currentContact, currentThread, dailySparks, feedStore, finishKeptInvite, groupMemberNames, imgCfg, isCallLine, isGroup, isPhoneSkin, isUnknown, mapBridge, msgKey, nestedSender, openContact, ownGroup, presenceOf, sameRun, saveSettings, settings, shownInLists, statusOf, storyEvent, storyWorld, stripNamePrefix, threadOf, uiState, unreadOf, voiceMeta, voiceParts, whenShort } from '../core/state.js';
import { t } from '../core/i18n.js';
import { interruptDelivery } from '../core/api.js';
import { PROMPT_PRESETS } from '../core/prompts.js';
import { GEMINI_VOICES, VOICE_MANNERS } from '../voice/voice.js';
import { dropVoiceRef, saveVoiceRef, testContactVoice } from '../voice/voice-call-engine.js';
import { openRealDiary } from '../core/diary-bridge.js';
import { decodedImgUrls, dropImages, genState, imageUrl, imgStore, newImgKey, photoId, preloadImageKeys, preloadImageUrl, putImage, saveImage } from '../features/images.js';
import { avatarHtml, contactAva, imgTag, loadEarlier, phoneTucked, photoPlaceholder } from './ui-helpers.js';
import { onFeedClick, postShown, renderFeedApp } from '../features/feed.js';
import { calUpcoming, onCalendarClick, onGalleryClick, onMailClick, onMapsClick, onMusicClick, renderCalendarApp, renderGalleryApp, renderMailApp, renderMapsApp, renderMusicApp } from '../features/apps-media.js';
import { onShopClick, renderShopApp } from '../features/shop.js';
import { newsRow, newsSig, onCallClick, openSuite, renderCall, renderCallsApp, startCall, suiteNews } from '../voice/calls.js';
import { addPending, closeReactBar, giftOf, inviteBar, onStackClick, replayMoment, sendFromBar } from '../features/messaging.js';
import { renderRoster } from './roster-ui.js';
import { enhanceSelects } from './picks.js';

export function ensureLayer() {
    if (!document.getElementById('rph-layer')) {
        const d = document.createElement('div');
        d.id = 'rph-layer';
        // .rph-screen is display:contents in the 'arc' skin, so the original layout is
        // exactly what it was; the status bar, header and home line exist only for phones
        d.innerHTML = `
            <div class="rph-screen">
                <div class="rph-wall-layer" aria-hidden="true"><img class="rph-wall-img a" alt="" draggable="false"><img class="rph-wall-img b" alt="" draggable="false"></div>
                <div class="rph-status">
                    <span class="rph-clock"></span><span class="rph-island"></span>
                    <span class="rph-sicons"><i class="fa-solid fa-signal"></i><i class="fa-solid fa-wifi"></i><i class="fa-solid fa-battery-three-quarters"></i></span>
                </div>
                <div class="rph-view rph-v-lock" role="region"></div>
                <div class="rph-view rph-v-home" role="region"></div>
                <div class="rph-view rph-v-app" role="region"></div>
                <div class="rph-view rph-v-call" role="region"></div>
                <div class="rph-top">
                    <i class="fa-solid fa-chevron-left rph-tbtn" id="rph-contacts"></i>
                    <span class="rph-top-ava" data-nodrag="1"></span>
                    <div class="rph-top-who" data-nodrag="1"><b class="rph-top-name"></b><small class="rph-top-sub"></small></div>
                    <i class="fa-solid fa-phone rph-tbtn" id="rph-top-call" role="button" tabindex="0"></i>
                    <i class="fa-solid fa-sliders rph-tbtn" id="rph-top-cfg" role="button" tabindex="0"></i>
                    <i class="fa-solid fa-chevron-down rph-tbtn" id="rph-min" role="button" tabindex="0"></i>
                </div>
                <div id="rph-tabs"></div>
                <div id="rph-invite-slot" aria-live="polite"></div>
                <div id="rph-stack"></div>
                <div id="rph-bar">
                    <div id="rph-pend" hidden></div>
                    <i class="fa-solid fa-book" id="rph-diary-btn"></i>
                    <i class="fa-solid fa-paperclip" id="rph-attach"></i>
                    <input type="file" id="rph-file" multiple style="display:none">
                    <input type="text" id="rph-input" placeholder="" maxlength="800">
                    <i class="fa-solid fa-paper-plane" id="rph-send"></i>
                </div>
                <div class="rph-sheet-slot" id="rph-sheet-slot"></div>
                <div class="rph-home"></div>
            </div>`;
        document.body.appendChild(d);

        d.addEventListener('wheel', (e) => {
            // over horizontal chip/contact strips: scroll sideways with the mouse wheel
            const hStrip = e.target.closest && e.target.closest('#rph-tabs, .rph-gal-chips, .rph-fd-stories');
            if (hStrip && hStrip.scrollWidth > hStrip.clientWidth + 1) {
                hStrip.scrollLeft += (e.deltaY || e.deltaX);
                e.preventDefault();
                return;
            }
            if (isPhoneSkin()) return;   // a phone screen scrolls natively
            const th = currentThread();
            const max = Math.max(0, th.length - settings.visibleCount);
            uiState.scrollOffset = Math.max(0, Math.min(max, uiState.scrollOffset + (e.deltaY > 0 ? -1 : 1)));
            e.preventDefault();
            renderBubbles();
        }, { passive: false });

        $('#rph-diary-btn').on('click', () => openRealDiary());
        $('#rph-attach').on('click', () => { const f = document.getElementById('rph-file'); if (f && !uiState.busy) f.click(); });
        $('#rph-file').on('change', function () {
            const files = this.files;
            if (files && files.length) addPending(files);
            this.value = '';   // the same files can be picked again next time
        });
        // the input is cleared by sendUserText itself, only after every check has passed —
        // clearing it here used to silently destroy the text when sending was not possible
        $('#rph-send').on('click', () => sendFromBar());
        $('#rph-input').on('keydown', (e) => {
            e.stopPropagation();
            if (e.key === 'Enter') sendFromBar();
        }).on('input', function () {
            const cur = currentContact();
            if (cur && this.value.trim().length > 0 && uiState.deliveringFor === cur) {
                interruptDelivery(cur);
            }
        });
        // clickable chat header opens quick character settings sheet (empty header stays draggable)
        const toggleSheet = () => {
            if (!isPhoneSkin()) return;
            const cur = currentContact();
            if (!cur || isGroup(cur) || isUnknown(cur)) return;
            uiState.charSheet = uiState.charSheet === cur ? '' : cur;
            renderCharSheet();
        };
        d.querySelector('.rph-top-ava').addEventListener('click', toggleSheet);
        d.querySelector('.rph-top-who').addEventListener('click', toggleSheet);
        d.querySelector('.rph-top-who').addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleSheet(); }
        });
        const shSlot = document.getElementById('rph-sheet-slot');
        if (shSlot) {
            shSlot.addEventListener('click', onSheetClick);
            shSlot.addEventListener('change', onSheetChange);
            shSlot.addEventListener('keydown', e => {
                if (!e.target.closest('input, textarea, select')) return;
                // Escape still closes the sheet: leaving the field first saves what was typed
                if (e.key === 'Escape') e.target.blur(); else e.stopPropagation();
            });
        }
        // phone skins: ‹ goes back to the list of conversations; the floating bubbles keep their roster
        $('#rph-contacts').on('click', () => { if (isPhoneSkin()) { setView('messages'); return; } renderRoster(); $('#rph-roster').toggleClass('visible'); });
        // quick jump from chat header straight to full contact settings (mute/hide/block/card) or group editor
        const openTopCfg = () => {
            if (!isPhoneSkin()) return;
            const cur = currentContact();
            if (!cur || isUnknown(cur)) return;
            if (isGroup(cur)) {
                if (!ownGroup(cur)) return;
                uiState.charSheet = '';
                uiState.rosterDetail = null;
                uiState.rosterEdit = cur;
                const rb = document.getElementById('rph-roster-body');
                if (rb) rb.dataset.sig = '';
                setView('contacts');
                return;
            }
            uiState.charSheet = '';
            uiState.rosterDetail = cur;
            uiState.rosterTab = 'setup';
            const rb = document.getElementById('rph-roster-body');
            if (rb) rb.dataset.sig = '';
            setView('contacts');
        };
        $('#rph-top-cfg').on('click', openTopCfg).on('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openTopCfg(); }
        });
        const openTopCall = () => {
            if (!isPhoneSkin()) return;
            const cur = currentContact();
            if (!cur || isGroup(cur) || isUnknown(cur) || settings.blocked[cur]) return;
            if (uiState.call) { toastr.info(t('call_busy')); return; }
            uiState.charSheet = '';
            startCall(cur, 'out');
        };
        $('#rph-top-call').on('click', openTopCall).on('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openTopCall(); }
        });
        // the line at the bottom of a phone is its home button
        d.querySelector('.rph-home').addEventListener('click', () => { if (isPhoneSkin()) { uiState.phoneLocked = false; setView('home'); } });
        d.querySelector('.rph-v-home').addEventListener('click', onHomeClick);
        d.querySelector('.rph-v-app').addEventListener('click', onHomeClick);
        d.querySelector('.rph-v-app').addEventListener('click', onFeedClick);
        d.querySelector('.rph-v-call').addEventListener('click', onCallClick);
        d.querySelector('.rph-v-app').addEventListener('click', onGalleryClick);
        d.querySelector('.rph-v-app').addEventListener('click', onCalendarClick);
        d.querySelector('.rph-v-app').addEventListener('click', onMapsClick);
        d.querySelector('.rph-v-app').addEventListener('click', onMailClick);
        d.querySelector('.rph-v-app').addEventListener('click', onMusicClick);
        d.querySelector('.rph-v-app').addEventListener('click', onShopClick);
        d.querySelector('.rph-v-lock').addEventListener('click', onLockClick);
        d.addEventListener('keydown', (e) => {
            if (!isPhoneSkin()) return;
            if (e.key === 'Escape' && uiState.charSheet) {
                e.preventDefault(); e.stopPropagation();
                uiState.charSheet = ''; renderCharSheet(); return;
            }
            if (e.key === 'Enter' && e.target.classList.contains('rph-fd-in')) { e.preventDefault(); e.stopPropagation(); e.target.closest('.rph-fd-reply').querySelector('.rph-fd-send').click(); return; }
            if (e.target.classList.contains('rph-fd-in')) { e.stopPropagation(); return; }   // Tavern's hotkeys stay out of a comment
            if (e.target.closest('.rph-cal-form')) { e.stopPropagation(); if (e.key === 'Enter' && e.target.classList.contains('rph-cal-text')) { e.preventDefault(); d.querySelector('.rph-cal-form [data-cal="save"]')?.click(); } if (e.key !== 'Escape') return; if (e.key === 'Escape') { e.preventDefault(); uiState.calEdit = null; renderBubbles(); return; } }
            if (e.target.classList.contains('rph-call-in')) { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); e.target.closest('.rph-call-say').querySelector('.rph-call-send').click(); } return; }
            if (uiState.call) return;   // a call is ended only by its own red button
            if (settings.phoneView === 'shop' && uiState.shopBuying && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); uiState.shopBuying = ''; renderBubbles(); return; }
            if (settings.phoneView === 'mail' && uiState.mailOpen && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); uiState.mailOpen = ''; renderBubbles(); return; }
            if (settings.phoneView === 'maps' && uiState.mapOpen && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); uiState.mapOpen = ''; uiState.mapShare = false; renderBubbles(); return; }
            if (settings.phoneView === 'gallery' && uiState.galOpen) {
                if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); uiState.galLast = uiState.galOpen; uiState.galOpen = ''; renderBubbles(); return; }
                if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); d.querySelector(`.rph-gal-act[data-gal="${e.key === 'ArrowRight' ? 'next' : 'prev'}"]`)?.click(); return; }
            }
            if (e.key === 'Escape' && (uiState.phoneLocked || ['messages', 'contacts', 'feed', 'calls', 'gallery', 'calendar', 'maps', 'mail', 'music', 'shop'].includes(settings.phoneView)) && !e.target.closest('input, textarea, select')) {
                e.preventDefault(); e.stopPropagation();
                if (uiState.phoneLocked) { uiState.phoneLocked = false; setView('home'); } else setView(settings.phoneView === 'contacts' && uiState.rosterDetail ? 'contacts' : 'home');
                if (settings.phoneView === 'contacts' && uiState.rosterDetail) { uiState.rosterDetail = null; renderRoster(); }
            } else if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-act]:not(button)')) { e.preventDefault(); e.target.click(); }
        });
        $('#rph-min').on('click', () => {
            settings.phoneMin = true; saveSettings();
            $('#rph-roster').removeClass('visible');
            renderBubbles(); renderButton();
        });
        setupPhoneDrag(d);
        document.getElementById('rph-stack').addEventListener('click', onStackClick);
        document.getElementById('rph-stack').addEventListener('scroll', onStackScroll, { passive: true });
    }
    $('#rph-input').attr('placeholder', t(uiState.pendingFiles.length ? 'caption_ph' : 'ph'));
    $('#rph-diary-btn').attr('title', t('diary_btn'));
    $('#rph-attach').attr('title', t('attach'));
    $('#rph-contacts').attr('title', t('contacts'));
    $('#rph-min').attr('title', t('minimize'));
}


export function setupPhoneDrag(layer) {
    /* OPTIMIZATION (2.0.0), by the suite's own rules for dragging:
       – the phone's box is read ONCE, on press — never inside the move;
       – the position is written at most once per frame (requestAnimationFrame);
       – `transform` is not touched: the phone's entrance animation owns it, and
         borrowing it made the phone replay that animation every time it was let go. */
    let drag = null, raf = 0;
    const paint = () => {
        raf = 0;
        if (!drag) return;
        layer.style.right = drag.right + 'px';
        layer.style.top = drag.top + 'px';
    };
    layer.addEventListener('pointerdown', (e) => {
        if (!isPhoneSkin() || e.button !== 0 || window.innerWidth <= 600) return;
        const grip = e.target.closest && e.target.closest('.rph-status, .rph-top');
        if (!grip || e.target.closest('.rph-tbtn, button, input, select, textarea, [data-nodrag]')) return;
        const r = layer.getBoundingClientRect();              // the only read
        const vw = window.innerWidth, vh = window.innerHeight;
        drag = {
            id: e.pointerId,
            // distance from the cursor to the phone's right and top edges, kept while moving
            shiftR: (vw - e.clientX) - (vw - r.right), shiftT: e.clientY - r.top,
            maxR: Math.max(0, vw - r.width), maxT: Math.max(0, vh - r.height), vw,
            right: vw - r.right, top: r.top
        };
        try { layer.setPointerCapture(e.pointerId); } catch (err) { }
        layer.classList.add('dragging');
        e.preventDefault();
    });
    layer.addEventListener('pointermove', (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        drag.right = Math.max(0, Math.min(drag.maxR, (drag.vw - e.clientX) - drag.shiftR));
        drag.top = Math.max(0, Math.min(drag.maxT, e.clientY - drag.shiftT));
        if (!raf) raf = requestAnimationFrame(paint);
    });
    const end = (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        if (raf) { cancelAnimationFrame(raf); raf = 0; }
        paint();                                              // land exactly where it was let go
        settings.offsetRight = Math.round(drag.right);
        settings.offsetTop = Math.round(drag.top);
        drag = null;
        try { layer.releasePointerCapture(e.pointerId); } catch (err) { }
        layer.classList.remove('dragging');
        saveSettings();
        $('#rph-right').val(settings.offsetRight); $('#rph-top').val(settings.offsetTop);
    };
    layer.addEventListener('pointerup', end);
    layer.addEventListener('pointercancel', end);
}

// wallpaper: the picture lives in the browser's storage; only its key is in the settings

export function applyWallpaper(layer) {
    layer.style.setProperty('--ph-dim', String(Math.max(0, Math.min(80, settings.wallDim)) / 100));
    const key = settings.wallKey || '';
    if (layer.dataset.wall === key) return;
    layer.dataset.wall = key;
    const seq = (layer._wallSeq = (layer._wallSeq || 0) + 1);
    const imgA = layer.querySelector('.rph-wall-img.a');
    const imgB = layer.querySelector('.rph-wall-img.b');
    if (!key) {
        if (imgA) { imgA.classList.remove('on'); imgA.removeAttribute('src'); }
        if (imgB) { imgB.classList.remove('on'); imgB.removeAttribute('src'); }
        layer.style.removeProperty('--ph-wall');
        return;
    }
    imageUrl(key).then(async u => {
        if (seq !== layer._wallSeq || layer.dataset.wall !== key) return;
        if (!u) {
            if (imgA) imgA.classList.remove('on');
            if (imgB) imgB.classList.remove('on');
            layer.style.removeProperty('--ph-wall');
            return;
        }
        await preloadImageUrl(u);
        if (seq !== layer._wallSeq || layer.dataset.wall !== key) return;
        if (imgA && imgB) {
            const next = imgA.classList.contains('on') ? imgB : imgA;
            const prev = next === imgA ? imgB : imgA;
            if (next.getAttribute('src') !== u) next.src = u;
            requestAnimationFrame(() => {
                if (seq !== layer._wallSeq || layer.dataset.wall !== key) return;
                next.classList.add('on');
                prev.classList.remove('on');
            });
        } else {
            layer.style.setProperty('--ph-wall', `url("${u.replace(/["\\]/g, '')}")`);
        }
    });
}

export async function setWallpaper(file) {
    const data = await new Promise(resolve => {
        const fr = new FileReader();
        fr.onerror = () => resolve(null);
        fr.onload = () => {
            const im = new Image();
            im.onerror = () => resolve(null);
            im.onload = () => {
                try {
                    // a phone screen never needs more than this; keeps the store small
                    const k = Math.min(1, 1280 / Math.max(im.width, im.height));
                    const cv = document.createElement('canvas');
                    cv.width = Math.max(1, Math.round(im.width * k)); cv.height = Math.max(1, Math.round(im.height * k));
                    cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
                    cv.toBlob(b => resolve(b), 'image/jpeg', 0.86);
                } catch (e) { resolve(null); }
            };
            im.src = fr.result;
        };
        fr.readAsDataURL(file);
    });
    if (!data) { toastr.warning(t('err')); return; }
    const ref = await saveImage(data, 'wall');
    if (!ref) { toastr.warning(t('wall_nostore')); return; }
    const old = settings.wallKey;
    settings.wallKey = ref;
    saveSettings();
    if (old && old !== ref) dropImages([old]);
    $('#rph-wall-clear').toggle(true);
    $('#rph-walldim-row').toggle(true);
    renderBubbles(true);
}

export function clearWallpaper() {
    if (settings.wallKey) dropImages([settings.wallKey]);
    settings.wallKey = '';
    saveSettings();
    const l = document.getElementById('rph-layer');
    if (l) {
        l._wallSeq = (l._wallSeq || 0) + 1;
        delete l.dataset.wall;
        l.style.removeProperty('--ph-wall');
        l.querySelectorAll('.rph-wall-img').forEach(im => { im.classList.remove('on'); im.removeAttribute('src'); });
    }
    $('#rph-wall-clear').toggle(false);
    $('#rph-walldim-row').toggle(false);
    renderBubbles(true);
}

// header of the phone skins: who this conversation is with, and whether they are typing

export function renderPhoneTop(cur) {
    const ava = document.querySelector('#rph-layer .rph-top-ava');
    if (!ava) return;
    const label = cur ? contactLabel(cur) : t('title');
    const avaHtml = !cur ? '<span class="rph-ava rph-ava-npc"><i class="fa-solid fa-mobile-screen-button"></i></span>'
        : contactAva(cur);
    const who = String(cur || '') + '|' + (cur ? (isGroup(cur) ? groupMemberNames(cur).slice(0, 3).map(n => n + avaKey(n)).join(',') : avaKey(cur)) : '');
    if (ava.dataset.who !== who) { ava.innerHTML = avaHtml; ava.dataset.who = who; }
    const whoBox = document.querySelector('#rph-layer .rph-top-who');
    const canSheet = !!(cur && !isGroup(cur) && !isUnknown(cur));
    ava.classList.toggle('clickable', canSheet);
    if (whoBox) {
        whoBox.classList.toggle('clickable', canSheet);
        if (canSheet) {
            whoBox.setAttribute('role', 'button');
            whoBox.tabIndex = 0;
            whoBox.title = t('sheet_hdr_tip');
            ava.title = t('sheet_hdr_tip');
        } else {
            whoBox.removeAttribute('role');
            whoBox.removeAttribute('tabindex');
            whoBox.removeAttribute('title');
            ava.removeAttribute('title');
        }
    }
    const nameEl = document.querySelector('#rph-layer .rph-top-name');
    if (nameEl && nameEl.textContent !== label) nameEl.textContent = label;
    const typing = uiState.busy && cur && uiState.busyFor === cur;
    { const sl = document.getElementById('rph-invite-slot'); if (sl && !sl.dataset.wired) { sl.dataset.wired = '1'; sl.addEventListener('click', e => { const b = e.target.closest('.rph-replay'); if (b && !b.disabled) { replayMoment(String(b.dataset.id)); return; } const endB = e.target.closest('.rph-inv-end'); if (endB && finishKeptInvite(String(endB.dataset.id))) renderBubbles(); }); } }
    { const sl = document.getElementById('rph-invite-slot'); if (sl) { const h = cur ? inviteBar(cur) : ''; if (sl.dataset.sig !== h) { sl.innerHTML = h; sl.dataset.sig = h; } } }
    const callBtn = document.getElementById('rph-top-call');
    if (callBtn) {
        const canCall = !!(cur && !isGroup(cur) && !isUnknown(cur) && !settings.blocked[cur]);
        callBtn.style.display = canCall ? '' : 'none';
        if (canCall) {
            const cTip = t('top_call');
            callBtn.title = cTip;
            callBtn.setAttribute('aria-label', cTip);
        }
    }
    const cfgBtn = document.getElementById('rph-top-cfg');
    if (cfgBtn) {
        const isOwnG = !!(cur && isGroup(cur) && ownGroup(cur));
        const canCfg = !!(cur && !isUnknown(cur) && (!isGroup(cur) || isOwnG));
        cfgBtn.style.display = canCfg ? '' : 'none';
        if (canCfg) {
            cfgBtn.className = `fa-solid ${isOwnG ? 'fa-pen' : 'fa-sliders'} rph-tbtn`;
            const tip = t(isOwnG ? 'top_group_edit' : 'top_contact_settings');
            cfgBtn.title = tip;
            cfgBtn.setAttribute('aria-label', tip);
        }
    }
    const sub = document.querySelector('#rph-layer .rph-top-sub');
    if (sub) {
        if (!cur) {
            sub.textContent = '';
            sub.dataset.sig = '';
            sub.removeAttribute('title');
            sub.classList.remove('typing');
        } else if (isGroup(cur)) {
            const gGoal = ownGroup(cur)?.goal || '';
            const html = typing
                ? `<span class="rph-top-grp-meta">${escapeHtml(uiState.typingName ? t('typing_who', { name: uiState.typingName }) : t('typing'))}</span>`
                : `<span class="rph-top-grp-meta">${escapeHtml(t('grp_members', { n: contactMembers(cur).length }))}</span>${gGoal ? `<span class="rph-top-grp-goal">${escapeHtml(gGoal)}</span>` : ''}`;
            if (sub.dataset.sig !== html) { sub.innerHTML = html; sub.dataset.sig = html; }
            sub.removeAttribute('title');
            sub.classList.toggle('typing', !!typing);
        } else {
            sub.removeAttribute('title');
            const p = presenceOf(cur);
            if (p) {
                const txt = p.kind === 'typing' ? p.label : [p.label, p.mapInfo].filter(Boolean).join(' · ');
                const html = `<span class="rph-pres-dot ${p.kind}" aria-hidden="true"></span><span class="rph-pres-txt">${escapeHtml(txt)}</span>`;
                if (sub.dataset.sig !== html) { sub.innerHTML = html; sub.dataset.sig = html; }
                sub.classList.toggle('typing', p.kind === 'typing');
            } else {
                const txt = statusOf(cur) || t('online');
                if (sub.textContent !== txt) sub.textContent = txt;
                sub.dataset.sig = '';
                sub.classList.toggle('typing', !!typing);
            }
        }
    }
}

/* ============================================================
   QUICK CHARACTER SETTINGS SHEET (2.3.0)
   Slides up inside the phone screen when tapping the chat or call header.
   ============================================================ */

function sheetBodyHtml(id) {
    const vCfg = (settings.voices && typeof settings.voices[id] === 'object') ? settings.voices[id] : {};
    const prov = vCfg.provider || (GEMINI_VOICES.includes(vCfg.voice) ? 'gemini_st' : 'default');
    const curVoice = vCfg.voice || '';
    const isCustomVoice = prov === 'naga_gemini' && curVoice && !GEMINI_VOICES.includes(curVoice);
    const curManner = vCfg.manner || '';
    const customManner = curManner && !Object.prototype.hasOwnProperty.call(VOICE_MANNERS, curManner);
    const curPrompt = (settings.charPrompt && settings.charPrompt[id]) || '';
    const initOn = !settings.muted[id];
    const showVoiceSel = prov === 'gemini_st' || prov === 'naga_gemini';
    const showFishRef = prov === 'fish_local';
    const showStage2 = prov === 'naga_gemini' || prov === 'fish_local';
    const provHintKey = prov === 'gemini_st' ? 'sheet_tts_hint_gemini'
        : prov === 'naga_gemini' ? 'sheet_tts_hint_naga'
            : prov === 'fish_local' ? 'sheet_tts_hint_fish' : 'sheet_tts_hint_def';
    return `<div class="rph-sheet-sec">
                <label class="rph-sh-lbl" for="rph-sh-prov">${escapeHtml(t('sheet_tts_prov'))}</label>
                <select id="rph-sh-prov" class="rph-sh-in rph-sh-prov" data-sh-field="prov">
                    <option value="default" data-desc="${escapeHtml(t('sheet_tts_hint_def'))}"${prov === 'default' ? ' selected' : ''}>${escapeHtml(t('sheet_tts_def'))}</option>
                    <option value="gemini_st" data-desc="${escapeHtml(t('sheet_tts_hint_gemini'))}"${prov === 'gemini_st' ? ' selected' : ''}>${escapeHtml(t('sheet_tts_gemini'))}</option>
                    <option value="naga_gemini" data-desc="${escapeHtml(t('sheet_tts_hint_naga'))}"${prov === 'naga_gemini' ? ' selected' : ''}>${escapeHtml(t('sheet_tts_naga'))}</option>
                    <option value="fish_local" data-desc="${escapeHtml(t('sheet_tts_hint_fish'))}"${prov === 'fish_local' ? ' selected' : ''}>${escapeHtml(t('sheet_tts_fish'))}</option>
                </select>
                <small class="rph-sh-hint rph-sh-prov-hint">${escapeHtml(t(provHintKey))}</small>
                ${showVoiceSel ? `<div class="rph-sh-row">
                    <select class="rph-sh-in rph-sh-voice" data-sh-field="voice" aria-label="${escapeHtml(t('sheet_tts_voice'))}">
                        <option value="">— ${escapeHtml(t('sheet_tts_voice'))} —</option>
                        ${GEMINI_VOICES.map(vn => `<option value="${escapeHtml(vn)}"${curVoice === vn ? ' selected' : ''}>${escapeHtml(vn)}</option>`).join('')}
                        ${prov === 'naga_gemini' ? `<option value="__custom__"${isCustomVoice ? ' selected' : ''}>${escapeHtml(t('sheet_tts_voice_custom'))}</option>` : ''}
                    </select>
                    <button type="button" class="rph-gbtn quiet rph-sh-try" data-sh="try-voice" aria-label="${escapeHtml(t('sheet_try'))}" title="${escapeHtml(t('sheet_try'))}"><i class="fa-solid fa-play" aria-hidden="true"></i></button>
                </div>
                ${prov === 'naga_gemini' ? `<input type="text" class="rph-sh-in rph-sh-voice-own" data-sh-field="voice-custom" maxlength="120" placeholder="${escapeHtml(t('sheet_tts_voice_ph'))}" value="${escapeHtml(isCustomVoice ? curVoice : '')}"${isCustomVoice ? '' : ' hidden'}>` : ''}` : ''}
                ${showFishRef ? `<div class="rph-sh-row">
                    <input type="text" class="rph-sh-in rph-sh-ref" data-sh-field="ref" maxlength="200" placeholder="${escapeHtml(t('sheet_fish_ref_ph'))}" value="${escapeHtml(vCfg.ref || '')}">
                    <button type="button" class="rph-gbtn quiet rph-sh-try" data-sh="try-voice" aria-label="${escapeHtml(t('sheet_try'))}" title="${escapeHtml(t('sheet_try'))}"><i class="fa-solid fa-play" aria-hidden="true"></i></button>
                </div>
                <div class="rph-sh-refrow">
                    <button type="button" class="rph-gbtn quiet rph-sh-refbtn" data-sh="ref-up"><i class="fa-solid fa-upload" aria-hidden="true"></i> ${escapeHtml(t('sheet_ref_up'))}</button>
                    ${vCfg.refKey ? `<button type="button" class="rph-gbtn quiet rph-sh-refbtn" data-sh="ref-clear" title="${escapeHtml(t('sheet_ref_clear'))}"><i class="fa-solid fa-trash" aria-hidden="true"></i></button>` : ''}
                    <input type="file" class="rph-sh-reffile" accept="audio/*,.wav,.mp3,.ogg,.flac" data-sh-field="ref-file" hidden>
                </div>
                <small class="rph-sh-hint">${escapeHtml(vCfg.refName ? vCfg.refName : t('sheet_ref_none'))}</small>
                <input type="text" class="rph-sh-in rph-sh-reftxt" data-sh-field="ref-text" maxlength="500" placeholder="${escapeHtml(t('sheet_ref_txt_ph'))}" value="${escapeHtml(vCfg.refText || '')}">` : ''}
                ${prov !== 'default' ? `<select class="rph-sh-in rph-sh-manner" data-sh-field="manner" aria-label="${escapeHtml(t('sheet_tts_manner'))}">
                    <option value="">— ${escapeHtml(t('sheet_tts_manner'))} —</option>
                    ${Object.keys(VOICE_MANNERS).map(mk => `<option value="${escapeHtml(mk)}"${curManner === mk ? ' selected' : ''}>${escapeHtml(t('manner_' + mk))}</option>`).join('')}
                    <option value="own"${customManner ? ' selected' : ''}>${escapeHtml(t('pr_custom'))}</option>
                </select>
                <input type="text" class="rph-sh-in rph-sh-own" data-sh-field="manner-own" maxlength="200" placeholder="${escapeHtml(t('sheet_tts_manner'))}" value="${escapeHtml(customManner ? curManner : '')}"${customManner ? '' : ' hidden'}>` : ''}
                ${showStage2 ? `<small class="rph-sh-hint">${escapeHtml(t('sheet_tts_hint_live'))}</small>` : ''}
            </div>

            <div class="rph-sheet-sec">
                <label class="rph-sh-chk"><input type="checkbox" data-sh-field="init"${initOn ? ' checked' : ''}><span>${escapeHtml(t('sheet_init_calls'))}</span></label>
                <label class="rph-sh-chk"><input type="checkbox" data-sh-field="live-call"${settings.liveCallPrompt ? ' checked' : ''}><span>${escapeHtml(t('set_live_call_prompt'))}</span></label>
            </div>

            <div class="rph-sheet-sec">
                <label class="rph-sh-lbl" for="rph-sh-prompt">${escapeHtml(t('sheet_prompt_style'))}</label>
                <select id="rph-sh-prompt" class="rph-sh-in rph-sh-prompt" data-sh-field="prompt">
                    <option value=""${!curPrompt ? ' selected' : ''}>${escapeHtml(t('sheet_prompt_global'))}</option>
                    ${PROMPT_PRESETS.map(pr => `<option value="${escapeHtml(pr.id)}"${curPrompt === pr.id ? ' selected' : ''}>${escapeHtml(t('pr_' + pr.id))}</option>`).join('')}
                </select>
            </div>

            <div class="rph-sheet-btns">
                <button type="button" class="rph-gbtn quiet" data-sh="diary"><i class="fa-solid fa-book" aria-hidden="true"></i> ${escapeHtml(t('sheet_open_diary'))}</button>
                <button type="button" class="rph-gbtn quiet" data-sh="card"><i class="fa-solid fa-address-card" aria-hidden="true"></i> ${escapeHtml(t('sheet_open_card'))}</button>
            </div>`;
}

export function renderCharSheet(force = false) {
    const slot = document.getElementById('rph-sheet-slot');
    if (!slot) return;
    const id = uiState.charSheet;
    if (!id || !isPhoneSkin() || isGroup(id) || isUnknown(id)) {
        if (slot.dataset.openId || slot.dataset.sig) {
            slot.innerHTML = '';
            slot.dataset.sig = '';
            delete slot.dataset.openId;
        }
        return;
    }
    const p = presenceOf(id);
    const presLine = p ? `<span class="rph-pres-dot ${p.kind}" aria-hidden="true"></span><span>${escapeHtml(p.kind === 'typing' ? p.label : [p.label, p.mapInfo].filter(Boolean).join(' · '))}</span>` : '';

    // Zero-redraw fast path: if sheet is already open for this contact, never wipe inputs or replay slide-up animation
    if (slot.dataset.openId === id && slot.querySelector('.rph-sheet')) {
        const presEl = slot.querySelector('.rph-sheet-pres');
        if (presEl && presEl.dataset.sig !== presLine) { presEl.innerHTML = presLine; presEl.dataset.sig = presLine; }
        if (force) {
            const body = slot.querySelector('.rph-sheet-body');
            if (body) {
                const bh = sheetBodyHtml(id);
                if (body.dataset.sig !== bh) {
                    const keepTop = body.scrollTop;
                    body.innerHTML = bh;
                    body.dataset.sig = bh;
                    enhanceSelects(body);
                    body.scrollTop = keepTop;
                }
            }
        }
        return;
    }

    const bodyHtml = sheetBodyHtml(id);
    const html = `<div class="rph-sheet-veil" data-sh="close"></div>
    <div class="rph-sheet" role="dialog" aria-label="${escapeHtml(t('sheet_title'))}">
        <div class="rph-sheet-grip" aria-hidden="true"></div>
        <div class="rph-sheet-head">
            ${contactAva(id)}
            <div class="rph-sheet-who"><b>${escapeHtml(contactLabel(id))}</b><small class="rph-sheet-pres" data-sig="${escapeHtml(presLine)}">${presLine}</small></div>
            ${!uiState.call ? `<button type="button" class="rph-tbtn" data-sh="call" title="${escapeHtml(t('sheet_call'))}" aria-label="${escapeHtml(t('sheet_call'))}"><i class="fa-solid fa-phone" aria-hidden="true"></i></button>` : ''}
            <button type="button" class="rph-tbtn" data-sh="close" title="${escapeHtml(t('sheet_close'))}" aria-label="${escapeHtml(t('sheet_close'))}"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
        </div>
        <div class="rph-sheet-body">${bodyHtml}</div>
    </div>`;

    slot.innerHTML = html;
    slot.dataset.openId = id;
    slot.dataset.sig = id;
    const bEl = slot.querySelector('.rph-sheet-body');
    if (bEl) { bEl.dataset.sig = bodyHtml; enhanceSelects(bEl); }
}

async function onSheetClick(e) {
    const el = e.target.closest('[data-sh]');
    if (!el) return;
    const id = uiState.charSheet;
    const act = el.dataset.sh;
    if (act === 'close') { uiState.charSheet = ''; renderCharSheet(); }
    else if (act === 'call' && id) { uiState.charSheet = ''; renderCharSheet(); startCall(id, 'out'); }
    else if (act === 'diary') { uiState.charSheet = ''; renderCharSheet(); openRealDiary(); }
    else if (act === 'card' && id) { uiState.charSheet = ''; renderCharSheet(); uiState.rosterDetail = id; setView('contacts'); }
    else if (act === 'ref-up') {
        document.querySelector('#rph-sheet-slot .rph-sh-reffile')?.click();
    } else if (act === 'ref-clear' && id) {
        const cur = settings.voices?.[id];
        if (cur?.refKey) { dropVoiceRef(cur.refKey); delete cur.refKey; delete cur.refName; saveSettings(); renderCharSheet(true); }
    } else if (act === 'try-voice' && id && !el.disabled) {
        el.disabled = true;
        try { await testContactVoice(id); }
        catch (err) { toastr.warning(t('voice_err', { m: String(err.message || err).slice(0, 160) })); }
        finally { el.disabled = false; }
    }
}

function onSheetChange(e) {
    const el = e.target;
    const field = el.dataset?.shField;
    const id = uiState.charSheet;
    if (!field || !id) return;
    if (!settings.voices || typeof settings.voices !== 'object') settings.voices = {};
    if (!settings.charPrompt || typeof settings.charPrompt !== 'object') settings.charPrompt = {};

    if (field === 'prov') {
        const prov = String(el.value || 'default');
        if (prov === 'default') delete settings.voices[id];
        else {
            const cur = (settings.voices[id] && typeof settings.voices[id] === 'object') ? settings.voices[id] : {};
            settings.voices[id] = Object.assign({}, cur, { provider: prov });
        }
        saveSettings(); renderCharSheet(true);
    } else if (field === 'voice') {
        const cur = (settings.voices[id] && typeof settings.voices[id] === 'object') ? settings.voices[id] : {};
        const customInp = el.closest('.rph-sheet-sec')?.querySelector('.rph-sh-voice-own');
        if (el.value === '__custom__') {
            if (customInp) { customInp.hidden = false; customInp.focus(); }
            return;
        }
        settings.voices[id] = Object.assign({}, cur, { voice: String(el.value || '') });
        if (customInp) customInp.hidden = true;
        saveSettings();
    } else if (field === 'voice-custom') {
        const cur = (settings.voices[id] && typeof settings.voices[id] === 'object') ? settings.voices[id] : { provider: 'naga_gemini' };
        settings.voices[id] = Object.assign({}, cur, { voice: String(el.value || '').trim().slice(0, 120) });
        saveSettings();
    } else if (field === 'ref') {
        const cur = (settings.voices[id] && typeof settings.voices[id] === 'object') ? settings.voices[id] : { provider: 'fish_local' };
        settings.voices[id] = Object.assign({}, cur, { ref: String(el.value || '').trim().slice(0, 200) });
        saveSettings();
    } else if (field === 'ref-text') {
        const cur = (settings.voices[id] && typeof settings.voices[id] === 'object') ? settings.voices[id] : { provider: 'fish_local' };
        settings.voices[id] = Object.assign({}, cur, { refText: String(el.value || '').trim().slice(0, 500) });
        saveSettings();
    } else if (field === 'ref-file') {
        const f = el.files && el.files[0];
        el.value = '';
        if (!f) return;
        saveVoiceRef(f).then(({ refKey, refName }) => {
            const cur = (settings.voices[id] && typeof settings.voices[id] === 'object') ? settings.voices[id] : { provider: 'fish_local' };
            if (cur.refKey) dropVoiceRef(cur.refKey);
            settings.voices[id] = Object.assign({}, cur, { provider: cur.provider || 'fish_local', refKey, refName });
            saveSettings();
            toastr.success(t('sheet_ref_saved'));
            renderCharSheet(true);
        }).catch(err => {
            toastr.warning(err?.message === 'too big' ? t('sheet_ref_big') : t('voice_err', { m: String(err?.message || err).slice(0, 120) }));
        });
    } else if (field === 'manner') {
        const cur = (settings.voices[id] && typeof settings.voices[id] === 'object') ? settings.voices[id] : {};
        const ownInp = el.closest('.rph-sheet-sec')?.querySelector('.rph-sh-own');
        if (el.value === 'own') {
            if (ownInp) { ownInp.hidden = false; ownInp.focus(); }
            return;
        }
        cur.manner = String(el.value || '');
        settings.voices[id] = cur;
        if (ownInp) ownInp.hidden = true;
        saveSettings();
    } else if (field === 'manner-own') {
        const cur = (settings.voices[id] && typeof settings.voices[id] === 'object') ? settings.voices[id] : {};
        cur.manner = String(el.value || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 200);
        settings.voices[id] = cur;
        saveSettings();
    } else if (field === 'init') {
        if (el.checked) delete settings.muted[id];
        else {
            settings.muted[id] = true;
            const v = (settings.invites || {})[id];
            if (v && v.state === 'open') delete settings.invites[id];
        }
        saveSettings();
        uiState.lastTabSig = '';
        renderBubbles();
        renderButton();
    } else if (field === 'live-call') {
        settings.liveCallPrompt = !!el.checked;
        saveSettings();
        const chk = document.getElementById('rph-live-call-prompt');
        if (chk) chk.checked = settings.liveCallPrompt;
    } else if (field === 'prompt') {
        const val = String(el.value || '');
        if (!val) delete settings.charPrompt[id];
        else settings.charPrompt[id] = val;
        saveSettings();
    }
}
/* ============================================================
   HOME SCREEN (2.1.0) — a phone that is a phone, not a chat box.
   Lock screen (only when someone wrote while it was put away): the
   clock and who wrote — a tap opens that conversation. Home: a big
   clock, the story's weather and place (Scene Card / RPG Map, when
   they are there), the latest conversations, the current event, and
   the apps along the bottom. «Messages» lists every conversation;
   «Contacts» is the former «Who is online», now inside the phone.
   The floating-bubbles skin (arc) is untouched.
   ============================================================ */

export const VIEW_DEPTH = { lock: 0, home: 1, chat: 3, call: 4 };

export function setView(v) {
    closeReactBar();
    if (!PHONE_VIEWS.includes(v)) v = 'home';
    const was = settings.phoneView;
    const layer = document.getElementById('rph-layer');
    const curRendered = layer ? layer.dataset.view : '';
    if (was === v && curRendered === v) {
        if (layer) {
            clearTimeout(uiState.dirTimer);
            layer.dataset.dir = '';
        }
        uiState.viewFrom = null;
        return;
    }
    if (layer) {
        if (was === v) {
            clearTimeout(uiState.dirTimer);
            layer.dataset.dir = '';
        } else {
            const d0 = VIEW_DEPTH[was] ?? 2, d1 = VIEW_DEPTH[v] ?? 2;
            layer.dataset.dir = d1 > d0 ? 'in' : d1 < d0 ? 'out' : 'same';
            if (uiState.viewFrom && d1 === 2 && was === 'home') {
                const L = layer.getBoundingClientRect(), r = uiState.viewFrom.getBoundingClientRect();
                layer.style.setProperty('--vo-x', Math.round(r.left + r.width / 2 - L.left) + 'px'); layer.style.setProperty('--vo-y', Math.round(r.top + r.height / 2 - L.top) + 'px');
                layer.dataset.dir = 'zoom';
            }
            clearTimeout(uiState.dirTimer);
            uiState.dirTimer = setTimeout(() => {
                const l = document.getElementById('rph-layer');
                if (l) l.dataset.dir = '';
            }, 230);
        }
        uiState.viewFrom = null;
    }
    if (v !== 'contacts') { uiState.rosterEdit = null; }
    if (v !== 'chat' && v !== 'call') { uiState.charSheet = ''; }
    if (v !== 'calls' && uiState.callsClearSure) { uiState.callsClearSure = false; clearTimeout(uiState.callsClearT); }
    if (v === 'home') { uiState.homePage = 0; const pg = document.querySelector('#rph-layer .rph-hs-pages'); if (pg) pg.scrollLeft = 0; }   // home always opens on its first page, as on a phone
    settings.phoneView = v;
    renderBubbles();
    const focusEl = layer && layer.querySelector(v === 'chat' ? '#rph-input' : `.rph-v-${v === 'home' ? 'home' : 'app'} [data-focus]`);
    if (focusEl && v !== 'chat' && uiState.kbNav) focusEl.focus({ preventScroll: true });
}

export function totalUnread() { return contactList().filter(shownInLists).reduce((a, id) => a + unreadOf(id), 0); }
// one line about the last message, the way a phone shows it in a list

export function previewOf(m) {
    if (!m) return '';
    const k = classify(m.text);
    const who = m.who === 'user' ? t('pv_you') + ': ' : '';
    if (k.type === 'image') return `<i class="fa-solid fa-camera" aria-hidden="true"></i> ${escapeHtml(who + (k.caption || t('pv_photo')))}`;
    if (k.type === 'voice') return `<i class="fa-solid fa-microphone" aria-hidden="true"></i> ${escapeHtml(who + t('pv_voice'))}`;
    if (k.type === 'file') return `<i class="fa-solid fa-paperclip" aria-hidden="true"></i> ${escapeHtml(who + (k.caption || t('pv_file')))}`;
    if (k.type === 'system') return `<i class="fa-solid ${/\d:\d\d|звон|call/i.test(k.text) ? 'fa-phone' : 'fa-circle-info'}" aria-hidden="true"></i> ${escapeHtml(String(k.text || '').slice(0, 80))}`;
    const txt = stripNamePrefix(k.text || k.caption || m.text, [m.name]).replace(/\s+/g, ' ').trim();
    return escapeHtml(who + txt.slice(0, 90));
}

export function shownLast(c) {
    if (!c.un) return c.last;
    const th = threadOf(c.id);
    for (let i = th.length - 1; i >= 0; i--) if (!th[i].ghost && th[i].who === 'char' && classify(th[i].text).type !== 'system') return th[i];
    return c.last;
}

export function convRow(c) {
    const label = contactLabel(c.id);
    c = Object.assign({}, c, { last: shownLast(c) });
    return `<div class="rph-conv${c.un ? ' unread' : ''}" role="button" tabindex="0" data-act="open" data-id="${escapeHtml(c.id)}" aria-label="${escapeHtml(label + (c.un ? ' · ' + t('pv_unread', { n: c.un }) : ''))}">
        ${contactAva(c.id)}
        <span class="rph-conv-who"><b>${escapeHtml(label)}${settings.muted[c.id] ? ` <i class="fa-solid fa-bell-slash rph-muted-ic" aria-label="${escapeHtml(t('mute_state'))}" role="img"></i>` : ''}</b><small>${c.last ? previewOf(c.last) : escapeHtml(t('pv_empty'))}</small></span>
        <span class="rph-conv-meta"><small>${escapeHtml(whenShort(c.ts))}</small>${c.un ? `<span class="rph-badge-n${settings.muted[c.id] ? ' quiet' : ''}">${c.un > 9 ? '9+' : c.un}</span>` : ''}</span>
    </div>`;
}
// the story's own date, weather and place, from the Scene Card and RPG Map (nothing is asked of a model)

export function weatherIcon(w) {
    const s = String(w || '').toLowerCase();
    if (/thunder|storm|гроз|шторм/.test(s)) return 'fa-cloud-bolt';
    if (/snow|снег|метел|вьюг/.test(s)) return 'fa-snowflake';
    if (/rain|drizzle|shower|дожд|ливен|морос/.test(s)) return 'fa-cloud-rain';
    if (/fog|mist|haze|туман|дымк|мгла/.test(s)) return 'fa-smog';
    if (/wind|ветер|ветрен/.test(s)) return 'fa-wind';
    if (/cloud|overcast|облач|пасмур|туч/.test(s)) return 'fa-cloud';
    if (/night|ночь|ночн/.test(s)) return 'fa-moon';
    if (/sun|clear|ясн|солн/.test(s)) return 'fa-sun';
    return 'fa-cloud-sun';
}
// the event of the story right now (Tavern RPG Engine's card), for the «coming up» widget

export const HOME_APPS = [
    { id: 'calls', icon: 'fa-phone', label: 'app_calls' },
    { id: 'messages', icon: 'fa-comment', label: 'app_messages' },
    { id: 'contacts', icon: 'fa-address-book', label: 'app_contacts' },
    { id: 'feed', icon: 'fa-newspaper', label: 'app_feed' },
];

export const GRID_APPS = [
    { id: 'gallery', icon: 'fa-images', label: 'app_gallery' },
    { id: 'calendar', icon: 'fa-calendar-days', label: 'app_calendar' },
    { id: 'maps', icon: 'fa-map-location-dot', label: 'app_maps', needs: () => !!mapBridge() },
    { id: 'mail', icon: 'fa-envelope', label: 'app_mail' },
    { id: 'music', icon: 'fa-music', label: 'app_music' },
    { id: 'shop', icon: 'fa-bag-shopping', label: 'app_shop' },
    { id: 'wall', icon: 'fa-image', label: 'app_wall' },
];

export function appIcon(a) {
    const n = a.id === 'messages' ? totalUnread() : a.id === 'feed' ? (feedStore().unseen || 0) : a.id === 'calls' ? (settings.callsUnseen || 0) : a.id === 'mail' ? settings.mail.filter(x => !x.read).length : 0;
    return `<button type="button" class="rph-app" data-act="app" data-app="${a.id}" aria-label="${escapeHtml(t(a.label) + (n ? ' · ' + t('pv_unread', { n }) : ''))}">
        <span class="rph-app-ic ic-${a.id}"><i class="fa-solid ${a.icon}" aria-hidden="true"></i>${n ? `<span class="rph-badge-n">${n > 9 ? '9+' : n}</span>` : ''}</span>
        <span class="rph-app-name">${escapeHtml(t(a.label))}</span>
    </button>`;
}

export function clockParts() {
    const d = new Date();
    const loc = settings.language === 'en' ? 'en-GB' : 'ru-RU';
    return { hm: String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'), date: (x => x.charAt(0).toUpperCase() + x.slice(1))(d.toLocaleDateString(loc, { weekday: 'long', day: 'numeric', month: 'long' })) };
}

export function renderHome(box) {
    dailySparks();
    const c = clockParts();
    const w = storyWorld();
    const ev = storyEvent();
    const convs = conversations().slice(0, 3);
    const worldBits = w ? [w.weather, w.place, [w.date, w.time].filter(Boolean).join(', ')].filter(Boolean) : [];
    const html = `<div class="rph-hs">
        <div class="rph-hs-clock"><b class="rph-hs-time">${c.hm}</b><span class="rph-hs-date">${escapeHtml(c.date)}</span></div>
        ${worldBits.length ? `<div class="rph-wg rph-wg-world" aria-label="${escapeHtml(t('wg_world'))}">
            <i class="fa-solid ${weatherIcon(w.weather)} rph-wg-wicon" aria-hidden="true"></i>
            <span class="rph-wg-wtext">${w.weather ? `<b>${escapeHtml(String(w.weather).slice(0, 40))}</b>` : ''}${w.place ? `<small><i class="fa-solid fa-location-dot" aria-hidden="true"></i> ${escapeHtml(String(w.place).slice(0, 50))}</small>` : ''}${w.date || w.time ? `<small>${escapeHtml([w.date, w.time].filter(Boolean).join(', ').slice(0, 50))}</small>` : ''}</span>
        </div>` : ''}
        ${(() => { const nw = suiteNews(); return nw.length ? `<div class="rph-wg rph-wg-news"><div class="rph-wg-head"><span>${escapeHtml(t('nt_title'))}</span></div>${nw.map(x => newsRow(x, false)).join('')}</div>` : ''; })()}
        <div class="rph-wg rph-wg-msgs">
            <div class="rph-wg-head"><span>${escapeHtml(t('app_messages'))}</span>${totalUnread() ? `<span class="rph-wg-un">${escapeHtml(t('pv_unread', { n: totalUnread() }))}</span>` : ''}</div>
            ${convs.length ? convs.map(convRow).join('') : `<button type="button" class="rph-wg-empty" data-act="app" data-app="contacts">${escapeHtml(t('wg_nobody'))}</button>`}
        </div>
        ${(() => { const iv = Object.entries(settings.invites || {}).find(([, v]) => v && v.state === 'open'); if (!iv) return ''; const [id, v] = iv; const mins = Math.max(0, Math.round((v.at - Date.now()) / 60000)); return `<button type="button" class="rph-wg rph-wg-soon" data-act="open" data-id="${escapeHtml(id)}"><div class="rph-wg-head"><span>${escapeHtml(t('wg_invite'))}</span></div><span class="rph-wg-soon-row"><i class="fa-solid fa-hourglass-half" aria-hidden="true"></i><span><b>${escapeHtml(v.from + ': ' + v.what)}</b><small>${escapeHtml(mins > 0 ? t('inv_in', { n: mins }) : t('inv_go'))}</small></span></span></button>`; })()}
        ${(() => { const nx = calUpcoming()[0]; if (!nx) return ''; const loc = settings.language === 'en' ? 'en-GB' : 'ru-RU'; return `<button type="button" class="rph-wg rph-wg-soon" data-act="app" data-app="calendar"><div class="rph-wg-head"><span>${escapeHtml(t('wg_soon'))}</span></div><span class="rph-wg-soon-row"><i class="fa-solid ${nx.kind === 'bd' ? 'fa-cake-candles' : 'fa-bell'}" aria-hidden="true"></i><span><b>${escapeHtml(nx.text)}</b><small>${escapeHtml(new Date(nx.date + 'T00:00').toLocaleDateString(loc, { weekday: 'short', day: 'numeric', month: 'long' }) + (nx.time ? ', ' + nx.time : ''))}</small></span></span></button>`; })()}
        ${ev && ev.title === settings.eventSeen ? `<div class="rph-wg rph-wg-event"><div class="rph-wg-head"><span>${escapeHtml(t('wg_event'))}</span></div><b>${escapeHtml(String(ev.title).slice(0, 80))}</b>${ev.desc ? `<small>${escapeHtml(String(ev.desc).slice(0, 140))}</small>` : ''}</div>` : ''}
    </div>
    <div class="rph-hs rph-hs-apps" role="group" aria-label="${escapeHtml(t('hs_apps'))}"><div class="rph-grid">${GRID_APPS.filter(a => !a.needs || a.needs()).map(appIcon).join('')}</div></div>
    </div>
    <div class="rph-hs-dots" role="tablist" aria-label="${escapeHtml(t('hs_pages'))}">${[0, 1].map(i => `<button type="button" role="tab" class="rph-dot" data-page="${i}" aria-label="${escapeHtml(t('hs_page', { n: i + 1 }))}" aria-selected="${i === uiState.homePage}"></button>`).join('')}</div>
    <nav class="rph-dock" aria-label="${escapeHtml(t('dock'))}">${HOME_APPS.map(appIcon).join('')}</nav>`;
    // OPTIMIZATION (2.1.0): the minute changing is not a reason to rebuild the screen — only its digits change
    const sigH = html.split(`<b class="rph-hs-time">${c.hm}</b>`).join('');
    if (box.dataset.sig === sigH) { const tm = box.querySelector('.rph-hs-time'); if (tm && tm.textContent !== c.hm) tm.textContent = c.hm; }
    else {
        box.innerHTML = html.replace('<div class="rph-hs">', '<div class="rph-hs-pages"><div class="rph-hs">');
        box.dataset.sig = sigH;
        const pages = box.querySelector('.rph-hs-pages');
        pages.scrollLeft = uiState.homePage * pages.clientWidth;
        let raf = 0;
        pages.addEventListener('scroll', () => { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; const i = Math.round(pages.scrollLeft / Math.max(1, pages.clientWidth)); if (i !== uiState.homePage) { uiState.homePage = i; box.querySelectorAll('.rph-dot').forEach((d, k) => d.setAttribute('aria-selected', String(k === i))); } }); }, { passive: true });
        // a mouse can turn the page too: drag sideways, or the wheel over the pages
        let drag = null;
        pages.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse' || e.button !== 0) return; drag = { x: e.clientX, left: pages.scrollLeft, moved: false }; });
        pages.addEventListener('pointermove', e => { if (!drag) return; const dx = e.clientX - drag.x; if (Math.abs(dx) > 6) { drag.moved = true; pages.style.scrollSnapType = 'none'; pages.scrollLeft = drag.left - dx; } });
        const endDrag = () => {
            if (!drag) return;
            const moved = drag.moved, from = drag.left; drag = null;
            if (!moved) return;
            const dir = pages.scrollLeft > from ? 1 : pages.scrollLeft < from ? -1 : 0;
            goHomePage(box, Math.max(0, Math.min(1, Math.round(from / Math.max(1, pages.clientWidth)) + dir)));
            setTimeout(() => { pages.style.scrollSnapType = ''; }, 450);    // snapping again only once the page has turned
            pages.addEventListener('click', ev => { ev.stopPropagation(); ev.preventDefault(); }, { capture: true, once: true });
        };
        pages.addEventListener('pointerup', endDrag); pages.addEventListener('pointerleave', endDrag);
        pages.addEventListener('wheel', e => { if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) return; const hs = e.target.closest('.rph-hs'); if (hs && hs.scrollHeight > hs.clientHeight + 2 && !hs.classList.contains('rph-hs-apps')) return; if (Math.abs(e.deltaY) < 8) return; e.preventDefault(); goHomePage(box, e.deltaY > 0 ? 1 : 0); }, { passive: false });
    }
}

export function goHomePage(box, i) {
    const pages = box.querySelector('.rph-hs-pages');
    if (!pages) return;
    uiState.homePage = Math.max(0, Math.min(1, i));
    pages.scrollTo({ left: uiState.homePage * pages.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    box.querySelectorAll('.rph-dot').forEach((d, k) => d.setAttribute('aria-selected', String(k === uiState.homePage)));
}

export function renderLock(box) {
    const c = clockParts();
    const news = conversations().filter(x => x.un > 0);
    const html = `<div class="rph-lk">
        <i class="fa-solid fa-lock rph-lk-lock" aria-hidden="true"></i>
        <b class="rph-lk-time">${c.hm}</b><span class="rph-lk-date">${escapeHtml(c.date)}</span>
        <div class="rph-lk-notes" aria-live="polite">${suiteNews().map(x => newsRow(x, true)).join('')}${feedLockNote()}${news.map(x => `<div class="rph-note" role="button" tabindex="0" data-act="open" data-id="${escapeHtml(x.id)}">
            ${contactAva(x.id)}<span class="rph-note-body"><span class="rph-note-top"><b>${escapeHtml(contactLabel(x.id))}</b><small>${escapeHtml(whenShort(x.ts))}</small></span><small>${shownLast(x) ? previewOf(shownLast(x)) : ''}</small>${x.un > 1 ? `<small class="rph-note-more">${escapeHtml(t('pv_more', { n: x.un - 1 }))}</small>` : ''}</span>
        </div>`).join('')}</div>
        <button type="button" class="rph-lk-open" data-act="unlock" data-focus>${escapeHtml(t('lk_open'))}</button>
    </div>`;
    const sigL = html.split(`<b class="rph-lk-time">${c.hm}</b>`).join('');
    if (box.dataset.sig === sigL) { const tm = box.querySelector('.rph-lk-time'); if (tm && tm.textContent !== c.hm) tm.textContent = c.hm; }
    else { box.innerHTML = html; box.dataset.sig = sigL; }
}

export function feedLockNote() {
    const f = feedStore(); const k = f.unseen || 0;
    if (!k) return '';
    const shown = f.posts.filter(postShown);
    const last = shown[shown.length - 1];
    return `<div class="rph-note" role="button" tabindex="0" data-act="app" data-app="feed">
        <span class="rph-app-ic ic-feed rph-note-ic"><i class="fa-solid fa-newspaper" aria-hidden="true"></i></span><span class="rph-note-body"><span class="rph-note-top"><b>${escapeHtml(t('app_feed'))}</b><small>${escapeHtml(whenShort(last ? last.ts : 0))}</small></span><small>${last ? escapeHtml(t('feed_note', { name: last.author }) + ' ' + last.text) : ''}</small>${k > 1 ? `<small class="rph-note-more">${escapeHtml(t('pv_more', { n: k - 1 }))}</small>` : ''}</span>
    </div>`;
}

export function renderMessagesApp(box) {
    const convs = conversations();
    const html = `<div class="rph-apphead"><button type="button" class="rph-tbtn" data-act="home" aria-label="${escapeHtml(t('lk_home'))}" data-focus><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button><b>${escapeHtml(t('app_messages'))}</b>
        <button type="button" class="rph-tbtn" data-act="newgroup" aria-label="${escapeHtml(t('grp_new'))}" title="${escapeHtml(t('grp_new'))}"><i class="fa-solid fa-user-plus" aria-hidden="true"></i></button></div>
        <div class="rph-appbody">${convs.length ? convs.map(convRow).join('') : `<button type="button" class="rph-wg-empty" data-act="app" data-app="contacts">${escapeHtml(t('wg_nobody'))}</button>`}</div>`;
    if (box.dataset.sig !== html) { box.innerHTML = html; box.dataset.sig = html; }
}
// «Contacts» is the roster itself: its body moves into the phone, and back out for the arc

export function renderContactsApp(box) {
    const head = box.querySelector('.rph-apphead.contacts');
    if (head && head.dataset.lang !== settings.language) { head.querySelector('b').textContent = t('app_contacts'); head.querySelector('[data-act="back-contacts"]').setAttribute('aria-label', t('lk_home')); head.dataset.lang = settings.language; }   // a language switch
    if (!head) {
        box.innerHTML = `<div class="rph-apphead contacts" data-lang="${escapeHtml(settings.language)}"><button type="button" class="rph-tbtn" data-act="back-contacts" aria-label="${escapeHtml(t('lk_home'))}" data-focus><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button><b>${escapeHtml(t('app_contacts'))}</b><span class="rph-tbtn-gap"></span></div><div class="rph-appbody rph-roster-in"></div>`;
        box.dataset.sig = '';
    }
    const body = document.getElementById('rph-roster-body');
    const slot = box.querySelector('.rph-roster-in');
    if (body && slot && body.parentElement !== slot) slot.appendChild(body);
    $('#rph-roster').removeClass('visible');
    renderRoster();
}

export function parkRoster() {
    const body = document.getElementById('rph-roster-body');
    const home = document.getElementById('rph-roster');
    if (body && home && body.parentElement !== home) home.appendChild(body);
}

export function renderView(layer) {
    const v = uiState.call ? 'call' : uiState.phoneLocked ? 'lock' : settings.phoneView;
    if (layer.dataset.view !== v) layer.dataset.view = v;
    const app = layer.querySelector('.rph-v-app');
    // (2.1.5) an app redrawn while scrolled (a new message, a like, a timer) kept jumping to the top:
    // the scroll of its list is kept when the same app is drawn again
    const scBody = app && app.querySelector(':scope > .rph-appbody'), scTop = scBody ? scBody.scrollTop : 0, scWas = app && app.dataset.rv;
    if (app && scWas && scWas !== v) app.dataset.frame = '';
    if (app) app.dataset.rv = v;
    try { renderViewInner(layer, v, app); }
    finally {
        if (app && scWas === v && scTop) { const nb = app.querySelector(':scope > .rph-appbody'); if (nb && nb !== scBody && nb.scrollTop !== scTop) nb.scrollTop = scTop; }
    }
}

export function renderViewInner(layer, v, app) {
    if (v === 'lock') renderLock(layer.querySelector('.rph-v-lock'));
    else if (v === 'home') renderHome(layer.querySelector('.rph-v-home'));
    else if (v === 'messages') { if (app.querySelector('.rph-apphead.contacts')) { parkRoster(); app.innerHTML = ''; } renderMessagesApp(app); }
    else if (v === 'contacts') renderContactsApp(app);
    else if (v === 'call') renderCall(layer.querySelector('.rph-v-call'));
    else if (v === 'shop') { if (app.querySelector('.rph-apphead.contacts')) { parkRoster(); app.innerHTML = ''; } renderShopApp(app); }
    else if (v === 'mail') { if (app.querySelector('.rph-apphead.contacts')) { parkRoster(); app.innerHTML = ''; } renderMailApp(app); }
    else if (v === 'music') { if (app.querySelector('.rph-apphead.contacts')) { parkRoster(); app.innerHTML = ''; } renderMusicApp(app); }
    else if (v === 'maps') { if (app.querySelector('.rph-apphead.contacts')) { parkRoster(); app.innerHTML = ''; } renderMapsApp(app); }
    else if (v === 'calendar') { if (app.querySelector('.rph-apphead.contacts')) { parkRoster(); app.innerHTML = ''; } if (calNews().length) { settings.reminders.forEach(r => { delete r.unseen; }); Object.values(settings.birthdays).forEach(b => { if (b) delete b.unseen; }); saveSettings(); } renderCalendarApp(app); }
    else if (v === 'gallery') { if (app.querySelector('.rph-apphead.contacts')) { parkRoster(); app.innerHTML = ''; } renderGalleryApp(app); }
    else if (v === 'calls') { if (app.querySelector('.rph-apphead.contacts')) { parkRoster(); app.innerHTML = ''; } if (settings.callsUnseen) { settings.callsUnseen = 0; saveSettings(); } renderCallsApp(app); }
    else if (v === 'feed') { if (app.querySelector('.rph-apphead.contacts')) { parkRoster(); app.innerHTML = ''; } if (feedStore().unseen) { feedStore().unseen = 0; saveSettings(); renderButton(); } renderFeedApp(app); }
    if (v !== 'contacts') { parkRoster(); if (app.querySelector('.rph-apphead.contacts') && !['messages', 'feed', 'calls', 'gallery', 'calendar', 'maps', 'mail', 'music', 'shop'].includes(v)) { app.innerHTML = ''; app.dataset.sig = ''; } }
}

export function onHomeClick(e) {
    const dot = e.target.closest('.rph-dot');
    if (dot) { goHomePage(dot.closest('.rph-v-home'), +dot.dataset.page); return; }
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;
    if (act === 'open') { uiState.phoneLocked = false; openContact(el.dataset.id); }
    else if (act === 'home') setView('home');
    else if (act === 'callback') startCall(el.dataset.id, 'out');
    else if (act === 'calls-tab') {
        uiState.callsTab = el.dataset.tab === 'contacts' ? 'contacts' : 'log';
        uiState.callsClearSure = false;
        clearTimeout(uiState.callsClearT);
        renderBubbles();
    } else if (act === 'call-del') {
        e.stopPropagation();
        const idx = Number(el.dataset.idx);
        if (Number.isInteger(idx) && idx >= 0 && idx < settings.calls.length) {
            settings.calls.splice(idx, 1);
            uiState.callsClearSure = false;
            clearTimeout(uiState.callsClearT);
            saveSettings();
            renderBubbles();
        }
    } else if (act === 'calls-clear') {
        if (!settings.calls.length) return;
        if (!uiState.callsClearSure) {
            uiState.callsClearSure = true;
            clearTimeout(uiState.callsClearT);
            uiState.callsClearT = setTimeout(() => { uiState.callsClearSure = false; renderBubbles(); }, 3000);
            renderBubbles();
            return;
        }
        settings.calls = [];
        settings.callsUnseen = 0;
        uiState.callsClearSure = false;
        clearTimeout(uiState.callsClearT);
        saveSettings();
        renderBubbles();
        renderButton();
        toastr.info(t('calls_cleared'));
    } else if (act === 'suite') openSuite(el.dataset.id);
    else if (act === 'back-contacts') { if (uiState.rosterDetail) { uiState.rosterDetail = null; uiState.rosterSlideBack = true; renderRoster(); } else setView('home'); }
    else if (act === 'newgroup') { uiState.rosterDetail = null; uiState.rosterEdit = 'new'; setView('contacts'); const n = document.querySelector('#rph-layer .rph-grp-name'); if (n) n.focus(); }
    else if (act === 'app') {
        const a = el.dataset.app;
        if (a === 'wall') { const f = document.getElementById('rph-wall-file'); if (f) f.click(); return; }
        uiState.viewFrom = el;
        setView(a);
    }
}

export function onLockClick(e) {
    const el = e.target.closest('[data-act]');
    uiState.phoneLocked = false;
    if (el && el.dataset.act === 'open') { openContact(el.dataset.id); return; }
    if (el && el.dataset.act === 'app') { setView(el.dataset.app); return; }
    if (el && el.dataset.act === 'suite') { openSuite(el.dataset.id); return; }
    setView('home');
}

/* ============================================================
   FEED — «Лента» (2.1.0). The people on the phone post about their
   own day and comment on each other's posts; the player can like and
   comment, and the author answers. One request makes a whole batch
   (posts with their comments); a comment of the player's is one more.
   Off until switched on. Batches come only while the phone is out,
   not more often than set, not more per day than set, never in the
   quiet hours. Nothing of it goes into the main chat.
   ============================================================ */

export function renderPhoneClock() {
    const el = document.querySelector('#rph-layer .rph-clock');
    if (!el) return;
    const d = new Date();
    const hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    if (el.textContent !== hm) el.textContent = hm;
}

export function showPhoneToast(name, text, contactId) {
    // Skip only when the player is actively looking at that exact chat thread
    if (contactId && !phoneTucked() && !uiState.phoneLocked && settings.phoneView === 'chat' && currentContact() === contactId && !uiState.call) return;
    let host = document.getElementById('rph-toasts');
    if (!host) {
        host = document.createElement('div');
        host.id = 'rph-toasts';
        host.setAttribute('aria-live', 'polite');
        document.body.appendChild(host);
    }
    while (host.children.length >= 3) host.firstElementChild?.remove();
    const el = document.createElement('div');
    el.className = 'rph-toast';
    el.setAttribute('role', 'status');
    const ava = contactId ? contactAva(contactId) : avatarHtml(name || '?');
    el.innerHTML = `<span class="rph-toast-ava">${ava}</span><span class="rph-toast-body"><b>${escapeHtml(name || t('hdr'))}</b><small>${escapeHtml(String(text || '').slice(0, 140))}</small></span><button type="button" class="rph-toast-x" aria-label="${escapeHtml(t('toast_close'))}"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>`;
    let timer = 0;
    const dismiss = () => {
        clearTimeout(timer);
        el.classList.add('out');
        setTimeout(() => el.remove(), 180);
    };
    const arm = () => { clearTimeout(timer); timer = setTimeout(dismiss, 5500); };
    el.addEventListener('pointerenter', () => clearTimeout(timer));
    el.addEventListener('pointerleave', arm);
    el.querySelector('.rph-toast-x')?.addEventListener('click', ev => { ev.stopPropagation(); dismiss(); });
    el.addEventListener('click', () => {
        dismiss();
        openPhone();
        uiState.phoneLocked = false;
        if (contactId) openContact(contactId);
        else setView('feed');
    });
    host.appendChild(el);
    arm();
}
// size and on-screen position of the phone; the corner buttons stay clear below it

export function placePhone(layer) {
    const k = Math.max(80, Math.min(130, settings.phoneSize)) / 100;
    const mobile = window.innerWidth <= 600;
    if (mobile) { layer.style.width = ''; layer.style.height = ''; layer.style.right = ''; layer.style.top = ''; return; }
    const w = Math.round(330 * k);
    const want = Math.round(660 * k);
    const avail = window.innerHeight - 88;                    // the corner buttons live below this line
    const h = Math.min(want, Math.max(300, avail - 8));
    const top = Math.max(0, Math.min(settings.offsetTop, avail - h));
    const ws = w + 'px', hs = h + 'px', ts = top + 'px', rs = Math.max(0, Math.min(settings.offsetRight, window.innerWidth - w)) + 'px';
    if (layer.style.width !== ws) layer.style.width = ws;
    if (layer.style.height !== hs) layer.style.height = hs;
    if (layer.style.top !== ts) layer.style.top = ts;
    if (layer.style.right !== rs) layer.style.right = rs;
}


export function arcFit(layer) {
    const sheld = document.getElementById('sheld');
    const r = sheld && sheld.getBoundingClientRect();
    const right = Math.max(0, Number(settings.offsetRight) || 0);
    const full = window.innerWidth <= 900 ? 250 : 330;
    let w = full;
    if (r && r.width && r.right < window.innerWidth) w = Math.max(200, Math.min(full, Math.floor(window.innerWidth - r.right - right - 12)));
    const px = w === full ? '' : w + 'px';
    if (layer.style.width !== px) layer.style.width = px;
    layer.classList.toggle('rph-tight', !!r && r.width > 0 && window.innerWidth - r.right - right - 12 < 200);
}
window.addEventListener('resize', () => { clearTimeout(uiState.arcFitT); uiState.arcFitT = setTimeout(() => { const l = document.getElementById('rph-layer'); if (l && !isPhoneSkin()) arcFit(l); }, 150); }, { passive: true });

// (2.1.4) where they are and what they do, from the Map — «в Пекарне · печёт хлеб». No request:
// the Map already knows. Empty when the Map is off or does not know them.

export function renderTabs() {
    const box = document.getElementById('rph-tabs');
    if (!box) return;
    const cur = currentContact();
    const list = contactList().filter(id => shownInLists(id) || id === cur);
    if (list.length < 2) { if (box.innerHTML) { box.innerHTML = ''; uiState.lastTabSig = ''; } box.style.display = 'none'; return; }
    box.style.display = '';
    // (2.1.1) the strip twitched on every click: the open contact or a badge changing rebuilt
    // all the avatars (images reloaded, the scroll jumped). Only a new list or new faces
    // rebuild now; the ring and the badges are changed in place.
    const shapeSig = list.join('|') + '::' + list.map(id => isGroup(id) ? contactLabel(id) + groupMemberNames(id).slice(0, 3).join('+') : avaKey(id)).join(',');
    const tabSig = shapeSig + '::' + cur + '::' + list.map(id => unreadOf(id)).join(',');
    if (tabSig === uiState.lastTabSig) return;   // nothing changed — don't touch the DOM
    const prevCur = box.querySelector('.rph-tab.on')?.dataset.id;
    if (uiState.lastTabSig.startsWith(shapeSig + '::') && box.children.length === list.length) {
        uiState.lastTabSig = tabSig;
        box.querySelectorAll('.rph-tab').forEach(el => {
            const id = el.dataset.id, un = unreadOf(id);
            el.classList.toggle('on', id === cur);
            let b = el.querySelector('.rph-badge');
            if (!un) { b?.remove(); return; }
            if (!b) { b = document.createElement('span'); b.className = 'rph-badge'; el.appendChild(b); }
            const txt = un > 9 ? '9+' : String(un);
            if (b.textContent !== txt) b.textContent = txt;
        });
        if (prevCur === cur) return;
    } else {
    uiState.lastTabSig = tabSig;
    box.innerHTML = list.map(id => {
        const un = unreadOf(id);
        const label = contactLabel(id);
        const ava = contactAva(id);
        return `<div class="rph-tab ${id === cur ? 'on' : ''}" data-id="${escapeHtml(id)}" title="${escapeHtml(label)}">
            ${ava}${un ? `<span class="rph-badge">${un > 9 ? '9+' : un}</span>` : ''}
        </div>`;
    }).join('');
    box.querySelectorAll('.rph-tab').forEach(el => el.onclick = () => openContact(el.dataset.id));
    }
    // a long contact list scrolls: make sure the open one is in view
    const on = box.querySelector('.rph-tab.on');
    if (on && box.scrollWidth > box.clientWidth) {
        const left = Math.max(0, on.offsetLeft - (box.clientWidth / 2) + (on.offsetWidth / 2));
        if (Math.abs(box.scrollLeft - left) > 2) box.scrollTo({ left, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
}


export function renderBubbles(force) {
    if (force) uiState.lastSig = '';
    ensureLayer();
    const layer = document.getElementById('rph-layer');
    const stack = document.getElementById('rph-stack');
    if (!layer || !stack) return;

    const phone = isPhoneSkin();
    const wall = phone && !!settings.wallKey;
    const skinCls = 'rph-skin-' + (settings.skin || 'arc') + (phone ? ' rph-phone' : '') + (!phone && settings.lite ? ' rph-lite' : '') + (wall ? ' has-wall' : '');
    if (layer.className.replace(/\s*dragging/, '') !== skinCls) layer.className = skinCls + (layer.classList.contains('dragging') ? ' dragging' : '');
    if (wall || layer.dataset.wall || layer.querySelector('.rph-wall-img.on')) applyWallpaper(layer);
    if (document.body.dataset.rphSkin !== settings.skin) document.body.dataset.rphSkin = settings.skin || 'arc';   // roster/diary follow the skin
    layer.style.display = settings.enabled && !phoneTucked() ? '' : 'none';
    if (phone) { if (!layer.classList.contains('dragging')) placePhone(layer); renderView(layer); }
    else if (layer.dataset.view) { delete layer.dataset.view; parkRoster(); }
    else {
        layer.style.height = '';
        layer.style.right = settings.offsetRight + 'px';
        layer.style.top = settings.offsetTop + 'px';
        arcFit(layer);
    }
    if (!settings.enabled) return;
    /* OPTIMIZATION (2.1.0): a phone put away, or showing its home screen / an app, does not rebuild the
       hidden chat column (that was ~60 DOM changes per redraw, every minute and on every tap). The chat is
       drawn afresh the moment it is shown again. */
    if (phoneTucked() || (phone && (uiState.call || uiState.phoneLocked || settings.phoneView !== 'chat'))) {
        if (phone && !phoneTucked()) { renderPhoneClock(); renderCharSheet(); }
        uiState.lastSig = '';
        return;
    }

    renderTabs();
    const th = currentThread().filter(m => !m.ghost);
    const vis = Math.max(2, settings.visibleCount);
    /* LAZY LOADING (2.0.0). A phone shows the last 30 messages; scrolling to the top loads
       30 more. Back at the bottom, the extra ones are let go again, so a long thread never
       keeps 100+ bubbles in the page. */
    if (phone && uiState.phoneWindow > PHONE_PAGE && !uiState.loadingEarlier && stack.childElementCount
        && stack.scrollHeight - stack.scrollTop - stack.clientHeight < 90) uiState.phoneWindow = PHONE_PAGE;
    const end = phone ? th.length : Math.max(0, th.length - uiState.scrollOffset);
    const start = phone ? Math.max(0, end - uiState.phoneWindow) : Math.max(0, end - vis);
    const slice = th.slice(start, end);

    const cur = currentContact() || '';
    if (phone) { renderPhoneClock(); renderPhoneTop(cur); renderCharSheet(); }
    const lastTs = th.length ? th[th.length - 1].ts : 0;
    const sig = [cur, th.length, lastTs, uiState.busy, uiState.scrollOffset, settings.bubbleWidth, settings.arcDepth,
        settings.visibleCount, settings.fade, settings.offsetRight, settings.offsetTop, settings.language,
        settings.skin, settings.phoneSize, uiState.phoneWindow, uiState.genRev, !!imgCfg().enabled, uiState.busyFor, uiState.ghostTypingFor, uiState.editRev, characters.length, uiState.typingName, [...openCalls].join(','), uiState.call ? uiState.call.started : 0, uiState.unreadMark?.id === cur ? uiState.unreadMark.firstTs : 0].join('|');
    if (sig === uiState.lastSig) {
        // same content: only the "5 min ago" labels age — update them in place
        const labels = stack.querySelectorAll('.rph-time');
        slice.forEach((m, i) => { if (labels[i]) labels[i].textContent = agoLabel(m.ts); });
        hydrateImages(stack, false);
        return;
    }
    uiState.lastSig = sig;

    // phone skins: stay pinned to the newest message unless the reader scrolled up
    const prevWho = stack.dataset.who;
    const lastMsg = th.length ? th[th.length - 1] : null;
    const sentNow = !!lastMsg && lastMsg.who === 'user' && stack.dataset.last !== String(lastMsg.ts);   // you just wrote
    const pinBottom = !phone ? false
        : (prevWho !== String(cur) || force || sentNow || stack.scrollHeight - stack.scrollTop - stack.clientHeight < 90);
    stack.dataset.who = String(cur);
    stack.dataset.last = lastMsg ? String(lastMsg.ts) : '';
    // a group thread, or one card with several people in it: bubbles show who is speaking
    const castNow = cur ? castOfContact(cur) : [];
    const grp = isGroup(cur) || castNow.length > 0;
    // the dots used to appear in whatever thread was open, even when SOMEONE ELSE was
    // writing (an initiative in the background) — now it says who
    const typingWho = uiState.busy && uiState.busyFor && uiState.busyFor !== cur ? `<div class="rph-typing-who">${escapeHtml(t('typing_who', { name: contactLabel(uiState.busyFor) }))}</div>`
        : uiState.busy && uiState.typingName && uiState.busyFor === cur ? `<div class="rph-typing-who">${escapeHtml(t('typing_who', { name: uiState.typingName }))}</div>` : '';
    const fade = Math.max(0, Math.min(90, settings.fade)) / 100;
    /* OPTIMIZATION (2.0.0). The whole column used to be rebuilt with innerHTML on every
       change — every wheel tick in the arc, every new message — re-parsing every bubble
       and re-decoding every photo. Bubbles are now kept by key: one whose content did not
       change is moved, not rebuilt; only its position style (the arc) is updated. */
    const imgOn = !!imgCfg().enabled;
    // (2.1.1) a finished call folds into its «Call · 2:15 ▸» line; a tap opens it again.
    // Display only — the spoken lines stay in the thread and in what they remember.
    const callSum = new Map(), callLines = new Map();
    for (let k = 0, prev = 0; k < th.length; k++) {
        const x = th[k];
        if (x.call) { prev = x.call; callLines.set(prev, (callLines.get(prev) || 0) + 1); }
        else if (prev && x.who !== 'user' && /^\[SYSTEM:/.test(String(x.text || ''))) { callSum.set(k, prev); prev = 0; }
    }
    const summed = new Set(callSum.values());
    const folded = m => !!m.call && summed.has(m.call) && !openCalls.has(m.call) && !(uiState.call && uiState.call.started === m.call);
    let lastMine = null; for (let k = th.length - 1; k >= 0; k--) if (th[k].who === 'user') { lastMine = th[k]; break; }
    const prevCache = uiState.msgNodesByChat?.get(cur) || uiState.msgNodes;
    const nextNodes = new Map();
    const nodes = slice.map((m, i) => {
        const total = slice.length;
        // subtle semicircle: bulge strongest in the middle of the column
        const norm = total > 1 ? i / (total - 1) : 0.5;
        const bulge = Math.sin(norm * Math.PI) * settings.arcDepth;
        // older = higher up = dimmer, but never unreadable
        const age = total > 1 ? 1 - (i / (total - 1)) : 0;
        const opacity = (1 - age * fade).toFixed(2);
        const mine = m.who === 'user';
        const ns = !mine ? nestedSender(m.text, castNow) : null;     // "Sam Lee: …" saved under the card's name
        const shownName = ns ? ns.name : m.name;
        const kind = classify(ns ? ns.rest : m.text);

        let inner;
        const giftM = !mine && /^\[\s*gift\s+for\s+you\s*:\s*([^\]]+)\]$/i.exec(stripNamePrefix(String(m.text || '').trim(), m.name));
        if (giftM) {
            // (2.1.7) a gift for the player: wrapped until a tap
            const g = giftOf(m, giftM[1].trim());
            const open = g ? g.opened : true;
            inner = `<button type="button" class="rph-giftbox${open ? ' open' : ''}" data-gift="${escapeHtml(g ? g.id : '')}" aria-label="${escapeHtml(open ? t('gift_from', { name: shownName }) + ': ' + giftM[1].trim() : t('gift_wrapped', { name: shownName }))}">
                <span class="rph-gift-ic" aria-hidden="true"><i class="fa-solid ${open ? 'fa-gift' : 'fa-box'}"></i></span>
                <span class="rph-gift-tx"><small>${escapeHtml(t('gift_from', { name: shownName }))}</small><b>${escapeHtml(open ? giftM[1].trim() : t('gift_tap'))}</b></span>
            </button>`;
        } else if (m.img || m.imgKey) {
            // a real photo the player attached — the thumbnail itself is the bubble
            inner = `<div class="rph-imgwrap">${m.imgKey ? imgTag(m.imgKey) : `<img class="rph-img" src="${safeImg(m.img)}" draggable="false">`}</div>` +
                (kind.caption ? `<div class="rph-caption">${escapeHtml(kind.caption)}</div>` : '');
        } else if (m.file || kind.type === 'file') {
            const label = m.file ? m.file.name : (kind.caption || 'file');
            const size = m.file ? fmtSize(m.file.size) : '';
            inner = `<div class="rph-filebox"><i class="fa-solid fa-file-lines"></i><span class="rph-filename">${escapeHtml(label)}</span>${size ? `<span class="rph-filesize">${escapeHtml(size)}</span>` : ''}</div>` +
                (!m.file && kind.text ? `<div class="rph-text">${escapeHtml(stripNamePrefix(kind.text, mine ? null : shownName))}</div>` : '');
        } else if (kind.type === 'image') {
            const words = (kind.caption ? `<div class="rph-caption">${escapeHtml(kind.caption)}</div>` : '') +
                (kind.text ? `<div class="rph-text">${escapeHtml(stripNamePrefix(kind.text, mine ? null : shownName))}</div>` : '');
            if (m.gen) {
                // a drawn photo can be drawn again; while it redraws, the old one stays under a veil
                const st = !mine && imgOn ? genState.get(photoId(cur, m)) : null;
                const redoing = st === 'queued' || st === 'busy';
                const isFreshGen = uiState.developedImgs && !uiState.developedImgs.has(m.gen);
                if (isFreshGen) {
                    uiState.developedImgs.add(m.gen);
                    if (uiState.developedImgs.size > 400) uiState.developedImgs.delete(uiState.developedImgs.values().next().value);
                }
                inner = `<div class="rph-imgwrap gen${isFreshGen ? ' fresh-gen' : ''}${redoing ? ' redoing' : ''}" data-ts="${escapeHtml(m.ts)}">${imgTag(m.gen, true)}` +
                    (redoing ? `<span class="rph-redo-veil"><i class="fa-solid fa-spinner fa-spin"></i><i class="fa-solid fa-xmark rph-photo-stop" title="${escapeHtml(t('img_cancel'))}"></i></span>`
                        : (imgOn && !mine ? `<i class="fa-solid fa-rotate rph-photo-redo" title="${escapeHtml(t('img_redo'))}"></i>` : '')) +
                    `</div>` + words;
            }
            else inner = photoPlaceholder(cur, m, mine, imgOn) + words;
        } else if (kind.type === 'voice') {
            const vm = voiceMeta(kind.caption + kind.text);
            inner = `<div class="rph-voice${uiState.voiceNowTs === m.ts ? ' playing' : ''}" data-ts="${escapeHtml(m.ts)}"><i class="fa-solid fa-play rph-play"></i>` +
                `<span class="rph-wave">${vm.bars.map(b => `<i style="height:${b}%"></i>`).join('')}</span>` +
                `<span class="rph-dur">${vm.dur}</span></div>` +
                // the spoken words go in quotes under the player; the tag itself is the tone
                (() => { const vp = voiceParts(kind); return (vp.words ? `<div class="rph-spoken">«${escapeHtml(stripNamePrefix(vp.words, mine ? null : shownName))}»</div>` : '') +
                    (vp.tone ? `<div class="rph-caption">${escapeHtml(vp.tone)}</div>` : ''); })();
        } else if (kind.type === 'system') {
            const S = callSum.get(start + i);
            inner = S ? `<button type="button" class="rph-sys rph-callsum" data-callfold="${escapeHtml(S)}" aria-expanded="${openCalls.has(S)}" title="${escapeHtml(t(openCalls.has(S) ? 'call_fold' : 'call_unfold', { n: callLines.get(S) || 0 }))}">${escapeHtml(kind.text)}<i class="fa-solid fa-chevron-${openCalls.has(S) ? 'down' : 'right'}" aria-hidden="true"></i></button>`
                : `<div class="rph-sys">${escapeHtml(kind.text)}</div>`;
        } else if (kind.type === 'note') {
            // a remark on its own is a status line; with words after it, it heads the bubble
            const said = String(kind.caption).toLowerCase();
            // the arc already shows the name above the line; a phone hides it, so it goes in front
            const named = mine || !phone || [shownName].concat(aliasesOf(shownName)).some(n => n && said.includes(String(n).toLowerCase()));
            inner = kind.text
                ? `<div class="rph-note-in">${escapeHtml(kind.caption)}</div><div class="rph-text">${escapeHtml(stripNamePrefix(kind.text, mine ? null : shownName))}</div>`
                : `<div class="rph-sys rph-note">${named ? '' : `<b>${escapeHtml(shownName)}</b> · `}${escapeHtml(kind.caption)}</div>`;
        } else {
            inner = `<div class="rph-text">${escapeHtml(stripNamePrefix(kind.text, mine ? null : shownName))}</div>`;
        }

        // a status line: a system event, or a remark in brackets with nothing after it
        const status = kind.type === 'system' || (kind.type === 'note' && !kind.text);
        // (2.0.1) every message can be edited or deleted — the same small icons as ↻
        const acts = `<span class="rph-acts">${!mine && !status ? `<i class="fa-regular fa-face-smile rph-react-btn" data-ts="${escapeHtml(m.ts)}" title="${escapeHtml(t('msg_react'))}"></i>` : ''}<i class="fa-solid fa-pen rph-edit-btn" data-ts="${escapeHtml(m.ts)}" title="${escapeHtml(t('msg_edit'))}"></i><i class="fa-solid fa-trash-can rph-del-btn" data-ts="${escapeHtml(m.ts)}" title="${escapeHtml(t('msg_del'))}"></i></span>`;
        const reactsList = Array.isArray(m.reacts) && m.reacts.length ? m.reacts : null;
        const showSeen = mine && m.seen && m === lastMine;
        const body = `
            ${mine || status ? '' : avatarHtml(shownName)}
            <div class="rph-body">
                <div class="rph-head">
                    <span class="rph-name" title="${escapeHtml(mine ? (name1 || 'You') : shownName)}">${escapeHtml(mine ? (name1 || 'You') : shownName)}</span>
                    <span class="rph-time"></span>
                    ${mine ? `<i class="fa-solid fa-rotate rph-regen" data-ts="${escapeHtml(m.ts)}" title="${escapeHtml(t('regen_title'))}"></i>` : ''}
                    ${status ? '' : acts}
                </div>
                ${inner}${status ? acts : ''}
            </div>
            ${reactsList || showSeen ? `<div class="rph-under">${reactsList ? `<div class="rph-reacts">${reactsList.map(r => `<span class="rph-react${r.mine ? ' mine' : ''}"${r.mine ? ` data-ts="${escapeHtml(m.ts)}" data-e="${escapeHtml(r.e)}" role="button" tabindex="0"` : ''} title="${escapeHtml(r.by)}" aria-label="${escapeHtml(r.by + ': ' + r.e)}">${escapeHtml(r.e)}</span>`).join('')}</div>` : ''}${showSeen ? `<div class="rph-seen${m.seen === 'noreply' ? ' noreply' : ''}">${escapeHtml(t(m.seen === 'noreply' ? 'seen_noreply' : 'seen'))}</div>` : ''}</div>` : ''}
        `;
        const key = msgKey(cur, m);
        let el = prevCache.get(key);
        // animate a bubble only the first time it appears
        const seenKey = `${cur}|${m.ts}`;
        // (2.1.5) only a message that just arrived comes in; opening a conversation does not replay
        // the entrance of thirty old bubbles (the screen twitched) — the column fades in as one instead
        const fresh = !uiState.seenKeys.has(seenKey) && Date.now() - (Number(m.ts) || 0) < 15000;
        if (fresh) {
            uiState.seenKeys.add(seenKey);
            if (uiState.seenKeys.size > 600) { const it = uiState.seenKeys.values(); for (let k = 0; k < 200; k++) uiState.seenKeys.delete(it.next().value); }
        }
        if (!el || el.__body !== body) {
            el = document.createElement('div');
            el.innerHTML = body;
            el.__body = body;
        }
        el.className = `rph-msg ${mine ? 'mine' : ''} ${status ? 'sysmsg' : ''} ${kind.type === 'note' ? 'notemsg' : ''} ${grp ? 'grp' : ''} ${isCallLine(m) ? 'callline' : ''}${folded(m) ? ' callfold' : ''}${grp && !mine && !status ? ' who' + whoHue(shownName) : ''}${grp && !status && sameRun(slice[i - 1], m, shownName, castNow) ? ' cont' : ''} ${fresh ? '' : 'noanim'}${el.querySelector(':scope > .rph-body > .rph-edit') ? ' editing' : ''}`;
        // the arc's bulge, fade and bubble width belong to the arc; a phone lays out by itself
        if (phone) el.removeAttribute('style');
        else el.setAttribute('style', `opacity:${opacity}; transform:translateX(${-bulge.toFixed(1)}px); max-width:${settings.bubbleWidth}px;`);
        const tl = el.querySelector('.rph-time');
        if (tl) tl.textContent = agoLabel(m.ts);
        nextNodes.set(key, el);
        return el;
    });
    uiState.msgNodes = nextNodes;
    if (cur && uiState.msgNodesByChat) {
        uiState.msgNodesByChat.delete(cur);
        uiState.msgNodesByChat.set(cur, nextNodes);
        if (uiState.msgNodesByChat.size > 6) {
            const oldest = uiState.msgNodesByChat.keys().next().value;
            uiState.msgNodesByChat.delete(oldest);
        }
    }
    const extra = (html) => { const d = document.createElement('div'); d.innerHTML = html; return d.firstElementChild; };
    const all = [];
    if (phone && start > 0) all.push(extra(`<div class="rph-more"><span>${escapeHtml(t('earlier'))}</span></div>`));
    const markTs = (uiState.unreadMark && uiState.unreadMark.id === cur) ? uiState.unreadMark.firstTs : 0;
    let markInserted = false;
    nodes.forEach((el, idx) => {
        if (!markInserted && markTs && slice[idx] && slice[idx].ts >= markTs) {
            markInserted = true;
            all.push(extra(`<div class="rph-new-sep" role="separator"><span>${escapeHtml(t('new_messages'))}</span></div>`));
        }
        all.push(el);
    });
    if (uiState.busy) all.push(extra(`<div class="rph-msg typing"><div class="rph-body">${typingWho}<div class="rph-text">•••</div></div><i class="fa-solid fa-xmark rph-cancel" title="${escapeHtml(t('cancel_title'))}"></i></div>`));
    else if (uiState.ghostTypingFor && uiState.ghostTypingFor === cur) all.push(extra(`<div class="rph-msg typing"><div class="rph-body"><div class="rph-text">•••</div></div></div>`));
    stack.replaceChildren(...all);
    if (prevWho !== String(cur)) {
        const first = prevWho === undefined;
        const layer = document.getElementById('rph-layer');
        if (!first && !(layer && layer.dataset.dir) && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
            clearTimeout(uiState.swapTimer);
            if (stack.classList.contains('swap')) {
                stack.classList.remove('swap');
                void stack.offsetWidth;
            }
            stack.classList.add('swap');
            uiState.swapTimer = setTimeout(() => stack.classList.remove('swap'), 200);
        }
    }

    hydrateImages(stack, pinBottom);
    preloadImageKeys(slice.flatMap(m => [m.imgKey, m.gen]).filter(Boolean).slice(-8));
    if (phone) {
        const newSep = prevWho !== String(cur) ? stack.querySelector('.rph-new-sep') : null;
        if (newSep) {
            stack.scrollTop = Math.max(0, newSep.offsetTop - 20);
        } else if (pinBottom) {
            stack.scrollTop = stack.scrollHeight;
            stack.querySelectorAll('img[src]').forEach(im => { if (!im.complete) im.addEventListener('load', () => { stack.scrollTop = stack.scrollHeight; }, { once: true }); });
        }
    }
}

/* Pictures from the browser's storage arrive a moment later.
   BUG FIX (2.0.0): when the storage was not ready yet (right after Tavern starts), a photo
   stayed blank until something forced a full redraw — opening the contact again. A blank
   one is now asked for again on every redraw and on a short timer. */

export function hydrateImages(stack, pinBottom) {
    let missing = 0;
    stack.querySelectorAll('img[data-key][src]:not(.loaded)').forEach(im => {
        im.classList.add('loaded', 'instant');
        if (pinBottom && !im.complete) im.addEventListener('load', () => { stack.scrollTop = stack.scrollHeight; }, { once: true });
    });
    stack.querySelectorAll('img[data-key]:not([src])').forEach(im => {
        if (im._loading) return;
        im._loading = true;
        im.decoding = 'async';
        imageUrl(im.dataset.key).then(async u => {
            if (!u) { im._loading = false; scheduleHydrate(); return; }
            if (decodedImgUrls.has(u)) {
                im._loading = false;
                if (!im.isConnected) return;
                im.classList.add('loaded', 'instant');
                if (pinBottom) im.addEventListener('load', () => { stack.scrollTop = stack.scrollHeight; }, { once: true });
                im.src = u;
                return;
            }
            await preloadImageUrl(u);
            im._loading = false;
            if (!im.isConnected) return;
            if (pinBottom) im.addEventListener('load', () => { stack.scrollTop = stack.scrollHeight; }, { once: true });
            im.classList.add('rph-img-fading');
            im.src = u;
            requestAnimationFrame(() => { if (im.isConnected) im.classList.add('loaded'); });
        }, () => { im._loading = false; scheduleHydrate(); });
        missing++;
    });
    if (!missing) uiState.hydrateRetry = 0;
}

export function scheduleHydrate() {
    if (uiState.hydrateRetry >= 8) return;                       // a picture that is really gone stays gone
    uiState.hydrateRetry++;
    setTimeout(() => { const st = document.getElementById('rph-stack'); if (st) hydrateImages(st, false); }, 1200);
}

// a picture by storage key (loaded lazily), or an inline one from older data

export const openCalls = new Set();   // finished calls the player unfolded (this session only)

export function onStackScroll() {
    if (uiState.earlierRaf || !isPhoneSkin()) return;
    uiState.earlierRaf = requestAnimationFrame(() => {
        uiState.earlierRaf = 0;
        const stack = document.getElementById('rph-stack');
        if (stack && stack.scrollTop < 60 && stack.querySelector('.rph-more')) loadEarlier(stack);
    });
}

/* ============================================================
   EDIT / DELETE A MESSAGE (2.0.1)
   ✎ opens the message's own text (tags included: "[фото: …]") right in the bubble —
   Enter saves, Shift+Enter is a new line, Esc cancels. 🗑 asks once more, then removes the
   message and the pictures that belong to it. The model, the diary and the story see the
   thread as it now is.
   ============================================================ */

export function openPhone() { settings.enabled = true; settings.phoneMin = false; saveSettings(); renderBubbles(); renderButton(); }


export function renderButton() {
    let container = $('#rpg-buttons-container');
    if (container.length === 0) {
        container = $('<div id="rpg-buttons-container" style="position:fixed; bottom:20px; right:20px; display:flex; gap:15px; z-index:3000;"></div>');
        $('body').append(container);
    }
    let btn = $('#rph-btn');
    if (btn.length === 0) {
        btn = $(`<div class="rpg-floating-btn" id="rph-btn" title="${escapeHtml(t('hdr'))}" style="position:static; margin:0;"><i class="fa-solid fa-mobile-screen-button"></i></div>`);
        container.prepend(btn);
        if ($('#rph-roster').length === 0) $('body').append('<div id="rph-roster"><div id="rph-roster-body"></div></div>');
        btn.on('click', () => {
            // a tucked-away phone comes back first; otherwise the button opens the roster as before
            if (phoneTucked()) {
                settings.phoneMin = false;
                const nw = newsSig(suiteNews());
                if ((contactList().filter(id => shownInLists(id) && !settings.muted[id]).some(id => unreadOf(id) > 0) || (feedStore().unseen || 0) > 0 || (nw && nw !== settings.newsSeen)) && isPhoneSkin()) uiState.phoneLocked = true;
                settings.newsSeen = nw;   // shown once on the lock screen; the home screen keeps listing them while they last   // someone wrote while it was away: the lock screen says who
                const cur = currentContact();
                if (cur && !uiState.phoneLocked && (!isPhoneSkin() || settings.phoneView === 'chat')) delete settings.unread[cur];
                saveSettings(); renderBubbles(true); renderButton();
                return;
            }
            // BUG FIX (2.1.0): with the phone out the button only went to the home screen — on the home screen
            // it seemed to do nothing, and with the chat's «—» hidden there the phone could not be put away.
            // The button shows and hides the phone, as its look says.
            if (isPhoneSkin()) { settings.phoneMin = true; saveSettings(); $('#rph-roster').removeClass('visible'); renderBubbles(); renderButton(); return; }
            renderRoster(); $('#rph-roster').toggleClass('visible');
        });
        $(document).off('click.rphRoster').on('click.rphRoster', (e) => {
            if (!document.body.contains(e.target)) return;
            if (!e.target.closest('#rph-roster') && !e.target.closest('#rph-btn') && !e.target.closest('#rph-contacts')) $('#rph-roster').removeClass('visible');
        });
    }
    btn.toggle(!!settings.enabled);
    // (2.1.0) a sign coming or going on another extension's button: the home / lock screen follows at once
    if (!container[0]._rphNewsMo) {
        // OPTIMIZATION (2.1.0): only signs coming and going count (not hover classes or animations), at most every 250 ms
        let tmr = 0;
        container[0]._rphNewsMo = new MutationObserver(list => {
            if (tmr || !list.some(m => m.type === 'childList' || m.attributeName === 'data-rpgs-hot' || m.attributeName === 'hidden' || (m.attributeName === 'style' && /badge/i.test(m.target.className || '')))) return;
            tmr = setTimeout(() => { tmr = 0; if (isPhoneSkin() && !phoneTucked() && (uiState.phoneLocked || settings.phoneView === 'home')) renderBubbles(); }, 250);
        });
        container[0]._rphNewsMo.observe(container[0], { subtree: true, childList: true, attributes: true, attributeFilter: ['data-rpgs-hot', 'hidden', 'style'] });
    }
    // unread counter on the corner button while the phone is tucked away
    const unread = phoneTucked() ? contactList().reduce((a, id) => a + unreadOf(id), 0) : 0;
    let badge = btn.find('.rph-btn-badge');
    if (unread) {
        if (!badge.length) badge = $('<span class="rph-btn-badge"></span>').appendTo(btn);
        badge.text(unread > 9 ? '9+' : unread);
    } else badge.remove();
    btn.toggleClass('tucked', phoneTucked());
    btn.attr('title', phoneTucked() ? t('phone_back') : t('hdr'));
}

// the small editor under a card in «Кто на связи»
