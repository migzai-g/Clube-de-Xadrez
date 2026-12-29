/*@@TRAINING-START@@*/
/* ============== TREINO DOS MEUS ERROS (lógica pura) ==============
   Sem window/DOM (os testes em Node carregam este trecho junto com o ENGINE). Usa winPct, MATE_SCORE e gameFromFEN do ENGINE.
   - collectMistakes(rec, rep, {now}) -> exercícios novos a partir de uma partida salva + relatório da análise
   - exerciseFromPly(rec, rep, ply, {now}) -> UM exercício a partir de um lance (botão "adicionar ao treino")
   - leitnerApply(ex, resultado, now) -> exercício atualizado (sem mutar o original)
   - mistakeQueue / mistakeCounts -> fila do dia e contagens
   - judgeAlternative(ex, bestCp, userCp) -> aceita lance diferente do melhor se estiver a ≤ 5 pp
   - MistakeStore -> localStorage (chave e versão próprias; nunca lança) */
const MISTAKE_KEY = 'clubeXadrez.mistakes';
const MISTAKE_VERSION = 1;
const MISTAKE_MAX = 300;          // limite de exercícios guardados (poda os dominados mais antigos; cheio = não aceita novos)
const MISTAKE_LOST_CP = -500;     // "já estava perdido": melhor lance ainda deixa quem jogou com ≤ -500 cp (ou levando mate)
const MISTAKE_OK_PP = 5;          // lance diferente do melhor vale se perder ≤ 5 pp de chance de vitória
const LEITNER_DAYS = [0, 1, 3, 7, 21];     // intervalo (dias) de cada caixa 0–4
const LEITNER_TOP = LEITNER_DAYS.length - 1;

/* início do dia local (+ n dias, seguro com horário de verão): a revisão vence "no dia", não à hora exata */
function trDay(ms, plusDays){ const d = new Date(ms); d.setHours(0, 0, 0, 0); if(plusDays) d.setDate(d.getDate() + plusDays); return d.getTime(); }
/* chave de duplicata: posição (peças, vez, roques, en passant — sem os contadores de lances) + cor de quem joga */
function trKey(fen, color){ return String(fen).trim().split(/\s+/).slice(0, 4).join(' ') + '|' + color; }
function trPlyInfo(startFen, i){            // i = índice (0-based) do meio-lance: cor e número do lance
  const st = String(startFen).split(/\s+/), off = st[1]==='b' ? 1 : 0, start = parseInt(st[5], 10) || 1;
  return {color: (i + off) % 2 === 0 ? 'w' : 'b', num: start + Math.floor((i + off) / 2)};
}
/* FEN antes de cada lance: as salvas no registro, ou refeitas a partir do FEN inicial */
function trFens(rec){
  if(Array.isArray(rec.positions) && rec.positions.length === rec.moves.length + 1) return rec.positions;
  const g = gameFromFEN(rec.startFen), out = [g.toFEN()];
  for(const m of rec.moves){ g.makeMove(findMoveByUci(g, m.uci)); out.push(g.toFEN()); }
  return out;
}
/* de quem são os lances que viram exercício: vs bot = o usuário; "sozinho" = os dois lados */
function trUserColors(rec){
  if(rec.mode === 'self') return ['w', 'b'];
  return [rec.playerColor || (rec.black === 'Jogador' ? 'b' : 'w')];
}
/* o relatório pertence a esta partida (e não é de uma versão antiga dela)? */
function trReportMatches(rec, rep){
  return !!(rec && rep && Array.isArray(rec.moves) && Array.isArray(rep.plies) && rep.plies.length === rec.moves.length
    && rep.movesKey === rec.moves.map(m => m.uci).join(' '));
}
/* a posição já estava perdida para quem jogou, mesmo com o melhor lance? (notas em perspectiva das brancas) */
function trAlreadyLost(p, lostCp){
  const s = p.color === 'w' ? 1 : -1;
  if(p.mateBefore != null && s * p.mateBefore < 0) return true;
  return typeof p.evalBefore === 'number' && s * p.evalBefore <= (lostCp == null ? MISTAKE_LOST_CP : lostCp);
}
function trBuild(rec, rep, i, fens, now){
  const p = rep.plies[i];
  if(!p || !p.bestUci || p.bestUci === p.uci || !fens[i]) return null;
  const info = trPlyInfo(rec.startFen, i);
  return {
    id: rec.id + ':' + (i + 1), key: trKey(fens[i], p.color),
    fen: fens[i], color: p.color,
    bestUci: p.bestUci, bestSan: p.bestSan || '', pv: Array.isArray(p.pv) ? p.pv.slice(0, 8) : [],
    playedUci: p.uci, playedSan: p.san || rec.moves[i].san, loss: p.loss || 0, cls: p.cls, missed: p.missed || null,
    gameId: rec.id, ply: i + 1, moveNo: info.num, white: rec.white, black: rec.black, gameDate: rec.date || null,
    createdAt: now, box: 0, due: trDay(now), attempts: 0, hits: 0, last: null, lastAt: null, mastered: false, masteredAt: null
  };
}
function collectMistakes(rec, rep, opts){
  opts = opts || {};
  if(!trReportMatches(rec, rep)) return [];            // sem análise (ou análise de outra versão da partida)
  const now = opts.now == null ? Date.now() : opts.now, mine = trUserColors(rec), seen = new Set(), out = [];
  let fens; try{ fens = trFens(rec); }catch(e){ return []; }
  for(let i = 0; i < rec.moves.length; i++){
    const p = rep.plies[i];
    if(!p || mine.indexOf(p.color) < 0) continue;
    if(!(p.cls === 'erro' || p.cls === 'capivarada' || p.missed)) continue;
    if(p.special === 'livro') continue;                // lance de livro: a busca rasa discorda da teoria, não é erro de verdade
    if(trAlreadyLost(p, opts.lostCp)) continue;
    const ex = trBuild(rec, rep, i, fens, now);
    if(!ex || seen.has(ex.key)) continue;
    seen.add(ex.key); out.push(ex);
  }
  return out;
}
/* "adicionar ao treino" num lance qualquer da revisão: vale para qualquer lance com melhor lance diferente do jogado
   (ignora o limiar de "já perdido": foi escolha explícita do usuário). ply = 1-based. */
function exerciseFromPly(rec, rep, ply, opts){
  if(!trReportMatches(rec, rep) || !(ply >= 1 && ply <= rec.moves.length)) return null;
  let fens; try{ fens = trFens(rec); }catch(e){ return null; }
  return trBuild(rec, rep, ply - 1, fens, opts && opts.now != null ? opts.now : Date.now());
}

/* Leitner: acertou sem dica sobe uma caixa; dica (acertou, mas com ajuda) desce uma; errou ou viu a solução volta à caixa 0.
   Acertar na última caixa = dominado. Pular não passa por aqui (não muda nada). */
function leitnerApply(ex, outcome, now){
  const e = Object.assign({}, ex), box = Math.max(0, Math.min(LEITNER_TOP, ex.box | 0));
  if(outcome === 'acertou'){
    e.hits = (ex.hits || 0) + 1;
    if(box >= LEITNER_TOP){ e.box = LEITNER_TOP; e.mastered = true; e.masteredAt = now; }
    else { e.box = box + 1; e.mastered = false; e.masteredAt = null; }
  } else if(outcome === 'dica'){ e.box = Math.max(0, box - 1); e.mastered = false; e.masteredAt = null; }
  else if(outcome === 'errou' || outcome === 'solucao'){ e.box = 0; e.mastered = false; e.masteredAt = null; }
  else return e;
  e.attempts = (ex.attempts || 0) + 1; e.last = outcome; e.lastAt = now;
  e.due = trDay(now, LEITNER_DAYS[e.box]);
  return e;
}
/* fila: não dominados que já venceram, mais antigos primeiro, depois maior perda; `all` = todos os não dominados */
function mistakeQueue(items, now, all){
  return items.filter(x => !x.mastered && (all || x.due <= now))
    .sort((a, b) => (a.due - b.due) || ((b.loss || 0) - (a.loss || 0)) || (a.id < b.id ? -1 : 1));
}
function mistakeCounts(items, now){
  const c = {novos: 0, aprendendo: 0, dominados: 0, hoje: 0, total: items.length};
  for(const x of items){
    if(x.mastered) c.dominados++;
    else { if(x.attempts > 0) c.aprendendo++; else c.novos++; if(x.due <= now) c.hoje++; }
  }
  return c;
}
function mistakeNextDue(items){        // próxima data (ms) em que algo vence, entre os não dominados
  let t = null;
  for(const x of items) if(!x.mastered && (t === null || x.due < t)) t = x.due;
  return t;
}
/* O lance do usuário (diferente do melhor) também vale? Notas em perspectiva das brancas; mover = quem joga o exercício. */
function judgeAlternative(ex, bestCp, userCp, tolPp){
  if(!Number.isFinite(bestCp) || !Number.isFinite(userCp)) return {ok: false, diff: null, reason: 'sem avaliação'};
  const s = ex.color === 'w' ? 1 : -1, b = s * bestCp, u = s * userCp;
  const diff = winPct(b) - winPct(u);
  if(ex.missed === 'mate'){ const keeps = u > MATE_SCORE; return {ok: keeps, diff, reason: keeps ? 'mantém o mate' : 'não mantém o mate'}; }
  const ok = diff <= (tolPp == null ? MISTAKE_OK_PP : tolPp);
  return {ok, diff, reason: ok ? 'equivalente ao melhor' : 'pior que o melhor'};
}

const MistakeStore = {
  _raw(){ try{ return JSON.parse(localStorage.getItem(MISTAKE_KEY) || 'null'); }catch(e){ return null; } },
  _valid(x){
    return !!x && typeof x === 'object' && typeof x.id === 'string' && typeof x.fen === 'string' && typeof x.key === 'string'
      && (x.color === 'w' || x.color === 'b') && typeof x.bestUci === 'string' && Number.isFinite(x.box) && Number.isFinite(x.due);
  },
  _read(){
    const o = this._raw();
    return (o && o.v === MISTAKE_VERSION && Array.isArray(o.items)) ? o.items.filter(x => this._valid(x)) : [];
  },
  _write(items){
    try{
      const o = this._raw();
      if(o && Number.isFinite(o.v) && o.v > MISTAKE_VERSION) return false;      // gravado por versão mais nova: não sobrescreve
      localStorage.setItem(MISTAKE_KEY, JSON.stringify({v: MISTAKE_VERSION, items}));
      return true;
    }catch(e){ return false; }
  },
  list(){ return this._read(); },
  get(id){ return this._read().find(x => x.id === id) || null; },
  has(ex){ return this._read().some(x => x.id === ex.id || x.key === ex.key); },
  /* idempotente: o mesmo lance de uma partida (id) ou a mesma posição+cor (key) não entra duas vezes.
     → {added, duplicates, full (recusados por falta de espaço), saved (false se o armazenamento falhou)} */
  add(exs){
    const items = this._read(), ids = new Set(items.map(x => x.id)), keys = new Set(items.map(x => x.key));
    const res = {added: 0, duplicates: 0, full: 0, saved: true}, fresh = [];
    const prunable = items.filter(x => x.mastered).length;
    for(const e of exs){
      if(ids.has(e.id) || keys.has(e.key)){ res.duplicates++; continue; }
      if(items.length + fresh.length >= MISTAKE_MAX + prunable){ res.full++; continue; }
      ids.add(e.id); keys.add(e.key); fresh.push(e);
    }
    if(!fresh.length) return res;
    let next = items.concat(fresh);
    if(next.length > MISTAKE_MAX){                    // poda os dominados mais antigos (nunca os que ainda estão em treino)
      const drop = next.length - MISTAKE_MAX;
      const old = next.filter(x => x.mastered).sort((a, b) => ((a.masteredAt || a.createdAt || 0) - (b.masteredAt || b.createdAt || 0))).slice(0, drop);
      const gone = new Set(old.map(x => x.id));
      next = next.filter(x => !gone.has(x.id));
    }
    if(this._write(next)) res.added = fresh.length; else { res.saved = false; res.full = 0; }
    return res;
  },
  update(ex){
    const items = this._read(), i = items.findIndex(x => x.id === ex.id);
    if(i < 0) return false;
    items[i] = ex;
    return this._write(items);
  },
  remove(id){
    const items = this._read(), rest = items.filter(x => x.id !== id);
    return rest.length !== items.length && this._write(rest);
  }
};
/*@@TRAINING-END@@*/

