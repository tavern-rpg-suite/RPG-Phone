import { name1 } from '../../../../../script.js';
import { GIFT_LINE, SHOP_PROMPT } from '../core/prompts.js';
import { escapeHtml, readJsonLoose, ymd } from '../core/utils.js';
import { WALLET_CAP, WALLET_DAILY, contactLabel, contactMembers, conversations, dailySparks, hooks, isGroup, isUnknown, openContact, phonePeople, pushRaw, saveSettings, settings, shopItemsOf, uiState, whenShort, worldLine } from '../core/state.js';
import { genLang, t } from '../core/i18n.js';
import { apiKey, beginRequest, deliverReply, finishRequest, isCurrent, requestFailed } from '../core/api.js';
import { mainChatContext } from '../core/diary-bridge.js';
import { avatarHtml } from '../ui/ui-helpers.js';
import { feedCall } from './feed.js';

export async function makeShop() {
    if (uiState.shopBusy) return;
    if (!apiKey()) { toastr.warning(t('nokey')); return; }
    uiState.shopBusy = true; ((...a) => hooks.onRenderBubbles?.(...a))();
    try {
        const usr = [worldLine(), mainChatContext(phonePeople(), Math.min(6, settings.mainChatMessages))].filter(Boolean).join('\n\n') || '[No story context yet.]';
        const sys = SHOP_PROMPT.split('{{user}}').join(name1 || 'the player').split('{{currency}}').join(t('coin_many')).split('{{lang}}').join(genLang());
        // BUG FIX (2.1.8): «the generation went through, but the window is empty» — an answer in another
        // shape (a bare list, "products", "название", "15 искр") was thrown away without a word.
        // Equal shapes are accepted now; an unreadable answer is asked once more and logged.
        let raw = await feedCall(sys, usr);
        let items = shopItemsOf(readJsonLoose(raw));
        if (!items.length) { console.warn('[Phone] shop: could not read the answer, asking once more:', String(raw).slice(0, 800)); raw = await feedCall(sys, usr); items = shopItemsOf(readJsonLoose(raw)); }
        if (!items.length) { console.warn('[Phone] shop: could not read the answer:', String(raw).slice(0, 800)); toastr.warning(t(String(raw || '').trim() ? 'feed_bad' : 'shop_blank')); return; }
        settings.shop = { items, day: ymd(new Date()) };
        saveSettings();
    } catch (e) { toastr.warning(e && e.name === 'TimeoutError' ? t('timeout') : t('err')); console.warn('[Phone] shop failed', e); }
    finally { uiState.shopBusy = false; ((...a) => hooks.onRenderBubbles?.(...a))(); }
}

export function renderShopApp(box) {
    dailySparks();
    const items = settings.shop.items;
    const fresh = settings.shop.day === ymd(new Date());
    const buying = uiState.shopBuying ? items.find(x => x.id === uiState.shopBuying) : null;
    if (uiState.shopBuying && !buying) uiState.shopBuying = '';
    const people = conversations().filter(c => !isGroup(c.id) && !isUnknown(c.id));
    const html = `<div class="rph-apphead shop"><button type="button" class="rph-tbtn" data-act="home" aria-label="${escapeHtml(t('lk_home'))}" data-focus><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button><b>${escapeHtml(t('app_shop'))}</b><span class="rph-coins" aria-label="${escapeHtml(t('coin_balance', { n: settings.wallet }))}"><i class="fa-solid fa-star-of-life" aria-hidden="true"></i>${settings.wallet}</span></div>
        <div class="rph-appbody rph-shop">
            <div class="rph-seg" role="tablist"><button type="button" role="tab" data-shop="tab" data-tab="window" aria-selected="${uiState.shopTab !== 'mine'}">${escapeHtml(t('shop_window'))}</button><button type="button" role="tab" data-shop="tab" data-tab="mine" aria-selected="${uiState.shopTab === 'mine'}">${escapeHtml(t('shop_mine'))}${settings.gifts.length ? ` · ${settings.gifts.length}` : ''}</button></div>
            ${uiState.shopTab === 'mine' ? (settings.gifts.length ? `<div class="rph-mygifts">${settings.gifts.slice().reverse().map(g => `<div class="rph-mygift${g.opened ? '' : ' wrapped'}">
                ${avatarHtml(g.from)}
                <span class="rph-mygift-tx"><b>${escapeHtml(g.opened ? g.what : t('gift_tap'))}</b><small>${escapeHtml(t('gift_from', { name: g.from }) + ' · ' + whenShort(g.ts))}</small>${g.opened && g.note ? `<em>«${escapeHtml(g.note)}»</em>` : ''}</span>
                ${g.opened ? '' : `<button type="button" class="rph-gbtn main" data-shop="unwrap" data-id="${escapeHtml(g.id)}">${escapeHtml(t('gift_open'))}</button>`}
                <button type="button" class="rph-fd-del${uiState.giftSure === g.id ? ' sure' : ''}" data-shop="gdel" data-id="${escapeHtml(g.id)}" aria-label="${escapeHtml(t(uiState.giftSure === g.id ? 'msg_del_sure' : 'gift_del'))}" title="${escapeHtml(t(uiState.giftSure === g.id ? 'msg_del_sure' : 'gift_del'))}"><i class="fa-solid fa-trash-can" aria-hidden="true"></i></button>
            </div>`).join('')}</div>` : `<div class="rph-fd-off"><i class="fa-solid fa-gift" aria-hidden="true"></i><p>${escapeHtml(t('gift_none'))}</p></div>`) : `
            <p class="rph-card-p">${escapeHtml(t('shop_tip', { d: WALLET_DAILY, cap: WALLET_CAP }))}</p>
            ${items.length ? `<div class="rph-shop-grid">${items.map(x => `<div class="rph-shop-item">
                <b>${escapeHtml(x.name)}</b>${x.desc ? `<small>${escapeHtml(x.desc)}</small>` : ''}
                <button type="button" class="rph-gbtn ${settings.wallet >= x.price ? 'main' : 'quiet'}" data-shop="buy" data-id="${escapeHtml(x.id)}"${settings.wallet >= x.price ? '' : ' disabled'} aria-label="${escapeHtml(t('shop_buy', { name: x.name, n: x.price }))}"><i class="fa-solid fa-star-of-life" aria-hidden="true"></i> ${x.price}</button>
            </div>`).join('')}</div>` : `<div class="rph-fd-off"><i class="fa-solid fa-bag-shopping" aria-hidden="true"></i><p>${escapeHtml(t('shop_empty'))}</p></div>`}
            <button type="button" class="rph-gbtn quiet" data-shop="refresh" title="${escapeHtml(t('cost_one'))}"${uiState.shopBusy || fresh ? ' disabled' : ''}>${escapeHtml(t(uiState.shopBusy ? 'shop_busy' : fresh ? 'shop_fresh' : 'shop_refresh'))}</button>`}
        </div>
        ${buying ? `<div class="rph-map-sheet" role="dialog" aria-modal="true" tabindex="-1" aria-label="${escapeHtml(t('shop_to'))}">
            <div class="rph-gal-top"><button type="button" class="rph-tbtn" data-shop="close" aria-label="${escapeHtml(t('gal_close'))}"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button><span><b>${escapeHtml(buying.name)}</b><small>${escapeHtml(t('shop_cost', { n: buying.price }))}</small></span></div>
            <div class="rph-map-sheet-body"><div class="rph-card-h">${escapeHtml(t('shop_to'))}</div>
                ${people.length ? `<div class="rph-map-share">${people.map(c => `<button type="button" class="rph-gal-chip" data-shop="give" data-to="${escapeHtml(c.id)}">${escapeHtml(contactLabel(c.id))}</button>`).join('')}</div>` : `<p class="rph-card-p">${escapeHtml(t('wg_nobody'))}</p>`}
            </div>
        </div>` : ''}`;
    if (box.dataset.sig === html) return;
    box.innerHTML = html; box.dataset.sig = html;
    box.querySelector('.rph-map-sheet')?.focus({ preventScroll: true });
}
// (2.1.2, approved) a gift gets an answer at once — before, they stayed silent until the player wrote

export async function giftReply(to, it) {
    if (!apiKey() || uiState.busy || settings.blocked[to]) return;
    const names = contactMembers(to);
    if (!names.length) return;
    const rq = beginRequest(to); ((...a) => hooks.onRenderBubbles?.(...a))();
    try {
        const line = GIFT_LINE.split('{{user}}').join(name1 || 'the player').split('{{gift}}').join(it.name + (it.desc ? ' — ' + it.desc : ''));
        const msgs = await ((...a) => hooks.onGenerateReply?.(...a))(names, '\n' + line, false, to);
        if (isCurrent(rq)) { if (!msgs.length && !msgs.leftOnRead) toastr.info(t('err')); await deliverReply(to, msgs, rq); }
    } catch (e) { requestFailed(e, rq, 'reply'); }
    if (!isCurrent(rq)) return;
    finishRequest(rq); uiState.scrollOffset = 0; ((...a) => hooks.onRenderBubbles?.(...a))();
}

export function onShopClick(e) {
    const el = e.target.closest('[data-shop]');
    if (!el || el.disabled) return;
    const a = el.dataset.shop;
    if (a === 'refresh') { makeShop(); return; }
    if (a === 'tab') { uiState.shopTab = el.dataset.tab === 'mine' ? 'mine' : 'window'; uiState.giftSure = ''; ((...a) => hooks.onRenderBubbles?.(...a))(); return; }
    if (a === 'unwrap') { const g = settings.gifts.find(x => x.id === el.dataset.id); if (g) { g.opened = true; uiState.editRev++; saveSettings(); ((...a) => hooks.onRenderBubbles?.(...a))(); } return; }
    if (a === 'gdel') {
        const id = String(el.dataset.id || '');
        if (uiState.giftSure !== id) { uiState.giftSure = id; clearTimeout(uiState.giftSureT); uiState.giftSureT = setTimeout(() => { uiState.giftSure = ''; ((...a) => hooks.onRenderBubbles?.(...a))(); }, 3000); ((...a) => hooks.onRenderBubbles?.(...a))(); return; }
        settings.gifts = settings.gifts.filter(x => x.id !== id); uiState.giftSure = ''; saveSettings(); ((...a) => hooks.onRenderBubbles?.(...a))(); return;
    }
    if (a === 'buy') uiState.shopBuying = el.dataset.id;
    else if (a === 'close') uiState.shopBuying = '';
    else if (a === 'give') {
        const it = settings.shop.items.find(x => x.id === uiState.shopBuying), to = el.dataset.to;
        if (!it || settings.wallet < it.price) { uiState.shopBuying = ''; ((...a) => hooks.onRenderBubbles?.(...a))(); return; }
        settings.wallet -= it.price;
        settings.shop.items = settings.shop.items.filter(x => x.id !== it.id);   // bought: it leaves the window
        uiState.shopBuying = '';
        pushRaw(to, { who: 'user', name: name1 || 'You', text: `[${t('shop_tag')}: ${it.name}${it.desc ? ' — ' + it.desc : ''}]`, ts: Date.now() });
        saveSettings();
        toastr.success(t('shop_sent', { name: contactLabel(to) }));
        openContact(to);
        giftReply(to, it);
        return;
    } else return;
    ((...a) => hooks.onRenderBubbles?.(...a))();
}
