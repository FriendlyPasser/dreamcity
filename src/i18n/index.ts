// Interface language (#201). Chinese source text is the key for the translated dictionaries.
// The language is chosen once per page load (and per worker, via the worker's name) and never changes afterwards:
// switching it in settings saves the city and reloads, so module-level tables can translate at import time.
// It is a local preference only (localStorage), never part of a save, and never read by the simulation.
import { EN } from './en';
import { JA } from './ja';
import { plural, count } from './plural';
import type { LocaleKey } from './zh-CN';

export type Lang = 'zh' | 'ja' | 'en';
export const LANGS: readonly { id: Lang; label: string; tag: string }[] = [
 { id: 'zh', label: '中文', tag: 'zh-CN' },
 { id: 'ja', label: '日本語', tag: 'ja' },
 { id: 'en', label: 'English', tag: 'en' },
];
export const LANG_KEY = 'dreamcity.lang';
const isLang = (v: unknown): v is Lang => LANGS.some(l => l.id === v);

/** Use the first browser language if supported, otherwise English. */
export function langFromBrowser(langs: readonly string[] | undefined): Lang {
 const first = langs?.find(Boolean);
 return !first || /^zh\b/i.test(first) ? 'zh' : /^ja\b/i.test(first) ? 'ja' : 'en';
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
export const LANG_TAG = LANGS.find(l => l.id === lang)!.tag;
export const LOCALE = isEn ? 'en-US' : LANG_TAG;
const dictionaries = { zh: null, ja: JA, en: EN } satisfies Record<Lang, Readonly<Record<string, string>> | null>;
const dictionary = dictionaries[lang];

/** Store the preference for the next load. The caller reloads the page. */
export function saveLang(next: Lang) { try { localStorage.setItem(LANG_KEY, next); } catch { /* storage blocked */ } }

// {0} is a value; {0:house} or {0:child|children} is the English noun for that value's count.
const fill = (text: string, args: readonly unknown[]) => text.replace(/\{(\d+)(?::([^|}]*)(?:\|([^}]*))?)?\}/g, (m, i: string, one?: string, many?: string) => {
 if (+i >= args.length) return m;
 const v = args[+i] as number | string;
 return one === undefined ? String(v) : plural(v, one, many);
});
export const messageIn = (locale: Lang, key: LocaleKey, ...args: unknown[]) =>
 fill(dictionaries[locale]?.[key] ?? key, args);
const missing = new Set<string>();
/** Keys the active translation lacks (the Chinese text is shown instead); read by tests. */
export const missingKeys = () => [...missing];
function look(key: string, args: readonly unknown[], zh: () => string): string {
 if (!dictionary) return zh();
 const text = Object.hasOwn(dictionary, key) ? dictionary[key] : undefined;
 if (text === undefined) { if (/[\u4e00-\u9fff]/.test(key)) missing.add(key); return zh(); }
 return args.length ? fill(text, args) : text;
}
const keys = new WeakMap<TemplateStringsArray, string>();
const join = (strings: readonly string[], args: readonly unknown[]) => { let out = strings[0]; for (let i = 0; i < args.length; i++) out += String(args[i])+strings[i+1]; return out; };
/** Chinese text shown in the interface language: zh('设置'), or a sentence with values in it, zh`居民 ${n} 人` (keyed '居民 {0} 人'). */
export function zh(text: string): string;
export function zh(strings: TemplateStringsArray, ...args: unknown[]): string;
export function zh(text: string | TemplateStringsArray, ...args: unknown[]): string {
 if (typeof text === 'string') return dictionary ? look(text, [], () => text) : text;
 if (!dictionary) return join(text, args);
 let key = keys.get(text);
 if (key === undefined) { key = text.reduce((a, s, i) => a+(i ? `{${i-1}}` : '')+s, ''); keys.set(text, key); }
 return look(key, args, () => join(text, args));
}
// A short label where English needs a tighter word than the shared translation (toolbar, demand meters).
export const pick = (key: LocaleKey, en: string) => isEn ? en : zh(key);
/** Text that was stored before it could be translated (a save's installment label, a default city name): shown in the current language when it is one of ours. */
export const shown = (stored: string) => zh(stored);
/** A whole number in the interface's style (1,234). */
export const num = (v: number, opts?: Intl.NumberFormatOptions) => v.toLocaleString(LOCALE, opts);
export { plural, count };
export const unitOf = (n: number, u: string) => isEn && Math.round(n) === 1 && u.endsWith('s') ? u.slice(0, -1) : u;
// Punctuation between pieces that are joined in code.
export const LIST = isEn ? ', ' : lang === 'ja' ? '、' : '，', ENUM = isEn ? ', ' : '、', SEMI = isEn ? '; ' : '；', COLON = isEn ? ': ' : '：', STOP = isEn ? '. ' : '。';
export const paren = (v: unknown) => isEn ? ` (${v})` : `（${v}）`;
export const quote = (v: unknown) => isEn ? `“${v}”` : `「${v}」`;
