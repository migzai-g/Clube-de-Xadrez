/* ============== HISTÓRICO E REVISÃO DE PARTIDAS (interface) ==============
   Só desenha: lê GameHistory (partidas salvas) e GameAnalysis (relatório por lance) e mostra.
   Nenhuma nota, classe ou avaliação é calculada aqui — tudo vem de rep.plies[i] / rep.summary.
   Telas: lista com filtros (#gm-*) e revisão estilo "Game Review" (#rv-*), na aba "partidas". */
/*@@GAMES-UI-START@@*/
const RV_CLS_LABEL = {melhor:'Melhor lance', excelente:'Excelente', bom:'Bom', imprecisao:'Imprecisão', erro:'Erro', capivarada:'Capivarada'};
const RV_TERM = {checkmate:'xeque-mate', resign:'desistência', stalemate:'afogamento', threefold:'repetição tripla', fifty:'regra dos 50 lances', insufficient:'material insuficiente', timeout:'tempo esgotado'};
/* selo de cada lance: texto curto (!!, ?, …) ou SVG; brilhante/grande/forçado reaproveitam SPECIAL_SYMBOLS do engine */
const RV_SYMBOL = {brilhante:SPECIAL_SYMBOLS.brilhante, grande:SPECIAL_SYMBOLS.grande, forcado:SPECIAL_SYMBOLS.forcado, imprecisao:'?!', erro:'?', capivarada:'??'};
const RV_SVG = {
  melhor:'<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 .9l1.5 3.2 3.5.4-2.6 2.4.7 3.5L6 8.7 2.9 10.4l.7-3.5L1 4.5l3.5-.4z" fill="currentColor"/></svg>',
  excelente:'<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.3 6.3l2.6 2.6 4.9-5.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  bom:'<svg viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="6" r="2.2" fill="currentColor"/></svg>',
  livro:'<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 3.2C5 2.3 3.5 2 1.8 2v6.5c1.7 0 3.2.3 4.2 1.2 1-.9 2.5-1.2 4.2-1.2V2C8.5 2 7 2.3 6 3.2zM6 3.2v6.5" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>'
};
const RV_COLOR = {brilhante:'#ffffff', grande:'#e0e0e0', livro:'#b0b0b0', forcado:'#909090', melhor:'#d0d0d0', excelente:'#c0c0c0', bom:'#a0a0a0', imprecisao:'#707070', erro:'#404040', capivarada:'#000000'};
const GM_PAGE = 40;

const pt1 = n => n.toLocaleString('pt-BR', {minimumFractionDigits:1, maximumFractionDigits:1});
const gmFmtDate = iso => { const d = new Date(iso); return isNaN(d) ? '—' : d.toLocaleString('pt-BR', {day:'2-digit', month:'2-digit', year:'numeric', hour:'2-digit', minute:'2-digit'}).replace(',', ''); };
function gmFmtDur(ms){
  if(!ms || ms < 1000) return '—';
  const s = Math.round(ms/1000);
  if(s < 60) return s + ' s';
  const m = Math.floor(s/60);
  if(m < 60) return `${m} min ${String(s%60).padStart(2,'0')} s`;
  return `${Math.floor(m/60)} h ${String(m%60).padStart(2,'0')} min`;
}
const gmResultText = tok => tok==='1/2-1/2' ? '½-½' : (tok||'*');

/* ---- ponto de vista do jogador: vs bot = quem joga; 2 jogadores = Jogador 1 (brancas) ---- */
function gmMe(g){ return g.playerColor || (g.black==='Jogador' ? 'b' : 'w'); }
function gmOutcome(g){
  if(g.result==='1/2-1/2') return 'draw';
  const me = gmMe(g);
  if(g.result==='1-0') return me==='w' ? 'win' : 'loss';
  if(g.result==='0-1') return me==='b' ? 'win' : 'loss';
  return 'none';
}
const GM_OUT = {win:{l:'v', t:'vitória'}, loss:{l:'d', t:'derrota'}, draw:{l:'e', t:'empate'}, none:{l:'–', t:'sem resultado'}};
const gmModeKey = g => g.mode==='self' ? 'self' : 'bot';
function gmModeLabel(g){
  const m = g.mode==='self' ? '2 jogadores' : 'vs bot';
  return (g.timeControl && g.timeControl!=='none') ? `${m} · ${g.timeControl}` : m;
}
const GM = {res:'all', mode:'all', shown:GM_PAGE, confirm:null, timer:null, note:''};

/* ============ LISTA ============ */
function renderGamesTab(){
  rvShow(false);
  const all = GameHistory.list();
  const byMode = all.filter(g=>GM.mode==='all' || gmModeKey(g)===GM.mode);
  const byRes = all.filter(g=>GM.res==='all' || gmOutcome(g)===GM.res);
  document.querySelectorAll('#gm-filters [data-res]').forEach(b=>{
    const k = b.dataset.res;
    b.classList.toggle('active', GM.res===k);
    b.querySelector('i').textContent = k==='all' ? byMode.length : byMode.filter(g=>gmOutcome(g)===k).length;
  });
  document.querySelectorAll('#gm-filters [data-mode]').forEach(b=>{
    const k = b.dataset.mode;
    b.classList.toggle('active', GM.mode===k);
    b.querySelector('i').textContent = k==='all' ? byRes.length : byRes.filter(g=>gmModeKey(g)===k).length;
  });
  const n = k => all.filter(g=>gmOutcome(g)===k).length;
  const hasSelf = all.some(g=>g.mode==='self');
  $('gm-intro-text').textContent = all.length
    ? `${all.length} ${all.length===1?'partida':'partidas'} · ${n('win')} ${n('win')===1?'vitória':'vitórias'} · ${n('loss')} ${n('loss')===1?'derrota':'derrotas'} · ${n('draw')} ${n('draw')===1?'empate':'empates'}. clique numa partida para revisar lance a lance, com avaliação, precisão e classificação de cada lance.${hasSelf ? ' nas partidas de 2 jogadores, vitória e derrota são do jogador 1 (brancas).' : ''}`
    : 'toda partida concluída (mate, empate ou desistência) fica salva aqui. clique numa partida para revisar lance a lance, com avaliação, precisão e classificação de cada lance.';
  $('gm-note').textContent = GM.note; GM.note = '';

  const rows = all.filter(g=>(GM.res==='all' || gmOutcome(g)===GM.res) && (GM.mode==='all' || gmModeKey(g)===GM.mode));
  const list = $('gm-list');
  if(!all.length){
    list.innerHTML = `<div class="gm-empty">nenhuma partida concluída ainda.<br>termine uma partida na aba jogar e ela aparece aqui.<br><button class="btn-main" type="button" data-go="jogar">ir para jogar</button></div>`;
    return;
  }
  if(!rows.length){
    list.innerHTML = `<div class="gm-empty">nenhuma partida com esses filtros.<br><button class="btn-main ghost" type="button" data-go="clear">limpar filtros</button></div>`;
    return;
  }
  const reps = GameAnalysis._read();                       // uma leitura só, para marcar as partidas já analisadas
  const shown = rows.slice(0, GM.shown);
  let html = `<div class="gm-table"><div class="gm-head"><span></span><span>adversário</span><span>desfecho</span><span>data</span><span>tempo</span><span>lances</span><span>precisão</span><span></span></div>`;
  for(const g of shown){
    const o = gmOutcome(g), me = gmMe(g), self = g.mode==='self';
    const rep = reps[g.id] && reps[g.id].v===ANALYSIS_VERSION ? reps[g.id] : null;
    const acc = rep ? rep.summary[me==='w' ? 'white' : 'black'].accuracy : null;
    const ask = GM.confirm===g.id;
    html += `<div class="gm-row" role="button" tabindex="0" data-id="${esc(g.id)}" aria-label="revisar partida contra ${esc(self ? g.black : (me==='w' ? g.black : g.white))}">
      <span class="gm-res ${o}" title="${GM_OUT[o].t}">${GM_OUT[o].l}</span>
      <span class="gm-opp"><b>${esc(self ? `${g.white} × ${g.black}` : (me==='w' ? g.black : g.white))}</b><small>${self ? '2 jogadores' : `você de ${me==='w'?'brancas':'pretas'} · vs bot`}${g.timeControl && g.timeControl!=='none' ? ' · '+esc(g.timeControl) : ''}</small></span>
      <span class="gm-term">${gmResultText(g.result)} · ${RV_TERM[g.termination] || esc(g.termination||'')}</span>
      <span class="gm-date">${gmFmtDate(g.date)}</span>
      <span class="gm-dur" title="${g.timeControl && g.timeControl!=='none' ? esc(g.timeControl) : 'sem relógio'}">${gmFmtDur(g.durationMs)}</span>
      <span class="gm-ply">${Math.ceil(g.plies/2)}</span>
      <span class="gm-acc${acc==null?' off':''}" title="${acc==null?'ainda não analisada':'sua precisão média'}">${acc==null ? '—' : pt1(acc)+'%'}</span>
      <button class="gm-del${ask?' ask':''}" type="button" data-id="${esc(g.id)}" title="apagar partida">${ask ? 'apagar?' : '×'}</button>
    </div>`;
  }
  html += '</div>';
  if(rows.length > shown.length) html += `<button class="btn gm-more" id="gm-more" type="button">mostrar mais (${rows.length - shown.length})</button>`;
  list.innerHTML = html;
}

function gmDelete(id){
  if(GM.confirm !== id){
    GM.confirm = id; clearTimeout(GM.timer);
    GM.timer = setTimeout(()=>{ GM.confirm = null; if(!rv.open && $('tab-partidas').classList.contains('active')) renderGamesTab(); }, 3000);
  } else {
    clearTimeout(GM.timer); GM.confirm = null;
    GameHistory.remove(id); GameAnalysis.remove(id);
  }
  renderGamesTab();
}

$('gm-filters').addEventListener('click', e=>{
  const b = e.target.closest('.btn'); if(!b) return;
  if(b.dataset.res) GM.res = b.dataset.res;
  if(b.dataset.mode) GM.mode = b.dataset.mode;
  GM.shown = GM_PAGE;
  renderGamesTab();
});
$('gm-list').addEventListener('click', e=>{
  const go = e.target.closest('[data-go]');
  if(go){
    if(go.dataset.go==='jogar') switchTab('jogar');
    else { GM.res = 'all'; GM.mode = 'all'; renderGamesTab(); }
    return;
  }
  if(e.target.closest('#gm-more')){ GM.shown += GM_PAGE; renderGamesTab(); return; }
  const del = e.target.closest('.gm-del');
  if(del){ e.stopPropagation(); gmDelete(del.dataset.id); return; }
  const row = e.target.closest('.gm-row');
  if(row) rvOpen(row.dataset.id);
});
$('gm-list').addEventListener('keydown', e=>{
  if((e.key==='Enter' || e.key===' ') && e.target.classList && e.target.classList.contains('gm-row')){ e.preventDefault(); rvOpen(e.target.dataset.id); }
});

/* ============ REVISÃO ============ */
const rv = {open:false, id:null, rec:null, fens:[], ply:0, flip:false, rep:null, err:null};
let rvJob = null;      // análise iniciada por esta tela: {id, done, total}

function rvShow(open){
  rv.open = open;
  $('gm-list-view').hidden = open;
  $('rv-view').hidden = !open;
}
/* posições: usa as salvas no registro; se faltarem, refaz a partir do FEN inicial e dos lances */
function rvFens(rec){
  if(Array.isArray(rec.positions) && rec.positions.length===rec.moves.length+1) return rec.positions;
  const g = gameFromFEN(rec.startFen), out = [g.toFEN()];
  for(const m of rec.moves){ g.makeMove(findMoveByUci(g, m.uci)); out.push(g.toFEN()); }
  return out;
}
function rvPlyInfo(i){        // i = índice (0-based) do lance: cor e número do lance na notação
  const st = rv.rec.startFen.split(/\s+/), off = (st[1]==='b') ? 1 : 0, start = parseInt(st[5],10) || 1;
  return {color: (i+off)%2===0 ? 'w' : 'b', num: start + Math.floor((i+off)/2)};
}
const rvMoveTag = (i, color) => `${rvPlyInfo(i).num}${(color || rvPlyInfo(i).color)==='w' ? '.' : '...'}`;
const rvKey = p => p.special || p.cls;                   // selo mostrado: classificação especial, senão a classe por perda
function rvIcon(key, extra){
  const inner = RV_SVG[key] || esc(RV_SYMBOL[key] || '');
  return `<span class="ic ic-${key}${extra ? ' '+extra : ''}" title="${esc(SPECIAL_LABELS[key] || RV_CLS_LABEL[key] || key)}">${inner}</span>`;
}
function rvFmtEval(cp, mate){
  if(mate!=null) return (mate>0 ? '+M' : '−M') + Math.abs(mate);
  const v = Math.round(cp/10)/10;
  return (v>0 ? '+' : '') + (v===0 ? '0.0' : v.toFixed(1));
}
/* avaliação (das brancas) depois de i meios-lances; i=0 = posição inicial */
function rvEvalAt(i){
  const P = rv.rep.plies, N = rv.rec.moves.length;
  if(i===N && rv.rec.termination==='checkmate'){
    const white = rv.rec.result==='1-0';
    return {cp: white ? 10000 : -10000, mate:null, final:true};
  }
  if(i===0) return {cp:P[0].evalBefore, mate:P[0].mateBefore};
  return {cp:P[i-1].evalAfter, mate:P[i-1].mateAfter};
}

function rvOpen(id){
  const rec = GameHistory.get(id);
  let fens = null;
  try{ if(rec && rec.moves && rec.moves.length) fens = rvFens(rec); }catch(e){ fens = null; }
  if(!fens){ GM.note = 'não foi possível abrir essa partida: o registro está incompleto.'; renderGamesTab(); return; }
  Object.assign(rv, {id, rec, fens, ply:0, flip:gmMe(rec)==='b', rep:null, err:null});
  rvShow(true);
  rvLoadAnalysis(false);
  rvRenderAll();
  window.scrollTo(0, 0);
}
function rvClose(){ rv.id = null; rv.rec = null; renderGamesTab(); }

/* usa o relatório em cache; senão pede a análise ao GameAnalysis (Web Worker) e acompanha o progresso */
function rvLoadAnalysis(force){
  const id = rv.id, rec = rv.rec;
  rv.err = null;
  if(!force){
    const c = GameAnalysis.get(id);
    if(c && c.movesKey===rec.moves.map(m=>m.uci).join(' ')){ rv.rep = c; return; }
  }
  rv.rep = null;
  if(rvJob && rvJob.id===id) return;                                   // já está rodando: só acompanha
  if(GameAnalysis._job && GameAnalysis._job.id!==id) GameAnalysis.cancel();   // uma análise por vez
  const job = rvJob = {id, done:0, total:rec.moves.length};
  GameAnalysis.run(id, {force, onProgress:(d,t)=>{ job.done = d; job.total = t; if(rv.open && rv.id===id) rvRenderProgress(); }})
    .then(rep=>{
      if(rvJob===job) rvJob = null;
      if(rv.open && rv.id===id){ rv.rep = rep; rvRenderAll(); }
      else if(!rv.open && $('tab-partidas').classList.contains('active')) renderGamesTab();
    })
    .catch(err=>{
      if(rvJob===job) rvJob = null;
      if(rv.open && rv.id===id){ rv.err = (err && err.message) || 'falha na análise'; rvRenderAll(); }
    });
}

function rvRenderAll(){
  const rec = rv.rec;
  $('rv-title').textContent = `${rec.white} vs ${rec.black}`;
  $('rv-sub').textContent = [gmFmtDate(rec.date), `${gmResultText(rec.result)} ${RV_TERM[rec.termination] || ''}`.trim(), gmModeLabel(rec), gmFmtDur(rec.durationMs)].filter(x=>x && x!=='—').join(' · ');
  const busy = !!(rvJob && rvJob.id===rv.id);
  const b = $('rv-reanalyze');
  b.textContent = rv.rep ? 'reanalisar' : 'analisar';
  b.disabled = busy;
  rvRenderPlayers(); rvRenderAcc(); rvRenderGraph(); rvRenderMoves(); rvRenderStats(); rvRenderHl(); rvRenderPly(); rvRenderTrainBtn();
}

function rvRenderPlayers(){
  const bottom = rv.flip ? 'b' : 'w', top = bottom==='w' ? 'b' : 'w';
  const me = gmMe(rv.rec), self = rv.rec.mode==='self';
  const bar = c => {
    const name = c==='w' ? rv.rec.white : rv.rec.black;
    const acc = rv.rep ? rv.rep.summary[c==='w' ? 'white' : 'black'].accuracy : null;
    return `${glyph(c,'k')}<span class="nm">${esc(name)}</span>${(!self && c===me) ? '<span class="me">você</span>' : ''}${acc==null ? '' : `<span class="ac">precisão ${pt1(acc)}%</span>`}`;
  };
  $('rv-ptop').innerHTML = bar(top);
  $('rv-pbot').innerHTML = bar(bottom);
}

function rvRenderAcc(){
  const box = $('rv-acc');
  if(rv.rep){
    const s = rv.rep.summary;
    const one = (c, side) => `<div class="rv-acc-box"><div class="rv-acc-name">${glyph(c,'k')}<span>${esc(side.name)}</span></div><div class="rv-acc-num">${side.accuracy==null ? '—' : pt1(side.accuracy)}<small>%</small></div><div class="rv-acc-sub">${side.moves} ${side.moves===1?'lance':'lances'}</div></div>`;
    box.innerHTML = `<div class="rv-acc">${one('w', s.white)}${one('b', s.black)}</div><div class="rv-note">média da precisão de cada lance, calculada ${rv.rep.engine==='stockfish-19' ? 'pelo Stockfish 19 · prof '+rv.rep.depth : 'pelo motor do app (profundidade '+rv.rep.depth+')'}.</div>`;
  } else if(rvJob && rvJob.id===rv.id){
    box.innerHTML = `<div class="rv-note" style="margin-top:0" id="rv-prog-text"></div><div class="rv-prog"><div id="rv-prog-fill"></div></div><button class="btn" id="rv-cancel" type="button">cancelar análise</button>`;
    rvRenderProgress();
  } else if(rv.err){
    box.innerHTML = `<div class="rv-note" style="margin-top:0">${esc(rv.err)}.</div><div class="rv-note">o tabuleiro continua navegável. use “analisar” para tentar de novo.</div>`;
  } else {
    box.innerHTML = `<div class="rv-note" style="margin-top:0">esta partida ainda não foi analisada. use “analisar” para ver precisão, avaliação e a classificação de cada lance.</div>`;
  }
}
function rvRenderProgress(){
  if(!rvJob) return;
  const t = $('rv-prog-text'), f = $('rv-prog-fill');
  if(t) t.textContent = `analisando… ${rvJob.done}/${rvJob.total} lances (o tabuleiro já pode ser navegado)`;
  if(f) f.style.width = (rvJob.total ? rvJob.done/rvJob.total*100 : 0) + '%';
}

/* ---- tabuleiro, avaliação e seta do melhor lance (posição depois do lance selecionado) ---- */
function rvRenderBoard(){
  const i = rv.ply, g = gameFromFEN(rv.fens[i]);
  const f = 'abcdefgh';
  const uci = i>0 ? rv.rec.moves[i-1].uci : null;
  const from = uci ? {r:8-(+uci[1]), c:f.indexOf(uci[0])} : null, to = uci ? {r:8-(+uci[3]), c:f.indexOf(uci[2])} : null;
  const chk = g.isInCheck(g.turn) ? g.findKing(g.turn) : null;
  const p = (rv.rep && i>0) ? rv.rep.plies[i-1] : null;
  let html = '';
  for(let dr=0; dr<8; dr++) for(let dc=0; dc<8; dc++){
    const r = rv.flip ? 7-dr : dr, c = rv.flip ? 7-dc : dc;
    let cls = 'sq nohover ' + (((r+c)%2===0) ? 'light' : 'dark');
    if(from && ((from.r===r && from.c===c) || (to.r===r && to.c===c))) cls += ' lastmove';
    if(chk && chk.row===r && chk.col===c) cls += ' check';
    const pc = g.board[r][c];
    html += `<div class="${cls}">${pc ? `<span class="piece">${glyph(pc.color, pc.type)}</span>` : ''}`
      + (dc===0 ? `<span class="lbl rank">${8-r}</span>` : '') + (dr===7 ? `<span class="lbl file">${f[c]}</span>` : '')
      + ((p && to.r===r && to.c===c) ? rvIcon(rvKey(p), 'bdg') : '') + '</div>';
  }
  $('rv-board').innerHTML = html;

  /* seta: o melhor lance, quando o jogado foi uma imprecisão, erro ou capivarada */
  let arrow = '';
  if(p && ['imprecisao','erro','capivarada'].includes(p.cls) && p.bestUci && p.bestUci!==uci){
    const b = p.bestUci, X = c => (rv.flip ? 7-c : c) + .5, Y = r => (rv.flip ? 7-r : r) + .5;
    const x1 = X(f.indexOf(b[0])), y1 = Y(8-(+b[1])), x2 = X(f.indexOf(b[2])), y2 = Y(8-(+b[3]));
    const dx = x2-x1, dy = y2-y1, len = Math.hypot(dx, dy) || 1, ux = dx/len, uy = dy/len, hl = .42, hw = .26;
    const bx = x2 - ux*hl, by = y2 - uy*hl;
    arrow = `<g opacity=".82" fill="#808080" stroke="#808080"><line x1="${x1}" y1="${y1}" x2="${bx}" y2="${by}" stroke-width=".17" stroke-linecap="round"/>`
      + `<polygon stroke="none" points="${x2},${y2} ${bx - uy*hw},${by + ux*hw} ${bx + uy*hw},${by - ux*hw}"/></g>`;
  }
  $('rv-arrows').innerHTML = arrow;
}
function rvRenderEvalBar(){
  const bar = $('rv-evalbar'), wh = $('rv-evalwhite'), lab = $('rv-evallabel');
  bar.classList.toggle('flip', rv.flip);
  if(!rv.rep){ wh.style.height = '50%'; lab.textContent = ''; return; }
  const e = rvEvalAt(rv.ply);
  wh.style.height = Math.max(1, Math.min(99, winPct(e.cp))) + '%';
  lab.textContent = e.final ? 'mate' : rvFmtEval(e.cp, e.mate);
  const atBottom = (e.cp >= 0) === !rv.flip;          // o rótulo fica dentro do lado que está melhor
  lab.style.top = atBottom ? 'auto' : '3px'; lab.style.bottom = atBottom ? '3px' : 'auto';
  lab.style.color = e.cp >= 0 ? '#000000' : '#ffffff';
}

/* ---- gráfico de avaliação: área clara = vantagem das brancas; clique/arraste para navegar ---- */
const RV_GW = 600, RV_GH = 110;
function rvGx(i){ const N = rv.rec.moves.length; return N ? i/N*RV_GW : 0; }
function rvGy(i){ return RV_GH - Math.max(.5, Math.min(99.5, winPct(rvEvalAt(i).cp)))/100*RV_GH; }
function rvRenderGraph(){
  const wrap = $('rv-graph-wrap');
  if(!rv.rep){
    wrap.innerHTML = `<div class="none-note">${rvJob && rvJob.id===rv.id ? 'a curva aparece quando a análise terminar.' : 'sem análise ainda.'}</div>`;
    return;
  }
  const N = rv.rec.moves.length, P = rv.rep.plies;
  let line = '', dots = '';
  for(let i=0; i<=N; i++) line += `${i?'L':'M'}${rvGx(i).toFixed(1)},${rvGy(i).toFixed(1)} `;
  for(let i=1; i<=N; i++){
    const p = P[i-1], k = (p.special==='brilhante' || p.special==='grande') ? p.special : ((p.cls==='erro' || p.cls==='capivarada') ? p.cls : null);
    if(k) dots += `<circle cx="${rvGx(i).toFixed(1)}" cy="${rvGy(i).toFixed(1)}" r="3.6" fill="${RV_COLOR[k]}" stroke="#000000" stroke-width="1.2"/>`;
  }
  wrap.innerHTML = `<svg class="rv-graph" id="rv-graph" viewBox="0 0 ${RV_GW} ${RV_GH}" role="img" aria-label="gráfico de avaliação da partida">
      <path d="${line} L${RV_GW},${RV_GH} L0,${RV_GH} Z" fill="#ffffff" fill-opacity=".82"/>
      <path d="${line}" fill="none" stroke="#ffffff" stroke-width="1.4" stroke-linejoin="round"/>
      <line x1="0" y1="${RV_GH/2}" x2="${RV_GW}" y2="${RV_GH/2}" stroke="#808080" stroke-opacity=".55" stroke-dasharray="4 4"/>
      ${dots}
      <line id="rv-gl" x1="0" y1="0" x2="0" y2="${RV_GH}" stroke="#808080" stroke-width="1.5"/>
      <circle id="rv-gd" r="4.2" cx="0" cy="0" fill="#808080" stroke="#000000" stroke-width="1.2"/>
    </svg>
    <div class="rv-legend"><span><i style="background:#ffffff"></i>vantagem das brancas</span><span><i style="background:${RV_COLOR.brilhante}"></i>brilhante</span><span><i style="background:${RV_COLOR.grande}"></i>melhor lance</span><span><i style="background:${RV_COLOR.erro}"></i>erro</span><span><i style="background:${RV_COLOR.capivarada}"></i>capivarada</span></div>`;
}
function rvGraphCursor(){
  const l = $('rv-gl'), d = $('rv-gd');
  if(!l || !d) return;
  const x = rvGx(rv.ply).toFixed(1);
  l.setAttribute('x1', x); l.setAttribute('x2', x);
  d.setAttribute('cx', x); d.setAttribute('cy', rvGy(rv.ply).toFixed(1));
}
(function rvGraphPointer(){
  let down = false;
  const seek = e => {
    const svg = $('rv-graph'); if(!svg || !rv.rep) return;
    const rc = svg.getBoundingClientRect(), N = rv.rec.moves.length;
    rvGoto(Math.round(Math.max(0, Math.min(1, (e.clientX - rc.left)/rc.width)) * N));
  };
  $('rv-graph-wrap').addEventListener('pointerdown', e=>{ if(!e.target.closest('#rv-graph')) return; down = true; try{ e.target.closest('#rv-graph').setPointerCapture(e.pointerId); }catch(_){} seek(e); });
  $('rv-graph-wrap').addEventListener('pointermove', e=>{ if(down) seek(e); });
  const up = ()=>{ down = false; };
  $('rv-graph-wrap').addEventListener('pointerup', up); $('rv-graph-wrap').addEventListener('pointercancel', up);
})();

/* ---- lista de lances com selos ---- */
function rvRenderMoves(){
  const M = rv.rec.moves, P = rv.rep ? rv.rep.plies : null;
  const cell = i => {
    const p = P ? P[i] : null, k = p ? rvKey(p) : null;
    return `<button class="rv-mv${k ? ' k-'+k : ''}" type="button" data-ply="${i+1}">${k ? rvIcon(k) : ''}<span class="s">${esc(localSan(M[i].san))}</span></button>`;
  };
  let html = '';
  for(let i=0; i<M.length; ){
    const info = rvPlyInfo(i);
    if(info.color==='w'){
      html += `<div class="rv-mrow"><span class="mv-num">${info.num}.</span>${cell(i)}${i+1<M.length ? cell(i+1) : '<span></span>'}</div>`;
      i += 2;
    } else {                                            // partida que começa com as pretas
      html += `<div class="rv-mrow"><span class="mv-num">${info.num}.</span><span></span>${cell(i)}</div>`;
      i += 1;
    }
  }
  $('rv-moves').innerHTML = html;
}

/* ---- estatísticas e destaques (contagens já prontas no resumo do relatório) ---- */
function rvRenderStats(){
  const box = $('rv-stats');
  if(!rv.rep){ box.innerHTML = `<div class="none-note">as estatísticas aparecem quando a análise terminar.</div>`; return; }
  const s = rv.rep.summary;
  const row = (key, label, a, b) => `<div class="l">${key ? rvIcon(key) : '<span style="width:17px"></span>'}<span>${label}</span></div><div class="n${a?'':' z'}">${a||0}</div><div class="n${b?'':' z'}">${b||0}</div>`;
  let h = `<div class="rv-stats"><div class="h" style="text-align:left"></div><div class="h">brancas</div><div class="h">pretas</div>`;
  h += `<div class="g">// qualidade dos lances</div>`;
  for(const k of ['melhor','excelente','bom','imprecisao','erro','capivarada']) h += row(k, RV_CLS_LABEL[k].toLowerCase(), s.white.counts[k], s.black.counts[k]);
  h += `<div class="g">// lances especiais</div>`;
  for(const k of ['brilhante','grande','livro','forcado']) h += row(k, SPECIAL_LABELS[k].toLowerCase(), s.white.specials[k], s.black.specials[k]);
  h += `<div class="g">// oportunidades</div>${row(null, 'oportunidades perdidas', s.white.missed, s.black.missed)}</div>`;
  box.innerHTML = h;
}
const RV_HL = [
  ['brilhantes', p=>p.special==='brilhante', 'brilhante'],
  ['melhores lances', p=>p.special==='grande', 'grande'],
  ['livro', p=>p.special==='livro', 'livro'],
  ['erros', p=>p.cls==='erro', 'erro'],
  ['capivaradas', p=>p.cls==='capivarada', 'capivarada']
];
function rvRenderHl(){
  const box = $('rv-hl');
  if(!rv.rep){ box.innerHTML = `<div class="none-note">os destaques aparecem quando a análise terminar.</div>`; return; }
  let h = '';
  for(const [title, test, key] of RV_HL){
    const items = rv.rep.plies.filter(test);
    h += `<div class="rv-hl-group k-${key}"><div class="cap-label">${title} (${items.length})</div><div class="chips">`
      + (items.length ? items.map(p=>`<button class="chip" type="button" data-ply="${p.ply}">${rvIcon(key)}<b>${rvMoveTag(p.ply-1, p.color)}</b>${esc(localSan(p.san))}</button>`).join('') : `<span class="none-note">nenhum</span>`)
      + `</div></div>`;
  }
  box.innerHTML = h;
}

/* ---- comentário do lance selecionado ---- */
function rvPvText(i, p){
  if(!p.pv || !p.pv.length) return '';
  let color = p.color, num = rvPlyInfo(i).num, out = [];
  p.pv.forEach((san, j)=>{
    out.push((j===0 || color==='w' ? `${num}${color==='w' ? '.' : '...'} ` : '') + localSan(san));
    if(color==='b') num++;
    color = color==='w' ? 'b' : 'w';
  });
  return out.join(' ');
}
function rvRenderComment(){
  const box = $('rv-comment'), i = rv.ply;
  if(i===0){
    box.innerHTML = rv.rep
      ? `<div class="rv-cm-head">posição inicial</div><p>avaliação: <b>${rvFmtEval(rvEvalAt(0).cp, rvEvalAt(0).mate)}</b>. use ← → ou clique num lance para navegar.</p>`
      : `<div class="rv-cm-head">posição inicial</div><p>use ← → ou clique num lance para navegar.</p>`;
    return;
  }
  const san = localSan(rv.rec.moves[i-1].san), tag = rvMoveTag(i-1);
  if(!rv.rep){
    box.innerHTML = `<div class="rv-cm-head">${tag} ${esc(san)}</div><p>${rvJob && rvJob.id===rv.id ? 'analisando a partida…' : (rv.err ? esc(rv.err)+'.' : 'sem análise para este lance.')}</p>`;
    return;
  }
  const p = rv.rep.plies[i-1], key = rvKey(p), L = [];
  const bad = ['imprecisao','erro','capivarada'].includes(p.cls);
  if(p.special==='livro'){
    const inf = p.specialInfo;
    L.push(`<p>Lance de livro${inf && inf.eco ? `: <b>${esc(inf.eco)}</b> ${esc(inf.abertura)}` : ''}.</p>`);
    if(bad) L.push(`<p class="dim">A busca rasa preferia ${esc(localSan(p.bestSan))} (−${pt1(p.loss)} pp), mas este lance é teoria.</p>`);
  } else if(p.special==='brilhante'){
    L.push(`<p>Sacrifício correto: cede ≈ <b>${pt1((p.specialInfo ? p.specialInfo.sacrificio : 0)/100)}</b> ${(p.specialInfo && p.specialInfo.sacrificio===100) ? 'peão' : 'peões'} de material e a posição continua pelo menos igual.</p>`);
  } else if(p.special==='forcado'){
    L.push(`<p>Lance forçado: o único lance legal, ou a única defesa contra o xeque.</p>`);
  } else if(p.special==='grande'){
    L.push(`<p>O melhor lance, e o único que mantinha a posição: todos os outros eram bem piores.</p>`);
  } else if(p.cls==='melhor'){
    L.push(`<p>Era o melhor lance que a busca encontrou.</p>`);
  } else if(bad){
    L.push(`<p class="warn">Perdeu <b>${pt1(p.loss)} pp</b> de chance de vitória.</p>`);
  } else {
    L.push(`<p>Perdeu só ${pt1(p.loss)} pp de chance de vitória.</p>`);
  }
  if(p.cls!=='melhor' && p.special!=='livro' && p.bestSan){
    L.push(`<p>Melhor era <b>${esc(localSan(p.bestSan))}</b>.</p>`);
    if(p.pv && p.pv.length>1) L.push(`<p class="dim">linha: <span class="pv">${esc(rvPvText(i-1, p))}</span></p>`);
  }
  if(p.missed==='mate') L.push(`<p class="warn">Deixou escapar um <b>mate forçado</b>.</p>`);
  else if(p.missed==='vantagem') L.push(`<p class="warn">Desperdiçou uma <b>vantagem clara</b>.</p>`);
  if(p.critical && p.critical.includes('unico') && p.special!=='grande' && p.special!=='forcado')
    L.push(`<p>Lance único: todo outro lance era pelo menos ${CRITICAL_GAP} pp pior.</p>`);
  L.push(`<p class="dim">avaliação: ${rvFmtEval(p.evalBefore, p.mateBefore)} (melhor lance) → <b>${rvFmtEval(p.evalAfter, p.mateAfter)}</b> (lance jogado) · precisão do lance ${pt1(p.accuracy)}%</p>`);
  box.innerHTML = `<div class="rv-cm-head k-${key}">${rvIcon(key)}<span>${tag} ${esc(san)}</span><span class="lab">${esc(SPECIAL_LABELS[key] || RV_CLS_LABEL[key])}</span></div>${L.join('')}${rvTrainActHtml(i)}`;
}

/* ---- seleção de lance: atualiza tabuleiro, avaliação, gráfico, comentário e listas ---- */
function rvRenderPly(){
  const i = rv.ply, N = rv.rec.moves.length;
  rvRenderBoard(); rvRenderEvalBar(); rvGraphCursor(); rvRenderComment();
  $('rv-nav-info').innerHTML = i===0 ? 'posição inicial' : `lance <b>${i}</b> de ${N}`;
  $('rv-first').disabled = $('rv-prev').disabled = i===0;
  $('rv-next').disabled = $('rv-last').disabled = i===N;
  $('rv-readout').innerHTML = rv.rep
    ? (i===0 ? 'posição inicial' : `lance <b>${rvMoveTag(i-1)} ${esc(localSan(rv.rec.moves[i-1].san))}</b>`) + ` · avaliação <b>${rvEvalLabel(i)}</b>`
    : '';
  const mv = $('rv-moves');
  mv.querySelectorAll('.rv-mv.cur').forEach(b=>b.classList.remove('cur'));
  const cur = i>0 ? mv.querySelector(`.rv-mv[data-ply="${i}"]`) : null;
  if(cur){
    cur.classList.add('cur');
    const t = cur.offsetTop - mv.offsetTop;
    if(t < mv.scrollTop) mv.scrollTop = t;
    else if(t + cur.offsetHeight > mv.scrollTop + mv.clientHeight) mv.scrollTop = t + cur.offsetHeight - mv.clientHeight;
  } else if(i===0) mv.scrollTop = 0;
  $('rv-hl').querySelectorAll('.chip').forEach(c=>c.classList.toggle('cur', +c.dataset.ply===i));
}
function rvEvalLabel(i){ const e = rvEvalAt(i); return e.final ? 'mate' : rvFmtEval(e.cp, e.mate); }
function rvGoto(i){
  if(!rv.rec) return;
  const prev = rv.ply;
  rv.ply = Math.max(0, Math.min(rv.rec.moves.length, i));
  if(rv.ply!==prev) playSanSound(rv.rec.moves[rv.ply-1] && rv.rec.moves[rv.ply-1].san);
  rvRenderPly();
}

$('rv-back').addEventListener('click', rvClose);
$('rv-first').addEventListener('click', ()=>rvGoto(0));
$('rv-prev').addEventListener('click', ()=>rvGoto(rv.ply-1));
$('rv-next').addEventListener('click', ()=>rvGoto(rv.ply+1));
$('rv-last').addEventListener('click', ()=>rvGoto(1e9));
$('rv-flip').addEventListener('click', ()=>{ rv.flip = !rv.flip; rvRenderPlayers(); rvRenderPly(); });
$('rv-reanalyze').addEventListener('click', ()=>{ if(rv.rec){ rvLoadAnalysis(!!rv.rep); rvRenderAll(); } });
$('rv-acc').addEventListener('click', e=>{ if(e.target.closest('#rv-cancel')) GameAnalysis.cancel(); });
$('rv-moves').addEventListener('click', e=>{ const b = e.target.closest('.rv-mv'); if(b) rvGoto(+b.dataset.ply); });
$('rv-hl').addEventListener('click', e=>{ const b = e.target.closest('.chip'); if(b) rvGoto(+b.dataset.ply); });

document.addEventListener('keydown', e=>{
  if(!$('tab-partidas').classList.contains('active') || !rv.open) return;
  if(e.target.closest && e.target.closest('input,textarea')) return;
  if(e.ctrlKey || e.metaKey || e.altKey) return;
  if(e.key==='ArrowLeft'){ rvGoto(rv.ply-1); e.preventDefault(); }
  else if(e.key==='ArrowRight'){ rvGoto(rv.ply+1); e.preventDefault(); }
  else if(e.key==='Home'){ rvGoto(0); e.preventDefault(); }
  else if(e.key==='End'){ rvGoto(1e9); e.preventDefault(); }
  else if(e.key==='f' || e.key==='F'){ rv.flip = !rv.flip; rvRenderPlayers(); rvRenderPly(); }
  else if(e.key==='Escape'){ rvClose(); }
});
/*@@GAMES-UI-END@@*/

