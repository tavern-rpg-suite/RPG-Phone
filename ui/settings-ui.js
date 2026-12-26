import { DEFAULT_PROMPT, PROMPT_PRESETS } from '../core/prompts.js';
import { escapeHtml } from '../core/utils.js';
import { IMG_DEF, SKINS, VOICE_CALL_DEF, comfyCfg, hooks, imgCfg, isPhoneSkin, saveSettings, settings, uiState, vcCfg } from '../core/state.js';
import { LANGUAGES, t } from '../core/i18n.js';
import { apiConf, apiModel, apiUrl } from '../core/api.js';
import { comfyBaseUrl, comfyBorrowed, comfyErr, comfyFillCustom, comfyInfo, detectImageMode, drawErrText, hubImg, imgConn } from '../features/images.js';
import { renderRoster } from './roster-ui.js';
import { clearWallpaper, renderBubbles, renderButton, setWallpaper } from './phone-ui.js';
import { enhanceSelects, syncPick } from './picks.js';

export function settingsHtml() {
    /* Laid out like the Character Lens panel: short sections — icon, title, fields —
       placeholders instead of captions, related numbers side by side, the long prompt
       folded away. Every id is the one setupUI() always bound, so no setting changed
       meaning; only the look and the wording did. */
    const tile = (k, cls) => `<button type="button" class="rph-skintile ${cls}" data-skin="${k}"><span class="rph-skinart"><i></i></span><span>${escapeHtml(t('skin_' + k))}</span></button>`;
    return `
<div class="rph-settings">
    <div class="inline-drawer">
        <div class="rph-drawer-toggle inline-drawer-header" style="cursor:pointer;">
            <b><i class="fa-solid fa-mobile-screen-button"></i> ${t('hdr')}</b>
            <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
        </div>
        <div class="inline-drawer-content" id="rph-drawer" style="display:none;">
            <div class="rph-top">
                <label class="checkbox_label"><input type="checkbox" id="rph-enabled"><span>${t('set_enable')}</span></label>
                <select id="rph-lang" class="text_pole" title="${escapeHtml(t('set_lang'))}" aria-label="${escapeHtml(t('set_lang'))}">${LANGUAGES.map(l => `<option value="${escapeHtml(l.code)}">${escapeHtml(l.label)}</option>`).join('')}</select>
            </div>
            <div class="rph-langrow">
                <label for="rph-reply-lang">${t('set_reply_lang')}</label>
                <input type="text" id="rph-reply-lang" class="text_pole" maxlength="60" placeholder="${escapeHtml(t('set_reply_lang_ph'))}">
            </div>

            <div class="rph-box"><div class="rph-boxhead">📱 ${t('set_skin')}</div>
            <div class="rph-skins">${tile('arc', 'arc')}${tile('cute', 'cute')}${tile('goth', 'goth')}${tile('lace', 'lace')}${tile('modern', 'modern')}</div>
            <div class="rph-slider rph-phoneonly">
                <label for="rph-size">${t('set_size')}</label>
                <input type="range" id="rph-size" min="80" max="130" step="5">
                <span id="rph-sizeval"></span>
            </div>
            <div class="rph-phoneonly">
                <label>${t('set_wall')}</label>
                <div class="rph-btnrow">
                    <div class="menu_button" id="rph-wall-pick"><i class="fa-solid fa-image"></i> ${t('wall_pick')}</div>
                    <div class="menu_button" id="rph-wall-clear">${t('wall_clear')}</div>
                    <input type="file" id="rph-wall-file" accept="image/*" style="display:none">
                </div>
                <div class="rph-slider" id="rph-walldim-row">
                    <label for="rph-walldim">${t('wall_dim')}</label>
                    <input type="range" id="rph-walldim" min="0" max="80" step="5">
                    <span id="rph-walldimval"></span>
                </div>
            </div>
            <label class="checkbox_label rph-arconly"><input type="checkbox" id="rph-lite"><span>${t('set_lite')}</span></label>
            <div class="rph-row rph-arconly">
                <div><label for="rph-arc">${t('set_arc')}</label><input type="number" min="0" max="120" id="rph-arc" class="text_pole"></div>
                <div><label for="rph-width">${t('set_width')}</label><input type="number" min="150" max="480" id="rph-width" class="text_pole"></div>
                <div><label for="rph-vis">${t('set_vis')}</label><input type="number" min="2" max="20" id="rph-vis" class="text_pole"></div>
                <div><label for="rph-fade">${t('set_fade')}</label><input type="number" min="0" max="90" id="rph-fade" class="text_pole"></div>
            </div>
            <div class="rph-row">
                <div><label for="rph-right">${t('set_right')}</label><input type="number" min="0" max="600" id="rph-right" class="text_pole"></div>
                <div><label for="rph-top">${t('set_top')}</label><input type="number" min="0" max="600" id="rph-top" class="text_pole"></div>
            </div>
            </div>

            <div class="rph-box"><div class="rph-boxhead">🔌 ${t('set_api')}</div>
            <small>${t('api_hint')}</small>
            <input type="text" id="rph-base" class="text_pole" placeholder="${escapeHtml(t('set_url'))}">
            <input type="password" id="rph-key" class="text_pole" placeholder="${escapeHtml(t('set_key'))}" autocomplete="off">
            <input type="text" id="rph-model" class="text_pole" placeholder="${escapeHtml(t('set_model'))}">
            <div class="rph-slider">
                <label for="rph-temp">${t('set_temp')}</label>
                <input type="range" id="rph-temp" min="0" max="2" step="0.1">
                <span id="rph-tempval"></span>
            </div>
            <div class="rph-row">
                <div><label for="rph-maxtok">${t('set_maxtok')}</label><input type="number" min="120" max="8000" step="50" id="rph-maxtok" class="text_pole"></div>
                <div><label for="rph-ctx">${t('set_ctx')}</label><input type="number" min="1000" max="1000000" step="1000" id="rph-ctx" class="text_pole"></div>
            </div>
            <div class="rph-btnrow"><div id="rph-api-test" class="menu_button">${t('set_test')}</div></div>
            <small id="rph-apinote"></small>
            </div>

            <div class="rph-box"><div class="rph-boxhead">🧠 ${t('set_memory')}</div>
            <div class="rph-row">
                <div><label for="rph-msgs">${t('set_msgs')}</label><input type="number" min="0" max="50" id="rph-msgs" class="text_pole"></div>
                <div><label for="rph-thmem">${t('set_thmem')}</label><input type="number" min="2" max="120" id="rph-thmem" class="text_pole"></div>
            </div>
            <label class="checkbox_label"><input type="checkbox" id="rph-diary"><span>${t('set_diary')}</span></label>
            <label class="checkbox_label"><input type="checkbox" id="rph-maplife"><span>${t('set_maplife')}</span></label>
            <div class="rph-row">
                <div class="rph-narrow"><label for="rph-diary-n">${t('set_diary_n')}</label><input type="number" min="0" max="10" id="rph-diary-n" class="text_pole"></div>
            </div>
            <label class="checkbox_label"><input type="checkbox" id="rph-compress"><span>${t('set_compress')}</span></label>
            <div class="rph-row">
                <div><label for="rph-compress-over">${t('set_compress_over')}</label><input type="number" min="100" max="4000" step="50" id="rph-compress-over" class="text_pole"></div>
                <div class="rph-btnrow"><div id="rph-briefs-reset" class="menu_button" title="${escapeHtml(t('set_briefs_tip'))}">${t('set_briefs_reset')} · <span id="rph-briefs-n"></span></div></div>
            </div>
            </div>

            <div class="rph-box"><div class="rph-boxhead">🌙 ${t('set_world')}</div>
            <label class="checkbox_label"><input type="checkbox" id="rph-smooth-chat"><span>${t('set_smooth_chat')}</span></label>
            <label class="checkbox_label"><input type="checkbox" id="rph-catchup-on"><span>${t('set_catchup_on')}</span></label>
            <small class="rph-note-small">${t('set_catchup_tip')}</small>
            <label class="checkbox_label"><input type="checkbox" id="rph-chatter-on"><span>${t('set_chatter_on')}</span></label>
            <small class="rph-note-small">${t('set_chatter_tip')}</small>
            <label class="checkbox_label"><input type="checkbox" id="rph-micro-events"><span>${t('set_micro_events')}</span></label>
            <label class="checkbox_label"><input type="checkbox" id="rph-warm-group"><span>${t('set_warm_group')}</span></label>
            <small class="rph-note-small">${t('set_warm_group_tip')}</small>
            <div class="rph-btnrow"><button type="button" id="rph-warm-group-now" class="menu_button"><i class="fa-solid fa-user-group" aria-hidden="true"></i> ${t('warm_group_now')}</button></div>
            </div>

            <div class="rph-box"><div class="rph-boxhead">📰 ${t('set_feed')}</div>
            <label class="checkbox_label"><input type="checkbox" id="rph-feed-on"><span>${t('set_feed_on')}</span></label>
            <small class="rph-note-small">${t('set_feed_tip')}</small>
            <div class="rph-row">
                <div><label for="rph-feed-every">${t('set_feed_every')}</label><input type="number" min="5" max="1440" id="rph-feed-every" class="text_pole"></div>
                <div><label for="rph-feed-day">${t('set_feed_day')}</label><input type="number" min="1" max="48" id="rph-feed-day" class="text_pole"></div>
                <div><label for="rph-feed-posts">${t('set_feed_posts')}</label><input type="number" min="1" max="3" id="rph-feed-posts" class="text_pole"></div>
            </div>
            </div>

            <div class="rph-box"><div class="rph-boxhead">🕵️ ${t('set_unk')}</div>
            <label class="checkbox_label"><input type="checkbox" id="rph-unk-on"><span>${t('set_unk_on')}</span></label>
            <label class="checkbox_label"><input type="checkbox" id="rph-mail-on"><span>${t('set_mail_on')}</span></label>
            <small class="rph-note-small">${t('set_unk_tip')}</small>
            </div>

            <div class="rph-box"><div class="rph-boxhead">📞 ${t('set_calls')}</div>
            <div class="rph-row"><div><label for="rph-call-chance">${t('set_call_chance')}</label><input type="number" min="0" max="100" id="rph-call-chance" class="text_pole"></div></div>
            <label class="checkbox_label"><input type="checkbox" id="rph-voicemail"><span>${t('set_voicemail')}</span></label>
            <label class="checkbox_label"><input type="checkbox" id="rph-live-call-prompt"><span>${t('set_live_call_prompt')}</span></label>
            <small class="rph-note-small">${t('set_calls_tip')}</small>
            </div>

            <div class="rph-box"><div class="rph-boxhead">⏰ ${t('set_init')}</div>
            <label class="checkbox_label"><input type="checkbox" id="rph-init"><span>${t('set_init_on')}</span></label>
            <div class="rph-row">
                <div><label for="rph-gap">${t('set_gap')}</label><input type="number" min="1" max="1440" id="rph-gap" class="text_pole"></div>
                <div><label for="rph-max">${t('set_max')}</label><input type="number" min="1" max="50" id="rph-max" class="text_pole"></div>
            </div>
            <div class="rph-row">
                <div><label for="rph-qf">${t('set_quiet')}</label><input type="number" min="0" max="23" id="rph-qf" class="text_pole"></div>
                <div><label for="rph-qt">${t('set_quiet_to')}</label><input type="number" min="0" max="23" id="rph-qt" class="text_pole"></div>
            </div>
            <label class="checkbox_label"><input type="checkbox" id="rph-notify"><span>${t('set_notify')}</span></label>
            <label class="checkbox_label"><input type="checkbox" id="rph-sound"><span>${t('set_sound')}</span></label>
            </div>

            <div class="rph-box"><div class="rph-boxhead">🔊 ${t('set_voice')}</div>
            <label class="checkbox_label"><input type="checkbox" id="rph-tts"><span>${t('tts_on')}</span></label>
            <label class="checkbox_label"><input type="checkbox" id="rph-tts-auto"><span>${t('tts_auto')}</span></label>
            </div>

            <div class="inline-drawer rph-sub">
                <div class="rph-subtoggle inline-drawer-header" style="cursor:pointer;">
                    <b>🎙️ ${t('vc_box')}</b><div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div></div>
                <div class="inline-drawer-content" style="display:none;">
                    <label class="checkbox_label"><input type="checkbox" id="rph-vc-stream"><span>${t('vc_stream')}</span></label>
                    <label class="checkbox_label"><input type="checkbox" id="rph-vc-barge"><span>${t('vc_barge')}</span></label>

                    <div class="rph-vc-sec"><b>${t('vc_llm_h')}</b><small class="rph-note-small">${t('vc_llm_hint')}</small>
                        <input id="rph-vc-llm-url" class="text_pole" type="text" placeholder="${escapeHtml(t('vc_llm_url'))}">
                        <input id="rph-vc-llm-key" class="text_pole" type="password" placeholder="${escapeHtml(t('vc_llm_key'))}" autocomplete="off">
                        <input id="rph-vc-llm-model" class="text_pole" type="text" placeholder="${escapeHtml(t('vc_llm_model'))}">
                    </div>

                    <div class="rph-vc-sec"><b>${t('vc_tts_h')}</b>
                        <input id="rph-vc-naga-url" class="text_pole" type="text" placeholder="${escapeHtml(t('vc_naga_url'))}">
                        <input id="rph-vc-naga-key" class="text_pole" type="password" placeholder="${escapeHtml(t('vc_naga_key'))}" autocomplete="off">
                        <input id="rph-vc-naga-model" class="text_pole" type="text" placeholder="${escapeHtml(t('vc_naga_model'))}">
                        <input id="rph-vc-fish-url" class="text_pole" type="text" placeholder="${escapeHtml(t('vc_fish_url'))}">
                        <input id="rph-vc-fish-key" class="text_pole" type="password" placeholder="${escapeHtml(t('vc_fish_key'))}" autocomplete="off">
                        <input id="rph-vc-fish-model" class="text_pole" type="text" placeholder="${escapeHtml(t('vc_fish_model'))}">
                    </div>

                    <div class="rph-vc-sec"><b>${t('vc_stt_h')}</b>
                        <div class="rph-row">
                            <div><label for="rph-vc-stt-mode">${t('vc_stt_mode')}</label>
                                <select id="rph-vc-stt-mode" class="text_pole">
                                    <option value="hybrid">${escapeHtml(t('vc_stt_hybrid'))}</option>
                                    <option value="whisper">${escapeHtml(t('vc_stt_whisper'))}</option>
                                    <option value="sensevoice">${escapeHtml(t('vc_stt_sv'))}</option>
                                    <option value="off">${escapeHtml(t('vc_stt_off'))}</option>
                                </select>
                            </div>
                            <div class="rph-narrow"><label for="rph-vc-stt-lang">${t('vc_stt_lang')}</label>
                                <select id="rph-vc-stt-lang" class="text_pole">
                                    <option value="ru">Русский</option>
                                    <option value="en">English</option>
                                    <option value="auto">${escapeHtml(t('vc_stt_auto'))}</option>
                                </select>
                            </div>
                        </div>
                        <input id="rph-vc-whisper-url" class="text_pole" type="text" placeholder="${escapeHtml(t('vc_whisper_url'))}">
                        <input id="rph-vc-whisper-key" class="text_pole" type="password" placeholder="${escapeHtml(t('vc_whisper_key'))}" autocomplete="off">
                        <input id="rph-vc-whisper-model" class="text_pole" type="text" placeholder="${escapeHtml(t('vc_whisper_model'))}">
                        <input id="rph-vc-sv-url" class="text_pole" type="text" placeholder="${escapeHtml(t('vc_sv_url'))}">
                    </div>

                    <div class="rph-vc-sec"><b>${t('vc_vad_h')}</b>
                        <div class="rph-row">
                            <div><label for="rph-vc-sil">${t('vc_vad_sil')}</label><input id="rph-vc-sil" class="text_pole" type="number" min="200" max="2000" step="50"></div>
                            <div><label for="rph-vc-thr">${t('vc_vad_thr')}</label><input id="rph-vc-thr" class="text_pole" type="number" min="0.005" max="0.2" step="0.005"></div>
                            <div><label for="rph-vc-hes">${t('vc_hes_ms')}</label><input id="rph-vc-hes" class="text_pole" type="number" min="400" max="6000" step="100"></div>
                        </div>
                    </div>
                </div>
            </div>

            <div class="inline-drawer rph-sub">
                <div class="rph-subtoggle inline-drawer-header" style="cursor:pointer;">
                    <b>📷 ${t('set_img')}</b><div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div></div>
                <div class="inline-drawer-content" style="display:none;">
                    <label class="checkbox_label"><input type="checkbox" id="rph-img-on"><span>${t('img_on')}</span></label>
                    <label class="checkbox_label"><input type="checkbox" id="rph-img-auto"><span>${t('img_auto')}</span></label>
                    <label for="rph-img-mode">${t('img_type')}</label>
                    <select id="rph-img-mode" class="text_pole">
                        <option value="auto">${t('img_t_auto')}</option>
                        <option value="openai">${escapeHtml(t('img_t_openai'))}</option>
                        <option value="openrouter">${escapeHtml(t('img_t_or'))}</option>
                        <option value="comfy">${escapeHtml(t('img_t_comfy'))}</option>
                    </select>
                    <label for="rph-img-url">${t('img_url')}</label>
                    <input id="rph-img-url" class="text_pole" placeholder="https://api.navy/v1">
                    <small id="rph-img-note"></small>
                    <div class="rph-cloudonly">
                        <label for="rph-img-key">${t('img_key')}</label>
                        <input id="rph-img-key" class="text_pole" type="password" placeholder="sk-..." autocomplete="off">
                        <label for="rph-img-model">${t('img_model')}</label>
                        <input id="rph-img-model" class="text_pole" placeholder="${escapeHtml(t('img_model_ph'))}">
                    </div>
                    <div id="rph-comfy" class="rph-comfybox" style="display:none">
                        <div class="rph-comfyhead">
                            <span id="rph-comfy-state" class="rph-comfystate">${t('comfy_state0')}</span>
                            <button class="menu_button" id="rph-comfy-test">${t('comfy_test')}</button>
                        </div>
                        <label for="rph-comfy-ckpt">${t('comfy_ckpt')}</label>
                        <select id="rph-comfy-ckpt" class="text_pole"></select>
                        <div class="rph-row">
                            <div><label for="rph-comfy-lora">${t('comfy_lora')}</label><select id="rph-comfy-lora" class="text_pole"></select></div>
                            <div class="rph-num"><label for="rph-comfy-lstr">${t('comfy_lstr')}</label><input id="rph-comfy-lstr" type="number" class="text_pole" step="0.05" min="-2" max="2"></div>
                        </div>
                        <div class="rph-row">
                            <div><label for="rph-comfy-sampler">${t('comfy_sampler')}</label><select id="rph-comfy-sampler" class="text_pole"></select></div>
                            <div><label for="rph-comfy-sched">${t('comfy_sched')}</label><select id="rph-comfy-sched" class="text_pole"></select></div>
                        </div>
                        <div class="rph-row">
                            <div><label for="rph-comfy-steps">${t('comfy_steps')}</label><input id="rph-comfy-steps" type="number" class="text_pole" min="1" max="150" step="1"></div>
                            <div><label for="rph-comfy-cfg">CFG</label><input id="rph-comfy-cfg" type="number" class="text_pole" min="1" max="30" step="0.5"></div>
                        </div>
                        <label class="checkbox_label"><input type="checkbox" id="rph-comfy-hires"><span>${t('comfy_hires')}</span></label>
                        <label for="rph-comfy-neg">${t('comfy_neg')}</label>
                        <textarea id="rph-comfy-neg" class="text_pole" rows="2"></textarea>
                        <label for="rph-comfy-wf">${t('comfy_wf')}</label>
                        <textarea id="rph-comfy-wf" class="text_pole" rows="3" placeholder="Save (API Format) · %prompt% %negative% %seed% %width% %height% %ckpt% %lora% %lora_strength%"></textarea>
                    </div>
                    <div class="rph-row">
                        <div class="rph-narrow"><label for="rph-img-size">${t('img_size')}</label><input id="rph-img-size" class="text_pole" placeholder="768x1024"></div>
                        <div><label for="rph-img-style">${t('img_style')}</label><input id="rph-img-style" class="text_pole" placeholder="${escapeHtml(t('img_style_ph'))}"></div>
                    </div>
                    <label for="rph-img-tpl">${escapeHtml(t('img_tpl'))}</label>
                    <textarea id="rph-img-tpl" class="text_pole" rows="3"></textarea>
                </div>
            </div>

            <div class="inline-drawer rph-sub">
                <div class="rph-subtoggle inline-drawer-header" style="cursor:pointer;">
                    <b>📝 ${t('set_prompt')}</b><div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div></div>
                <div class="inline-drawer-content" style="display:none;">
                    <label for="rph-preset">${t('set_preset')}</label>
                    <select id="rph-preset" class="text_pole">
                        ${PROMPT_PRESETS.map(p => `<option value="${p.id}">${escapeHtml(t('pr_' + p.id))}</option>`).join('')}
                        <option value="custom">${escapeHtml(t('pr_custom'))}</option>
                    </select>
                    <textarea id="rph-prompt" class="text_pole" rows="10"></textarea>
                    <div class="rph-btnrow"><button class="menu_button" id="rph-prompt-reset">${t('set_reset')}</button></div>
                </div>
            </div>
        </div>
    </div>
</div>`;
}


export function setupUI() {
    $('.rph-settings').remove();
    $('#extensions_settings').append(settingsHtml());
    $('.rph-settings .rph-drawer-toggle').on('click', function () {
        $('#rph-drawer').slideToggle();
        $(this).find('.inline-drawer-icon').toggleClass('down up');
    });
    $('.rph-settings .rph-subtoggle').on('click', function () {
        $(this).next('.inline-drawer-content').slideToggle();
        $(this).find('.inline-drawer-icon').toggleClass('down up');
    });

    const num = (sel, key, min, max, dflt) => $(sel).val(settings[key]).on('change', function () {
        let v = parseFloat($(this).val());
        if (!isFinite(v)) v = dflt;
        v = Math.max(min, Math.min(max, v));
        settings[key] = v; $(this).val(v); saveSettings(); renderBubbles();
    });
    // a range slider: the number beside it follows while dragging, the value is saved on release
    const range = (sel, out, key, min, max, dflt, fmt) => {
        const show = v => $(out).text(fmt(v));
        $(sel).val(settings[key]); show(settings[key]);
        $(sel).on('input', function () { show(parseFloat($(this).val())); })
            .on('change', function () {
                let v = parseFloat($(this).val());
                if (!isFinite(v)) v = dflt;
                settings[key] = Math.max(min, Math.min(max, v)); show(settings[key]);
                saveSettings(); renderBubbles();
            });
    };

    $('#rph-enabled').prop('checked', settings.enabled).on('change', function () {
        settings.enabled = this.checked; saveSettings(); renderButton(); renderBubbles();
        if (this.checked && typeof Notification !== 'undefined' && Notification.permission === 'default') Notification.requestPermission();
    });
    $('#rph-lang').val(settings.language).on('change', function () {
        settings.language = $(this).val(); saveSettings();
        setupUI(); $('#rph-drawer').show();
        $('.rph-settings .rph-drawer-toggle .inline-drawer-icon').removeClass('down').addClass('up');
        renderBubbles(); renderRoster();
    });
    $('#rph-reply-lang').val(settings.replyLang || '').on('input change', function () {
        settings.replyLang = String($(this).val() || '').trim().slice(0, 60);
        saveSettings();
    });

    const showSkin = () => {
        $('.rph-skintile').removeClass('on').attr('aria-pressed', 'false')
            .filter(`[data-skin="${settings.skin}"]`).addClass('on').attr('aria-pressed', 'true');
        $('.rph-settings .rph-phoneonly').toggle(isPhoneSkin());
        $('.rph-settings .rph-arconly').toggle(!isPhoneSkin());
    };
    showSkin();
    $('.rph-skintile').on('click', function () {
        const k = String($(this).data('skin'));
        if (!SKINS.includes(k) || k === settings.skin) return;
        settings.skin = k;
        settings.phoneMin = false;      // switching skins should show the result
        saveSettings(); showSkin(); renderBubbles(true); renderButton();
    });
    range('#rph-size', '#rph-sizeval', 'phoneSize', 80, 130, 100, v => Math.round(v) + '%');

    $('#rph-base').val(settings.baseUrl).on('change', function () { settings.baseUrl = $(this).val().trim(); saveSettings(); refreshApiNote(); });
    $('#rph-key').val(settings.apiKey).on('change', function () { settings.apiKey = $(this).val().trim(); saveSettings(); refreshApiNote(); });
    $('#rph-model').val(settings.model).on('change', function () { settings.model = $(this).val().trim(); saveSettings(); refreshApiNote(); });
    range('#rph-temp', '#rph-tempval', 'temperature', 0, 2, 0.8, v => Number(v).toFixed(1));
    num('#rph-ctx', 'contextTokens', 1000, 1000000, 32000);
    num('#rph-maxtok', 'maxTokens', 120, 8000, 900);   // thinking models need room for hidden reasoning

    const apiNote = (txt, kind) => $('#rph-apinote').text(txt || '').attr('data-kind', kind || '');
    const refreshApiNote = () => {
        const c = apiConf();
        if (c.from) apiNote(t('api_borrowed', { src: c.from }) + (c.model ? ' · ' + c.model : ''));
        else if (!c.key) apiNote(t('api_nokey'), 'bad');
        else apiNote('');
    };
    refreshApiNote();
    // free check: GET /models never spends tokens
    $('#rph-api-test').on('click', async () => {
        const c = apiConf();
        if (!c.key) { refreshApiNote(); return; }
        apiNote(t('api_wait'), 'wait');
        const base = apiUrl();
        try {
            const r = await fetch(base + '/models', { headers: { 'Authorization': `Bearer ${String(c.key).trim()}` } });
            if (r.status === 401 || r.status === 403) { apiNote(t('api_badkey'), 'bad'); return; }
            if (!r.ok) { apiNote(t('api_http', { n: r.status }), 'bad'); return; }
            let list = [];
            try { const j = await r.json(); list = (j?.data || j?.models || []).map(m => m?.id || m?.name || m).filter(x => typeof x === 'string'); } catch (e) { }
            const model = apiModel();
            const has = !model || !list.length || list.includes(model);
            apiNote(t('api_ok') + (c.from ? ' · ' + t('api_borrowed', { src: c.from }) : '') + (has ? '' : ' · ' + t('api_nomodel', { m: model })), has ? 'ok' : 'bad');
        } catch (e) {
            apiNote(t('api_unreach', { url: base }), 'bad');
        }
    });

    num('#rph-msgs', 'mainChatMessages', 0, 50, 10);
    num('#rph-thmem', 'threadMemory', 2, 120, 24);
    $('#rph-smooth-chat').prop('checked', settings.smoothChat !== false).on('change', function () { settings.smoothChat = this.checked; saveSettings(); });
    $('#rph-catchup-on').prop('checked', !!settings.catchupOn).on('change', function () { settings.catchupOn = this.checked; saveSettings(); });
    $('#rph-chatter-on').prop('checked', !!settings.chatterOn).on('change', function () { settings.chatterOn = this.checked; saveSettings(); });
    $('#rph-micro-events').prop('checked', settings.microEvents !== false).on('change', function () { settings.microEvents = this.checked; saveSettings(); });
    $('#rph-warm-group').prop('checked', settings.warmGroupOn !== false).on('change', function () { settings.warmGroupOn = this.checked; saveSettings(); });
    $('#rph-warm-group-now').on('click', () => { hooks.onWarmGroupInvite?.(true); });
    $('#rph-feed-on').prop('checked', !!settings.feedOn).on('change', function () { settings.feedOn = this.checked; saveSettings(); renderBubbles(); });
    num('#rph-feed-every', 'feedEvery', 5, 1440, 30);
    num('#rph-call-chance', 'callChance', 0, 100, 17);
    $('#rph-unk-on').prop('checked', !!settings.unknownOn).on('change', function () { settings.unknownOn = this.checked; saveSettings(); });
    $('#rph-mail-on').prop('checked', !!settings.mailOn).on('change', function () { settings.mailOn = this.checked; saveSettings(); renderBubbles(); });
    $('#rph-voicemail').prop('checked', settings.voicemail !== false).on('change', function () { settings.voicemail = this.checked; saveSettings(); });
    $('#rph-live-call-prompt').prop('checked', !!settings.liveCallPrompt).on('change', function () { settings.liveCallPrompt = this.checked; saveSettings(); });
    num('#rph-feed-day', 'feedPerDay', 1, 48, 6);
    num('#rph-feed-posts', 'feedPosts', 1, 3, 2);
    $('#rph-diary').prop('checked', settings.useDiary).on('change', function () { settings.useDiary = this.checked; saveSettings(); });
    $('#rph-maplife').prop('checked', settings.useMapLife !== false).on('change', function () { settings.useMapLife = this.checked; saveSettings(); });
    $('#rph-compress').prop('checked', settings.compress !== false).on('change', function () { settings.compress = this.checked; saveSettings(); });
    num('#rph-compress-over', 'compressOver', 100, 4000, 400);
    $('#rph-briefs-n').text(Object.keys(settings.briefs || {}).length);
    // the Phone's own briefs go; Living Scene's and RPG Map's are theirs and stay
    $('#rph-briefs-reset').on('click', function () { settings.briefs = {}; saveSettings(); $('#rph-briefs-n').text(0); toastr.info(t('briefs_cleared')); });
    num('#rph-diary-n', 'diaryEntries', 0, 10, 2);
    $('#rph-init').prop('checked', settings.initiative).on('change', function () { settings.initiative = this.checked; saveSettings(); });
    num('#rph-gap', 'minGapMinutes', 1, 1440, 25);
    num('#rph-max', 'maxPerDay', 1, 50, 8);
    num('#rph-qf', 'quietFrom', 0, 23, 1);
    num('#rph-qt', 'quietTo', 0, 23, 7);
    $('#rph-notify').prop('checked', settings.notify).on('change', function () { settings.notify = this.checked; saveSettings(); });
    $('#rph-sound').prop('checked', settings.sound).on('change', function () { settings.sound = this.checked; saveSettings(); });
    num('#rph-arc', 'arcDepth', 0, 120, 26);
    num('#rph-width', 'bubbleWidth', 150, 480, 260);
    num('#rph-vis', 'visibleCount', 2, 20, 7);
    num('#rph-fade', 'fade', 0, 90, 35);
    num('#rph-right', 'offsetRight', 0, 600, 70);
    num('#rph-top', 'offsetTop', 0, 600, 90);
    /* prompt templates: picking one fills the field; your own text waits as «Свой» */
    $('#rph-preset').val(settings.promptPreset);
    $('#rph-preset').on('change', function () {
        const id = String($(this).val());
        if (settings.promptPreset === 'custom') settings.promptCustom = settings.prompt;
        const p = PROMPT_PRESETS.find(x => x.id === id);
        settings.prompt = p ? p.text : String(settings.promptCustom || '');   // «Свой» may start blank — yours to write
        settings.promptPreset = p ? id : 'custom';
        $('#rph-prompt').val(settings.prompt);
        saveSettings();
    });
    $('#rph-prompt').val(settings.prompt).on('change', function () {
        settings.prompt = $(this).val();
        // an edited template is your own prompt from now on
        const p = PROMPT_PRESETS.find(x => x.id === settings.promptPreset);
        if (!p || p.text !== settings.prompt) { settings.promptPreset = 'custom'; settings.promptCustom = settings.prompt; $('#rph-preset').val('custom'); syncPick(document.getElementById('rph-preset')); }
        saveSettings();
    });
    $('#rph-prompt-reset').on('click', () => {
        if (settings.promptPreset === 'custom') settings.promptCustom = settings.prompt;
        settings.prompt = DEFAULT_PROMPT; settings.promptPreset = 'main';
        $('#rph-prompt').val(DEFAULT_PROMPT); $('#rph-preset').val('main'); syncPick(document.getElementById('rph-preset')); saveSettings();
    });

    /* wallpaper, lighter arc */
    const showWall = () => { $('#rph-wall-clear').toggle(!!settings.wallKey); $('#rph-walldim-row').toggle(!!settings.wallKey); };
    showWall();
    $('#rph-wall-pick').on('click', () => document.getElementById('rph-wall-file')?.click());
    $('#rph-wall-file').on('change', async function () {
        const f = this.files && this.files[0];
        this.value = '';
        if (f && /^image\//.test(f.type || '')) { await setWallpaper(f); showWall(); }
    });
    $('#rph-wall-clear').on('click', () => { clearWallpaper(); showWall(); });
    range('#rph-walldim', '#rph-walldimval', 'wallDim', 0, 80, 25, v => Math.round(v) + '%');
    $('#rph-walldim').on('input', function () {
        const l = document.getElementById('rph-layer');
        if (l) l.style.setProperty('--ph-dim', String(Number(this.value) / 100));   // live preview while dragging
    });
    $('#rph-lite').prop('checked', !!settings.lite).on('change', function () { settings.lite = this.checked; saveSettings(); renderBubbles(true); });

    /* voice notes */
    $('#rph-tts').prop('checked', !!settings.tts).on('change', function () { settings.tts = this.checked; saveSettings(); });
    $('#rph-tts-auto').prop('checked', !!settings.ttsAuto).on('change', function () { settings.ttsAuto = this.checked; saveSettings(); });

    /* live voice call engine */
    const vc = vcCfg();
    const bindVc = (sel, key) => $(sel).val(vc[key] ?? VOICE_CALL_DEF[key]).on('change', function () { vcCfg()[key] = String(this.value || '').trim(); saveSettings(); });
    const bindVcNum = (sel, key, lo, hi, digits = 0) => $(sel).val(vc[key] ?? VOICE_CALL_DEF[key]).on('change', function () {
        const n = Number(this.value);
        const v = Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : VOICE_CALL_DEF[key];
        const clean = digits > 0 ? Number(v.toFixed(digits)) : Math.round(v);
        vcCfg()[key] = clean;
        this.value = String(clean);
        saveSettings();
    });
    $('#rph-vc-stream').prop('checked', vc.streamLlm !== false).on('change', function () { vcCfg().streamLlm = this.checked; saveSettings(); });
    $('#rph-vc-barge').prop('checked', vc.bargeIn !== false).on('change', function () { vcCfg().bargeIn = this.checked; saveSettings(); });
    bindVc('#rph-vc-llm-url', 'llmUrl');
    bindVc('#rph-vc-llm-key', 'llmKey');
    bindVc('#rph-vc-llm-model', 'llmModel');
    bindVc('#rph-vc-naga-url', 'nagaUrl');
    bindVc('#rph-vc-naga-key', 'nagaKey');
    bindVc('#rph-vc-naga-model', 'nagaModel');
    bindVc('#rph-vc-fish-url', 'fishUrl');
    bindVc('#rph-vc-fish-key', 'fishKey');
    bindVc('#rph-vc-fish-model', 'fishModel');
    bindVc('#rph-vc-stt-mode', 'sttMode');
    bindVc('#rph-vc-stt-lang', 'sttLang');
    bindVc('#rph-vc-whisper-url', 'whisperUrl');
    bindVc('#rph-vc-whisper-key', 'whisperKey');
    bindVc('#rph-vc-whisper-model', 'whisperModel');
    bindVc('#rph-vc-sv-url', 'senseVoiceUrl');
    bindVcNum('#rph-vc-sil', 'vadSilenceMs', 200, 2000, 0);
    bindVcNum('#rph-vc-thr', 'vadThreshold', 0.005, 0.2, 3);
    bindVcNum('#rph-vc-hes', 'hesitationMs', 400, 6000, 0);

    setupImageUI();
}

// the photo block — the Rabbit Hole's portrait settings, same behaviour

export function setupImageUI() {
    const ic = imgCfg();
    const bindImg = (sel, key, kind) => {
        const $e = $(sel);
        if (!$e.length) return;
        if (kind === 'check') $e.prop('checked', !!ic[key]).on('change', function () { imgCfg()[key] = !!this.checked; saveSettings(); uiState.lastSig = ''; renderBubbles(); });
        else $e.val(ic[key] || '').on('input change', function () { imgCfg()[key] = this.value; saveSettings(); });
    };
    bindImg('#rph-img-on', 'enabled', 'check');
    bindImg('#rph-img-auto', 'auto', 'check');
    bindImg('#rph-img-mode', 'mode');
    bindImg('#rph-img-url', 'apiUrl');
    bindImg('#rph-img-key', 'apiKey');
    bindImg('#rph-img-model', 'model');
    bindImg('#rph-img-size', 'size');
    bindImg('#rph-img-style', 'style');
    bindImg('#rph-img-tpl', 'tpl');
    if (!ic.tpl) $('#rph-img-tpl').val(IMG_DEF.tpl);

    const cc = comfyCfg();
    const fillSel = (sel, list, cur, emptyLabel) => {
        const items = Array.isArray(list) && list.length ? list.slice() : [];
        if (cur && !items.includes(cur)) items.unshift(cur);
        const head = emptyLabel !== undefined ? `<option value="">${escapeHtml(emptyLabel)}</option>` : '';
        $(sel).html(head + items.map(x => `<option value="${escapeHtml(x)}">${escapeHtml(x)}</option>`).join('')).val(cur || '');
        const domSel = document.querySelector(sel);
        if (domSel) syncPick(domSel);
    };
    const fillComfyLists = () => {
        const i = uiState.comfyInfoCache || {};
        fillSel('#rph-comfy-ckpt', i.ckpts, cc.ckpt, t('comfy_first'));
        fillSel('#rph-comfy-lora', i.loras, cc.lora, t('comfy_nolora'));
        fillSel('#rph-comfy-sampler', i.samplers, cc.sampler);
        fillSel('#rph-comfy-sched', i.schedulers, cc.scheduler);
    };
    const comfyState = (txt, kind) => $('#rph-comfy-state').text(txt).attr('data-kind', kind || '');
    const comfyTest = async (quiet) => {
        comfyState(t('comfy_wait'), 'wait');
        try {
            const i = await comfyInfo(true);
            fillComfyLists();
            const from = hubImg() ? t('comfy_from_hub') : !String(imgConn().apiUrl || '').trim() && comfyBorrowed() ? t('comfy_from_lens') : '';
            comfyState(t('comfy_ok', { c: i.ckpts.length, l: i.loras.length }) + from, 'ok');
            if (!quiet && !i.ckpts.length) toastr.warning(drawErrText(comfyErr('comfy-nockpt', '')));
        } catch (e) {
            comfyState(drawErrText(e), 'bad');
            if (!quiet) toastr.warning(drawErrText(e));
        }
    };
    const refresh = () => {
        const on = detectImageMode() === 'comfy';
        $('#rph-comfy').toggle(on);
        $('.rph-settings .rph-cloudonly').toggle(!on);
        $('#rph-img-url').attr('placeholder', on ? (comfyBorrowed() || 'http://127.0.0.1:8188') : 'https://api.navy/v1');
        const hi = hubImg();
        $('#rph-img-note').text(hi ? (hi.kind === 'local' ? t('img_hub_local', { url: hi.apiUrl }) : t('img_hub_cloud', { model: hi.model })) : imgConn().from ? t('img_borrowed') : '');
        return on;
    };
    window.removeEventListener('rpg:hub-images', window.__rphHubImg || (() => { }));
    window.__rphHubImg = () => { try { refresh(); } catch (e) { /* panel gone */ } }; window.addEventListener('rpg:hub-images', window.__rphHubImg);
    fillComfyLists();
    $('#rph-comfy-lstr').val(cc.loraStrength);
    $('#rph-comfy-steps').val(cc.steps);
    $('#rph-comfy-cfg').val(cc.cfg);
    $('#rph-comfy-hires').prop('checked', !!cc.hires);
    $('#rph-comfy-neg').val(cc.negative);
    $('#rph-comfy-wf').val(cc.workflow);
    const clampNum = (lo, hi, dflt) => el => { const n = Number(el.value); return Number.isFinite(n) && el.value !== '' ? Math.max(lo, Math.min(hi, n)) : dflt; };
    const bindC = (sel, key, conv) => $(sel).on('change', function () {
        const v = conv ? conv(this) : this.value;
        comfyCfg()[key] = v;
        if (conv && this.type === 'number') this.value = v;
        saveSettings();
    });
    bindC('#rph-comfy-ckpt', 'ckpt');
    bindC('#rph-comfy-lora', 'lora');
    bindC('#rph-comfy-sampler', 'sampler');
    bindC('#rph-comfy-sched', 'scheduler');
    bindC('#rph-comfy-lstr', 'loraStrength', clampNum(-2, 2, 0.8));
    bindC('#rph-comfy-steps', 'steps', clampNum(1, 150, 26));
    bindC('#rph-comfy-cfg', 'cfg', clampNum(1, 30, 6));
    bindC('#rph-comfy-hires', 'hires', el => !!el.checked);
    bindC('#rph-comfy-neg', 'negative', el => String(el.value).slice(0, 2000));
    $('#rph-comfy-wf').on('change', function () {
        const txt = String(this.value || '').trim();
        // checked right away: the error is easier to understand while the field is in front of you
        if (txt) { try { comfyFillCustom(txt, { prompt: '', negative: '', seed: 1, w: 8, h: 8, ckpt: '' }); } catch (e) { toastr.warning(drawErrText(e)); } }
        comfyCfg().workflow = txt.slice(0, 60000);
        saveSettings();
    });
    $('#rph-comfy-test').on('click', () => comfyTest(false));
    $('#rph-img-mode, #rph-img-url').on('change', () => { if (refresh() && !uiState.comfyInfoCache) comfyTest(true); });
    if (refresh() && comfyBaseUrl()) comfyTest(true);
    enhanceSelects(document.querySelector('.rph-settings'));
}


/* ============================================================
   THE WORLD GOES ON (2.1.2, approved). Two things that happen
   without the player:
   1. Back after 6+ hours away (Tavern closed): one request writes
      what reached the phone meanwhile — a few texts in the chats,
      maybe a post or two, maybe a missed call — with real times
      spread over the absence. Once a day.
   2. A group quiet for three hours sometimes talks among itself
      about its own business (off until switched on; 2 a day).
   ============================================================ */
