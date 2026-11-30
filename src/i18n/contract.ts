export type Translation = Record<'en' | 'ja', string>;

type ValueIndices<S extends string> = S extends `${string}{${infer Field}}${infer Tail}`
 ? (Field extends `${infer Index}:${string}` ? Index : Field) | ValueIndices<Tail> : never;

type InvalidKeys<T extends Record<string, Translation>> = {
 [K in keyof T & string]: {
  [L in keyof Translation]: [ValueIndices<T[K][L]>] extends [ValueIndices<K>]
   ? [ValueIndices<K>] extends [ValueIndices<T[K][L]>] ? never : K
   : K
 }[keyof Translation]
}[keyof T & string];

export type MatchingPlaceholders<T extends Record<string, Translation>> =
 [InvalidKeys<T>] extends [never] ? true : InvalidKeys<T>;
