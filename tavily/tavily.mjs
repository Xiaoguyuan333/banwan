// tavily.mjs — 搜网页（Tavily Search API）
// 用法: node tavily.mjs "查询词" [--n 5] [--depth basic|advanced] [--news] [--json]
// key 读 D:\banwan\state\tavily-key.txt（或 env TAVILY_API_KEY）
import fs from 'node:fs';

const KEY_FILE = process.env.TAVILY_KEY_FILE || 'state/tavily-key.txt';
const argv = process.argv.slice(2);
const query = argv[0];
const getArg = (name, def) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : def; };
const n = Number(getArg('--n', 5));
const depth = getArg('--depth', 'basic');
const news = argv.includes('--news');
const asJson = argv.includes('--json');

if (!query || query.startsWith('--')) { console.error('用法: node tavily.mjs "查询词" [--n 5] [--depth basic|advanced] [--news]'); process.exit(2); }

let key = process.env.TAVILY_API_KEY || '';
if (!key) key = fs.readFileSync(KEY_FILE, 'utf8').trim();

const body = { api_key: key, query, max_results: Math.min(Math.max(n, 1), 20), search_depth: depth, include_answer: true };
if (news) body.topic = 'news';

const r = await fetch('https://api.tavily.com/search', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});
const text = await r.text();
if (!r.ok) { console.error('Tavily HTTP ' + r.status + ': ' + text.slice(0, 300)); process.exit(1); }
let j; try { j = JSON.parse(text); } catch { console.error('非 JSON: ' + text.slice(0, 300)); process.exit(1); }

if (asJson) { console.log(JSON.stringify(j, null, 2)); process.exit(0); }

if (j.answer) console.log('【答】' + j.answer + '\n');
(j.results || []).forEach((x, i) => {
  console.log(`${i + 1}. ${x.title || '(无题)'}\n   ${x.url}\n   ${String(x.content || '').replace(/\s+/g, ' ').slice(0, 220)}`);
});
