import { characters, name1, saveSettingsDebounced } from '../../../../../script.js';
import { extension_settings, getContext } from '../../../../extensions.js';
import { DEFAULT_PROMPT, PROMPT_PRESETS } from './prompts.js';
import { cleanLine, clip, textHash, ymd } from './utils.js';

export const hooks = {
    t: null,
    genLang: null,
    chime: null,
    onApiKey: null,
    onCallAI: null,
    onCallAIComplete: null,
    onBeginRequest: null,
    onIsCurrent: null,
    onFinishRequest: null,
    onRequestFailed: null,
    onDiaryStateFor: null,
    onRegisterDiarySources: null,
    onRenderDiaryPanel: null,
    onQueuePhoto: null,
    onForgetMessages: null,
    onSpeakVoice: null,
    onRenderBubbles: null,
    onRenderButton: null,
    onOpenPhone: null,
    onSetView: null,
    onRenderRoster: null,
    onStartCall: null,
    onOpenCalls: null,
    openCalls: null,
    onWait: null,
    onOpenRumours: null,
    onGenerateReply: null,
    onAvatarHtml: null,
    onWarmGroupInvite: null,
    onSynthesizeVoice: null,
    onContactProvider: null,
    onToast: null,
};

export const uiState = {
    scrollOffset: 0,
    phoneWindow: null,
    busyFor: null,
    busy: false,
    lastSig: '',
    lastTabSig: '',
    seenKeys: new Set(),
    msgNodes: new Map(),
    msgNodesByChat: new Map(),
    currentAbort: null,
    watchdog: null,
    reqSeq: 0,
    typingName: '',
    imgAbort: null,
    imgCancelled: false,
    comfyInfoCache: null,
    genRunning: false,
    genRev: 0,
    ttsWarned: false,
    voiceAudio: null,
    voiceNowTs: 0,
    voiceRunning: false,
    voiceGen: 0,
    lastFinish: '',
    giftRoll: { id: '', ts: 0, ok: false },
    inviteBusy: false,
    developedImgs: new Set(),
    rosterSlideBack: false,
    dirTimer: 0,
    pendingFiles: [],
    lastUserActivity: Date.now(),
    phoneLocked: false,
    kbNav: false,
    viewFrom: null,
    homePage: 0,
    feedBusy: false,
    feedReplyOpen: '',
    feedAbort: null,
    feedSure: '',
    feedSureT: 0,
    call: null,
    callTimer: 0,
    unknownBusy: false,
    rumourBusy: false,
    galFilter: '',
    galOpen: '',
    galLast: '',
    calMonth: null,
    calEdit: null,
    calBusy: false,
    mapOpen: '',
    mapShare: false,
    mapVB: null,
    mapVBKey: '',
    mapDragged: false,
    mailOpen: '',
    mailBusy: false,
    musicWho: '',
    musicBusy: '',
    shopBusy: false,
    shopBuying: '',
    shopTab: 'window',
    giftSure: '',
    giftSureT: 0,
    arcFitT: 0,
    hydrateRetry: 0,
    loadingEarlier: false,
    earlierRaf: 0,
    editRev: 0,
    rosterEdit: null,
    rosterDetail: null,
    rosterTab: 'history',
    rosterShown: null,
    relBusy: '',
    catchupBusy: false,
    awayFrom: 0,
    deliveringFor: null,
    deliveringSeq: 0,
    charSheet: '',
    micActive: false,
    micMuted: false,
    micSpeaking: false,
    micBusy: false,
    micLevel: 0,
    lastBotEndTs: 0,
    callStreamText: '',
    callEmotionHint: '',
    ghostTypingFor: '',
    warmGroupBusy: false,
    unreadMark: null,
    callSpeaking: false
};

export const MODULE_NAME = 'rpg_phone';

export const VREF_PREFIX = 'rph_vref_';

export const VOICE_CALL_DEF = {
    streamLlm: true,
    llmUrl: '',
    llmKey: '',
    llmModel: '',
    sttMode: 'hybrid',          // 'off' | 'whisper' | 'sensevoice' | 'hybrid'
    sttLang: 'ru',              // 'ru' | 'en' | 'auto'
    whisperUrl: 'https://api.naga.ac/v1',
    whisperKey: '',
    whisperModel: 'whisper-large-v3',
    senseVoiceUrl: 'http://127.0.0.1:8081',
    nagaUrl: 'https://api.naga.ac/v1',
    nagaKey: '',
    nagaModel: 'google/gemini-3.8-flash-tts:free',
    fishUrl: 'http://127.0.0.1:8080',
    fishKey: '',
    fishModel: 's2-pro',
    vadSilenceMs: 450,
    vadThreshold: 0.035,
    bargeIn: true,
    hesitationMs: 1500,
};

export const OWN_GROUP_PREFIX = '#grp:';   // a group chat made on the phone (2.1.0)

export const UNKNOWN_PREFIX = '#unk:';     // a message from an unknown number (2.1.0)

export const GROUP_MAX = 6;                // members in one group, as before

export const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export const WALLET_DAILY = 20, WALLET_CAP = 300;   // (2.1.6) 20 a day, asked for by the author;   // (2.1.0) sparks a day, and the most the wallet holds

/* ============================================================
   RPG PHONE
   A side messenger, separate from the main chat: characters text
   the player about what is happening in the story, and — the point
   of the whole thing — they START conversations on their own, driven
   by a pressure model (idle time, unanswered lines, story stalling,
   time of day), not by a coin flip.
   ============================================================ */

// The author's prompt, word for word (2.0.0) — only her own characters' names became {{char}}.

export const IMG_DEF = {
    enabled: false,
    auto: false,                  // draw as soon as a photo arrives, without a click
    mode: 'auto',                 // 'auto' | 'openai' | 'openrouter' | 'comfy'
    apiUrl: '', apiKey: '', model: '',
    size: '768x1024',
    style: '',
    tpl: 'A photo {NAME} took on their phone and sent in a chat: {CAPTION}. {LOOK} {STYLE} Candid phone photo, natural composition, no text, no watermark.'
};

export const COMFY_DEF = {
    ckpt: '', lora: '', loraStrength: 0.8,
    steps: 26, cfg: 6, sampler: 'euler_ancestral', scheduler: 'normal',
    hires: false,
    negative: 'lowres, worst quality, bad anatomy, bad hands, extra fingers, missing fingers, deformed face, asymmetric eyes, blurry, jpeg artifacts, watermark, signature, text, logo, child',
    workflow: ''
};


export const defaults = {
    enabled: false,
    language: 'ru',
    baseUrl: 'https://openrouter.ai/api/v1',
    apiKey: '',
    model: 'google/gemma-4-31b-it',
    temperature: 0.8,
    contextTokens: 32000,
    maxTokens: 900,         // reply budget; some providers cut hard at their own default
    mainChatMessages: 10,
    prompt: DEFAULT_PROMPT,
    replyLang: '',

    // initiative engine
    threadMemory: 24,       // how much of THIS phone conversation they re-read each time
    useDiary: true,         // pull long-term memory from the RPG Diary extension
    useMapLife: true,       // (2.2.0) what they did off-screen today (RPG Map's chronicle) may be on their mind when they write first
    diaryEntries: 2,        // how many of their private diary entries to include
    initiative: true,
    minGapMinutes: 25,      // no unprompted texts sooner than this
    maxPerDay: 8,           // per character
    quietFrom: 1,           // quiet hours (local), no texts 01:00–07:00
    quietTo: 7,
    notify: true,           // desktop notification + chime when they text first
    sound: true,

    // ui
    fade: 35,               // how much older messages dim (%)
    uiV2: false,            // one-time nudge of the old right-edge default
    arcDepth: 26,           // how far the column bulges into a semicircle
    bubbleWidth: 260,
    visibleCount: 7,
    offsetRight: 70,
    offsetTop: 90,
    skin: 'arc',            // 'arc' = the floating bubbles; the rest draw a real phone
    phoneSize: 100,         // % — phone skins only
    phoneMin: false,        // phone skins: tucked away, the corner button brings it back
    wallKey: '',            // phone skins: wallpaper, kept in the browser's own storage (only the key is here)
    wallDim: 25,            // % veil over the wallpaper, so the bubbles stay readable
    lite: false,            // arc: drop the glass blur — cheaper on slow machines

    images: null,           // photo generation, see IMG_DEF (filled in loadSettings)
    voiceCall: null,        // live voice call engine settings, see VOICE_CALL_DEF
    tts: true,              // ▶ on a voice note speaks it through Tavern's TTS, when it is set up
    ttsAuto: false,
    smoothChat: true,       // sequential bubble delivery with typing indicator & interruption in personal chats
    liveCallPrompt: false,  // opt-in live spoken dialogue prompt during calls
    charPrompt: {},         // per-character prompt preset override: name -> '' | 'main' | 'short' | 'otome' | 'live'
    promptPreset: '',       // which template the prompt came from; 'custom' = your own text
    promptCustom: '',       // your own prompt, kept while a template is in use

    threads: {},            // contactId -> [{who:'user'|'char', name, text, ts}]
    active: {},             // contactId -> true (who is on the phone)
    state: {},              // contactId -> {lastInitiative, todayCount, dayStamp, ignored}
    unread: {},             // contactId -> unread counter
    diaries: {},            // contactId -> [{ts, date, mood, text}] — the PHONE's own diary
    cast: {},               // card name -> "Sam Lee, Mark, Анна": people who live inside one RP card
    aliases: {},            // card name -> "Алекс, Ал": other ways the model writes that name (2.0.1)
    looks: {},              // person -> { useAvatar, refKey, desc }: who they look like on photos
    compress: true,         // (2.1.0) a long card is condensed once instead of being cut off at 1200 characters
    compressOver: 400,      // …longer than this many tokens (the old cut sat at the same size)
    briefs: {},             // the condensed cards, kept by card and the text they came from
    phoneView: 'home',      // (2.1.0) phone skins: 'home' | 'messages' | 'contacts' | 'chat' — what the screen shows
    gifts: [],              // (2.1.7) gifts the player got: { id, what, note, from, ts, opened, chat }
    talk: {},               // (2.1.7) person -> 0..100, how readily they speak in a group (50)
    muted: {},              // (2.1.5) contact -> true: does not write first or call, no sound; the feed still hears from them
    invites: {},            // (2.1.4) contact -> { what, from, made, at, state: open|kept|missed }
    catchupOn: true,        // (2.1.2) back after 6+ hours: what reached the phone meanwhile (one request a day)
    catchupDay: '', lastSeen: 0,
    chatterOn: true,        // (2.1.2) a quiet group talks among themselves now and then (on since 2.1.7, as asked)
    chatterPerDay: 2, chatterDay: '', chatterCount: 0,
    microEvents: true,      // (2.5.0) ghost typing & accidental wrong-chat texts
    wrongChatDay: '',
    warmGroupOn: true,      // (2.5.0) warm group invites with backstory before adding the player
    warmGroupDay: '',
    feedOn: false,          // (2.1.0) «Лента»: the people on the phone post about their day — off until switched on
    feedEvery: 30,          // minutes between two batches of posts (only while the phone is out)
    feedPerDay: 6,          // batches a day at most
    feedPosts: 2,           // posts in one batch (1–3)
    feed: null,             // { posts: [...], unseen, lastAt, dayStamp, todayCount } — filled in loadSettings
    callChance: 17,         // (2.1.0) % of the times someone would text first that they call instead (0 = never)
    voicemail: true,        // a missed call leaves a short voice message (one more request)
    calls: [],              // the call log: [{ id, dir: 'in'|'out', ts, dur, missed }]
    callsUnseen: 0,         // missed calls not looked at yet
    moments: {},            // (2.1.0) «Вспомнить»: name -> { list: [{kind, text, when}], upto: ts of the last message read }
    pairs: {},              // how two people relate: 'A\u0001B' -> { a_to_b, b_to_a, bond, stamp }
    met: {},                // name -> when the phone first saw them write
    mailOn: false,          // (2.1.0) Mail: now and then a letter from someone of this world — off until switched on
    mail: [],               // [{ id, from, subject, text, kind, ts, read }]
    mailLast: 0,            // when the last letter came (at most one a day)
    songs: {},              // Music: person -> { list: [{ title, artist, why }], stamp }
    wallet: 20,             // (2.1.0) Shop: the phone's own sparks — Vendors' coins are never touched
    walletDay: '',          // the day the last daily sparks came
    shop: null,             // { items: [{ id, name, desc, price }], day }
    reminders: [],          // (2.1.0) Calendar: [{ id, date: 'YYYY-MM-DD', time: 'HH:MM'|'', text, fired }]
    birthdays: {},          // name -> { day, month, stamp } found in their card ('' day = the card does not say)
    favs: {},               // (2.1.0) Gallery: image key -> true (favourites)
    voices: {},             // (2.1.0) person -> { voice: a Gemini TTS voice, manner: preset id or own words } — spoken on the phone
    blocked: {},            // (2.1.0) id -> true: they neither write nor call; their chat sits under «Blocked» in Contacts
    hidden: {},             // id -> true: a hidden chat — not in Messages, the home screen, the lock screen or the strip
    unknownOn: false,       // SMS from unknown numbers (hints, warnings, wrong numbers, spam) — off until switched on
    unknown: {},            // '#unk:id' -> { from, kind }
    unknownLast: 0,         // when the last one came (at most one a day)
    newsSeen: '',           // (2.1.0) the suite's news already looked at (so the lock screen shows only fresh ones)
    eventSeen: '',          // the story event already looked at
    groups: {},             // (2.1.0) group chats made on the phone: '#grp:id' -> { name, members: [names], created }
    current: ''             // the conversation currently open
};

/* SKINS. 'arc' is the original look — bubbles floating over the page, untouched.
   The other three draw a phone: same contacts, same thread, same bar, inside a case. */

export const SKINS = ['arc', 'cute', 'goth', 'lace', 'modern'];

export const PHONE_VIEWS = ['home', 'messages', 'contacts', 'chat', 'feed', 'calls', 'gallery', 'calendar', 'maps', 'mail', 'music', 'shop'];

export function isPhoneSkin() { return settings.skin && settings.skin !== 'arc'; }

export const PHONE_PAGE = 30;      // phone skins: messages drawn at once; scrolling up loads 30 more


export const settings = {};

export function loadSettings() {
    if (!extension_settings[MODULE_NAME]) extension_settings[MODULE_NAME] = {};
    Object.keys(settings).forEach(k => delete settings[k]);
    Object.assign(settings, defaults, extension_settings[MODULE_NAME]);
    for (const k of ['threads', 'active', 'state', 'unread', 'diaries', 'cast', 'looks', 'aliases', 'briefs', 'groups', 'moments', 'pairs', 'met', 'blocked', 'hidden', 'unknown', 'voices', 'favs', 'birthdays', 'songs', 'charPrompt']) if (!settings[k] || typeof settings[k] !== 'object') settings[k] = {};
    for (const k of ['temperature', 'contextTokens', 'mainChatMessages', 'minGapMinutes', 'maxPerDay', 'quietFrom', 'quietTo', 'arcDepth', 'bubbleWidth', 'visibleCount', 'offsetRight', 'offsetTop', 'fade', 'diaryEntries', 'threadMemory', 'maxTokens', 'phoneSize', 'wallDim', 'compressOver', 'feedEvery', 'feedPerDay', 'feedPosts', 'callChance', 'callsUnseen', 'unknownLast', 'mailLast', 'wallet']) {
        if (!Number.isFinite(settings[k])) settings[k] = defaults[k];
    }
    // the first build hugged the very right edge and dimmed old messages far too hard —
    // nudge those two once, without touching values the user has since chosen herself
    if (!settings.uiV2) {
        if (settings.offsetRight === 16) settings.offsetRight = 70;
        settings.fade = 35;
        settings.uiV2 = true;
    }
    if (typeof settings.prompt !== 'string' || !settings.prompt.trim()) { settings.prompt = DEFAULT_PROMPT; if (settings.promptPreset === 'custom') settings.promptPreset = 'main'; }
    if (!SKINS.includes(settings.skin)) settings.skin = 'arc';
    if (!PHONE_VIEWS.includes(settings.phoneView)) settings.phoneView = 'home';
    // (2.0.2) a hand-edited or damaged settings file: a thread that is not a list, an empty slot
    // or a message whose text is not text no longer stops the whole phone from drawing
    for (const id of Object.keys(settings.threads)) {
        const th = settings.threads[id];
        if (!Array.isArray(th)) { settings.threads[id] = []; continue; }
        settings.threads[id] = th.filter(m => m && typeof m === 'object' && (m.text !== undefined && m.text !== null))
            .map(m => { if (typeof m.text !== 'string') m.text = String(m.text); if (typeof m.name !== 'string') m.name = m.who === 'user' ? (name1 || 'You') : String(m.name ?? id); return m; });
    }
    for (const k of ['cast', 'aliases']) for (const id of Object.keys(settings[k])) if (typeof settings[k][id] !== 'string') delete settings[k][id];
    settings.phoneSize = Math.max(80, Math.min(130, settings.phoneSize));
    settings.wallDim = Math.max(0, Math.min(80, settings.wallDim));
    settings.compressOver = Math.max(100, Math.min(4000, settings.compressOver));
    settings.feedEvery = Math.max(5, Math.min(1440, settings.feedEvery));
    settings.feedPerDay = Math.max(1, Math.min(48, settings.feedPerDay));
    settings.feedPosts = Math.max(1, Math.min(3, Math.round(settings.feedPosts)));
    feedStore();
    settings.callChance = Math.max(0, Math.min(100, settings.callChance));
    for (const id of Object.keys(settings.unknown)) { const u = settings.unknown[id]; if (!id.startsWith(UNKNOWN_PREFIX) || !u || typeof u !== 'object' || typeof u.from !== 'string') delete settings.unknown[id]; }
    // (2.1.7) the author asked for groups to talk among themselves: switched on once (can be turned off)
    if (!settings.chatterSet217) { settings.chatterOn = true; settings.chatterSet217 = 1; }
    if (!Array.isArray(settings.gifts)) settings.gifts = [];
    settings.gifts = settings.gifts.filter(g => g && typeof g === 'object' && typeof g.id === 'string' && typeof g.what === 'string' && typeof g.from === 'string' && Number.isFinite(g.ts)).slice(-100);
    if (!settings.talk || typeof settings.talk !== 'object' || Array.isArray(settings.talk)) settings.talk = {};
    for (const k of Object.keys(settings.talk)) if (['__proto__', 'constructor', 'prototype'].includes(k) || !Number.isFinite(Number(settings.talk[k]))) delete settings.talk[k];
    if (!settings.muted || typeof settings.muted !== 'object' || Array.isArray(settings.muted)) settings.muted = {};
    for (const k of Object.keys(settings.muted)) if (['__proto__', 'constructor', 'prototype'].includes(k) || settings.muted[k] !== true) delete settings.muted[k];
    if (!settings.invites || typeof settings.invites !== 'object' || Array.isArray(settings.invites)) settings.invites = {};
    for (const k of Object.keys(settings.invites)) { const v = settings.invites[k]; if (['__proto__', 'constructor', 'prototype'].includes(k) || !v || typeof v !== 'object' || typeof v.what !== 'string' || !Number.isFinite(v.at)) delete settings.invites[k]; }
    for (const u of Object.values(settings.unknown)) if (u.rumour && (typeof u.rumour !== 'object' || typeof u.rumour.text !== 'string' || !Number.isFinite(u.rumour.payAt))) delete u.rumour;
    if (!Array.isArray(settings.calls)) settings.calls = [];
    if (!Array.isArray(settings.reminders)) settings.reminders = [];
    if (!Array.isArray(settings.mail)) settings.mail = [];
    settings.wallet = Math.max(0, Math.min(WALLET_CAP, Math.round(settings.wallet)));
    if (!settings.shop || typeof settings.shop !== 'object' || !Array.isArray(settings.shop.items)) settings.shop = { items: [], day: '' };
    settings.mail = settings.mail.filter(x => x && typeof x.text === 'string' && typeof x.id === 'string').slice(-80);
    settings.reminders = settings.reminders.filter(r => r && typeof r.text === 'string' && /^\d{4}-\d\d-\d\d$/.test(r.date || '')).slice(-200);
    settings.calls = settings.calls.filter(c => c && typeof c.id === 'string' && Number.isFinite(c.ts)).slice(-100);
    // own group chats from a hand-edited or old file: only well-formed ones are kept
    for (const id of Object.keys(settings.groups)) {
        const g = settings.groups[id];
        if (!id.startsWith(OWN_GROUP_PREFIX) || UNSAFE_KEYS.has(id) || !g || typeof g !== 'object') { delete settings.groups[id]; continue; }
        g.name = String(g.name || '').trim().slice(0, 40);
        g.goal = String(g.goal || '').trim().slice(0, 200);
        g.members = (Array.isArray(g.members) ? g.members : []).filter(n => typeof n === 'string' && n.trim()).map(n => n.trim().slice(0, 60)).filter((n, i, a) => a.indexOf(n) === i).slice(0, GROUP_MAX);
        if (!g.name) g.name = g.members.join(', ').slice(0, 40) || 'Group';
    }
    // photo generation: same shape as the Rabbit Hole's, merged so new fields get defaults
    if (!settings.images || typeof settings.images !== 'object') settings.images = { ...IMG_DEF };
    for (const k in IMG_DEF) if (settings.images[k] === undefined) settings.images[k] = IMG_DEF[k];
    comfyCfg();
    settings.replyLang = typeof settings.replyLang === 'string' ? settings.replyLang.trim().slice(0, 60) : '';
    // prompt templates: migrate removed 'otome' -> 'main' and 'short' -> 'custom' without losing text
    if (settings.promptPreset === 'otome') { settings.promptPreset = 'main'; settings.prompt = DEFAULT_PROMPT; }
    else if (settings.promptPreset === 'short') { settings.promptPreset = 'custom'; }
    if (!PROMPT_PRESETS.some(p => p.id === settings.promptPreset) && settings.promptPreset !== 'custom') {
        settings.promptPreset = settings.prompt === DEFAULT_PROMPT ? 'main' : 'custom';
    }
    if (settings.promptPreset === 'custom' && !settings.promptCustom) settings.promptCustom = settings.prompt;
    settings.smoothChat = settings.smoothChat !== false;
    settings.liveCallPrompt = !!settings.liveCallPrompt;
    settings.microEvents = settings.microEvents !== false;
    settings.warmGroupOn = settings.warmGroupOn !== false;
    if (typeof settings.wrongChatDay !== 'string') settings.wrongChatDay = '';
    if (typeof settings.warmGroupDay !== 'string') settings.warmGroupDay = '';
    for (const k of Object.keys(settings.charPrompt)) {
        let v = settings.charPrompt[k];
        if (v === 'otome') { v = 'main'; settings.charPrompt[k] = 'main'; }
        if (UNSAFE_KEYS.has(k) || typeof v !== 'string' || !PROMPT_PRESETS.some(p => p.id === v)) delete settings.charPrompt[k];
    }
    if (!settings.voiceCall || typeof settings.voiceCall !== 'object' || Array.isArray(settings.voiceCall)) settings.voiceCall = { ...VOICE_CALL_DEF };
    for (const k in VOICE_CALL_DEF) if (settings.voiceCall[k] === undefined) settings.voiceCall[k] = VOICE_CALL_DEF[k];
    const vc = settings.voiceCall;
    vc.streamLlm = vc.streamLlm !== false;
    vc.bargeIn = vc.bargeIn !== false;
    if (!['off', 'whisper', 'sensevoice', 'hybrid'].includes(vc.sttMode)) vc.sttMode = VOICE_CALL_DEF.sttMode;
    if (!['ru', 'en', 'auto'].includes(vc.sttLang)) vc.sttLang = VOICE_CALL_DEF.sttLang;
    const clampNum = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
    vc.vadSilenceMs = Math.round(clampNum(vc.vadSilenceMs, 200, 2000, VOICE_CALL_DEF.vadSilenceMs));
    vc.vadThreshold = Number(clampNum(vc.vadThreshold, 0.005, 0.2, VOICE_CALL_DEF.vadThreshold).toFixed(3));
    vc.hesitationMs = Math.round(clampNum(vc.hesitationMs, 400, 6000, VOICE_CALL_DEF.hesitationMs));
}

export function vcCfg() {
    if (!settings.voiceCall || typeof settings.voiceCall !== 'object' || Array.isArray(settings.voiceCall)) settings.voiceCall = { ...VOICE_CALL_DEF };
    for (const k in VOICE_CALL_DEF) if (settings.voiceCall[k] === undefined) settings.voiceCall[k] = VOICE_CALL_DEF[k];
    return settings.voiceCall;
}

export function saveSettings() {
    extension_settings[MODULE_NAME] = settings;
    if (typeof saveSettingsDebounced === 'function') saveSettingsDebounced();
}


export function stripNamePrefix(text, names) {
    // BUG FIX (2.0.1): any leading "Word:" was cut off — "Note: buy milk" came out as
    // "buy milk", "Слушай: я тут подумала" as "я тут подумала", the player's own texts
    // included. Only a NAME is taken off now: the sender's own (passed in), written
    // "Name:", "**Name:**" or "[Name]:" — anything else is part of the message.
    // (2.0.0: a bracket never starts a name, so "[фото: закат]" keeps its head.)
    const s = String(text || '');
    const list = (Array.isArray(names) ? names : [names]).map(n => String(n || '').trim().toLowerCase()).filter(Boolean);
    if (!list.length) return s;
    if (/^\s*\[/.test(s) && !/^\s*\[[^\]]*\]\s*[:：]/.test(s)) return s;   // "[Alex: печатает…]" is a remark
    const m = RE_NAME_HEAD.exec(s);
    if (!m) return s;
    const head = m[1].trim().toLowerCase();
    // (2.1.1) "Ava, Bram: …" — a group line headed by several names, the sender's among them
    if (list.includes(head) || (splitNames(head).length > 1 && splitNames(head).some(x => list.includes(x)))) return s.slice(m[0].length);
    return s;
}
// "Ava, Bram", "Ava & Bram", "Ава и Брэм" → ['ava','bram'] (lower case); one name → [name]

export function splitNames(head) {
    return String(head || '').toLowerCase().split(/\s*(?:,|&|\+|\/|\s(?:и|and)\s)\s*/u).map(x => x.trim()).filter(Boolean);
}
// "Name:", "**Name:**", "**Name**:", "*Name:*", "__Name__:", "[Name]:", "Name：" — a name of
// up to 40 characters at the very start of a line, its colon, and whatever wraps them
// (2.0.2) the name starts and ends on a character, so the spaces around it can be read
// only one way — "   Alex   :" with thousands of spaces used to take seconds

export const RE_NAME_HEAD = /^\s*(?:(?:\*\*|__|\*|_)\s*)?\[?([^:：\[\]*_\s](?:[^:：\[\]*_\n]{0,38}[^:：\[\]*_\s])?)\]?\s*(?:(?:\*\*|__|\*|_)\s*)?[:：](?:\s*(?:\*\*|__|\*|_)(?=\s))?\s*(?=\S)/u;

// NOTE on \p{L}: JavaScript's \w is ASCII-only, so "голосов\w*" matched just "голосов"
// and the leftover "ое сообщение:" ended up inside the caption ("ое сообщение: холодный
// смешок"). Every Cyrillic stem below uses \p{L} with the /u flag instead.
// The tag may also be a PREFIX with real text after it —
// "[voice message: soft tone] Don't try to catch up all at once" — so each pattern
// captures the caption AND whatever follows the closing bracket.
// BUG FIX (2.0.1): the keyword had no end — "[фотография: закат]" became a photo of
// "графия: закат", "[фотограф пришёл]" a photo of "граф пришёл", "[голоса за дверью]" a
// voice note "а за дверью", "[voicemail: …]" one of "mail: …". Every keyword now ends on
// a word boundary and lists its own forms (фотка, фотографию, голосовуха…). Also taken:
// a verb in front ("[скинула фотку: …]", "[отправил голосовое: …]"), an emoji in or
// before the tag ("📷 [фото: …]", "[🎤 голосовое: …]"), round brackets "(фото: …)".

export function mediaRe(words) {
    const EMO = '(?:[\\p{Extended_Pictographic}\\u{FE0F}\\u{200D}]\\s*)*';
    const VERB = '(?:(?:sent|sends|sending|shares?|sharing|attach(?:es|ed)?|отправил[аи]?|отправляю|скинул[аи]?|скидываю|прислал[аи]?|присылаю|записал[аи]?)\\s+)?(?:a\\s+|an\\s+)?';
    const KW = `${VERB}(?:${words})(?![\\p{L}\\p{N}])(?:\\s+of(?![\\p{L}]))?`;
    // [ … ] with anything but "]" inside; ( … ) only with a colon or a dash, or bare —
    // "(картинка висит на стене)" is a stage direction, "(фото: закат)" is a photo.
    // OPTIMIZATION (2.0.2): the caption used to be "\s*(.*?)\s*" — three ways to read every
    // run of spaces, so "[фото:" and two thousand spaces with no "]" froze the page for
    // seconds (in 2.0.0 too). A caption now starts and ends on a character and takes each
    // run of spaces whole: one way to read it, linear time.
    const cap = close => `((?:[^\\${close}\\s](?:[^\\${close}\\s]|\\s+(?=[^\\${close}\\s]))*)?)`;
    return new RegExp(`^${EMO}(?:\\[\\s*${EMO}${KW}\\s*(?:[:：\\-–—]\\s*)?${cap(']')}\\s*\\]|\\(\\s*${EMO}${KW}(?:\\s*[:：\\-–—]\\s*${cap(')')})?\\s*\\))\\s*([\\s\\S]*)$`, 'iu');
}

export const PHOTO_WORDS = 'photo(?:graph)?s?|foto|pics?|picture|image|selfie|snapshot|фото(?:графи\\p{L}*|чк\\p{L}*)?|фотк\\p{L}*|изображени\\p{L}*|селфи|картинк\\p{L}*|снимок|снимк\\p{L}*';
export const VOICE_WORDS = 'voice(?:\\s*(?:message|note|memo))?|voicemail|audio(?:\\s*(?:message|note))?|голосов\\p{L}*(?:\\s*сообщени\\p{L}*)?|голос|аудио(?:\\s*сообщени\\p{L}*)?|аудиосообщени\\p{L}*';
export const FILE_WORDS = 'file|document|attachment|файл|документ|вложени\\p{L}*';

export const RE_PHOTO = mediaRe(PHOTO_WORDS);

export const RE_VOICE = mediaRe(VOICE_WORDS);

export const RE_SYSTEM = mediaRe('SYSTEM(?:\\s+message)?|СИСТЕМА|системное(?:\\s+сообщение)?');

export const RE_FILE = mediaRe(FILE_WORDS);

// Linear-time inline/trailing bracketed media tag matcher (e.g. "Hello! [sent a photo: candles]").
// Square brackets only, so "(looks at the photo)" in narration stays plain text.
export function mediaInlineRe(words) {
    const EMO = '(?:[\\p{Extended_Pictographic}\\u{FE0F}\\u{200D}]\\s*)*';
    const VERB = '(?:(?:sent|sends|sending|shares?|sharing|attach(?:es|ed)?|отправил[аи]?|отправляю|скинул[аи]?|скидываю|прислал[аи]?|присылаю|записал[аи]?)\\s+)?(?:a\\s+|an\\s+)?';
    const KW = `${VERB}(?:${words})(?![\\p{L}\\p{N}])(?:\\s+of(?![\\p{L}]))?`;
    return new RegExp(`${EMO}\\[\\s*${EMO}${KW}(?:(?:\\s*[:：\\-–—]\\s*([^\\]\\n]{0,800}))|\\s*)\\]`, 'iu');
}

export const RE_PHOTO_INLINE = mediaInlineRe(PHOTO_WORDS);
export const RE_VOICE_INLINE = mediaInlineRe(VOICE_WORDS);
export const RE_FILE_INLINE = mediaInlineRe(FILE_WORDS);

export function inlineMediaMatch(re, s) {
    if (!s || !s.includes('[') || s.length > 4000) return null;
    const m = re.exec(s);
    if (!m) return null;
    const before = s.slice(0, m.index).trim();
    const after = s.slice(m.index + m[0].length).trim();
    const rest = [before, after].filter(Boolean).join(' ').replace(/\s{2,}/g, ' ').trim();
    return { caption: (m[1] || '').trim(), rest };
}
// a whole tag in emphasis — "*[фото: закат]*", "_(photo: tea)_" — is still the tag

export function unwrapEmphasis(s) {
    const m = /^(\*\*|__|\*|_)\s*([\[(][\s\S]*)$/u.exec(s);
    if (!m) return s;
    const inner = m[2].trimEnd();
    return inner.endsWith(m[1]) ? inner.slice(0, -m[1].length).trimEnd() : s;
}

export function mediaMatch(re, s) {
    // a tag is short: no closing bracket in the first 1200 characters — not a tag (and no
    // regex ever walks a huge unclosed line)
    const close = s.search(/[\])]/);
    if (close < 0 || close > 1200) return null;
    const m = re.exec(s);
    return m ? { caption: (m[1] ?? m[2] ?? '').trim(), rest: (m[3] || '').trim() } : null;
}

// "Sam Lee: [voice message: …]" — a sender name of one to three capitalised words
// (spaces allowed) in front of the line. Used to recognise a speaker the card does not
// name (an NPC of a world card) and to see the media tag behind such a prefix.
// BUG FIX (2.0.1): "[Фото: закат]" on a line of its own was read as a sender called
// "Фото" saying "закат]" — a bracket in front of a name now needs its pair ("[Sam]:").
// A full-width colon "Sam：" counts as a colon.

export const RE_SENDER_NAME = "\\p{Lu}[\\p{L}\\p{M}'’.\\-]*(?:\\s\\p{Lu}[\\p{L}\\p{M}'’.\\-]*){0,2}";

export const RE_SENDER = new RegExp(`^(?:\\[(${RE_SENDER_NAME})\\]|(${RE_SENDER_NAME}))\\s*[:：]\\s*(.+)$`, 'u');

export function splitSender(line) {
    const m = RE_SENDER.exec(String(line || '').trim());
    const name = m && (m[1] || m[2]);
    if (!name || name.length > 32 || /^(?:system|система)$/i.test(name)) return null;
    return { name, rest: m[3].trim() };
}

// A world card writes "Академия…: Sam Lee: text" — a second name behind the card's.
// Taken as the real sender when it is a known character or a two-to-three-word name
// ("Sam Lee"); a single capitalised word ("Note: …") is too risky to read as a name.

export function nestedSender(text, extra) {
    const sp = splitSender(text);
    if (!sp || sp.rest.length < 1) return null;
    const hit = (extra || []).find(n => n.toLowerCase() === sp.name.toLowerCase());
    if (hit) return { name: hit, rest: sp.rest };
    const known = characters.some(c => c && c.name === sp.name);
    return (known || /\s/.test(sp.name)) ? sp : null;
}

/* ONE CARD, MANY PEOPLE (2.0.0). An RP card can hold a whole cast. Who lives in it comes
   from two places: the names you list for that card in «Кто на связи», and the people
   RPG Diary has already filed in its NPC dossiers for that character. Those names are
   always read as senders, single-word ones too ("Mark: …"). */

export function castList(name) {
    const out = [];
    const add = n => { n = String(n || '').trim().slice(0, 32); if (n && n !== name && !out.some(x => x.toLowerCase() === n.toLowerCase())) out.push(n); };
    String(settings.cast?.[name] || '').split(/[,;\n]/).forEach(add);
    if (settings.useDiary) {
        try {
            const st = ((...a) => hooks.onDiaryStateFor?.(...a))(name);
            (st?.npcs || []).forEach(x => x && add(x.name));
        } catch (e) { }
    }
    return out.slice(0, 30);
}
/* (2.0.2) Other ways the model writes a name, kept per card in «Ещё зовут»:
   "Алекс, Ал" are the card itself; "Марк = Mark" is someone living inside it. */

export function aliasPairs(card) {
    return String(settings.aliases?.[card] || '').split(/[,;\n]/).map(x => x.trim()).filter(Boolean).map(x => {
        const i = x.indexOf('=');
        if (i < 0) return { alias: x, to: card };
        const a = x.slice(0, i).trim(), b = x.slice(i + 1).trim();
        return a && b ? { alias: a, to: b } : null;
    }).filter(Boolean);
}
// every other name of one person, whichever card's field it was written in

export function aliasesOf(name) {
    const k = String(name || '').trim().toLowerCase();
    const out = [];
    if (!k) return out;
    for (const card of Object.keys(settings.aliases || {})) for (const p of aliasPairs(card)) if (p.to.toLowerCase() === k) out.push(p.alias);
    return out;
}
// the person an alias stands for, looked up in the fields of these cards

export function byAlias(cand, cards) {
    const k = String(cand || '').trim().toLowerCase();
    if (!k) return null;
    for (const card of cards || []) for (const p of aliasPairs(card)) if (p.alias.toLowerCase() === k) return p.to;
    return null;
}

export function castOfContact(id) {
    const out = [];
    for (const n of contactMembers(id)) for (const c of castList(n)) if (!out.includes(c)) out.push(c);
    return out;
}

/* BUG FIX (2.1.5): what a voice note says. The prompts write it two ways: «[voice message: "words"]»
   (words in quotes inside the tag) and «[voice message: a quiet laugh] words» (the tone in the
   tag, words after it). Only the part after the tag was spoken and shown in quotes — a note with
   its words in the tag was read as nothing, or the voice read whatever followed. Now: quoted
   words in the tag are the words (anything after them is the tone); otherwise the tag is the
   tone and the words follow it. */

export const RE_QUOTED = /^\s*["«“„]([\s\S]+?)["»”"]\s*$/;

export function voiceParts(kind) {
    if (!kind) return { words: '', tone: '' };
    const cap = String(kind.caption || '').trim(), rest = String(kind.text || '').trim();
    const q = RE_QUOTED.exec(cap);
    if (q) return { words: q[1].trim(), tone: rest };
    return { words: rest, tone: cap };
}

export function voiceWords(kind) { return voiceParts(kind).words; }
// classify a line into a bubble kind; media keeps its caption AND any spoken text

export function classify(text) {
    let s = String(text || '').trim();
    // BUG FIX (2.0.0): a media tag behind a sender name ("Sam Lee: [sent a photo: …]")
    // was shown as plain text — the tag must start the line to be recognised
    if (s && s[0] !== '[') { const sp = splitSender(s); if (sp && /^[\[(*_]/.test(sp.rest)) s = sp.rest; }
    const t = unwrapEmphasis(s);
    let m = mediaMatch(RE_PHOTO, t);
    if (m) return { type: 'image', text: m.rest, caption: m.caption };
    m = mediaMatch(RE_VOICE, t);
    if (m) return { type: 'voice', text: m.rest, caption: m.caption };
    m = mediaMatch(RE_FILE, t);
    if (m) return { type: 'file', text: m.rest, caption: m.caption };
    m = mediaMatch(RE_SYSTEM, t);
    if (m) return { type: 'system', text: [m.caption, m.rest].filter(Boolean).join(' '), caption: '' };
    // (2.0.1) "[Alex печатает… с мягкой, глубокой нежностью]" — a remark, not words:
    // on its own it is a status line, in front of words it heads the bubble in italics
    const n = t[0] === '[' ? /^\[([^\]]*)\]([\s\S]*)$/.exec(t) : null;
    if (n && /\p{L}/u.test(n[1])) return { type: 'note', text: n[2].trim(), caption: n[1].trim() };
    // Inline or trailing bracketed media tags (e.g. "Thought of you. [sent a photo: candles]")
    if (t.includes('[')) {
        m = inlineMediaMatch(RE_PHOTO_INLINE, t);
        if (m) return { type: 'image', text: m.rest, caption: m.caption };
        m = inlineMediaMatch(RE_VOICE_INLINE, t);
        if (m) return { type: 'voice', text: m.rest, caption: m.caption };
        m = inlineMediaMatch(RE_FILE_INLINE, t);
        if (m) return { type: 'file', text: m.rest, caption: m.caption };
    }
    return { type: 'text', text: s, caption: '' };
}

// a stable pseudo-duration and waveform, derived from the caption

export function voiceMeta(caption) {
    let h = 0;
    for (const c of String(caption || 'v')) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    const secs = 8 + (h % 68);                      // 0:08 … 1:15
    const bars = [];
    let x = h || 1;
    for (let i = 0; i < 26; i++) { x = (x * 1103515245 + 12345) >>> 0; bars.push(22 + (x % 78)); }
    return { dur: `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`, bars };
}

/* ============================================================
   SOUND + NOTIFICATION (self-contained: the main-chat push
   extension never fires for phone messages)
   ============================================================ */

export let audioCtx = null;

export function actx() {
    if (!audioCtx) { const AC = window.AudioContext || window.webkitAudioContext; if (AC) audioCtx = new AC(); }
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => { });
    return audioCtx;
}

export function chime() {
    if (!settings.sound) return;
    const ac = actx(); if (!ac) return;
    const master = ac.createGain(); master.gain.value = 0.45; master.connect(ac.destination);
    const beep = (f, at, dur) => {
        const o = ac.createOscillator(), g = ac.createGain();
        o.type = 'sine'; o.frequency.setValueAtTime(f, at);
        g.gain.setValueAtTime(0.0001, at);
        g.gain.exponentialRampToValueAtTime(0.5, at + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
        o.connect(g); g.connect(master); o.start(at); o.stop(at + dur + 0.02);
    };
    const t0 = ac.currentTime + 0.02;
    beep(880, t0, 0.12); beep(1320, t0 + 0.11, 0.16);
}

export function notify(name, text, contactId) {
    if (contactId && (settings.hidden[contactId] || settings.blocked[contactId] || settings.muted[contactId])) return;   // (2.1.5) muted: no sound, no pop-up   // (2.1.0) a hidden chat keeps its secret
    chime();
    if (!settings.notify) return;
    if (typeof hooks.onToast === 'function') {
        try { hooks.onToast(name, text, contactId); } catch (e) { console.debug('[Phone] toast error', e); }
    }
    if (document.hasFocus()) return;
    try {
        if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
        const ch = characters.find(c => c.name === name);
        const icon = ch && ch.avatar ? `${location.origin}/thumbnail?type=avatar&file=${encodeURIComponent(ch.avatar)}` : undefined;
        const n = new Notification(name, { body: String(text).slice(0, 160), icon, silent: true });
        n.onclick = () => { window.focus(); ((...a) => hooks.onOpenPhone?.(...a))(); if (contactId) openContact(contactId); };
        setTimeout(n.close.bind(n), 12000);
    } catch (e) { console.debug('[Phone] notification error', e); }
}

/* ============================================================
   THREADS  (keyed by character, NOT by chat — so the phone keeps
   working when a chat is closed or the player is elsewhere)
   ============================================================ */

export function threadOf(name) {
    if (!Array.isArray(settings.threads[name])) settings.threads[name] = [];
    return settings.threads[name];
}

export function pushRaw(id, msg) {
    ((...a) => hooks.onRegisterDiarySources?.(...a))();          // a brand-new thread must be known to the diary too
    if (!settings.met[id] && !isGroup(id)) settings.met[id] = msg.ts || Date.now();   // (2.1.0) the history's first line
    const th = threadOf(id);
    // several bubbles of one reply used to share the same millisecond; a unique time
    // per message is what regenerate and the photo queue use to find it again
    const prev = th.length ? th[th.length - 1].ts : 0;
    if (!(msg.ts > prev)) msg.ts = prev + 1;
    th.push(msg);
    if (th.length > 200) ((...a) => hooks.onForgetMessages?.(...a))(th.splice(0, th.length - 200));   // keep the store bounded
    saveSettings();
    if (msg.who === 'char') {
        const kind = classify(msg.text);
        if (kind.type === 'image' && imgCfg().enabled && imgCfg().auto) setTimeout(() => ((...a) => hooks.onQueuePhoto?.(...a))(id, msg, false), 0);
        if (kind.type === 'voice' && settings.tts && settings.ttsAuto && voiceWords(kind)) setTimeout(() => ((...a) => hooks.onSpeakVoice?.(...a))(msg.name, stripNamePrefix(voiceWords(kind), msg.name), id), 0);
    }
}

export function pushMsg(name, who, text, from) {
    pushRaw(name, { who, name: from || name, text, ts: Date.now() });
}

export function stateOf(name) {
    if (!settings.state[name]) settings.state[name] = { lastInitiative: 0, todayCount: 0, dayStamp: '', ignored: 0 };
    return settings.state[name];
}

export function activeNames() {
    return Object.keys(settings.active).filter(n => settings.active[n]);
}

/* ============================================================
   PHONE DIARY
   The RPG Diary lives inside a chat and is only reachable when that
   chat is open. The phone keeps its OWN diary per conversation, so
   the characters can write about the texting itself — and it can be
   read right here, without leaving for the chat.
   ============================================================ */

export const GROUP_PREFIX = '#group:';
/* OWN GROUP CHATS (2.1.0). A group used to exist only while a Tavern group chat was open — one group,
   and only from there. Now any characters can be gathered into a group right on the phone: it has its
   own name, members, thread and initiative, and can be renamed, changed and deleted. Tavern's open group
   still shows up as before. */

export function isOwnGroup(id) { return String(id || '').startsWith(OWN_GROUP_PREFIX); }

export function isGroup(id) { const s = String(id || ''); return s.startsWith(GROUP_PREFIX) || s.startsWith(OWN_GROUP_PREFIX); }

export function ownGroup(id) { const g = isOwnGroup(id) && Object.prototype.hasOwnProperty.call(settings.groups, id) ? settings.groups[id] : null; return g && typeof g === 'object' ? g : null; }

export function cleanGroupName(x) { return String(x || '').replace(/\s+/g, ' ').trim().slice(0, 40); }

export function cleanGroupMembers(list) {
    return (Array.isArray(list) ? list : []).map(n => String(n || '').trim().slice(0, 60)).filter(Boolean).filter((n, i, a) => a.indexOf(n) === i).slice(0, GROUP_MAX);
}

export function createGroup(name, members, goal = '') {
    const m = cleanGroupMembers(members);
    if (m.length < 2) return null;
    let id;
    do id = OWN_GROUP_PREFIX + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); while (settings.groups[id]);
    settings.groups[id] = { name: cleanGroupName(name) || m.join(', ').slice(0, 40), members: m, goal: String(goal || '').trim().slice(0, 200), created: Date.now() };
    settings.active[id] = true;
    saveSettings();
    return id;
}

export function updateGroup(id, name, members, goal) {
    const g = ownGroup(id);
    if (!g) return false;
    const m = cleanGroupMembers(members);
    if (m.length < 2) return false;
    g.name = cleanGroupName(name) || m.join(', ').slice(0, 40);
    g.members = m;
    if (goal !== undefined) g.goal = String(goal || '').trim().slice(0, 200);
    saveSettings();
    return true;
}
// everything of the group goes: its thread (and the photos in it), state, unread mark, the phone's diary

export function deleteGroup(id) {
    if (!ownGroup(id)) return false;
    ((...a) => hooks.onForgetMessages?.(...a))(settings.threads[id]);
    for (const k of ['threads', 'state', 'unread', 'active', 'diaries']) delete settings[k][id];
    delete settings.groups[id];
    if (settings.current === id) settings.current = '';
    saveSettings();
    return true;
}
// who can be put into a group: every card, then the people living inside a card's cast list

export function groupCandidates() {
    const out = [];
    characters.forEach(c => { if (c?.name && !out.includes(c.name)) out.push(c.name); });
    Object.keys(settings.cast || {}).filter(card => characters.some(c => c && c.name === card)).forEach(card => castList(card).forEach(n => { if (n && !out.includes(n)) out.push(n); }));
    return out.slice(0, 120);
}

export function groupContactId() {
    try {
        const ctx = getContext();
        if (!ctx.groupId) return null;
        const g = (ctx.groups || []).find(x => String(x.id) === String(ctx.groupId));
        return g ? GROUP_PREFIX + (g.name || ctx.groupId) : null;
    } catch (e) { return null; }
}

export function groupMemberNames(id) {
    try {
        const ctx = getContext();
        if (isOwnGroup(id)) return (ownGroup(id)?.members || []).slice(0, GROUP_MAX);
        const wanted = String(id).slice(GROUP_PREFIX.length);
        // BUG FIX (1.9.0): no fallback to "whatever group is open" — a renamed or
        // deleted group used to text as the members of a DIFFERENT group.
        const g = (ctx.groups || []).find(x => String(x.name || x.id) === wanted);
        const out = [];
        (g?.members || []).forEach(m => {
            const ch = characters.find(c => c.avatar === m) || characters.find(c => c.name === m);
            if (ch?.name) out.push(ch.name);
        });
        return out.slice(0, 6);
    } catch (e) { return []; }
}

export function isUnknown(id) { return String(id || '').startsWith(UNKNOWN_PREFIX); }

export function contactLabel(id) {
    if (isUnknown(id)) return settings.unknown[id]?.from || (hooks.t || (k => k))('unk_unknown');
    if (isOwnGroup(id)) return ownGroup(id)?.name || (hooks.t || (k => k))('group_chat');
    return isGroup(id) ? String(id).slice(GROUP_PREFIX.length) : id;
}
// a group's picture: its first members' faces, overlapping (the old blue icon when nobody is known)

export function contactMembers(id) { return isGroup(id) ? groupMemberNames(id) : isUnknown(id) ? [contactLabel(id)] : [id]; }
// (2.1.0) what the lists show: no hidden chats, no blocked people

export function shownInLists(id) { return !settings.hidden[id] && !settings.blocked[id]; }

export function contactList() {
    const list = activeNames();
    const gid = groupContactId();
    if (gid && !list.includes(gid) && settings.active[gid]) list.unshift(gid);
    return list;
}
// BUG FIX: the corner counter could show 2 while the phone had no messages: it added up what
// was left over for contacts since switched off and for messages since deleted. Now only the
// contacts in the phone count, and never more than the messages from them that are really there.

export function unreadOf(id) {
    const n = Number(settings.unread[id]) || 0;
    if (!n) return 0;
    const th = Array.isArray(settings.threads[id]) ? settings.threads[id] : [];
    let theirs = 0;
    for (const m of th) if (m && m.who !== 'user' && !m.ghost) theirs++;
    return Math.min(n, theirs);
}

export function currentContact() {
    const list = contactList();
    if (!list.length) return null;
    if (settings.current && list.includes(settings.current)) return settings.current;
    settings.current = list[0];
    return settings.current;
}

export function openContact(id) {
    const wasView = settings.phoneView;
    const wasCur = settings.current;
    const un = unreadOf(id);
    if (wasView === 'chat' && wasCur === id && un === 0 && !uiState.phoneLocked && !uiState.call) return;
    uiState.lastSig = '';
    uiState.phoneWindow = PHONE_PAGE;
    settings.current = id;
    if (un > 0) {
        const vis = threadOf(id).filter(m => m && !m.ghost);
        let found = 0, firstTs = 0;
        for (let i = vis.length - 1; i >= 0; i--) {
            if (vis[i].who !== 'user') {
                found++;
                firstTs = vis[i].ts;
                if (found >= un) break;
            }
        }
        uiState.unreadMark = firstTs ? { id, count: found, firstTs } : null;
        if (found > PHONE_PAGE - 6) uiState.phoneWindow = Math.min(vis.length, found + 10);
    } else {
        uiState.unreadMark = null;
    }
    if ($('#rph-diary-panel').hasClass('visible')) setTimeout(((...a) => hooks.onRenderDiaryPanel?.(...a)), 0);
    delete settings.unread[id];
    uiState.scrollOffset = 0;
    if (un > 0) saveSettings();
    if (wasView !== 'chat' && typeof hooks.onSetView === 'function') {
        hooks.onSetView('chat');
    } else {
        settings.phoneView = 'chat';
        ((...a) => hooks.onRenderBubbles?.(...a))();
    }
}

/* ============================================================
   TIME — they must feel the clock and the calendar
   ============================================================ */

export function timeContext(lastTs) {
    const now = new Date();
    const days = settings.language === 'en'
        ? ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
        : ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
    const hh = String(now.getHours()).padStart(2, '0'), mm = String(now.getMinutes()).padStart(2, '0');
    const partOfDay = now.getHours() < 5 ? 'deep night' : now.getHours() < 11 ? 'morning'
        : now.getHours() < 17 ? 'afternoon' : now.getHours() < 22 ? 'evening' : 'night';
    let gap = '';
    if (lastTs) {
        const mins = Math.floor((Date.now() - lastTs) / 60000);
        if (mins < 2) gap = 'They wrote to you moments ago.';
        else if (mins < 60) gap = `${mins} minutes have passed since the last message.`;
        else if (mins < 60 * 24) gap = `${Math.floor(mins / 60)} hours have passed since the last message.`;
        else gap = `${Math.floor(mins / 1440)} days have passed since the last message.`;
    } else gap = 'This is the first message in this thread.';
    return `[REAL TIME: ${now.toLocaleDateString()} (${days[now.getDay()]}), ${hh}:${mm} — ${partOfDay}. ${gap}]`;
}

export function agoLabel(ts) {
    const m = Math.floor((Date.now() - ts) / 60000);
    if (m < 2) return (hooks.t || (k => k))('just_now');
    if (m < 60) return (hooks.t || (k => k))('min_ago', { n: m });
    if (m < 1440) return (hooks.t || (k => k))('hr_ago', { n: Math.floor(m / 60) });
    return (hooks.t || (k => k))('day_ago', { n: Math.floor(m / 1440) });
}

/* ============================================================
   RPG DIARY BRIDGE
   The phone only carries the last few main-chat messages; the Diary
   holds the whole shared history — long-term memory, the character's
   own private entries, the bond, NPC dossiers. Reading it makes them
   text like people who actually remember you.
   ============================================================ */

export const IMG_PREFIX = 'rph_img:';
export const IMG_DISK_DIR = 'RPG-Phone';
export const IMG_DISK_PREFIX = `/user/images/${IMG_DISK_DIR}/`;
export function isDiskImg(ref) {
    return typeof ref === 'string' && ref.startsWith(IMG_DISK_PREFIX)
        && /^\/user\/images\/RPG-Phone\/[a-z0-9._-]+$/i.test(ref)
        && !ref.includes('..');
}
export function isStoredImg(ref) {
    return typeof ref === 'string' && (ref.startsWith(IMG_PREFIX) || isDiskImg(ref));
}

export function imgCfg() { if (!settings.images || typeof settings.images !== 'object') settings.images = { ...IMG_DEF }; return settings.images; }
// own connection first; empty → the Rabbit Hole's, so nothing is typed twice

export function comfyCfg() {
    const c = imgCfg();
    if (!c.comfy || typeof c.comfy !== 'object') c.comfy = { ...COMFY_DEF };
    for (const k in COMFY_DEF) if (c.comfy[k] === undefined) c.comfy[k] = COMFY_DEF[k];
    return c.comfy;
}
// ComfyUI address of Character Lens, when ours is empty — a peek, not a dependency

export function cardChar(name) { return characters.find(c => c && c.name === name) || null; }
// (2.1.3) "Bram Holt Jr." for a card called "Bram Holt", "Mira" for "Mira Vell": the model
// writes a fuller or shorter name than the card's. Only one card may fit, or none is taken.

export function fuzzyName(cand, list) {
    const k = String(cand || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (!k) return null;
    const hits = [];
    for (const n of list || []) {
        const nl = String(n || '').trim().toLowerCase().replace(/\s+/g, ' ');
        if (!nl) continue;
        if (nl === k) return n;
        const a = k.split(' ')[0], b = nl.split(' ')[0];
        if (k.startsWith(nl + ' ') || nl.startsWith(k + ' ') || (a.length >= 3 && a === b)) hits.push(n);
    }
    return hits.length === 1 ? hits[0] : null;
}
// the card for a name as it was written in a message — exact, then «Ещё зовут», then a fuller/shorter form

export function talkWord(v) { return (hooks.t || (k => k))(v <= 15 ? 'talk_shy' : v <= 40 ? 'talk_quiet' : v < 65 ? 'talk_mid' : v < 85 ? 'talk_chatty' : 'talk_loud'); }

export function talkOf(n) { const v = Number((settings.talk || {})[n]); return Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 50; }

export function mentionedIn(text, name) {
    const low = ' ' + String(text || '').toLowerCase().replace(/[^\p{L}\p{N}@]+/gu, ' ') + ' ';
    const forms = [name, String(name).split(/\s+/)[0], ...aliasesOf(name)].map(x => String(x || '').trim().toLowerCase()).filter(x => x.length >= 3);
    return forms.some(f => low.includes(' ' + f.replace(/[^\p{L}\p{N}]+/gu, ' ').trim() + ' ') || low.includes(' @' + f.split(' ')[0] + ' '));
}

export function pickResponders(id, text) {
    const rawPool = isGroup(id) ? contactMembers(id) : contactMembers(id).concat(castOfContact(id));
    const people = rawPool.filter((x, i, a) => x && a.indexOf(x) === i && x !== name1);
    if (people.length < 2) return null;
    const named = people.filter(n => mentionedIn(text, n));
    if (named.length) return { who: named, chime: null };   // everyone she named answers
    const th = threadOf(id);
    const lastSpoke = n => { for (let k = th.length - 1; k >= 0; k--) if (th[k].who === 'char' && th[k].name === n) return th.length - k; return 99; };
    const weight = n => {
        let w = 0.15 + talkOf(n) / 100 * 1.4;
        w *= 1 + Math.min(6, lastSpoke(n)) * 0.12;            // someone who has been quiet a while is due
        const st = statusOf(n).toLowerCase();
        if (/sleep|asleep|спит|сон|дремл/.test(st)) w *= 0.15;
        else if (/work|busy|shift|занят|работ|смен/.test(st)) w *= 0.5;
        if (talkOf(n) <= 10) w *= 0.15;                         // a quiet one speaks when spoken to
        return w;
    };
    const draw = (pool) => { const tot = pool.reduce((a, n) => a + weight(n), 0); let r = Math.random() * tot; for (const n of pool) { r -= weight(n); if (r <= 0) return n; } return pool[pool.length - 1]; };
    const first = draw(people);
    // a shy one never joins in on their own — only the first voice can (rarely) be them
    const rest = people.filter(n => n !== first && talkOf(n) > 15);
    const who = [first];
    // a second voice for everyone-messages, more often with chatty people
    if (rest.length && Math.random() < 0.18 + talkOf(first) / 100 * 0.1) who.push(draw(rest));
    let chime = null;
    const left = people.filter(n => !who.includes(n) && talkOf(n) > 15);
    if (who.length === 1 && left.length && Math.random() < 0.3) { const second = draw(left); chime = { first, second }; }
    return { who, chime };
}

export const INVITE_REWARD = 10;

export function inviteKept(id) {
    const v = (settings.invites || {})[id];
    // a little early counts (up to 10 min, or a third of the wait for a short invite) — a reply right after it was made does not
    if (!v || v.state !== 'open' || Date.now() < v.at - Math.min(10 * 60000, (v.at - (v.made || v.at)) * 0.3)) return null;
    v.state = 'kept';
    v.keptAt = Date.now();
    v.keptTurns = 0;
    const tr = hooks.t || (k => k);
    if (!v.rewarded) {
        v.rewarded = true;
        settings.wallet = (settings.wallet || 0) + INVITE_REWARD;
    }
    try {
        const when = new Date().toLocaleDateString(settings.language === 'en' ? 'en-GB' : 'ru-RU', { day: 'numeric', month: 'short' });
        if (!settings.moments || typeof settings.moments !== 'object') settings.moments = {};
        const entry = settings.moments[id] || (settings.moments[id] = { list: [], upto: 0 });
        if (!Array.isArray(entry.list)) entry.list = [];
        if (!entry.list.some(x => x && x.text === v.what && x.when === when)) {
            entry.list.unshift({ kind: 'date', text: v.what, when });
            if (entry.list.length > 30) entry.list.length = 30;
        }
    } catch (e) { /* keep going if moments storage is odd */ }
    pushRaw(id, { who: 'char', name: v.from, text: `[SYSTEM: ${tr('inv_kept_sys', { what: v.what })}]`, ts: Date.now() });
    saveSettings();
    hooks.onToast?.(v.from, tr('inv_reward', { n: INVITE_REWARD, what: v.what }), id);
    hooks.onRenderButton?.();
    return { what: v.what, from: v.from, fresh: true };
}

export function activeKeptInvite(id) {
    const v = (settings.invites || {})[id];
    if (!v || v.state !== 'kept' || !v.keptAt) return null;
    if (Date.now() - v.keptAt >= 12 * 60000) return null;
    return v;
}

export function finishKeptInvite(id) {
    const v = (settings.invites || {})[id];
    if (!v || v.state !== 'kept') return false;
    v.state = 'done';
    v.keptAt = 0;
    saveSettings();
    return true;
}

export function avaKey(name) {
    const ch = characters.find(c => c.name === name);
    return ch && ch.avatar ? ch.avatar : '';
}

export function whenShort(ts) {
    if (!ts) return '';
    const d = new Date(ts), now = new Date();
    const hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    if (d.toDateString() === now.toDateString()) return hm;
    const y = new Date(now); y.setDate(now.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return (hooks.t || (k => k))('yesterday');
    return d.toLocaleDateString(settings.language === 'en' ? 'en-GB' : 'ru-RU', { day: 'numeric', month: 'short' });
}
// every conversation, the newest first, with its last message

export function conversations() {
    return contactList().filter(shownInLists).map(id => { const th = threadOf(id).filter(m => !m.ghost); const last = th[th.length - 1] || null; return { id, last, ts: last ? last.ts : 0, un: unreadOf(id) }; })
        .sort((a, b) => b.ts - a.ts);
}

export function storyWorld() {
    try { const w = window.RPG && window.RPG.world && window.RPG.world.get(); return w || null; } catch (e) { return null; }
}

export function storyEvent() {
    try { const q = window.RPG && window.RPG.quest; const e = q && q.event && (!q.isEnabled || q.isEnabled()) ? q.event() : null; return e && e.title && e.status !== 'done' ? e : null; } catch (e) { return null; }
}
// (2.1.0) the dock keeps four; the rest stand on the second page of the home screen

export const FEED_MAX = 60;

export function feedStore() {
    let f = settings.feed;
    if (!f || typeof f !== 'object' || Array.isArray(f)) f = settings.feed = {};
    if (!Array.isArray(f.posts)) f.posts = [];
    f.posts = f.posts.filter(x => x && typeof x === 'object' && typeof x.author === 'string' && typeof x.text === 'string').slice(-FEED_MAX);
    f.posts.forEach(x => { if (!Array.isArray(x.likes)) x.likes = []; x.likes = x.likes.filter(l => typeof l === 'string').slice(0, 8); if (!Array.isArray(x.comments)) x.comments = []; x.comments = x.comments.filter(c => c && typeof c.text === 'string' && typeof c.author === 'string'); });
    for (const k of ['unseen', 'lastAt', 'todayCount']) if (!Number.isFinite(f[k])) f[k] = 0;
    if (typeof f.dayStamp !== 'string') f.dayStamp = '';
    if (f.storySeen && (typeof f.storySeen !== 'object' || Array.isArray(f.storySeen))) delete f.storySeen;
    else if (f.storySeen) { const live = new Set(f.posts.map(x => x.author)); for (const k of Object.keys(f.storySeen)) if (!live.has(k) || !Number.isFinite(f.storySeen[k])) delete f.storySeen[k]; }
    return f;
}
// who posts: the people on the phone (and the members of its groups), never the player
// (2.1.2) the ties already worked out in Relationships («Кто им кто») go along with a batch,
// so rivals needle and crushes like — nothing new is asked to get them

export function feedTies(people) {
    const out = [];
    for (let i = 0; i < people.length; i++) for (let j = i + 1; j < people.length; j++) {
        const r = pairOf(people[i], people[j]);
        if (r && (r.bond || r.mine || r.theirs)) out.push(`${people[i]} — ${people[j]}${r.bond ? ` (${r.bond})` : ''}: ${people[i]} → ${r.mine || '—'}; ${people[j]} → ${r.theirs || '—'}`);
        if (out.length >= 10) break;
    }
    return out.length ? `[KNOWN TIES]\n${out.join('\n')}` : '';
}
// (2.1.4) an invite the player missed may turn up as a post — they did it alone

export function feedMissed() {
    const out = Object.values(settings.invites || {}).filter(v => v && v.state === 'missed' && Date.now() - (v.missedAt || 0) < 86400000).map(v => `- ${v.from} did "${v.what}" alone — ${name1 || 'the player'} missed it`);
    return out.length ? `[RECENT MOMENTS — one of them may post about it]\n${out.join('\n')}` : '';
}

export function feedPeople() {
    const out = [];
    for (const id of contactList()) if (!isUnknown(id)) for (const n of contactMembers(id)) if (n && !out.includes(n) && n !== name1) out.push(n);
    return out.slice(0, 12);
}

export function worldLine() {
    const w = storyWorld();
    if (!w) return '';
    const bits = [w.place ? `place: ${w.place}` : '', w.date ? `date: ${w.date}` : '', w.time ? `time: ${w.time}` : '', w.weather ? `weather: ${w.weather}` : ''].filter(Boolean);
    return bits.length ? `[IN THE STORY NOW — ${bits.join(', ')}]` : '';
}

export function callLog(entry) { settings.calls.push(entry); if (settings.calls.length > 100) settings.calls.splice(0, settings.calls.length - 100); }

export function callDur(sec) { const m = Math.floor(sec / 60), s = sec % 60; return m + ':' + String(s).padStart(2, '0'); }

export function calNews() {
    const out = [];
    for (const r of settings.reminders) if (r.unseen) out.push({ id: 'cal', label: (hooks.t || (k => k))('app_calendar'), icon: 'fa-calendar-days', text: r.text });
    for (const n of Object.keys(settings.birthdays)) if (settings.birthdays[n]?.unseen) out.push({ id: 'cal', label: (hooks.t || (k => k))('app_calendar'), icon: 'fa-cake-candles', text: (hooks.t || (k => k))('cal_bd_today', { name: n }) });
    return out;
}

export function mapBridge() { try { const m = window.RPG && window.RPG.map; return m && m.available && (!m.isEnabled || m.isEnabled()) && m.listRooms ? m : null; } catch (e) { return null; } }

export const MAIL_KINDS = { invitation: 'fa-envelope-open-text', bill: 'fa-receipt', notice: 'fa-stamp', document: 'fa-file-lines', anonymous: 'fa-user-secret', personal: 'fa-envelope' };

export function shopItemsOf(data) {
    if (!data) return [];
    let list = Array.isArray(data) ? data : null;
    if (!list && typeof data === 'object') {
        for (const k of ['items', 'products', 'goods', 'catalogue', 'catalog', 'gifts', 'товары', 'предметы', 'подарки']) if (Array.isArray(data[k])) { list = data[k]; break; }
        if (!list) list = Object.values(data).find(v => Array.isArray(v)) || null;
    }
    if (!list) return [];
    const pick = (x, keys) => { for (const k of keys) if (x && x[k] != null && x[k] !== '') return x[k]; return ''; };
    const now = Date.now().toString(36);
    return list.map((x, i) => {
        if (typeof x === 'string') x = { name: x };
        if (!x || typeof x !== 'object') return null;
        const name = cleanLine(pick(x, ['name', 'title', 'item', 'название', 'имя']), 60);
        if (!name || /^-?\d+([.,]\d+)?$/.test(name) || /^(null|undefined|none|n\/a)$/i.test(name)) return null;
        const pr = pick(x, ['price', 'cost', 'цена', 'стоимость']);
        const n = typeof pr === 'number' ? pr : Number((String(pr).match(/\d+/) || [])[0]);
        return { id: now + i, name, desc: cleanLine(pick(x, ['desc', 'description', 'описание']), 140) || '', price: Math.max(5, Math.min(200, Math.round(n) || 20)) };
    }).filter(Boolean).slice(0, 8);
}

export function dailySparks() {
    const today = ymd(new Date());
    if (settings.walletDay === today) return;
    const first = !settings.walletDay;
    settings.walletDay = today;
    if (!first) settings.wallet = Math.min(WALLET_CAP, (settings.wallet || 0) + WALLET_DAILY);
    saveSettings();
}

export function currentThread() {
    const cur = currentContact();
    return cur ? threadOf(cur) : [];
}

// contact strip: one avatar per conversation, unread dot, click switches
// BUG FIX (2.1.1): on a narrower window the floating bubbles lay on top of Tavern's own chat
// column. The column is measured now and the bubbles keep to the free space beside it
// (never narrower than 200 px — below that there is no room anywhere, and a phone skin fits better).

export function statusOf(name) {
    if (!name || isGroup(name) || isUnknown(name)) return '';
    let w = null;
    try { w = mapBridge()?.whereIs(name) || null; } catch (e) { w = null; }
    if (!w) return '';
    const doing = w.doing ? clip(String(w.doing), 40) : '';
    if (w.kind === 'you') return [(hooks.t || (k => k))('st_near'), doing].filter(Boolean).join(' · ');
    const where = w.room || w.location || (w.text ? clip(String(w.text), 40) : '');
    return [where, doing].filter(Boolean).join(' · ');
}

export function isQuietNow(date = new Date()) {
    const hour = date.getHours();
    const qf = settings.quietFrom, qt = settings.quietTo;
    if (qf === qt) return false;
    return qf < qt ? (hour >= qf && hour < qt) : (hour >= qf || hour < qt);
}

export function presenceOf(id) {
    if (!id || isGroup(id) || isUnknown(id)) return null;
    const tr = hooks.t || (k => k);
    const mapInfo = statusOf(id);
    if ((uiState.busy && uiState.busyFor === id) || uiState.ghostTypingFor === id) {
        return { kind: 'typing', label: (uiState.busy && uiState.busyFor === id && uiState.typingName) ? tr('typing_who', { name: uiState.typingName }) : tr('typing'), mapInfo: '' };
    }
    if (settings.blocked[id]) return { kind: 'dnd', label: tr('blk_state'), mapInfo };
    if (settings.muted[id] || isQuietNow()) return { kind: 'dnd', label: tr('pres_dnd'), mapInfo };
    const th = threadOf(id);
    let lastCharTs = 0;
    for (let i = th.length - 1; i >= 0; i--) {
        const m = th[i];
        if (m && m.who === 'char' && !/^\[SYSTEM:/i.test(String(m.text || ''))) {
            lastCharTs = Number(m.ts) || 0;
            break;
        }
    }
    const now = Date.now();
    if ((uiState.call && uiState.call.id === id) || (lastCharTs && now - lastCharTs < 10 * 60000)) {
        return { kind: 'online', label: tr('pres_online'), mapInfo };
    }
    const h = new Date().getHours();
    if (h >= 23 || h < 7) return { kind: 'dnd', label: tr('pres_night'), mapInfo };
    if (lastCharTs && now - lastCharTs < 2 * 3600000) return { kind: 'recent', label: tr('pres_recent'), mapInfo };
    if (mapInfo) return { kind: 'online', label: tr('pres_online'), mapInfo };
    return { kind: 'recent', label: tr('pres_recent'), mapInfo: '' };
}

export function callSpoken(text) {
    const k = classify(text);
    if (k.type === 'voice') { const vp = voiceParts(k); return [vp.words, vp.tone ? `(${vp.tone})` : ''].filter(Boolean).join(' ') || String(text); }
    return String(text);
}

export function isCallLine(m) { return !!(m && m.call); }
// (2.1.1) group threads: each person keeps one name colour (six per skin, all readable on it),
// and a second bubble from the same person within five minutes does not repeat the name and face

export function sameRun(prev, m, shownName, cast) {
    if (!prev || prev.who !== m.who || Math.abs(m.ts - prev.ts) > 5 * 60000 || prev.call !== m.call) return false;
    if (/^\[SYSTEM:/.test(String(prev.text || ''))) return false;
    if (m.who === 'user') return true;
    const ns = nestedSender(prev.text, cast);
    return (ns ? ns.name : prev.name) === shownName;
}

export function msgKey(cur, m) {
    const rs = Array.isArray(m.reacts) && m.reacts.length ? m.reacts.map(r => `${r.e}:${r.mine ? 1 : 0}`).join(',') : '';
    return cur + '\u0001' + m.ts + '\u0001' + m.who + '\u0001' + m.text + '\u0001' + (m.imgKey || '') + (m.gen ? '\u0001g' : '') + (rs ? '\u0001r:' + rs : '');
}

export function msgByTs(cur, ts, type) {
    return threadOf(cur).find(x => x.ts === ts && (!type || classify(x.text).type === type)) || null;
}
// 30 older messages above, with the same message kept under the reader's eye

export const MOMENT_KINDS = { promise: 'fa-handshake', first: 'fa-star', gift: 'fa-gift', confession: 'fa-heart', quarrel: 'fa-bolt', date: 'fa-calendar-day', other: 'fa-feather' };

export function relFill(tpl, n) { return tpl.split('{{user}}').join(name1 || 'the player').split('{{char}}').join(n).split('{{lang}}').join((hooks.genLang || (() => "Russian"))()); }

export function nameIn(hay, n) { const h = String(hay || '').toLowerCase(), k = String(n || '').toLowerCase(); return !!k && (h.includes(k) || aliasesOf(n).some(a => a && h.includes(String(a).toLowerCase()))); }

export function relData(n) {
    const th = threadOf(n);
    const st = ((...a) => hooks.onDiaryStateFor?.(...a))(n);
    const gifts = (st?.gifts || []).filter(g => g && g.item && nameIn(g.who, n)).slice(-8);
    const events = (st?.events || []).filter(e => e && e.title && nameIn(e.who, n)).slice(-8);
    const calls = settings.calls.filter(c => c.id === n);
    let trust = null;
    try { const b = window.RPG && window.RPG.bonds; if (b && b.trust) trust = b.trust(n); } catch (e) { trust = null; }
    return {
        met: settings.met[n] || (th[0] && th[0].ts) || 0, msgs: th.length,
        photos: th.filter(m => m.who === 'char' && isStoredImg(m.gen)).slice(-6).map(m => m.gen),
        calls: calls.length, talk: calls.reduce((a, c) => a + (c.dur || 0), 0), missed: calls.filter(c => c.missed).length,
        gifts, events, trust: Number.isFinite(trust) ? trust : null,
        moments: (settings.moments[n]?.list || []), pairs: phonePeople().filter(x => x !== n).map(x => ({ who: x, rel: pairOf(n, x) })).filter(x => x.rel),
    };
}

export function phonePeople() { const out = []; for (const id of contactList()) if (!isUnknown(id)) for (const m of contactMembers(id)) if (m && !out.includes(m)) out.push(m); return out; }

export function pairKey(a, b) { return [a, b].sort().join('\u0001'); }

export function pairStamp(a, b) { return textHash([a, b].sort().map(x => { const ch = cardChar(x); return x + ':' + (ch ? (ch.description || '') + (ch.personality || '') : ''); }).join('|')); }

export function pairOf(a, b) {
    const p = settings.pairs[pairKey(a, b)];
    if (!p || p.stamp !== pairStamp(a, b)) return null;
    const first = [a, b].sort()[0] === a;   // stored as A = the first name in order
    return { mine: first ? p.a_to_b : p.b_to_a, theirs: first ? p.b_to_a : p.a_to_b, bond: p.bond };
}

if (uiState.phoneWindow === null && typeof PHONE_PAGE !== "undefined") uiState.phoneWindow = PHONE_PAGE;
