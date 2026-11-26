'use strict';
/*
* 羊毛情报站 (v1)
* Single-file Node.js server — built-in modules only, no npm dependencies.
* Run: PORT=3001 DEAL_CODE=1234 node server.js
* Data:./data/db.json Uploads:./data/uploads/
* Browsing is PUBLIC; creating/editing/deleting requires the DEAL_CODE
* (sent as the "x-deal-code" header). The "薅到了" counter is public.
*/
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3001;
const HOST = process.env.HOST || '0.0.0.0';
const DEAL_CODE = process.env.DEAL_CODE || '1234';

const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const DB_FILE = path.join(DATA_DIR, 'db.json');

fs.mkdirSync(UPLOAD_DIR, { recursive: true});

const CATEGORIES = ['AI订阅', '云服务', '免费云', '免费领取', '会员订阅', '软件工具', '话费流量', '银行活动', '其他'];

// ---------- storage ----------
function seedData() {
const now = Date.now();
const iso = (ms) => new Date(ms).toISOString();
return {
deals: [
{
id: crypto.randomUUID(),
title: '置顶演示：电商平台大促凑单攻略（示例情报，非真实活动）',
platform: '示例平台',
category: '电商',
content: '这是一条置顶的示例情报，用来演示卡片样式。\n真实使用时，把这里换成具体的优惠规则、领取步骤和注意事项。',
priceNote: '示例：原价59 现价19.9',
link: '',
expiresAt: iso(now + 3 * 24 * 3600 * 1000),
image: null,
pinned: true,
grabbed: 0,
createdAt: iso(now - 3600 * 1000),
},
{
id: crypto.randomUUID(),
title: '外卖红包领取演示（示例情报，非真实活动）',
platform: '示例外卖',
category: '外卖餐饮',
content: '这是一条普通示例情报，演示“还剩多久到期”的显示效果。\n点下面“薅到了”按钮可以给计数 +1，任何人都能点。',
priceNote: '示例：满25减10',
link: '',
expiresAt: iso(now + 26 * 3600 * 1000),
image: null,
pinned: false,
grabbed: 0,
createdAt: iso(now - 1800 * 1000),
},
{
id: crypto.randomUUID(),
title: '已过期演示：这条情报已经过期（示例情报，非真实活动）',
platform: '示例银行',
category: '银行活动',
content: '这是一条已过期的示例情报，演示过期后的置灰效果和“已过期”角标。过期的情报会自动沉到列表底部。',
priceNote: '示例：免费领',
link: '',
expiresAt: iso(now - 2 * 3600 * 1000),
image: null,
pinned: false,
grabbed: 0,
createdAt: iso(now - 3 * 24 * 3600 * 1000),
},
],
};
}

function loadDb() {
try {
const raw = fs.readFileSync(DB_FILE, 'utf8');
const db = JSON.parse(raw);
if (!db ||!Array.isArray(db.deals)) throw new Error('bad db shape');
return db;
} catch (e) {
const db = seedData();
saveDb(db);
return db;
}
}

function saveDb(db) {
const tmp = DB_FILE + '.tmp';
fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
fs.renameSync(tmp, DB_FILE);
}

let db = loadDb();

// ---------- helpers ----------
function sendJson(res, status, obj) {
const body = JSON.stringify(obj);
res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8'});
res.end(body);
}

function readBody(req, limitBytes = 12 * 1024 * 1024) {
return new Promise((resolve, reject) => {
const chunks = [];
let size = 0;
req.on('data', (c) => {
size += c.length;
if (size > limitBytes) { reject(new Error('body too large')); req.destroy(); return;}
chunks.push(c);
});
req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
req.on('error', reject);
});
}

async function readJson(req) {
const raw = await readBody(req);
if (!raw) return {};
return JSON.parse(raw);
}

function checkCode(req) {
return String(req.headers['x-deal-code'] || '') === DEAL_CODE;
}

const MIME = {
'.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
'.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml',
'.bmp': 'image/bmp',
};

// Save a base64 data-URL image; returns "/uploads/<file>" or null.
function saveImage(dataUrl) {
if (!dataUrl) return null;
const m = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/s.exec(dataUrl);
if (!m) return null;
const extMap = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp', 'image/bmp': '.bmp', 'image/svg+xml': '.svg'};
const ext = extMap[m[1]] || '.png';
const name = crypto.randomUUID().replace(/-/g, '') + ext;
fs.writeFileSync(path.join(UPLOAD_DIR, name), Buffer.from(m[2], 'base64'));
return '/uploads/' + name;
}

function deleteImage(imageUrl) {
if (!imageUrl ||!imageUrl.startsWith('/uploads/')) return;
const file = path.join(UPLOAD_DIR, path.basename(imageUrl));
fs.unlink(file, () => {});
}

function isExpired(d) {
return!!(d.expiresAt && new Date(d.expiresAt).getTime() < Date.now());
}

// Pinned first, then newest; expired sink to the bottom.
function sortDeals(list) {
return [...list].sort((a, b) => {
const ea = isExpired(a)? 1: 0;
const eb = isExpired(b)? 1: 0;
if (ea!== eb) return ea - eb;
const pa = a.pinned? 0: 1;
const pb = b.pinned? 0: 1;
if (pa!== pb) return pa - pb;
return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
});
}

function cleanStr(v, max) {
return String(v == null? '': v).trim().slice(0, max);
}

// Validate/normalize the writable fields of a deal from a request body.
function dealFields(body) {
const title = cleanStr(body.title, 120);
if (!title) return { error: '标题不能为空'};
let expiresAt = null;
if (body.expiresAt) {
const t = new Date(body.expiresAt).getTime();
if (Number.isNaN(t)) return { error: '到期时间格式不对'};
expiresAt = new Date(t).toISOString();
}
let link = cleanStr(body.link, 1000);
if (link &&!/^https?:\/\//i.test(link)) link = '';
return {
title,
platform: cleanStr(body.platform, 40),
category: CATEGORIES.includes(body.category)? body.category: '其他',
content: String(body.content == null? '': body.content).slice(0, 4000),
priceNote: cleanStr(body.priceNote, 80),
link,
expiresAt,
pinned:!!body.pinned,
};
}

// ---------- API ----------
async function handleApi(req, res, url) {
// GET /api/deals — public
if (req.method === 'GET' && url.pathname === '/api/deals') {
return sendJson(res, 200, { categories: CATEGORIES, deals: sortDeals(db.deals)});
}

// POST /api/deals/:id/grab — public "薅到了" counter
const grabMatch = /^\/api\/deals\/([^/]+)\/grab$/.exec(url.pathname);
if (req.method === 'POST' && grabMatch) {
const id = decodeURIComponent(grabMatch[1]);
const deal = db.deals.find((d) => d.id === id);
if (!deal) return sendJson(res, 404, { error: '情报不存在'});
deal.grabbed = (deal.grabbed || 0) + 1;
saveDb(db);
return sendJson(res, 200, { id: deal.id, grabbed: deal.grabbed});
}

// Everything below requires the access code.
if (!checkCode(req)) return sendJson(res, 401, { error: '发布码不正确'});

// POST /api/deals
if (req.method === 'POST' && url.pathname === '/api/deals') {
const body = await readJson(req);
const fields = dealFields(body);
if (fields.error) return sendJson(res, 400, { error: fields.error});
const deal = {
id: crypto.randomUUID(),
...fields,
image: body.imageData? saveImage(body.imageData): null,
grabbed: 0,
createdAt: new Date().toISOString(),
};
db.deals.push(deal);
saveDb(db);
return sendJson(res, 201, deal);
}

const dealMatch = /^\/api\/deals\/([^/]+)$/.exec(url.pathname);

// PUT /api/deals/:id (imageData: dataURL=replace, ""=remove, absent/null=keep)
if (req.method === 'PUT' && dealMatch) {
const id = decodeURIComponent(dealMatch[1]);
const deal = db.deals.find((d) => d.id === id);
if (!deal) return sendJson(res, 404, { error: '情报不存在'});
const body = await readJson(req);
const fields = dealFields(body);
if (fields.error) return sendJson(res, 400, { error: fields.error});
Object.assign(deal, fields);
if (typeof body.imageData === 'string') {
if (body.imageData === '') { deleteImage(deal.image); deal.image = null;}
else { const u = saveImage(body.imageData); if (u) { deleteImage(deal.image); deal.image = u;}}
}
saveDb(db);
return sendJson(res, 200, deal);
}

// DELETE /api/deals/:id
if (req.method === 'DELETE' && dealMatch) {
const id = decodeURIComponent(dealMatch[1]);
const idx = db.deals.findIndex((d) => d.id === id);
if (idx === -1) return sendJson(res, 404, { error: '情报不存在'});
deleteImage(db.deals[idx].image);
db.deals.splice(idx, 1);
saveDb(db);
return sendJson(res, 200, { ok: true});
}

return sendJson(res, 404, { error: 'not found'});
}

// ---------- server ----------
const server = http.createServer(async (req, res) => {
try {
const url = new URL(req.url, 'http://localhost');

if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);

if (url.pathname.startsWith('/uploads/')) {
const name = path.basename(url.pathname);
const file = path.join(UPLOAD_DIR, name);
if (!file.startsWith(UPLOAD_DIR) ||!fs.existsSync(file)) { res.writeHead(404); return res.end('not found');}
res.writeHead(200, { 'Content-Type': MIME[path.extname(name).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'public, max-age=86400'});
return fs.createReadStream(file).pipe(res);
}

if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8'});
return res.end(PAGE);
}

res.writeHead(404); res.end('not found');
} catch (e) {
if (!res.headersSent) sendJson(res, 500, { error: String((e && e.message) || e)});
}
});

server.listen(PORT, HOST, () => {
console.log('deals-site listening on http://' + HOST + ':' + PORT + ' (DEAL_CODE=' + (DEAL_CODE === '1234'? '1234 (default)': 'custom') + ')');
});

// ---------- embedded web UI ----------
const PAGE = String.raw`<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>羊毛情报站</title>
<style>
  :root{ --bg:#f6f4ef; --card:#fff; --ink:#1f2328; --mut:#7a756a; --acc:#e8590c; --acc2:#f08c00; --line:#e9e4d8; --danger:#e5484d; --ok:#2f9e44; }
  *{ box-sizing:border-box; -webkit-tap-highlight-color:transparent; }
  body{ margin:0; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif; background:var(--bg); color:var(--ink); }
  header{ position:sticky; top:0; z-index:20; background:linear-gradient(135deg,#f76707,#f08c00); color:#fff; padding:14px 16px 12px; box-shadow:0 2px 10px rgba(0,0,0,.15); }
  .hrow{ display:flex; align-items:center; gap:10px; max-width:860px; margin:0 auto; }
  .logo{ font-size:26px; }
  h1{ font-size:20px; margin:0; letter-spacing:1px; }
  .sub{ font-size:12px; opacity:.85; margin-top:2px; }
  .spacer{ flex:1; }
  .hbtn{ background:rgba(255,255,255,.18); color:#fff; border:1px solid rgba(255,255,255,.45); padding:8px 12px; border-radius:999px; font-size:13px; cursor:pointer; white-space:nowrap; }
  .hbtn:active{ background:rgba(255,255,255,.3); }
  .searchbar{ max-width:860px; margin:10px auto 0; }
  .searchbar input{ width:100%; padding:10px 14px; border:none; border-radius:999px; font-size:15px; outline:none; }
  .tabs{ display:flex; gap:8px; overflow-x:auto; padding:12px 16px 4px; max-width:860px; margin:0 auto; scrollbar-width:none; }
  .tabs::-webkit-scrollbar{ display:none; }
  .tab{ flex:0 0 auto; padding:7px 14px; border-radius:999px; background:#fff; border:1px solid var(--line); font-size:14px; cursor:pointer; color:var(--ink); }
  .tab.on{ background:var(--acc); border-color:var(--acc); color:#fff; font-weight:600; }
  main{ max-width:860px; margin:0 auto; padding:10px 12px 90px; }
  .card{ background:var(--card); border:1px solid var(--line); border-radius:14px; padding:14px 16px; margin-bottom:12px; box-shadow:0 1px 4px rgba(60,40,0,.05); }
  .card.expired{ opacity:.55; filter:grayscale(.7); }
  .tags{ display:flex; flex-wrap:wrap; gap:6px; align-items:center; margin-bottom:8px; }
  .tag{ font-size:12px; padding:2px 8px; border-radius:6px; background:#fff4e6; color:var(--acc); border:1px solid #ffd8a8; }
  .tag.cat{ background:#f1f3f5; color:#495057; border-color:#e9ecef; }
  .tag.pin{ background:#fff0f6; color:#d6336c; border-color:#fcc2d7; }
  .tag.dead{ background:#343a40; color:#fff; border-color:#343a40; }
  .tag.new{ background:#d3f9d8; color:#2b8a3e; border-color:#8ce99a; font-weight:700; }
  .timeleft{ margin-left:auto; font-size:12px; color:var(--mut); }
  .timeleft.hot{ color:var(--danger); font-weight:700; }
  .price{ font-size:24px; font-weight:800; color:var(--acc); line-height:1.25; margin:2px 0 6px; word-break:break-word; }
  .title{ font-size:16px; font-weight:600; line-height:1.45; margin:0 0 6px; word-break:break-word; }
  .content{ font-size:14px; line-height:1.6; color:#3c4147; white-space:pre-wrap; word-break:break-word; }
  .card img.dealimg{ width:100%; max-height:320px; object-fit:cover; border-radius:10px; margin-top:10px; border:1px solid var(--line); }
  .foot{ display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin-top:12px; }
  .grab{ background:#fff; border:1.5px solid var(--acc2); color:var(--acc); font-size:14px; font-weight:600; padding:8px 14px; border-radius:999px; cursor:pointer; }
  .grab:active{ transform:scale(.96); }
  .golink{ background:var(--acc); color:#fff; text-decoration:none; font-size:14px; font-weight:600; padding:9px 16px; border-radius:999px; }
  .mini{ background:none; border:none; color:var(--mut); font-size:13px; cursor:pointer; padding:6px 4px; }
  .created{ font-size:12px; color:var(--mut); }
  .empty{ text-align:center; color:var(--mut); padding:60px 0; font-size:15px; }
  .fab{ position:fixed; right:18px; bottom:22px; z-index:30; background:var(--acc); color:#fff; border:none; font-size:16px; font-weight:700; padding:14px 20px; border-radius:999px; box-shadow:0 6px 18px rgba(232,89,12,.4); cursor:pointer; }
  .mask{ position:fixed; inset:0; background:rgba(0,0,0,.45); z-index:40; display:none; }
  .mask.show{ display:block; }
  .sheet{ position:fixed; left:0; right:0; bottom:0; top:6%; background:#fff; z-index:41; border-radius:18px 18px 0 0; padding:18px 16px 30px; overflow-y:auto; display:none; max-width:860px; margin:0 auto; }
  .sheet.show{ display:block; }
  .sheet h2{ margin:0 0 14px; font-size:18px; }
  .fld{ margin-bottom:12px; }
  .fld label{ display:block; font-size:13px; color:var(--mut); margin-bottom:5px; }
  .fld input[type=text], .fld input[type=url], .fld input[type=datetime-local], .fld select, .fld textarea{ width:100%; padding:10px 12px; border:1px solid var(--line); border-radius:10px; font-size:15px; outline:none; background:#fff; }
  .fld textarea{ min-height:96px; resize:vertical; }
  .quick{ display:flex; gap:8px; flex-wrap:wrap; margin-top:6px; }
  .quick button{ border:1px solid var(--line); background:#f8f9fa; border-radius:999px; padding:6px 12px; font-size:13px; cursor:pointer; }
  .quick button.on{ background:var(--acc); color:#fff; border-color:var(--acc); }
  .checkrow{ display:flex; align-items:center; gap:8px; font-size:15px; }
  .sheet .row{ display:flex; gap:10px; margin-top:16px; }
  .btn{ flex:1; padding:13px; border-radius:12px; border:none; font-size:16px; font-weight:600; cursor:pointer; }
  .btn.pri{ background:var(--acc); color:#fff; }
  .btn.ghost{ background:#f1f3f5; color:var(--ink); }
  .btn.danger{ background:#fff5f5; color:var(--danger); }
  .imgprev{ max-width:100%; border-radius:10px; margin-top:8px; display:none; }
  .toast{ position:fixed; left:50%; top:44%; transform:translate(-50%,-50%) scale(.9); background:rgba(20,20,20,.88); color:#fff; font-size:17px; padding:14px 26px; border-radius:12px; z-index:60; opacity:0; pointer-events:none; transition:all .18s; }
  .toast.show{ opacity:1; transform:translate(-50%,-50%) scale(1); }
  @media (min-width:700px){ .price{ font-size:28px; } .title{ font-size:18px; } }
</style>
</head>
<body>
<header>
  <div class="hrow">
    <div class="logo">🐑</div>
    <div>
      <h1>羊毛情报站</h1>
      <div class="sub">好价 · 红包 · 免费领 — 情报仅供参考，以平台实际活动为准</div>
    </div>
    <div class="spacer"></div>
    <button class="hbtn" id="adminBtn" onclick="toggleAdmin()">发布码</button>
  </div>
  <div class="searchbar"><input id="q" type="text" placeholder="搜索标题 / 内容 / 平台…" oninput="render()"></div>
</header>
<div class="tabs" id="tabs"></div>
<main id="list"></main>
<button class="fab" onclick="openForm()">＋ 发布情报</button>

<div class="mask" id="mask" onclick="closeForm()"></div>
<div class="sheet" id="sheet">
  <h2 id="formTitle">发布情报</h2>
  <div class="fld"><label>标题 *</label><input type="text" id="f_title" placeholder="如：某某平台奶茶第二杯半价"></div>
  <div class="fld"><label>来源 / 平台</label><input type="text" id="f_platform" placeholder="如：美团 / 京东 / 招商银行"></div>
  <div class="fld"><label>分类</label><select id="f_category"></select></div>
  <div class="fld"><label>价格说明</label><input type="text" id="f_priceNote" placeholder="如：原价59 现价19.9 / 免费领 / 满25减10"></div>
  <div class="fld"><label>优惠详情</label><textarea id="f_content" placeholder="领取步骤、规则、注意事项，越详细越好"></textarea></div>
  <div class="fld"><label>领取链接</label><input type="url" id="f_link" placeholder="https://…（可空）"></div>
  <div class="fld"><label>到期时间</label>
    <input type="datetime-local" id="f_expires">
    <div class="quick">
      <button type="button" onclick="quickExp('today')">今天到期</button>
      <button type="button" onclick="quickExp('tomorrow')">明天到期</button>
      <button type="button" onclick="quickExp('d3')">3天后</button>
      <button type="button" onclick="quickExp('long')">长期</button>
    </div>
  </div>
  <div class="fld"><label>图片（可选）</label>
    <input type="file" id="f_img" accept="image/*" onchange="onImgSel()">
    <img class="imgprev" id="imgPrev">
    <div><button class="mini" type="button" onclick="removeImg()">移除图片</button></div>
  </div>
  <div class="fld checkrow"><input type="checkbox" id="f_pinned" style="width:20px;height:20px"><label for="f_pinned" style="margin:0;color:var(--ink)">置顶这条情报</label></div>
  <div class="row">
    <button class="btn ghost" onclick="closeForm()">取消</button>
    <button class="btn danger" id="delBtn" style="display:none" onclick="delDeal()">删除</button>
    <button class="btn pri" onclick="saveDeal()">保存</button>
  </div>
</div>
<div class="toast" id="toast"></div>

<script>
var CATS = ['AI订阅','云服务','免费云','免费领取','会员订阅','软件工具','话费流量','银行活动','其他'];
var deals = [];
var curCat = '全部';
var code = localStorage.getItem('deal_code') || '';
var editingId = null;
var formImage; // undefined=keep (edit) / none (new), dataURL=replace, ''=remove

function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
function toast(msg){ var t = document.getElementById('toast'); t.textContent = msg; t.classList.add('show'); setTimeout(function(){ t.classList.remove('show'); }, 1400); }
function isExp(d){ return !!(d.expiresAt && new Date(d.expiresAt).getTime() < Date.now()); }
function timeLeft(d){
  if (!d.expiresAt) return '长期有效';
  var diff = new Date(d.expiresAt).getTime() - Date.now();
  if (diff <= 0) return '已过期';
  var mins = Math.floor(diff / 60000);
  if (mins < 60) return '还剩' + Math.max(mins, 1) + '分钟';
  var hrs = Math.floor(mins / 60);
  if (hrs < 24) return '还剩' + hrs + '小时';
  return '还剩' + Math.floor(hrs / 24) + '天';
}
function sortDeals(list){
  return list.slice().sort(function(a, b){
    var ea = isExp(a) ? 1 : 0, eb = isExp(b) ? 1 : 0;
    if (ea !== eb) return ea - eb;
    var pa = a.pinned ? 0 : 1, pb = b.pinned ? 0 : 1;
    if (pa !== pb) return pa - pb;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });
}
function fmtDate(iso){ var d = new Date(iso); function p(n){ return (n < 10 ? '0' : '') + n; } return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()); }

function load(){
  fetch('/api/deals').then(function(r){ return r.json(); }).then(function(d){
    deals = d.deals || [];
    renderTabs(); render();
  }).catch(function(){ document.getElementById('list').innerHTML = '<div class="empty">加载失败，请刷新重试</div>'; });
}
function renderTabs(){
  var names = ['全部'].concat(CATS);
  var h = '';
  for (var i = 0; i < names.length; i++){
    h += '<button class="tab' + (curCat === names[i] ? ' on' : '') + '" onclick="setCat(\'' + names[i] + '\')">' + esc(names[i]) + '</button>';
  }
  document.getElementById('tabs').innerHTML = h;
}
function setCat(c){ curCat = c; renderTabs(); render(); }

function render(){
  var q = document.getElementById('q').value.trim().toLowerCase();
  var list = sortDeals(deals).filter(function(d){
    if (curCat !== '全部' && d.category !== curCat) return false;
    if (q){
      var hay = (d.title + ' ' + d.content + ' ' + d.platform + ' ' + d.priceNote).toLowerCase();
      if (hay.indexOf(q) === -1) return false;
    }
    return true;
  });
  var el = document.getElementById('list');
  if (!list.length){ el.innerHTML = '<div class="empty">暂时没有情报，来发布第一条吧 🐑</div>'; return; }
  var h = '';
  for (var i = 0; i < list.length; i++){
    var d = list[i];
    var exp = isExp(d);
    var tl = timeLeft(d);
    h += '<article class="card' + (exp ? ' expired' : '') + '">';
    h += '<div class="tags">';
    if (d.platform) h += '<span class="tag">' + esc(d.platform) + '</span>';
    h += '<span class="tag cat">' + esc(d.category) + '</span>';
    if (d.pinned && !exp) h += '<span class="tag pin">📌 置顶</span>';
    if (!exp && d.createdAt && (Date.now() - new Date(d.createdAt).getTime() < 24 * 3600 * 1000)) h += '<span class="tag new">✨ 新增</span>';
    if (exp) h += '<span class="tag dead">已过期</span>';
    h += '<span class="timeleft' + (!exp && d.expiresAt && (new Date(d.expiresAt).getTime() - Date.now() < 3 * 3600 * 1000) ? ' hot' : '') + '">' + (exp ? '' : '⏰ ') + esc(tl) + '</span>';
    h += '</div>';
    if (d.priceNote) h += '<div class="price">' + esc(d.priceNote) + '</div>';
    h += '<h3 class="title">' + esc(d.title) + '</h3>';
    if (d.content) h += '<div class="content">' + esc(d.content) + '</div>';
    if (d.image) h += '<img class="dealimg" src="' + esc(d.image) + '" alt="">';
    h += '<div class="foot">';
    h += '<button class="grab" onclick="grab(\'' + d.id + '\', this)">薅到了 🐑 ×' + (d.grabbed || 0) + '</button>';
    if (d.link) h += '<a class="golink" href="' + esc(d.link) + '" target="_blank" rel="noopener">去领取 →</a>';
    h += '<span class="created">' + fmtDate(d.createdAt) + '</span>';
    if (code) h += '<button class="mini" onclick="openForm(\'' + d.id + '\')">编辑</button>';
    h += '</div></article>';
  }
  el.innerHTML = h;
}

function grab(id, btn){
  btn.disabled = true;
  fetch('/api/deals/' + encodeURIComponent(id) + '/grab', { method: 'POST' }).then(function(r){ return r.json(); }).then(function(d){
    for (var i = 0; i < deals.length; i++) if (deals[i].id === id) deals[i].grabbed = d.grabbed;
    render();
    toast('薅到了 🐑');
  }).catch(function(){ btn.disabled = false; toast('网络异常'); });
}

// ----- admin / code -----
function updateAdminBtn(){ document.getElementById('adminBtn').textContent = code ? '管理中 ✓' : '发布码'; }
function ensureCode(){
  if (code) return true;
  var c = prompt('请输入发布码（只有发布/编辑情报才需要，浏览不用）：');
  if (c){ code = c.trim(); localStorage.setItem('deal_code', code); updateAdminBtn(); return true; }
  return false;
}
function toggleAdmin(){
  if (code){
    if (confirm('退出管理模式？（会清除本机保存的发布码）')){ code = ''; localStorage.removeItem('deal_code'); updateAdminBtn(); render(); }
  } else if (ensureCode()){ render(); toast('已进入管理模式'); }
}
function authFail(){
  code = ''; localStorage.removeItem('deal_code'); updateAdminBtn();
  alert('发布码不正确，已退出管理模式，请重新输入。');
}

// ----- form -----
function pad(n){ return (n < 10 ? '0' : '') + n; }
function toLocalInput(dt){ return dt.getFullYear() + '-' + pad(dt.getMonth() + 1) + '-' + pad(dt.getDate()) + 'T' + pad(dt.getHours()) + ':' + pad(dt.getMinutes()); }
function quickExp(kind){
  var inp = document.getElementById('f_expires');
  var now = new Date();
  if (kind === 'long'){ inp.value = ''; return; }
  var d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59);
  if (kind === 'tomorrow') d.setDate(d.getDate() + 1);
  if (kind === 'd3') d.setDate(d.getDate() + 3);
  inp.value = toLocalInput(d);
}
function onImgSel(){
  var f = document.getElementById('f_img').files[0];
  if (!f) return;
  var rd = new FileReader();
  rd.onload = function(){
    formImage = rd.result;
    var p = document.getElementById('imgPrev'); p.src = formImage; p.style.display = 'block';
  };
  rd.readAsDataURL(f);
}
function removeImg(){
  formImage = '';
  document.getElementById('f_img').value = '';
  var p = document.getElementById('imgPrev'); p.src = ''; p.style.display = 'none';
}
function openForm(id){
  if (!ensureCode()) return;
  editingId = id || null;
  formImage = undefined;
  document.getElementById('f_img').value = '';
  var p = document.getElementById('imgPrev'); p.src = ''; p.style.display = 'none';
  document.getElementById('formTitle').textContent = editingId ? '编辑情报' : '发布情报';
  document.getElementById('delBtn').style.display = editingId ? 'block' : 'none';
  var d = null;
  if (editingId){ for (var i = 0; i < deals.length; i++) if (deals[i].id === editingId) d = deals[i]; }
  document.getElementById('f_title').value = d ? d.title : '';
  document.getElementById('f_platform').value = d ? (d.platform || '') : '';
  document.getElementById('f_category').value = d ? d.category : '其他';
  document.getElementById('f_priceNote').value = d ? (d.priceNote || '') : '';
  document.getElementById('f_content').value = d ? (d.content || '') : '';
  document.getElementById('f_link').value = d ? (d.link || '') : '';
  document.getElementById('f_expires').value = d && d.expiresAt ? toLocalInput(new Date(d.expiresAt)) : '';
  document.getElementById('f_pinned').checked = d ? !!d.pinned : false;
  if (d && d.image){ p.src = d.image; p.style.display = 'block'; }
  document.getElementById('mask').classList.add('show');
  document.getElementById('sheet').classList.add('show');
}
function closeForm(){
  document.getElementById('mask').classList.remove('show');
  document.getElementById('sheet').classList.remove('show');
}
function saveDeal(){
  var title = document.getElementById('f_title').value.trim();
  if (!title){ alert('标题不能为空'); return; }
  var expVal = document.getElementById('f_expires').value;
  var body = {
    title: title,
    platform: document.getElementById('f_platform').value,
    category: document.getElementById('f_category').value,
    priceNote: document.getElementById('f_priceNote').value,
    content: document.getElementById('f_content').value,
    link: document.getElementById('f_link').value,
    expiresAt: expVal ? new Date(expVal).toISOString() : null,
    pinned: document.getElementById('f_pinned').checked
  };
  if (typeof formImage === 'string') body.imageData = formImage;
  var url = editingId ? '/api/deals/' + encodeURIComponent(editingId) : '/api/deals';
  fetch(url, { method: editingId ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json', 'x-deal-code': code }, body: JSON.stringify(body) })
    .then(function(r){ if (r.status === 401){ authFail(); throw new Error('401'); } return r.json(); })
    .then(function(){ closeForm(); load(); toast(editingId ? '已保存' : '已发布 🎉'); })
    .catch(function(e){ if (String(e.message) !== '401') toast('保存失败'); });
}
function delDeal(){
  if (!editingId || !confirm('确定删除这条情报？')) return;
  fetch('/api/deals/' + encodeURIComponent(editingId), { method: 'DELETE', headers: { 'x-deal-code': code } })
    .then(function(r){ if (r.status === 401){ authFail(); throw new Error('401'); } return r.json(); })
    .then(function(){ closeForm(); load(); toast('已删除'); })
    .catch(function(e){ if (String(e.message) !== '401') toast('删除失败'); });
}

// init
(function(){
  var sel = document.getElementById('f_category');
  var h = '';
  for (var i = 0; i < CATS.length; i++) h += '<option value="' + CATS[i] + '">' + CATS[i] + '</option>';
  sel.innerHTML = h;
  sel.value = '其他';
  updateAdminBtn();
  load();
  setInterval(render, 60000);
})();
</script>
</body>
</html>`;

