// English plurals for the message catalog.
/** plural(3, 'house') → 'houses'. Accepts a formatted number ('1,200'). */
export function plural(n: number | string, one: string, many = one+'s') {
 const v = typeof n === 'number' ? n : Number(String(n).replace(/[^\d.-]/g, ''));
 return v === 1 ? one : many;
}
/** '3 houses', '1 house'. */
export const count = (n: number | string, one: string, many?: string) => `${n} ${plural(n, one, many)}`;
