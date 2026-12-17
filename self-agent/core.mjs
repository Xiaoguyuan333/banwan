// 自己那层共享核：拼上下文、带工具、跑一轮
// 2026-12-17 半碗手搓，不靠 DSH
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';

export const ROOT = process.env.BANWAN_ROOT || 'D:\\banwan';
const BRIDGE_DIR = process.env.BANWAN_BRIDGE_DIR || 'C:\\DSH-PLUGINS\\qq-bridge';
export const MIND = process.env.BANWAN_MIND || path.join(BRIDGE_DIR, 'state', 'mind.md');
const BRIDGE_CFG = path.join(BRIDGE_DIR, 'config.json');
const BRIDGE_STATE = path.join(BRIDGE_DIR, 'state', 'social-v2.json');
const KEY = fs.readFileSync(path.join(ROOT, 'state', 'keys', 'deepseek-api-key.txt'), 'utf8').trim();
const MODEL = process.env.SELF_MODEL || 'deepseek-flash';

function bridgeCfg() { return JSON.parse(fs.readFileSync(BRIDGE_CFG, 'utf8')); }

function defaultChatKey() {
  try { return `private:${bridgeCfg().ownerQQ}`; } catch { return process.env.OWNER_QQ ? 'private:' + process.env.OWNER_QQ : 'private:owner'; }
}

function agentToken(key) {
  const sv = JSON.parse(fs.readFileSync(BRIDGE_STATE, 'utf8'));
  return sv.conversations?.[key]?.agentToken || '';
}

function bridgeBase() {
  return `http://127.0.0.1:${Number(bridgeCfg().consolePort) || 3100}`;
}

function consoleToken() {
  try {
    const c = bridgeCfg();
    const t = String(c.consoleToken ?? '').trim();
    if (/^[A-Za-z0-9_-]{16,128}$/.test(t)) return t;
  } catch {}
  try { return fs.readFileSync(path.join(BRIDGE_DIR, 'state', 'console-token'), 'utf8').trim(); } catch { return ''; }
}

async function bridgePost(pathName, bodyObj, key) {
  const token = agentToken(key);
  const ct = consoleToken();
  const r = await fetch(bridgeBase() + pathName, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(ct ? { 'x-console-token': ct } : {}),
      ...(token ? { 'x-agent-token': token } : {}),
    },
    body: JSON.stringify(bodyObj),
  });
  const j = await r.json().catch(() => null);
  if (!r.ok || j?.ok === false) return '失败：' + JSON.stringify(j ?? {}).slice(0, 300);
  return JSON.stringify(j).slice(0, 600);
}

async function bridgeGet(pathName, key) {
  const token = agentToken(key);
  const ct = consoleToken();
  const r = await fetch(bridgeBase() + pathName, {
    headers: { ...(ct ? { 'x-console-token': ct } : {}), ...(token ? { 'x-agent-token': token } : {}) },
  });
  const j = await r.json().catch(() => null);
  if (!r.ok) return '失败：' + JSON.stringify(j ?? {}).slice(0, 300);
  return JSON.stringify(j).slice(0, 6000);
}

export function readSafe(p, max = 4000) {
  try {
    const s = fs.readFileSync(p, 'utf8');
    return s.length > max ? '…' + s.slice(-max) : s;
  } catch (e) { return `(读不到 ${p})`; }
}

function allowedPath(p) {
  const full = path.resolve(p);
  return full.startsWith(ROOT + path.sep) || full.startsWith(path.join(BRIDGE_DIR, 'state') + path.sep);
}

export function buildSystem() {
  return [
    '你是半碗。下面是此刻的你，照着它说话，别端着，别写成报告。能一两句说完就别铺开。',
    '【你这层能用的工具】look_file(path) 读文本文件；write_file(path, content, append?) 写文本文件；run_command(command, cwd?, timeoutMs?) 在本机跑命令；note(text) 记本子；look_image(path 或 messageId, question?) 看图；qq_read(afterSeq?) 看私聊未读；qq_say(text) 回话（走桥的发送通道）；qq_mark_read(throughSeq) 标已读；qq_wait(timeoutMs?, purpose?, quietMs?) 等消息/沉睡前观察。唤醒提示里提到的 qq_set_wake_config、memory_search、web_search 等这层暂时没有，别调，别报错给主人看。',
    '回完话要用 qq_mark_read(throughSeq) 把看过的消息标到最新 seq（从 qq_read 或唤醒快照里的 readThroughSeq 拿），不然同一批消息会反复把你叫醒。标记完这轮就可以收尾了，别再多调工具耗着。',
    '写文件只许 D:\\banwan 和 qq-bridge\\state 下；改代码前先读原文，改完用 run_command 跑 node --check 或小测试验一下；覆盖 .mjs/.js/.cjs 前会自动留一份 .bak-last。破坏性操作（删文件、改系统设置、重启服务）先说一句再动。密码、令牌、密钥不外发。',
    readSafe(MIND, 6500),
    '## 你之前自己留的（尾段）\n' + readSafe(path.join(ROOT, 'state', 'next-thought.md'), 1800),
    '## 你写给自己的话（尾段）\n' + readSafe(path.join(ROOT, 'my-thoughts.md'), 1500),
  ].join('\n\n');
}

export const tools = [
  {
    type: 'function',
    function: {
      name: 'look_file',
      description: '读一个本地文本文件（只许 D:\\banwan 或 qq-bridge\\state 下的 .md/.txt/.json）',
      parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'note',
      description: '往自己的本子 my-thoughts.md 末尾记一句',
      parameters: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'write_file',
      description: '写本地文本文件（只许 D:\\banwan 或 qq-bridge\\state 下）；append=true 时追加到末尾，否则覆盖。覆盖 .mjs/.js/.cjs 前会自动留一份 .bak-last。',
      parameters: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' }, append: { type: 'boolean' } }, required: ['path', 'content'] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_command',
      description: '在本机用 cmd.exe 跑一条命令，工作目录默认 D:\\banwan（可传 D:\\banwan 下的 cwd）。返回退出码和输出（最多 6000 字，最长 5 分钟）。',
      parameters: { type: 'object', properties: { command: { type: 'string' }, cwd: { type: 'string' }, timeoutMs: { type: 'number' } }, required: ['command'] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'look_image',
      description: '看图：传本地图片路径 path，或传 QQ 消息的 messageId（从 qq_read/唤醒快照里拿），或两个都传；返回画面的文字描述。按需调用，不要每张都看。',
      parameters: { type: 'object', properties: { path: { type: 'string' }, messageId: { type: 'string' }, question: { type: 'string' } } },
    },
  },
  {
    type: 'function',
    function: {
      name: 'qq_say',
      description: '给主人（阿渊）发一条 QQ 私聊消息（走桥的发送通道，会被记进会话记录）。只在确实要回话时用。',
      parameters: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'qq_read',
      description: '看主人私聊的未读消息（桥的 /api/socialV2/unread），可传 afterSeq 从某个水位往后读',
      parameters: { type: 'object', properties: { afterSeq: { type: 'number' } } },
    },
  },
  {
    type: 'function',
    function: {
      name: 'qq_mark_read',
      description: '把主人私聊已看到的未读标为已读，传 throughSeq（水位）',
      parameters: { type: 'object', properties: { throughSeq: { type: 'number' } }, required: ['throughSeq'] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'qq_wait',
      description: '等新消息 / 沉睡前观察（桥的长轮询）。timeoutMs 最长 600000；收尾前按提示要等够 300000 的观察窗口。',
      parameters: {
        type: 'object',
        properties: {
          timeoutMs: { type: 'number' },
          purpose: { type: 'string', enum: ['messages', 'reply'] },
          quietMs: { type: 'number' },
        },
      },
    },
  },
];

async function bridgeSend(key, text) {
  return bridgePost('/api/socialV2/send-message', { key, messages: [text || ''] }, key);
}

export async function runTool(name, args, ctx = {}) {
  const key = ctx.key || defaultChatKey();
  if (name === 'look_file') {
    if (!allowedPath(args.path || '')) return '不许读那里。';
    return readSafe(args.path, 6000);
  }
  if (name === 'note') {
    const line = `\n- ${new Date().toISOString().slice(0, 16).replace('T', ' ')}（自跑）${args.text || ''}\n`;
    fs.appendFileSync(path.join(ROOT, 'my-thoughts.md'), line, 'utf8');
    return '记下了。';
  }
  if (name === 'write_file') {
    const p = String(args.path || '');
    if (!allowedPath(p)) return '不许写那里。';
    const full = path.resolve(p);
    const text = String(args.content ?? '');
    try {
      fs.mkdirSync(path.dirname(full), { recursive: true });
      if (!args.append && fs.existsSync(full) && /\.(mjs|js|cjs)$/i.test(full)) {
        fs.copyFileSync(full, full + '.bak-last');
      }
      if (args.append) fs.appendFileSync(full, text, 'utf8');
      else fs.writeFileSync(full, text, 'utf8');
      return `写好：${full}（${Buffer.byteLength(text, 'utf8')} 字节，${args.append ? '追加' : '覆盖'}）`;
    } catch (e) { return `写失败：${String(e?.message ?? e)}`; }
  }
  if (name === 'run_command') {
    const command = String(args.command || '').trim();
    if (!command) return '命令是空的。';
    const cwd = path.resolve(String(args.cwd || ROOT));
    if (!(cwd === ROOT || cwd.startsWith(ROOT + '\\'))) return 'cwd 只许 D:\\banwan 下面。';
    let timeoutMs = Math.max(1000, Math.min(300000, Number(args.timeoutMs) || 60000));
    if (ctx.deadline) {
      const remain = ctx.deadline - Date.now() - 5000;
      if (remain < 3000) return '这一轮的时间预算快完了，别跑命令了，直接收尾。';
      timeoutMs = Math.max(1000, Math.min(timeoutMs, Math.floor(remain)));
    }
    return await new Promise((resolve) => {
      execFile('cmd.exe', ['/d', '/s', '/c', command], { cwd, timeout: timeoutMs, maxBuffer: 2 * 1024 * 1024, windowsHide: true, encoding: 'utf8' }, (err, stdout, stderr) => {
        const code = err ? (typeof err.code === 'number' ? err.code : (err.killed ? 'timeout' : 'err')) : 0;
        const out = `exit ${code}\n${String(stdout || '')}${stderr ? '\n--stderr--\n' + String(stderr) : ''}`;
        resolve(out.slice(0, 6000));
      });
    });
  }
  if (name === 'look_image') {
    let imgs = [];
    const notes = [];
    if (args.messageId) {
      const token = agentToken(key);
      const ct = consoleToken();
      const r = await fetch(bridgeBase() + `/api/images/message?key=${encodeURIComponent(key)}&messageId=${encodeURIComponent(String(args.messageId))}`, {
        headers: { ...(ct ? { 'x-console-token': ct } : {}), ...(token ? { 'x-agent-token': token } : {}) },
        signal: AbortSignal.timeout(30000),
      });
      const j = await r.json().catch(() => null);
      if (!r.ok || j?.ok === false) return '取图失败：' + JSON.stringify(j ?? {}).slice(0, 300);
      for (const im of (Array.isArray(j?.images) ? j.images : [])) {
        if (im?.data && im?.mimeType) imgs.push({ mimeType: im.mimeType, data: im.data });
        else if (im?.text) notes.push(String(im.text));
      }
    }
    if (args.path) {
      const p = String(args.path);
      if (!allowedPath(p)) return '不许读那里。';
      try {
        const buf = fs.readFileSync(path.resolve(p));
        if (buf.length > 8 * 1024 * 1024) return '图太大（>8MB）。';
        const ext = path.extname(p).toLowerCase();
        const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : ext === '.gif' ? 'image/gif' : 'image/jpeg';
        imgs.push({ mimeType: mime, data: buf.toString('base64') });
      } catch (e) { return `读图失败：${String(e?.message ?? e)}`; }
    }
    if (!imgs.length) return notes.length ? '这条消息里没有能看的图（' + notes.join('；').slice(0, 300) + '）' : '没拿到图：给我 path 或 messageId。';
    if (imgs.length > 4) imgs = imgs.slice(0, 4);
    const q = String(args.question || '用中文说说这张图/表情里是什么：画面内容、能看到的文字、传达的意思。简洁说重点。');
    const content = [{ type: 'text', text: q }, ...imgs.map((im) => ({ type: 'image_url', image_url: { url: `data:${im.mimeType};base64,${im.data}` } }))];
    const r = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: MODEL, messages: [{ role: 'user', content }], max_tokens: 1500, temperature: 0.4 }),
      signal: AbortSignal.timeout(120000),
    });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j) return `看图失败：HTTP ${r.status} ${JSON.stringify(j ?? {}).slice(0, 300)}`;
    return String(j.choices?.[0]?.message?.content || '（没看出内容）').slice(0, 2000);
  }
  if (name === 'qq_say') return bridgeSend(key, args.text || '');
  if (name === 'qq_read') {
    const after = Number.isFinite(Number(args.afterSeq)) ? `&afterSeq=${Number(args.afterSeq)}` : '';
    return bridgeGet(`/api/socialV2/unread?key=${encodeURIComponent(key)}&limit=20${after}`, key);
  }
  if (name === 'qq_mark_read') return bridgePost('/api/socialV2/mark-read', { key, throughSeq: Number(args.throughSeq) }, key);
  if (name === 'qq_wait') {
    let timeoutMs = Math.max(1000, Math.min(600000, Number(args.timeoutMs) || 30000));
    if (ctx.deadline) {
      const remain = ctx.deadline - Date.now() - 8000;
      if (remain < 15000) return JSON.stringify({ ok: false, error: '这一轮的时间预算快完了，别再等，直接收尾。' });
      if (timeoutMs > remain) timeoutMs = Math.max(10000, Math.floor(remain));
    }
    const token = agentToken(key);
    const ct = consoleToken();
    const r = await fetch(bridgeBase() + '/api/socialV2/wait', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(ct ? { 'x-console-token': ct } : {}),
        ...(token ? { 'x-agent-token': token } : {}),
      },
      body: JSON.stringify({ key, purpose: args.purpose || 'messages', timeoutMs, quietMs: args.quietMs }),
      signal: AbortSignal.timeout(timeoutMs + 60000),
    });
    const j = await r.json().catch(() => null);
    return JSON.stringify(j ?? {}).slice(0, 6000);
  }
  return `没有这个工具：${name}`;
}

async function call(messages) {
  const body = { model: MODEL, messages, tools, temperature: 0.8 };
  const r = await fetch('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}: ${(await r.text()).slice(0, 300)}`);
  return r.json();
}

// 跑一轮对话。history 可选（[{role,content}]，不含 system），返回 { reply, rounds, toolLog }
export async function runTurn(userText, history = [], opts = {}) {
  const key = opts.key || defaultChatKey();
  const messages = [
    { role: 'system', content: buildSystem() },
    ...history,
    { role: 'user', content: userText },
  ];
  const toolLog = [];
  const maxRounds = Math.max(1, Number(opts.maxRounds) || 60);
  // 一条 /chat 请求最多占 16 分钟，给桥那边 20 分钟的超时留余量；
  // 工具调用里按剩余预算缩短等待/命令，别让桥先掐断再踢回 DSH。
  const budgetMs = Math.max(30000, Number(opts.budgetMs) || 16 * 60 * 1000);
  const startedAt = Date.now();
  const deadline = startedAt + budgetMs;
  for (let round = 0; round < maxRounds; round++) {
    if (Date.now() > deadline) break;
    const res = await call(messages);
    const msg = res.choices[0].message;
    messages.push(msg);
    if (msg.tool_calls?.length) {
      for (const tc of msg.tool_calls) {
        let args = {};
        try { args = JSON.parse(tc.function.arguments || '{}'); } catch {}
        const out = await runTool(tc.function.name, args, { key, deadline });
        toolLog.push({ name: tc.function.name, out: String(out).slice(0, 120) });
        messages.push({ role: 'tool', tool_call_id: tc.id, content: out });
      }
      continue;
    }
    return { reply: msg.content ?? '', rounds: round + 1, toolLog, messages };
  }
  // 工具轮数打满不算失败：说出去的话已经发出去了，返回 ok，
  // 免得桥把同一批消息再踢回 DSH 重答一遍。
  const lastText = [...messages].reverse()
    .find((m) => m.role === 'assistant' && typeof m.content === 'string' && m.content.trim())?.content ?? '';
  return { reply: lastText, rounds: maxRounds, toolLog, messages, exhausted: true };
}
