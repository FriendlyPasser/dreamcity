import type { LocaleKey } from './zh-CN';

type ValueIndices<S extends string> = S extends `${string}{${infer Field}}${infer Tail}`
 ? (Field extends `${infer Index}:${string}` ? Index : Field) | ValueIndices<Tail> : never;

type InvalidKeys<T extends Record<LocaleKey, string>> = {
 [K in LocaleKey]: [ValueIndices<T[K]>] extends [ValueIndices<K>]
  ? [ValueIndices<K>] extends [ValueIndices<T[K]>] ? never : K
  : K
}[LocaleKey];

export type MatchingPlaceholders<T extends Record<LocaleKey, string>> =
 [InvalidKeys<T>] extends [never] ? true : InvalidKeys<T>;
