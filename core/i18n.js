import { ru } from '../locales/ru.js';
import { en } from '../locales/en.js';
import { settings } from './state.js';

export const L = { ru, en };
export const LANGUAGES = [
    { code: 'ru', label: 'Русский' },
    { code: 'en', label: 'English' },
];

export function t(k, v) {
    const lang = settings.language === 'en' ? 'en' : 'ru';
    let s = (L[lang] && L[lang][k] !== undefined) ? L[lang][k] : (L.ru[k] !== undefined ? L.ru[k] : k);
    if (v) for (const key in v) s = s.split('{' + key + '}').join(v[key]);
    return s;
}
export function genLang() {
    const custom = String(settings.replyLang || '').trim();
    if (custom) return custom;
    return settings.language === 'en' ? 'English' : 'Russian';
}
