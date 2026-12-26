import { eventSource, event_types } from '../../../../script.js';
import './suite-core.js';   // the suite's shared core: one seal for the floating buttons, the request queue, one "when and where"
import { actx, hooks, isPhoneSkin, loadSettings, settings, uiState } from './core/state.js';
import { genLang, t } from './core/i18n.js';
import { diaryStateFor, registerDiarySources, renderDiaryPanel } from './core/diary-bridge.js';
import { forgetMessages, migratePhotos, preloadImageKeys, queuePhoto } from './features/images.js';
import { speakVoice } from './voice/voice.js';
import { contactProvider, synthesizeForContact } from './voice/voice-call-engine.js';
import { feedTick } from './features/feed.js';
import { mailTick, remindersTick } from './features/apps-media.js';
import { catchupTick, chatterTick, makeWarmGroupInvite, seenHeartbeat } from './features/relationships.js';
import { openRumours, rumourTick, unknownTick } from './voice/calls.js';
import { buildCallPromptPair, generateReply, initiativeTick, inviteTick, markActivity } from './features/messaging.js';
import { renderRoster } from './ui/roster-ui.js';
import { openCalls, openPhone, renderBubbles, renderButton, setView, showPhoneToast } from './ui/phone-ui.js';
import { setupUI } from './ui/settings-ui.js';

hooks.onDiaryStateFor = diaryStateFor;
hooks.onForgetMessages = forgetMessages;
hooks.genLang = genLang;
hooks.onGenerateReply = generateReply;
hooks.onBuildCallPrompt = buildCallPromptPair;
hooks.onOpenCalls = openCalls;
hooks.openCalls = openCalls;
hooks.onOpenPhone = openPhone;
hooks.onOpenRumours = openRumours;
hooks.onQueuePhoto = queuePhoto;
hooks.onRegisterDiarySources = registerDiarySources;
hooks.onRenderBubbles = renderBubbles;
hooks.onRenderButton = renderButton;
hooks.onRenderDiaryPanel = renderDiaryPanel;
hooks.onRenderRoster = renderRoster;
hooks.onSetView = setView;
hooks.onSpeakVoice = speakVoice;
hooks.onWarmGroupInvite = makeWarmGroupInvite;
hooks.onSynthesizeVoice = synthesizeForContact;
hooks.onContactProvider = contactProvider;
hooks.onToast = showPhoneToast;
hooks.t = t;

jQuery(() => {
    loadSettings();
    if (settings.wallKey) preloadImageKeys([settings.wallKey]);
    let tries = 0;
    const mount = () => { if ($('#extensions_settings').length) { setupUI(); return; } if (tries++ < 40) setTimeout(mount, 250); };
    mount();

    renderButton();
    renderBubbles();
    // RPG Diary loads after us (loading_order 116 vs 118) — register once it is there
    setTimeout(registerDiarySources, 1200);
    setTimeout(registerDiarySources, 4000);
    // photos from older versions leave settings.json for the browser's own storage
    setTimeout(() => { migratePhotos().catch(e => console.warn('[Phone] photo move failed', e)); }, 1500);

    const unlock = () => { actx(); window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);

    // (2.1.3) a face that fails to load (a renamed or removed card's picture, a hiccup of the
    // thumbnail server) was an empty circle — it is tried once more, then becomes initials
    document.addEventListener('error', e => {
        const im = e.target;
        if (!(im instanceof HTMLImageElement) || !im.classList.contains('rph-ava') || !im.closest('#rph-layer, #rph-roster, #rph-tabs')) return;
        if (!im.dataset.retry) { im.dataset.retry = '1'; const u = im.src; setTimeout(() => { if (im.isConnected) im.src = u + (u.includes('?') ? '&' : '?') + 'r=' + Date.now(); }, 700); return; }
        const sp = document.createElement('span');
        const nm = im.closest('[data-id]')?.dataset.id || im.alt || '?';
        let hue = 0; for (const c of String(nm)) hue = (hue * 31 + c.charCodeAt(0)) % 360;
        sp.className = im.className + ' rph-ava-npc'; sp.style.background = `hsl(${hue},45%,40%)`;
        sp.textContent = String(nm).replace(/^#\w+:/, '').trim().split(/\s+/).map(w => w[0] || '').join('').slice(0, 2).toUpperCase();
        im.replaceWith(sp);
    }, true);
    ['pointerdown', 'keydown'].forEach(ev => window.addEventListener(ev, markActivity, { passive: true }));
    eventSource.on(event_types.MESSAGE_SENT, markActivity);
    eventSource.on(event_types.CHAT_CHANGED, () => { uiState.scrollOffset = 0; renderButton(); renderBubbles(); });
    // the cards' pictures: SillyTavern may finish loading the cards after the phone first drew
    // (a page reload); one more look then, cheap — nothing is redrawn unless a picture changed
    for (const ev of [event_types.APP_READY, event_types.CHARACTER_PAGE_LOADED]) if (ev) eventSource.on(ev, () => renderBubbles());
    let resizeT = null;
    window.addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(() => { if (isPhoneSkin()) renderBubbles(); }, 120); });

    // the initiative engine keeps ticking regardless of which chat is open — or none at all
    // (2.1.2) how long the phone was away is read before the heartbeat moves the mark
    uiState.awayFrom = Number(settings.lastSeen) || 0;
    seenHeartbeat(); setInterval(seenHeartbeat, 5 * 60000);
    setTimeout(catchupTick, 8000); setInterval(catchupTick, 60000);
    setInterval(chatterTick, 60000);
    setInterval(rumourTick, 60000);
    setInterval(inviteTick, 30000);
    setInterval(initiativeTick, 60000);
    setInterval(feedTick, 60000);
    setInterval(unknownTick, 60000);
    setInterval(remindersTick, 30000);
    setInterval(mailTick, 60000);
    setTimeout(initiativeTick, 15000);
    setInterval(renderBubbles, 60000);   // refresh the "5 min ago" labels
});
