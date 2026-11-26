/**
 * GitHub 热点榜 (box mirror) — read-only mirror of the Space board.
 * Data lives in data/db.json: { categories: [...], projects: [...] }.
 * Run: PORT=3002 node server.js   (built-in modules only, no deps)
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3002;
const HOST = '0.0.0.0';
const DB_FILE = path.join(__dirname, 'data', 'db.json');

function loadDb() {
  try {
    const d = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    return { categories: d.categories || [], projects: d.projects || [] };
  } catch (e) {
    return { categories: [], projects: [] };
  }
}

const PAGE = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>GitHub 热点榜</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font-family: -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif; background: #f6f8fa; color: #1f2328; }
  header { background: #24292f; color: #fff; padding: 18px 16px 14px; }
  header h1 { margin: 0; font-size: 22px; }
  header .sub { opacity: .75; font-size: 13px; margin-top: 4px; }
  .wrap { max-width: 860px; margin: 0 auto; padding: 14px 12px 40px; }
  .search { width: 100%; padding: 10px 12px; border: 1px solid #d0d7de; border-radius: 8px; font-size: 15px; margin: 4px 0 12px; }
  .tabs { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 14px; }
  .tab { border: 1px solid #d0d7de; background: #fff; border-radius: 999px; padding: 6px 14px; font-size: 14px; cursor: pointer; }
  .tab.on { background: #1f6feb; border-color: #1f6feb; color: #fff; }
  .tab .n { opacity: .65; font-size: 12px; margin-left: 4px; }
  .card { display: flex; gap: 12px; background: #fff; border: 1px solid #d0d7de; border-radius: 10px; padding: 12px 14px; margin-bottom: 10px; }
  .rank { font-size: 22px; font-weight: 700; color: #1f6feb; min-width: 38px; text-align: right; }
  .card h3 { margin: 0 0 4px; font-size: 16px; word-break: break-all; }
  .card h3 a { color: #0969da; text-decoration: none; }
  .card h3 a:hover { text-decoration: underline; }
  .desc { margin: 0 0 8px; font-size: 14px; color: #424a53; line-height: 1.5; }
  .meta { display: flex; flex-wrap: wrap; gap: 6px; font-size: 12px; }
  .badge { border-radius: 999px; padding: 2px 9px; background: #eef1f4; color: #424a53; }
  .badge.stars { background: #fff8c5; color: #7d6608; font-weight: 600; }
  .badge.growth { background: #dafbe1; color: #116329; font-weight: 600; }
  .badge.new { background: #ffe1e6; color: #cf222e; font-weight: 700; }
  .empty { text-align: center; color: #656d76; padding: 40px 0; }
</style>
</head>
<body>
<header>
  <h1>🔥 GitHub 热点榜</h1>
  <div class="sub">共 <span id="total">…</span> 个项目 · 数据同步自空间热点榜（快照）</div>
</header>
<div class="wrap">
  <input class="search" id="q" type="search" placeholder="搜索项目名或介绍…">
  <div class="tabs" id="tabs"></div>
  <div id="list"></div>
</div>
<script>
var DATA = { categories: [], projects: [] };
var curCat = '全部';
function fmtStars(n) {
  if (n >= 1000) return (n / 1000).toFixed(1).replace(/\\.0$/, '') + 'k';
  return String(n);
}
function esc(s) {
  return String(s || '').replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function renderTabs() {
  var counts = {};
  DATA.projects.forEach(function (p) { counts[p.category] = (counts[p.category] || 0) + 1; });
  var cats = ['全部'].concat(DATA.categories);
  document.getElementById('tabs').innerHTML = cats.map(function (c) {
    var n = c === '全部' ? DATA.projects.length : (counts[c] || 0);
    return '<button class="tab' + (c === curCat ? ' on' : '') + '" data-cat="' + esc(c) + '">' + esc(c) + '<span class="n">' + n + '</span></button>';
  }).join('');
  Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (b) {
    b.onclick = function () { curCat = b.dataset.cat; renderTabs(); renderList(); };
  });
}
function renderList() {
  var q = document.getElementById('q').value.trim().toLowerCase();
  var list = DATA.projects.filter(function (p) {
    if (curCat !== '全部' && p.category !== curCat) return false;
    if (q && (p.repo + ' ' + p.description).toLowerCase().indexOf(q) === -1) return false;
    return true;
  }).sort(function (a, b) { return b.stars - a.stars; });
  if (!list.length) {
    document.getElementById('list').innerHTML = '<div class="empty">暂无项目</div>';
    return;
  }
  document.getElementById('list').innerHTML = list.map(function (p, i) {
    var h = '<div class="card"><div class="rank">' + (i + 1) + '</div><div style="flex:1;min-width:0">';
    h += '<h3><a href="' + esc(p.link) + '" target="_blank" rel="noopener">' + esc(p.repo) + '</a>' + (p.createdAt && (Date.now() - new Date(p.createdAt).getTime() < 24 * 3600 * 1000) ? ' <span class="badge new">✨ 新增</span>' : '') + '</h3>';
    h += '<p class="desc">' + esc(p.description) + '</p>';
    h += '<div class="meta"><span class="badge stars">★ ' + fmtStars(p.stars) + '</span>';
    if (p.growth) h += '<span class="badge growth">' + esc(p.growth) + '</span>';
    if (p.language) h += '<span class="badge">' + esc(p.language) + '</span>';
    h += '<span class="badge">' + esc(p.category) + '</span></div>';
    return h + '</div></div>';
  }).join('');
}
document.getElementById('q').addEventListener('input', renderList);
fetch('/api/projects').then(function (r) { return r.json(); }).then(function (d) {
  DATA = d;
  document.getElementById('total').textContent = d.projects.length;
  renderTabs(); renderList();
}).catch(function () {
  document.getElementById('list').innerHTML = '<div class="empty">数据加载失败，请刷新重试</div>';
});
</script>
</body>
</html>`;

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'GET' && url.pathname === '/api/projects') {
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
  console.log('github-hot-site listening on http://' + HOST + ':' + PORT);
});
