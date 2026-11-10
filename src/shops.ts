// Shop kinds (#81): every shop, and the ground-floor shop of every mixed-use building, is one kind of shop, fixed by its
// building id. Presentation only: the simulation never reads it and saves do not store it (the id is already saved).
import type { Building, Kind } from './core';

export type Sign = 'board' | 'wide' | 'round' | 'arch' | 'blade';
export type Icon = 'onigiri' | 'bread' | 'ramen' | 'book' | 'flower' | 'cup' | 'bell' | 'fruit' | 'barber' | 'steam';
export type Prop = 'noren' | 'rack' | 'lantern' | 'books' | 'buckets' | 'table' | 'baskets' | 'crates' | 'pole';
export type Shop = {
 name: string;
 // Look: wall colour (a palette index), awning colours and style (art.ts: 0 scalloped, 1 dotted, 2 flat valance),
 // sign shape, colour and picture, and what stands at the door.
 wall: number; awning: [number, number]; style: 0 | 1 | 2;
 sign: Sign; ink: number; icon: Icon; props: Prop[];
};
const CREAM = 0xfdf6ec;
export const SHOPS: Shop[] = [
 { name: '面包房', wall: 3, awning: [0xeabf6c, CREAM], style: 0, sign: 'round', ink: 0xc58a5c, icon: 'bread', props: ['rack'] },
 { name: '食堂', wall: 4, awning: [0x5f6fa8, 0x5f6fa8], style: 2, sign: 'board', ink: 0x8c5d43, icon: 'onigiri', props: ['noren'] },
 { name: '拉面店', wall: 0, awning: [0xd9685f, CREAM], style: 2, sign: 'wide', ink: 0xd9685f, icon: 'ramen', props: ['noren', 'lantern'] },
 { name: '书店', wall: 2, awning: [0x4f6aa8, CREAM], style: 1, sign: 'blade', ink: 0x4f6aa8, icon: 'book', props: ['books'] },
 { name: '花店', wall: 1, awning: [0x76b094, CREAM], style: 0, sign: 'arch', ink: 0x76b094, icon: 'flower', props: ['buckets'] },
 { name: '喫茶店', wall: 4, awning: [0xa8714f, CREAM], style: 2, sign: 'blade', ink: 0xa8714f, icon: 'cup', props: ['table'] },
 { name: '杂货铺', wall: 3, awning: [0x8496c4, CREAM], style: 0, sign: 'wide', ink: 0x6e8a6a, icon: 'bell', props: ['baskets'] },
 { name: '青果店', wall: 1, awning: [0x6cae5a, 0xf6c343], style: 2, sign: 'board', ink: 0x6cae5a, icon: 'fruit', props: ['crates'] },
 { name: '理发店', wall: 2, awning: [0xdf8a86, CREAM], style: 1, sign: 'round', ink: 0x8496c4, icon: 'barber', props: ['pole'] },
 { name: '汤屋', wall: 0, awning: [0x4f6aa8, 0x4f6aa8], style: 2, sign: 'arch', ink: 0x4f6aa8, icon: 'steam', props: ['noren', 'lantern'] },
];
export const hasShop = (kind: Kind) => kind === 'shop' || kind === 'mixed';
// A small integer hash so neighbouring ids do not walk through the list in order.
const mixId = (id: number) => { let h = Math.imul(id ^ 0x9e3779b9, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); return (h ^ h >>> 16) >>> 0; };
/** Index into SHOPS for a shop or mixed-use building, -1 for anything else. */
export const shopIndex = (b: Pick<Building, 'kind'> & { id?: number }) => hasShop(b.kind) && b.id !== undefined ? mixId(b.id) % SHOPS.length : -1;
export const shopOf = (b: Pick<Building, 'kind'> & { id?: number }): Shop | null => SHOPS[shopIndex(b)] ?? null;
