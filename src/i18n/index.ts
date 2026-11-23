// Interface language (#201). The Chinese text in the code is the key; src/i18n/en.ts maps each key to its English text.
// The language is chosen once per page load (and per worker, via the worker's name) and never changes afterwards:
// switching it in settings saves the city and reloads, so module-level tables can translate at import time.
// It is a local preference only (localStorage), never part of a save, and never read by the simulation.
import { EN } from './en';
import { plural, count } from './plural';

export type Lang = 'zh' | 'en';
export const LANGS: readonly { id: Lang; label: string }[] = [{ id: 'zh', label: '中文' }, { id: 'en', label: 'English' }];
export const LANG_KEY = 'dreamcity.lang';
const isLang = (v: unknown): v is Lang => v === 'zh' || v === 'en';

/** Browser default: English unless the first preferred language is Chinese (or the browser says nothing). */
export function langFromBrowser(langs: readonly string[] | undefined): Lang {
 const first = langs?.find(Boolean);
 return !first || /^zh\b/i.test(first) ? 'zh' : 'en';
}
function detect(): Lang {
 const g = globalThis as { document?: unknown; localStorage?: Storage; navigator?: { languages?: readonly string[]; language?: string }; name?: string; process?: { env?: Record<string, string | undefined> } };
 if (g.document === undefined) {
  // A web worker is named after the page's language (main.ts); Node (unit tests, scripts) reads DREAMCITY_LANG.
  if (isLang(g.name)) return g.name;
  const env = g.process?.env?.DREAMCITY_LANG;
  return isLang(env) ? env : 'zh';
 }
 try { const saved = g.localStorage?.getItem(LANG_KEY); if (isLang(saved)) return saved; } catch { /* storage blocked */ }
 const nav = g.navigator;
 return langFromBrowser(nav?.languages?.length ? nav.languages : nav?.language ? [nav.language] : undefined);
}
export const lang: Lang = detect();
export const isEn = lang === 'en';
export const LOCALE = isEn ? 'en-US' : 'zh-CN';

/** Store the preference for the next load. The caller reloads the page. */
export function saveLang(next: Lang) { try { localStorage.setItem(LANG_KEY, next); } catch { /* storage blocked */ } }

// {0} is a value; {0:house} or {0:child|children} is the English noun for that value's count.
const fill = (text: string, args: readonly unknown[]) => text.replace(/\{(\d+)(?::([^|}]*)(?:\|([^}]*))?)?\}/g, (m, i: string, one?: string, many?: string) => {
 if (+i >= args.length) return m;
 const v = args[+i] as number | string;
 return one === undefined ? String(v) : plural(v, one, many);
});
const missing = new Set<string>();
/** Keys the English table lacks (the Chinese text is shown instead); read by tests. */
export const missingKeys = () => [...missing];
function look(key: string, args: readonly unknown[], zh: () => string): string {
 if (!isEn) return zh();
 const e = Object.hasOwn(EN, key) ? EN[key] : undefined;
 if (e === undefined) { if (/[\u4e00-\u9fff]/.test(key)) missing.add(key); return zh(); }
 return args.length ? fill(e, args) : e;
}
const keys = new WeakMap<TemplateStringsArray, string>();
const join = (strings: readonly string[], args: readonly unknown[]) => { let out = strings[0]; for (let i = 0; i < args.length; i++) out += String(args[i])+strings[i+1]; return out; };
/** Chinese text shown in the interface language: zh('设置'), or a sentence with values in it, zh`居民 ${n} 人` (keyed '居民 {0} 人'). */
export function zh(text: string): string;
export function zh(strings: TemplateStringsArray, ...args: unknown[]): string;
export function zh(text: string | TemplateStringsArray, ...args: unknown[]): string {
 if (typeof text === 'string') return isEn ? look(text, [], () => text) : text;
 if (!isEn) return join(text, args);
 let key = keys.get(text);
 if (key === undefined) { key = text.reduce((a, s, i) => a+(i ? `{${i-1}}` : '')+s, ''); keys.set(text, key); }
 return look(key, args, () => join(text, args));
}
/** Text that was stored before it could be translated (a save's installment label, a default city name): shown in the current language when it is one of ours. */
// A short label where English needs a tighter word than the shared translation (toolbar, demand meters).
export const pick = (zhText: string, en: string) => isEn ? en : zhText;
export const shown = (stored: string) => zh(stored);
/** A whole number in the interface's style (1,234). */
export const num = (v: number, opts?: Intl.NumberFormatOptions) => v.toLocaleString(LOCALE, opts);
export { plural, count };
export const unitOf = (n: number, u: string) => isEn && Math.round(n) === 1 && u.endsWith('s') ? u.slice(0, -1) : u;
// Punctuation between pieces that are joined in code.
export const LIST = isEn ? ', ' : '，', ENUM = isEn ? ', ' : '、', SEMI = isEn ? '; ' : '；', COLON = isEn ? ': ' : '：', STOP = isEn ? '. ' : '。';
export const paren = (v: unknown) => isEn ? ` (${v})` : `（${v}）`;
export const quote = (v: unknown) => isEn ? `“${v}”` : `「${v}」`;
