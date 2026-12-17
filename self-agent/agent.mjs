// 自己的主循环 v0 —— 不靠 DSH，自己调 API、自己带工具跑一轮
// 用法：node agent.mjs "用户说的话"
import { runTurn } from './core.mjs';

const userText = process.argv.slice(2).join(' ') || '（没人说话，我自己醒着。）';
const out = await runTurn(userText);
console.log(out.reply);
if (out.toolLog?.length) console.error('tools:', JSON.stringify(out.toolLog));
