// `npm run balance:wishes`: the wish balance table (#82), see scripts/wishplay.ts.
import { playWishes } from './wishplay';
const { rows, zeroDays } = playWishes();
console.log('| 月 | 人口 | 里程碑 | 新心愿 | 接下 | 婉拒 | 实现 | 撤回 | 月末在列 | 当月最少可做 | 新心愿种类 |');
console.log('|---|---|---|---|---|---|---|---|---|---|---|');
for (const r of rows) console.log(`| ${r.month} | ${r.pop} | ${r.milestone} | ${r.offered} | ${r.accepted} | ${r.declined} | ${r.done} | ${r.withdrawn} | ${r.open} | ${r.minDoable} | ${r.kinds} |`);
console.log(`\n没有可做心愿的天数：${zeroDays}`);
