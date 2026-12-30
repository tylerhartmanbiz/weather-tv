const https = require('https'), fs = require('fs'), path = require('path');
// The made-up internet for the test device: the app's own files (docs/), a small TV database, and a
// made-up video website. The real settings and website are never used.
const DOCS = __dirname + '/../docs/', movie = fs.readFileSync(__dirname + '/movie.mp4'), ad = fs.readFileSync(__dirname + '/ad.mp4');
let started = new Date().toUTCString();
const log = s => fs.appendFileSync(__dirname + '/log', `${(Date.now() / 1000).toFixed(2)} ${s}\n`);
const opt = () => { try { return JSON.parse(fs.readFileSync(__dirname + '/opt.json')); } catch (e) { return {}; } };
const W = ms => new Promise(r => setTimeout(r, ms));
const eps = [1, 2, 3, 4, 5].map(n => ({ season: 1, number: n, name: 'Episode ' + n, airdate: '2010-01-0' + n, runtime: 60, summary: 'Something happens in episode ' + n, image: { medium: `https://static.tvmaze.com/ep${n}.jpg` } }));
const show = { id: 1, name: 'Test Show', summary: 'A show about testing things.', genres: ['Drama'], rating: { average: 8.1 }, image: { original: 'https://static.tvmaze.com/poster.jpg' }, _embedded: { episodes: eps, cast: [], seasons: [{ number: 1, premiereDate: '2010-01-01' }] } };
const REP = `const R=(m)=>{new Image().src='https://cdn.example.net/report?m='+encodeURIComponent(m)+'&t='+Date.now()};`;
const embed = q => `<!doctype html><html><head><title>site</title></head><body style="margin:0;background:#a02020;color:#fff"><h1>RAW WEBSITE</h1><script>${REP}R('site page, nav='+(typeof window.scrollBy)+' '+String(window.scrollBy).slice(0,40)+' size '+innerWidth+'x'+innerHeight)</script><iframe src="https://player.example.org/p?${q}" allow="autoplay; fullscreen" style="position:absolute;inset:0;width:100%;height:100%;border:0"></iframe></body></html>`;
const player = (late, kind) => `<!doctype html><html><body style="margin:0;background:#202080;color:#fff"><div id=box style="position:relative;width:100vw;height:100vh"></div><script>${REP}
R('player loaded; visibility '+document.visibilityState);
setTimeout(()=>{const b=document.createElement('div');b.id='big';b.textContent='PLAY';b.style.cssText='position:absolute;left:40%;top:35%;width:20%;height:30%;background:#555';box.append(b);R('play button there');
b.onclick=()=>{R('CLICK received');b.remove();const v=document.createElement('video');v.id='vid';v.src='/stream';v.style.cssText='width:100%;height:100%';box.append(v);
const K='${kind}';if(K==='inf')Object.defineProperty(v,'duration',{get:()=>Infinity});if(K==='fight')v.addEventListener('pause',()=>setTimeout(()=>v.play(),120));if(K==='unmute')v.addEventListener('playing',()=>{v.muted=false});for(const t of ['play','pause','playing','error','loadedmetadata','volumechange'])v.addEventListener(t,()=>R('video '+t+' at '+v.currentTime.toFixed(2)+' muted '+v.muted+(v.error?' '+v.error.message:'')));
v.onclick=()=>v.paused?v.play():v.pause();const go=()=>v.play().catch(e=>R('play refused '+e.name));if(K==='ad'){const a=document.createElement('video');a.src='/ad';a.style.cssText='position:absolute;inset:0;width:100%;height:100%';box.append(a);a.play();a.onplaying=()=>R('AD playing');a.onended=()=>{R('AD over');a.remove();go()}}else go();let n=0;setInterval(()=>{if(n++<200)R('t='+v.currentTime.toFixed(1)+(v.paused?' paused':' PLAYING'))},2000)}},${late});</script></body></html>`;
https.createServer({ key: fs.readFileSync(__dirname + '/srv.key'), cert: fs.readFileSync(__dirname + '/srv.pem') }, async (q, r) => {
  const u = new URL('https://' + q.headers.host + q.url), h = u.hostname, p = u.pathname, o = opt();
  const send = (b, t, c = 200, x = {}) => { r.writeHead(c, { 'Content-Type': t, 'Access-Control-Allow-Origin': '*', 'Content-Length': Buffer.byteLength(b), ...x }); r.end(b); };
  if (h === 'cdn.example.net') { log('   PAGE: ' + u.searchParams.get('m')); return send('', 'image/gif'); }
  log(`${h.split('.')[0]} ${p.slice(0, 60)}`);
  if (h === 'tylerhartmanbiz.github.io') { const f = p.replace('/weather-tv/', '') || 'index.html';
    if (f.startsWith('config')) return send(JSON.stringify({ openUrl: 'https://site.example.com/m/{imdb_id}', openUrlTv: 'https://site.example.com/t?id={imdb_id}&s={season}&e={episode}' }), 'application/json');
    const F = path.join(DOCS, f); if (f.includes('..') || !fs.existsSync(F) || fs.statSync(F).isDirectory()) return send('nope', 'text/plain', 404);
    if (/^browse(\.json|\/)/.test(f)) { const j = JSON.parse(fs.readFileSync(F)); const tv = x => { x.items = x.items.filter(i => i.isTv); return x; }; if (j.rows) j.rows.forEach(tv); else if (j.items) tv(j); return send(JSON.stringify(j), 'application/json'); }
    return send(fs.readFileSync(F), { html: 'text/html', js: 'application/javascript', json: 'application/json' }[f.split('.').pop()] || 'application/octet-stream', 200, { 'Last-Modified': o.version || started }); }
  if (h === 'api.tvmaze.com') { await W(o.api || 300); return send(JSON.stringify(p.includes('images') ? [{ type: 'background', main: true, resolutions: { original: { url: 'https://static.tvmaze.com/bg.jpg' } } }] : p.includes('lookup') ? { id: 1 } : show), 'application/json'); }
  if (h === 'static.tvmaze.com' || h === 'm.media-amazon.com') { const f = __dirname + (p.includes('bg') ? '/bg.jpg' : p.includes('/ep') ? '/ep.jpg' : '/poster.jpg'); return send(fs.readFileSync(f), 'image/jpeg'); }
  if (h === 'site.example.com') { await W(o.site || 800); return send(embed(u.search.slice(1)), 'text/html'); }
  if (h === 'player.example.org') { if (p === '/p') { await W(600); return send(player(o.late || 500, o.kind || ''), 'text/html'); }
    if (p === '/ad') return send(ad, 'video/mp4');
    if (p === '/stream') { const m = /bytes=(\d+)-(\d*)/.exec(q.headers.range || 'bytes=0-'), a = +m[1], z = Math.min(movie.length - 1, m[2] ? +m[2] : 1e12); return send(movie.subarray(a, z + 1), 'video/mp4', 206, { 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${a}-${z}/${movie.length}` }); } }
  send('', 'text/plain', 404);
}).listen(8443, () => console.log('https up'));
