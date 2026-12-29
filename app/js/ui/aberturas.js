/* ============== ABA ABERTURAS ============== */
/* ============== ABA ABERTURAS (árvore, favoritos, navegação, treino) ============== */
let openingsRendered = false;
let openingFilter = 'all';
const FAV_KEY = 'clubeXadrez.favs';
let favs = new Set();
try{ favs = new Set(JSON.parse(localStorage.getItem(FAV_KEY) || '[]')); }catch(e){}
function saveFavs(){ try{ localStorage.setItem(FAV_KEY, JSON.stringify([...favs])); }catch(e){} }
function favKey(o){ return o.san.join(' '); }

function lineText(sans){
  let s = '';
  sans.forEach((m,i)=>{ if(i%2===0) s += (i?' ':'') + (i/2+1) + '.'; s += ' ' + localSan(m); });
  return s;
}
function fold(s){ return s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase(); }

const ox = {sel:null, ply:0, flip:false, expanded:new Set(), train:null, tok:0, kids:null, roots:null};
function oxInit(){
  const key = o=>o.san.join(' ');
  const order = {e4:0, d4:1, c4:2, Nf3:3};
  ox.kids = new Map();
  OPENING_LIST.forEach(o=>ox.kids.set(o.id, o.kids.slice().sort((a,b)=>key(OPENING_LIST[a]).localeCompare(key(OPENING_LIST[b])))));
  ox.roots = OPENING_LIST.filter(o=>o.parent===null).sort((a,b)=>{
    const oa = a.san[0] in order ? order[a.san[0]] : 9, ob = b.san[0] in order ? order[b.san[0]] : 9;
    return oa-ob || key(a).localeCompare(key(b));
  }).map(o=>o.id);
}
function oxMatch(o, q, f){
  if(f==='fav' && !favs.has(favKey(o))) return false;
  if(f!=='all' && f!=='fav' && o.cat!==f) return false;
  if(!q) return true;
  const hay = fold(o.name+' '+o.eco+' '+o.san.join(' ')+' '+lineText(o.san)+' '+o.desc);
  return q.split(/\s+/).every(w=>hay.includes(w));
}
function oxRenderTree(){
  const q = fold($('op-search').value.trim());
  const f = openingFilter;
  const filtering = !!q || f!=='all';
  let vis = null, match = null;
  if(filtering){
    match = new Set(OPENING_LIST.filter(o=>oxMatch(o,q,f)).map(o=>o.id));
    vis = new Set(match);
    for(const id of match){ let p = OPENING_LIST[id].parent; while(p!==null && !vis.has(p)){ vis.add(p); p = OPENING_LIST[p].parent; } }
  }
  $('op-count').textContent = filtering
    ? `${match.size} de ${OPENING_LIST.length} linhas`
    : `${OPENING_LIST.length} linhas · clique em ▸ para abrir uma variação`;
  const out = [];
  ox.roots.forEach(id=>{
    (function walk(id, depth){
      if(vis && !vis.has(id)) return;
      const o = OPENING_LIST[id];
      const kids = ox.kids.get(id).filter(k=>!vis || vis.has(k));
      const open = filtering ? true : ox.expanded.has(id);
      const isFav = favs.has(favKey(o));
      out.push(`<div class="tn${ox.sel===id?' sel':''}${filtering && !match.has(id)?' ctx':''}" data-id="${id}" style="padding-left:${6+depth*16}px">`
        + `<span class="tn-tg" data-tg="1">${kids.length ? (open?'▾':'▸') : '·'}</span>`
        + `<span class="tn-fav${isFav?' on':''}" data-fav="1" title="favoritar">${isFav?'★':'☆'}</span>`
        + `<span class="eco-badge">${o.eco}</span><span class="tn-name">${esc(o.name)}</span>`
        + `<span class="tn-n">${kids.length ? '+'+kids.length : ''}</span></div>`);
      if(open) kids.forEach(k=>walk(k, depth+1));
    })(id, 0);
  });
  $('opening-list').innerHTML = out.length ? out.join('') : '<div class="empty-state">nenhuma abertura encontrada.</div>';
}

/* tabuleiro da aba: posição após `ply` lances da linha (ou o estado do treino) */
function oxGameAt(o, ply){
  const g = new ChessGame(); let last = null;
  for(let i=0;i<ply;i++){ const m = sanToMove(g, o.san[i]); if(!m) break; g.makeMove(m); last = m; }
  return {g, last};
}
function oxSelectedOpening(){ return ox.sel===null ? null : OPENING_LIST[ox.sel]; }

function oxRenderBoard(){
  const o = oxSelectedOpening(); const el = $('ox-board');
  if(!o){ el.innerHTML=''; return; }
  const T = ox.train;
  let g, last;
  if(T){ g = ox.tg; last = T.last; } else { ({g, last} = oxGameAt(o, ox.ply)); }
  const flip = ox.flip;
  const legal = (T && T.sel) ? g.allLegalMoves(g.turn).filter(m=>m.from.row===T.sel.row && m.from.col===T.sel.col) : [];
  let h = '';
  for(let dr=0; dr<8; dr++) for(let dc=0; dc<8; dc++){
    const r = flip ? 7-dr : dr, c = flip ? 7-dc : dc;
    let cls = 'sq ' + (((r+c)%2===0) ? 'light' : 'dark');
    if(last && ((last.from.row===r&&last.from.col===c)||(last.to.row===r&&last.to.col===c))) cls += ' lastmove';
    if(T){
      if(T.sel && T.sel.row===r && T.sel.col===c) cls += ' selected';
      const t = legal.find(m=>m.to.row===r && m.to.col===c);
      if(t){ cls += ' legal'; if(g.board[r][c]) cls += ' capture'; }
      if(T.hint){
        if(T.hint.from.row===r && T.hint.from.col===c) cls += ' best-from';
        if(T.hint.to && T.hint.to.row===r && T.hint.to.col===c) cls += ' best-to';
      }
      if(T.wrong && T.wrong.row===r && T.wrong.col===c) cls += ' wrong';
    } else cls += ' nohover';
    const p = g.board[r][c];
    h += `<div class="${cls}" data-r="${r}" data-c="${c}">`
      + (p ? `<span class="piece">${glyph(p.color,p.type)}</span>` : '')
      + (dc===0 ? `<span class="lbl rank">${8-r}</span>` : '')
      + (dr===7 ? `<span class="lbl file">${'abcdefgh'[c]}</span>` : '')
      + `</div>`;
  }
  el.innerHTML = h;
}

function oxRenderDetail(){
  const o = oxSelectedOpening();
  const T = ox.train;
  const none = !o;
  ['ox-first','ox-prev','ox-next','ox-last','ox-play-w','ox-play-b','ox-train-w','ox-train-b','ox-fav'].forEach(id=>$(id).disabled = none);
  if(none){
    $('ox-eco').textContent = '—'; $('ox-name').textContent = 'selecione uma linha';
    $('ox-crumbs').innerHTML = ''; $('ox-moves').innerHTML = ''; $('ox-desc').textContent = ''; $('ox-plan').textContent = '';
    $('ox-kids').innerHTML = ''; $('ox-kids-label').style.display = 'none'; oxRenderBoard(); return;
  }
  $('ox-eco').textContent = o.eco;
  $('ox-name').textContent = o.name;
  const isFav = favs.has(favKey(o));
  $('ox-fav').textContent = isFav ? '★' : '☆'; $('ox-fav').classList.toggle('active', isFav);
  // trilha de pais
  const chain = []; for(let p=o.parent; p!==null; p=OPENING_LIST[p].parent) chain.unshift(p);
  $('ox-crumbs').innerHTML = chain.length
    ? chain.map(id=>`<a data-go="${id}">${esc(OPENING_LIST[id].name)}</a>`).join(' › ') + ' › ' + esc(o.name)
    : 'linha raiz';
  // lances (em treino só aparecem os já jogados)
  const shown = T ? T.ply : o.san.length;
  let mh = '';
  o.san.slice(0, shown).forEach((m,i)=>{
    if(i%2===0) mh += `<span class="n">${i/2+1}.</span>`;
    mh += `<span class="m${(!T && i+1===ox.ply)?' cur':''}" data-p="${i+1}">${esc(localSan(m))}</span> `;
  });
  $('ox-moves').innerHTML = mh || '<span class="n">posição inicial</span>';
  $('ox-desc').textContent = o.desc;
  $('ox-plan').innerHTML = o.plan ? `<b>plano:</b> ${esc(o.plan)}` : '';
  const kids = ox.kids.get(o.id);
  $('ox-kids-label').style.display = kids.length ? '' : 'none';
  $('ox-kids').innerHTML = kids.slice(0,16).map(id=>{ const k = OPENING_LIST[id];
    return `<button class="chip" data-go="${id}"><b>${esc(localSan(k.san[k.san.length-1]))}</b><span>${esc(k.name)}</span></button>`; }).join('')
    + (kids.length>16 ? `<span class="none-note">+${kids.length-16} na árvore</span>` : '');
  ['ox-first','ox-prev'].forEach(id=>$(id).disabled = !!T || ox.ply<=0);
  ['ox-next','ox-last'].forEach(id=>$(id).disabled = !!T || ox.ply>=o.san.length);
  $('ox-train-w').textContent = T && T.color==='w' ? 'reiniciar treino (brancas)' : 'treinar como brancas';
  $('ox-train-b').textContent = T && T.color==='b' ? 'reiniciar treino (pretas)' : 'treinar como pretas';
  oxRenderTrainBox();
  oxRenderBoard();
}

function oxRenderTrainBox(){
  const o = oxSelectedOpening(), T = ox.train, box = $('ox-train');
  if(!T){ box.style.display = 'none'; box.innerHTML = ''; return; }
  box.style.display = '';
  const total = o.san.length;
  const mine = T.color==='w' ? Math.ceil(total/2) : Math.floor(total/2);
  let h = `<div>modo treino · você joga de <b>${T.color==='w'?'brancas':'pretas'}</b></div>`;
  if(T.done){
    const clean = T.errors===0 && T.hints===0;
    h += `<div class="ok">linha completa${clean ? ' sem erros nem dicas.' : '.'}</div>`;
  } else {
    h += `<div class="${T.msgCls||''}">${T.msg || 'jogue o próximo lance da linha.'}</div>`;
  }
  h += `<div class="stat">lance ${Math.min(T.ply+1,total)}/${total} · seus lances: ${T.mine}/${mine} · erros: ${T.errors} · dicas: ${T.hints}</div>`;
  h += `<div class="row">`
     + (T.done ? '' : `<button class="btn" id="ox-hint">dica</button>`)
     + `<button class="btn" id="ox-train-reset">reiniciar</button><button class="btn" id="ox-train-exit">sair do treino</button></div>`;
  box.innerHTML = h;
}

function oxSelect(id, opts){
  opts = opts || {};
  ox.tok++; ox.train = null; ox.tg = null;
  ox.sel = id;
  ox.ply = OPENING_LIST[id].san.length;
  ox.flip = false;
  for(let p=OPENING_LIST[id].parent; p!==null; p=OPENING_LIST[p].parent) ox.expanded.add(p);
  oxRenderTree(); oxRenderDetail();
  if(opts.scroll!==false){ const row = $('opening-list').querySelector(`.tn[data-id="${id}"]`); if(row) row.scrollIntoView({block:'nearest'}); }
}
function oxGoto(ply){
  const o = oxSelectedOpening(); if(!o || ox.train) return;
  const prev = ox.ply;
  ox.ply = Math.max(0, Math.min(o.san.length, ply));
  if(ox.ply!==prev) playSanSound(o.san[ox.ply-1]);
  oxRenderDetail();
}

/* ---- modo treino ---- */
function oxStartTrain(color){
  const o = oxSelectedOpening(); if(!o) return;
  ox.tok++;
  ox.tg = new ChessGame();
  ox.train = {color, ply:0, mine:0, errors:0, hints:0, sel:null, hint:null, wrong:null, last:null, done:false, lock:false, msg:'', msgCls:''};
  ox.flip = color==='b';
  oxRenderDetail();
  if(color==='b') oxOpponentMove();
}
function oxApplyUci(uci){
  const g = ox.tg, T = ox.train;
  const m = g.allLegalMoves(g.turn).find(x=>moveToUci(x)===uci);
  if(!m) return false;
  g.makeMove(m); T.last = m; T.ply++; return true;
}
function oxCheckDone(){
  const o = oxSelectedOpening(), T = ox.train;
  if(T.ply>=o.san.length){ T.done = true; T.lock = true; T.sel = null; T.hint = null; T.msg = ''; }
  return T.done;
}
function oxOpponentMove(){
  const o = oxSelectedOpening(), T = ox.train, tok = ox.tok;
  T.lock = true; oxRenderDetail();
  setTimeout(()=>{
    if(tok!==ox.tok || !ox.train) return;
    if(oxApplyUci(o.ucis[T.ply])) playSanSound(o.san[T.ply-1], true);
    if(!oxCheckDone()){ T.lock = false; }
    oxRenderDetail();
  }, 420);
}
function oxUserTurn(){ const T = ox.train; return T && !T.done && !T.lock && ((T.ply%2===0) === (T.color==='w')); }
function oxSquareClick(r, c){
  const o = oxSelectedOpening(), T = ox.train, g = ox.tg;
  if(!T || !oxUserTurn()) return;
  const legal = g.allLegalMoves(g.turn);
  if(T.sel){
    const m = legal.find(x=>x.from.row===T.sel.row && x.from.col===T.sel.col && x.to.row===r && x.to.col===c);
    if(m){
      T.sel = null; T.hint = null;
      if(moveToUci(m)===o.ucis[T.ply]){
        g.makeMove(m); T.last = m; T.ply++; T.mine++; T.wrong = null;
        T.msg = 'certo.'; T.msgCls = 'ok';
        playSanSound(o.san[T.ply-1]);
        if(oxCheckDone()){ oxRenderDetail(); return; }
        oxRenderDetail(); oxOpponentMove();
      } else {
        T.errors++; T.wrong = {row:r, col:c};
        T.msg = `${esc(localSan(g.toAlgebraic(m, g.board[m.from.row][m.from.col], legal)))} não é o lance da linha. erros: ${T.errors}.`;
        T.msgCls = 'bad';
        const tok = ox.tok;
        oxRenderDetail();
        setTimeout(()=>{ if(tok===ox.tok && ox.train){ ox.train.wrong = null; oxRenderBoard(); } }, 700);
      }
      return;
    }
  }
  const p = g.board[r][c];
  T.sel = (p && p.color===T.color) ? {row:r, col:c} : null;
  oxRenderBoard();
}
function oxHint(){
  const o = oxSelectedOpening(), T = ox.train;
  if(!T || !oxUserTurn()) return;
  const u = o.ucis[T.ply], f = 'abcdefgh';
  const from = {row:8-(+u[1]), col:f.indexOf(u[0])}, to = {row:8-(+u[3]), col:f.indexOf(u[2])};
  T.hints++;
  if(!T.hint){ T.hint = {from, to:null}; T.msg = 'mova a peça marcada.'; T.msgCls = ''; }
  else { T.hint = {from, to}; T.msg = `lance da linha: <b>${esc(localSan(o.san[T.ply]))}</b>.`; T.msgCls = ''; }
  T.sel = null;
  oxRenderDetail();
}

/* ---- eventos ---- */
$('opening-list').addEventListener('click', e=>{
  const row = e.target.closest('.tn'); if(!row) return;
  const id = parseInt(row.dataset.id,10), o = OPENING_LIST[id];
  if(e.target.closest('[data-fav]')){
    const k = favKey(o); if(favs.has(k)) favs.delete(k); else favs.add(k);
    saveFavs(); oxRenderTree(); if(ox.sel===id) oxRenderDetail(); return;
  }
  if(e.target.closest('[data-tg]')){
    if(ox.kids.get(id).length){ if(ox.expanded.has(id)) ox.expanded.delete(id); else ox.expanded.add(id); oxRenderTree(); }
    return;
  }
  oxSelect(id, {scroll:false});
});
$('ox-detail').addEventListener('click', e=>{
  const go = e.target.closest('[data-go]'); if(go){ oxSelect(parseInt(go.dataset.go,10)); return; }
  const mv = e.target.closest('.m[data-p]'); if(mv){ oxGoto(parseInt(mv.dataset.p,10)); return; }
  const sq = e.target.closest('#ox-board .sq'); if(sq){ oxSquareClick(+sq.dataset.r, +sq.dataset.c); return; }
  if(e.target.id==='ox-hint') oxHint();
  else if(e.target.id==='ox-train-reset'){ if(ox.train) oxStartTrain(ox.train.color); }
  else if(e.target.id==='ox-train-exit'){ const o = oxSelectedOpening(); ox.tok++; ox.train = null; ox.tg = null; ox.flip = false; ox.ply = o.san.length; oxRenderDetail(); }
});
$('ox-first').addEventListener('click', ()=>oxGoto(0));
$('ox-prev').addEventListener('click', ()=>oxGoto(ox.ply-1));
$('ox-next').addEventListener('click', ()=>oxGoto(ox.ply+1));
$('ox-last').addEventListener('click', ()=>oxGoto(1e9));
$('ox-flip').addEventListener('click', ()=>{ ox.flip = !ox.flip; oxRenderBoard(); });
$('ox-fav').addEventListener('click', ()=>{
  const o = oxSelectedOpening(); if(!o) return;
  const k = favKey(o); if(favs.has(k)) favs.delete(k); else favs.add(k);
  saveFavs(); oxRenderTree(); oxRenderDetail();
});
function oxPlay(color){
  const o = oxSelectedOpening(); if(!o) return;
  const n = (!ox.train && ox.ply>0) ? ox.ply : o.san.length;
  loadLine(o.san.slice(0, n), color);
}
$('ox-play-w').addEventListener('click', ()=>oxPlay('w'));
$('ox-play-b').addEventListener('click', ()=>oxPlay('b'));
$('ox-train-w').addEventListener('click', ()=>oxStartTrain('w'));
$('ox-train-b').addEventListener('click', ()=>oxStartTrain('b'));
$('op-search').addEventListener('input', oxRenderTree);
$('op-filters').addEventListener('click', e=>{
  const b = e.target.closest('button[data-f]'); if(!b) return;
  openingFilter = b.dataset.f;
  document.querySelectorAll('#op-filters .btn').forEach(x=>x.classList.toggle('active', x===b));
  oxRenderTree();
});
function renderOpeningsTab(){
  if(!ox.kids) oxInit();
  if(ox.sel===null){ ox.sel = ox.roots[0]; ox.ply = OPENING_LIST[ox.sel].san.length; }
  $('ox-intro-text').textContent = `${OPENING_LIST.length} linhas organizadas em árvore (cada variação nasce da linha-mãe). busque por nome, eco ou lances, marque favoritas, navegue lance a lance e treine: o app confere seus lances contra a linha.`;
  oxRenderTree(); oxRenderDetail();
}

function switchTab(name){
  document.querySelectorAll('.tab-btn').forEach(b=>b.classList.toggle('active', b.dataset.tab===name));
  document.querySelectorAll('.tab-panel').forEach(p=>p.classList.toggle('active', p.id==='tab-'+name));
  if(name==='aberturas' && !openingsRendered){ renderOpeningsTab(); openingsRendered = true; }
  if(name==='partidas'){ if(rv.open) rvRenderAll(); else renderGamesTab(); }
  if(name==='erros') trRenderTab();
}
document.querySelectorAll('.tab-btn').forEach(b=>b.addEventListener('click', ()=>switchTab(b.dataset.tab)));

