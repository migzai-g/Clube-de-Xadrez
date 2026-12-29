/* ============== ANÁLISE DE PARTIDAS: execução em segundo plano + cache ==============
   Usa a partida salva em GameHistory (startFen + lances em UCI). Com window.stockfish (Electron) a busca é do Stockfish em
   profundidade fixa, num laço assíncrono na thread principal (a busca roda em outro processo); sem ele, ou se ele falhar, roda num Web Worker montado
   a partir do próprio trecho do engine (assim a tela não trava); sem Worker, cai para fatias na thread
   principal (um lance por vez). O relatório fica em localStorage, separado do histórico.
     GameAnalysis.run(id, {depth, force, onProgress(feito,total)}) -> Promise<relatório>
     GameAnalysis.get(id) · .remove(id) · .cancel()                                                  */
const ANALYSIS_KEY = 'clubeXadrez.analysis';
function analysisWorkerSource(){
  // o Worker carrega os mesmos arquivos do motor que a página usa
  const urls = [...document.querySelectorAll('script[src^="js/motor/"]')].map(s=>s.src);
  return `importScripts(${urls.map(u=>JSON.stringify(u)).join(',')});
onmessage = e => {
  try{
    const {rec, depth} = e.data, plies = [];
    for(const p of analyzePlies(rec, depth)){ plies.push(p); postMessage({type:'progress', done:plies.length, total:rec.moves.length}); }
    postMessage({type:'done', report:buildAnalysisReport(rec, plies, depth)});
  }catch(err){ postMessage({type:'error', message:String(err && err.message || err)}); }
};`;
}
const GameAnalysis = {
  _job: null,
  _read(){
    try{ const o = JSON.parse(localStorage.getItem(ANALYSIS_KEY) || '{}'); return (o && typeof o==='object' && !Array.isArray(o)) ? o : {}; }
    catch(e){ return {}; }
  },
  _save(report){
    const all = this._read();
    all[report.gameId] = report;
    const alive = new Set(GameHistory.list().map(g=>g.id));        // não acumula análise de partida apagada
    for(const k of Object.keys(all)) if(!alive.has(k)) delete all[k];
    try{ localStorage.setItem(ANALYSIS_KEY, JSON.stringify(all)); return true; }catch(e){ return false; }
  },
  get(id){ const r = this._read()[id]; return r && r.v===ANALYSIS_VERSION ? r : null; },
  remove(id){
    const all = this._read();
    if(!(id in all)) return false;
    delete all[id];
    try{ localStorage.setItem(ANALYSIS_KEY, JSON.stringify(all)); return true; }catch(e){ return false; }
  },
  cancel(){ if(this._job) this._job.finish(new Error('análise cancelada')); },
  // Stockfish disponível? (só existe na página do Electron: o Worker não enxerga window.stockfish)
  _sfAvailable(opts){ return !(opts && opts.engine===ENGINE_MINIMAX) && hasStockfishAnalysis(); },
  run(id, opts){
    opts = opts || {};
    const rec = GameHistory.get(id);
    if(!rec) return Promise.reject(new Error('partida não encontrada no histórico: '+id));
    if(!rec.moves.length) return Promise.reject(new Error('partida sem lances'));
    const useSF = this._sfAvailable(opts);
    const engine = useSF ? ENGINE_SF : ENGINE_MINIMAX;
    const depth = opts.depth || (useSF ? SF_ANALYSIS_DEPTH : ANALYSIS_DEPTH);
    const cached = this.get(id);
    // o cache considera engine e profundidade: relatório do minimax não vale quando o Stockfish está disponível (e vice-versa)
    if(cached && !opts.force && cached.depth===depth && (cached.engine||ENGINE_MINIMAX)===engine && cached.movesKey===rec.moves.map(m=>m.uci).join(' ')) return Promise.resolve(cached);
    if(this._job) return (this._job.id===id && this._job.depth===depth) ? this._job.promise : Promise.reject(new Error('já existe uma análise em andamento'));

    const input = {id:rec.id, white:rec.white, black:rec.black, startFen:rec.startFen, moves:rec.moves.map(m=>({san:m.san, uci:m.uci}))};
    const job = this._job = {id, depth};
    job.promise = new Promise((resolve, reject)=>{
      let worker = null, url = null, done = false, sf = false;
      job.finish = (err, report)=>{
        if(done) return; done = true;
        if(this._job===job) this._job = null;
        if(worker) worker.terminate();
        if(url) URL.revokeObjectURL(url);
        if(sf) endReview();                                   // fim ou cancelamento: descarta o processo `review` (libera a memória)
        if(err) reject(err); else resolve(report);
      };
      const progress = (n)=>{ if(opts.onProgress) opts.onProgress(n, input.moves.length); };
      // ---- plano B / caminho antigo: minimax (Web Worker; sem Worker, fatias na thread principal) ----
      const mmDepth = useSF ? ANALYSIS_DEPTH : depth;
      const inChunks = ()=>{
        const it = analyzePlies(input, mmDepth), plies = [];
        const tick = ()=>{
          if(done) return;
          try{
            const n = it.next();
            if(n.done){ const rep = buildAnalysisReport(input, plies, mmDepth, ENGINE_MINIMAX); this._save(rep); job.finish(null, rep); return; }
            plies.push(n.value); progress(plies.length);
            setTimeout(tick, 20);
          }catch(e){ job.finish(e); }
        };
        setTimeout(tick, 20);
      };
      const viaMinimax = (fallback)=>{
        if(fallback) progress(0);                                // recomeçou do zero no plano B: a barra de progresso volta ao início
        try{
          url = URL.createObjectURL(new Blob([analysisWorkerSource()], {type:'text/javascript'}));
          worker = new Worker(url);
        }catch(e){ worker = null; }
        if(!worker){ inChunks(); return; }
        let started = false;
        worker.onmessage = ev=>{
          const m = ev.data; started = true;
          if(m.type==='progress') progress(m.done);
          else if(m.type==='done'){ this._save(m.report); job.finish(null, m.report); }
          else job.finish(new Error(m.message));
        };
        worker.onerror = ev=>{
          if(started) { job.finish(new Error('falha no worker de análise: '+(ev.message||''))); return; }
          worker.terminate(); worker = null; inChunks();         // worker não subiu: usa o plano B
        };
        worker.postMessage({rec:input, depth:mmDepth});
      };
      // ---- caminho novo: Stockfish em profundidade fixa, laço assíncrono na thread principal (IPC não trava a tela) ----
      if(!useSF){ viaMinimax(); return; }
      sf = true;
      analyzeGameWithSearch(input, depth, req => window.stockfish.analyze(Object.assign({purpose:'review'}, req)),
        {onProgress:(d)=>progress(d), shouldStop:()=>done})
        .then(rep=>{
          if(done) return;
          this._save(rep); job.finish(null, rep);
        })
        .catch(err=>{
          if(done) return;                                       // cancelado pelo usuário: já resolvido em job.finish
          endReview(); sf = false;                               // falhou (no início ou no meio): descarta TUDO e refaz no minimax
          viaMinimax(true);
        });
    });
    return job.promise;
  }
};
function endReview(){ try{ if(window.stockfish && window.stockfish.endReview) window.stockfish.endReview().catch(()=>{}); }catch(e){} }


