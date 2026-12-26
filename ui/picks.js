/* ============================================================
   RPG Phone — custom rounded dropdowns matching all 5 skins
   and the SillyTavern settings drawer. Keeps native <select>
   elements intact so existing listeners and state stay in sync.
   ============================================================ */

let openPop = null;
let openBtn = null;
let globalBound = false;

export function closeOpenPick() {
    if (openPop) { openPop.remove(); openPop = null; }
    if (openBtn) {
        openBtn.setAttribute('aria-expanded', 'false');
        openBtn.classList.remove('open');
        openBtn = null;
    }
}

function bindGlobalListeners() {
    if (globalBound) return;
    globalBound = true;
    document.addEventListener('pointerdown', e => {
        if (!openPop) return;
        if (openPop.contains(e.target) || (openBtn && openBtn.contains(e.target))) return;
        closeOpenPick();
    }, true);
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && openPop) {
            e.stopPropagation();
            e.preventDefault();
            const btn = openBtn;
            closeOpenPick();
            btn?.focus();
        }
    }, true);
    window.addEventListener('resize', closeOpenPick, { passive: true });
    document.addEventListener('scroll', e => {
        if (openPop && !openPop.contains(e.target)) closeOpenPick();
    }, true);
}

function positionPop(pop, btn) {
    const r = btn.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (pop.querySelector('.has-desc') && r.width >= 180) {
        pop.style.width = `${Math.round(r.width)}px`;
        pop.style.minWidth = `${Math.round(r.width)}px`;
        pop.style.maxWidth = `${Math.round(r.width)}px`;
    } else {
        pop.style.minWidth = `${Math.max(120, Math.round(r.width))}px`;
        pop.style.maxWidth = `${Math.max(180, Math.min(340, vw - 16))}px`;
    }
    const pr = pop.getBoundingClientRect();
    let left = r.left;
    if (left + pr.width > vw - 8) left = Math.max(8, r.right - pr.width);
    if (left < 8) left = 8;
    let top = r.bottom + 5;
    if (top + pr.height > vh - 8 && r.top - pr.height - 5 >= 8) {
        top = r.top - pr.height - 5;
    }
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(Math.max(8, top))}px`;
}

export function syncPick(sel) {
    if (!sel) return;
    const wrap = sel.closest('.rph-pick');
    if (!wrap) return;
    const btn = wrap.querySelector('.rph-pick-btn');
    const lbl = wrap.querySelector('.rph-pick-label');
    if (!btn || !lbl) return;
    const opt = sel.options[sel.selectedIndex] || sel.options[0];
    lbl.textContent = opt ? (opt.textContent || opt.value) : '—';
    btn.disabled = !!sel.disabled;
    wrap.classList.toggle('is-disabled', !!sel.disabled);
    wrap.hidden = !!sel.hidden;
}

function openSelectPop(sel, btn) {
    if (sel.disabled) return;
    if (openBtn === btn) { closeOpenPick(); return; }
    closeOpenPick();
    const pop = document.createElement('div');
    pop.className = 'rph-pick-pop';
    pop.setAttribute('role', 'listbox');
    ['click', 'mousedown', 'pointerdown'].forEach(ev => pop.addEventListener(ev, e => e.stopPropagation()));
    const inSettings = !!sel.closest('.rph-settings');
    pop.dataset.rphScope = inSettings ? 'settings' : 'phone';
    pop.dataset.rphSkin = document.body.dataset.rphSkin || 'arc';

    const opts = [...sel.options];
    const buttons = opts.map((opt, idx) => {
        const ob = document.createElement('button');
        ob.type = 'button';
        ob.className = 'rph-pick-opt' + (opt.selected ? ' active' : '');
        ob.setAttribute('role', 'option');
        ob.setAttribute('aria-selected', opt.selected ? 'true' : 'false');
        const desc = (opt.dataset && opt.dataset.desc) ? String(opt.dataset.desc).trim() : '';
        if (desc) {
            ob.classList.add('has-desc');
            const tt = document.createElement('span');
            tt.className = 'rph-pick-opt-t';
            tt.textContent = opt.textContent || opt.value;
            const dd = document.createElement('small');
            dd.className = 'rph-pick-opt-d';
            dd.textContent = desc;
            ob.append(tt, dd);
        } else {
            ob.textContent = opt.textContent || opt.value;
        }
        ob.disabled = !!opt.disabled;
        ob.addEventListener('click', e => {
            e.stopPropagation();
            if (opt.disabled) return;
            sel.value = opt.value;
            syncPick(sel);
            closeOpenPick();
            sel.dispatchEvent(new Event('change', { bubbles: true }));
            btn.focus();
        });
        ob.addEventListener('keydown', e => {
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                buttons[(idx + 1) % buttons.length]?.focus();
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                buttons[(idx - 1 + buttons.length) % buttons.length]?.focus();
            } else if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                ob.click();
            }
        });
        pop.appendChild(ob);
        return ob;
    });

    document.body.appendChild(pop);
    positionPop(pop, btn);
    btn.setAttribute('aria-expanded', 'true');
    btn.classList.add('open');
    openPop = pop;
    openBtn = btn;
    const active = pop.querySelector('.rph-pick-opt.active');
    if (active) {
        pop.scrollTop = Math.max(0, active.offsetTop - Math.round((pop.clientHeight - active.offsetHeight) / 2));
    }
}

export function enhanceSelects(root) {
    if (!root || typeof root.querySelectorAll !== 'function') return;
    bindGlobalListeners();
    root.querySelectorAll('select').forEach(sel => {
        if (sel.dataset.rphPick === '1' || sel.closest('.rph-pick')) {
            syncPick(sel);
            return;
        }
        sel.dataset.rphPick = '1';
        const wrap = document.createElement('span');
        wrap.className = 'rph-pick';
        if (sel.classList.contains('rph-sh-voice')) wrap.classList.add('grow');
        if (sel.id === 'rph-lang') wrap.classList.add('lang');

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'rph-pick-btn';
        btn.setAttribute('aria-haspopup', 'listbox');
        btn.setAttribute('aria-expanded', 'false');
        const ariaLabel = sel.getAttribute('aria-label') || sel.getAttribute('title');
        if (ariaLabel) btn.setAttribute('aria-label', ariaLabel);
        if (sel.title) btn.title = sel.title;

        const lbl = document.createElement('span');
        lbl.className = 'rph-pick-label';
        const chev = document.createElement('i');
        chev.className = 'fa-solid fa-chevron-down rph-pick-chev';
        chev.setAttribute('aria-hidden', 'true');
        btn.append(lbl, chev);

        sel.parentNode.insertBefore(wrap, sel);
        wrap.appendChild(btn);
        wrap.appendChild(sel);
        sel.classList.add('rph-pick-native');
        sel.tabIndex = -1;

        btn.addEventListener('click', e => {
            e.preventDefault();
            e.stopPropagation();
            openSelectPop(sel, btn);
        });
        btn.addEventListener('keydown', e => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                openSelectPop(sel, btn);
            }
        });
        sel.addEventListener('change', () => syncPick(sel));
        syncPick(sel);
    });
}
