// Challenge balance (#84): `npm run balance:challenges` plays every challenge map with the scripted player in
// scripts/challengeplay.ts and prints when each one stamps (the reference months in docs/challenges.md).
import { CHALLENGES } from '../src/challenges';
import { playChallenge, PLAYS } from './challengeplay';
const months = Number(process.argv[process.argv.indexOf('--months')+1]) || 60, verbose = process.argv.includes('--verbose');
console.log('| 地图 | 规则 | 目标 | 盖章（模拟月） | 那时 | 资金 | 平均通勤 | 公交乘客 | 新建桥梁 |\n|---|---|---|---|---|---|---|---|---|');
for (const ch of CHALLENGES) {
 const log: string[] = [], r = playChallenge(ch.id, PLAYS[ch.id], months, log), last = r.rows[r.rows.length-1];
 console.log(`| ${ch.name} | ${ch.rules.join('；')} | ${ch.goal} | ${r.stamped ? `第 ${r.stamped} 个月` : `${months} 个月内没有做到`} | ${last.progress} | ¥${last.money.toLocaleString('zh-CN')} | ${last.commute.toFixed(1)} 分 | ${last.riders} 人/天 | ${last.bridges} |`);
 if (verbose) { for (const m of r.rows) console.log(`  ${m.month}: ${m.pop} 人 ¥${m.money} ${m.milestone} 通勤 ${m.commute.toFixed(1)} ${m.progress}`); for (const l of log) console.log(`  ${l}`); }
}
