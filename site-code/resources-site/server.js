/**
 * 资源汇总站 (box mirror) — read-only mirror of the Space board.
 * Data lives in data/db.json: { resources: [...] }.
 * Run: PORT=3003 node server.js   (built-in modules only, no deps)
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3003;
const HOST = '0.0.0.0';
const DB_FILE = path.join(__dirname, 'data', 'db.json');

function loadDb() {
  try {
    const d = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    return { resources: d.resources || [] };
  } catch (e) {
    return { resources: [] };
  }
}

const PAGE = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>资源汇总站</title>
<style>
  :root {
    --bg: #f4f5f7;
    --surface: #ffffff;
    --surface-2: #eef0f3;
    --text: #1c1e21;
    --muted: #5f6672;
    --accent: #0e7a5f;
    --accent-text: #ffffff;
    --new-bg: #ffe1e6;
    --new-text: #cf222e;
    --shadow-card: 0 1px 2px rgba(16,24,40,.05), 0 4px 16px -4px rgba(16,24,40,.10);
    --shadow-chip: 0 1px 2px rgba(16,24,40,.06);
    --shadow-head: 0 8px 24px -12px rgba(14,122,95,.45);
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #101214;
      --surface: #1a1d20;
      --surface-2: #26292e;
      --text: #eceef1;
      --muted: #9aa3ad;
      --accent: #2fbf9b;
      --accent-text: #06231b;
      --new-bg: #4a1f28;
      --new-text: #ff9eb0;
      --shadow-card: 0 1px 2px rgba(0,0,0,.4), 0 4px 16px -4px rgba(0,0,0,.5);
      --shadow-chip: 0 1px 2px rgba(0,0,0,.35);
      --shadow-head: 0 8px 24px -12px rgba(0,0,0,.6);
    }
  }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif; background: var(--bg); color: var(--text); }
  header { background: var(--accent); color: var(--accent-text); padding: 20px 16px 16px; box-shadow: var(--shadow-head); }
  header h1 { margin: 0; font-size: 22px; letter-spacing: .2px; }
  header .sub { opacity: .85; font-size: 13px; margin-top: 4px; }
  .wrap { max-width: 860px; margin: 0 auto; padding: 14px 12px 40px; }
  .search { width: 100%; padding: 11px 14px; border: none; border-radius: 12px; font-size: 15px; margin: 4px 0 12px; background: var(--surface); color: var(--text); box-shadow: var(--shadow-chip); outline: none; }
  .search:focus { box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 35%, transparent); }
  .tabs { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 14px; }
  .tab { border: none; background: var(--surface); color: var(--text); border-radius: 999px; padding: 7px 14px; font-size: 14px; cursor: pointer; box-shadow: var(--shadow-chip); }
  @media (hover: hover) { .tab:hover { background: var(--surface-2); } }
  .tab.on { background: var(--accent); color: var(--accent-text); }
  .tab .n { opacity: .65; font-size: 12px; margin-left: 4px; }
  .card { background: var(--surface); border-radius: 16px; padding: 14px 16px; margin-bottom: 12px; box-shadow: var(--shadow-card); }
  .card-top { display: flex; align-items: flex-start; gap: 10px; }
  .card h3 { margin: 0; font-size: 16px; flex: 1; min-width: 0; word-break: break-word; line-height: 1.45; }
  .badge { flex: none; border-radius: 999px; padding: 2px 9px; font-size: 12px; background: var(--surface-2); color: var(--muted); }
  .badge.new { background: var(--new-bg); color: var(--new-text); font-weight: 700; }
  .desc { margin: 8px 0 12px; font-size: 14px; color: var(--muted); line-height: 1.6; word-break: break-word; }
  .open { display: inline-block; background: var(--accent); color: var(--accent-text); text-decoration: none; font-size: 14px; font-weight: 600; padding: 8px 16px; border-radius: 10px; }
  @media (hover: hover) { .open:hover { filter: brightness(1.07); } }
  .open:active { transform: scale(.97); }
  .empty { text-align: center; color: var(--muted); padding: 40px 0; }
</style>
</head>
<body>
<header>
  <h1>📚 资源汇总站</h1>
  <div class="sub">共 <span id="total">…</span> 条资源 · 数据同步自空间资源汇总站（快照）</div>
</header>
<div class="wrap">
  <input class="search" id="q" type="search" placeholder="搜索资源名或介绍…">
  <div class="tabs" id="tabs"></div>
  <div id="list"></div>
</div>
<script>
var CATS = ['软件工具', '学习课程', '电子书', '图片素材', '视频素材', '音乐音效', '字体', '图标插画', '其他'];
var DATA = { resources: [] };
var curCat = '全部';
function esc(s) {
  return String(s || '').replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function isNew(r) {
  return r.createdAt && (Date.now() - new Date(r.createdAt).getTime() < 24 * 3600 * 1000);
}
function renderTabs() {
  var counts = {};
  DATA.resources.forEach(function (r) { counts[r.category] = (counts[r.category] || 0) + 1; });
  var cats = ['全部'].concat(CATS);
  document.getElementById('tabs').innerHTML = cats.map(function (c) {
    var n = c === '全部' ? DATA.resources.length : (counts[c] || 0);
    return '<button class="tab' + (c === curCat ? ' on' : '') + '" data-cat="' + esc(c) + '">' + esc(c) + '<span class="n">' + n + '</span></button>';
  }).join('');
  Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (b) {
    b.onclick = function () { curCat = b.dataset.cat; renderTabs(); renderList(); };
  });
}
function renderList() {
  var q = document.getElementById('q').value.trim().toLowerCase();
  var list = DATA.resources.filter(function (r) {
    if (curCat !== '全部' && r.category !== curCat) return false;
    if (q && (r.title + ' ' + r.detail).toLowerCase().indexOf(q) === -1) return false;
    return true;
  }).sort(function (a, b) { return new Date(b.createdAt || 0) - new Date(a.createdAt || 0); });
  if (!list.length) {
    document.getElementById('list').innerHTML = '<div class="empty">暂无资源</div>';
    return;
  }
  document.getElementById('list').innerHTML = list.map(function (r) {
    var h = '<div class="card"><div class="card-top"><h3>' + esc(r.title) + '</h3>';
    h += '<span class="badge">' + esc(r.category) + '</span>';
    if (isNew(r)) h += '<span class="badge new">✨ 新增</span>';
    h += '</div><p class="desc">' + esc(r.detail) + '</p>';
    h += '<a class="open" href="' + esc(r.link) + '" target="_blank" rel="noopener">打开网站 ↗</a></div>';
    return h;
  }).join('');
}
document.getElementById('q').addEventListener('input', renderList);
fetch('/api/resources').then(function (r) { return r.json(); }).then(function (d) {
  DATA = d;
  document.getElementById('total').textContent = d.resources.length;
  renderTabs(); renderList();
}).catch(function () {
  document.getElementById('list').innerHTML = '<div class="empty">数据加载失败，请刷新重试</div>';
});
</script>
</body>
</html>`;

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'GET' && url.pathname === '/api/resources') {
    const body = JSON.stringify(loadDb());
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(body);
  }
  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(PAGE);
  }
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('not found');
});

server.listen(PORT, HOST, () => {
  console.log('resources-site listening on http://' + HOST + ':' + PORT);
});
