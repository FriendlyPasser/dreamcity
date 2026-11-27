import { readFileSync } from 'node:fs';

const major = readFileSync(new URL('../.node-version', import.meta.url), 'utf8').trim();
if (process.versions.node.split('.')[0] !== major) {
  console.error(`浏览器测试需要 Node.js ${major}.x，当前为 ${process.version}。请运行 nvm install ${major} && nvm use ${major}。`);
  process.exit(1);
}
