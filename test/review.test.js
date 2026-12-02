/* Testes da ANÁLISE DE PARTIDAS com Stockfish (profundidade fixa): node test/review.test.js
   Carrega o trecho ENGINE do app (decisão pura) e injeta o Stockfish de verdade pelo pool (processo `review`), sem Electron. */
const fs = require('fs'), vm = require('vm'), path = require('path');
const { createPool } = require('../stockfish-engine');
const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8');
const code = html.slice(html.indexOf('/*@@ENGINE-START@@*/'), html.indexOf('/*@@ENGINE-END@@*/'));
const ctx = vm.createContext({console, Math, Date});
const E = vm.runInContext(code + ';({ChessGame,sanToMove,moveToUci,gameFromFEN,analyzeGameWithSearch,analyzePlyFromSearch,buildAnalysisReport,SF_ANALYSIS_DEPTH,SF_MULTIPV,ENGINE_SF,ANALYSIS_VERSION,sfScoreFromNext})', ctx);

let failed = 0;
function check(name, ok, extra=''){ console.log((ok?'  ok  ':' FAIL ')+name+(extra?'  '+extra:'')); if(!ok) failed++; }
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const D = 10;   // rápido nos testes; o app usa SF_ANALYSIS_DEPTH

function savedGame(sans, id){
  const g = E.gameFromFEN(START), moves = [];
  for(const s of sans.split(' ')){
    const m = E.sanToMove(g, s); if(!m) throw new Error('lance ilegal: '+s);
    const uci = E.moveToUci(m); g.makeMove(m); moves.push({san:g.history[g.history.length-1], uci});
  }
  return {id: id||'t', white:'Brancas', black:'Pretas', startFen:START, moves};
}
const env = {ELECTRON_RUN_AS_NODE:'1'};
const searchVia = pool => req => pool.analyze(Object.assign({purpose:'review'}, req));
async function review(rec, opts){
  const pool = createPool(env);
  try { return await E.analyzeGameWithSearch(rec, D, searchVia(pool), opts); }
  finally { pool.endReview(); pool.dispose(); }
}

(async () => {
  check('constantes: profundidade padrão do Stockfish, MultiPV 2 e versão do relatório', E.SF_ANALYSIS_DEPTH===16 && E.SF_MULTIPV===2 && E.ANALYSIS_VERSION===3);
  check('mate contra mantém N; mate a favor de quem jogou ganha +1 (o lance jogado conta)',
    E.sfScoreFromNext(-99989)===-99989 && E.sfScoreFromNext(99979)===99969 && E.sfScoreFromNext(120)===120);

  // 1) mate do louco (1.f3 e5 2.g4 Qh4#): erro grosseiro das brancas + mate das pretas (mateAfter negativo)
  const louco = savedGame('f3 e5 g4 Qh4#');
  const rl = await review(louco);
  const p3 = rl.plies[2], p4 = rl.plies[3];
  check('relatório marca engine stockfish-19 e profundidade pedida', rl.engine==='stockfish-19' && rl.depth===D && rl.v===3);
  check('2.g4?? (brancas) vira capivarada e deixa mate em 1 das pretas: mateAfter = −1',
    p3.cls==='capivarada' && p3.mateAfter===-1 && p3.evalAfter===-10000 && p3.bestUci!=='g2g4', `${p3.cls} mateAfter=${p3.mateAfter} loss=${p3.loss}`);
  check('2...Qh4# (pretas): melhor lance, mateBefore = −1 e mateAfter = −1 (sinal das brancas, pretas dão mate)',
    p4.cls==='melhor' && p4.mateBefore===-1 && p4.mateAfter===-1 && p4.evalAfter===-10000 && p4.san==='Qh4#' && p4.special===null, `${p4.cls} ${p4.mateBefore}/${p4.mateAfter}`);
  check('perda e precisão: erro grosseiro tem precisão baixa; lance de mate 100%', p3.accuracy<15 && p4.accuracy===100 && p3.loss>40, `acc ${p3.accuracy} loss ${p3.loss}`);
  check('as brancas têm erro crítico listado e perderam o mate...: summary coerente', rl.summary.white.counts.capivarada>=1 && rl.critical.some(c=>c.ply===3 && c.tipos.includes('erro')));

  // 2) mate do pastor (1.e4 e5 2.Bc4 Nc6 3.Qh5 Nf6?? 4.Qxf7#): erro das pretas (perspectiva) e mate das brancas (+)
  const pastor = savedGame('e4 e5 Bc4 Nc6 Qh5 Nf6 Qxf7#');
  const rp = await review(pastor);
  const n6 = rp.plies[5], mt = rp.plies[6];
  check('3...Nf6?? (pretas): erro/capivarada e mate em 1 das brancas: mateAfter = +1', (n6.cls==='erro'||n6.cls==='capivarada') && n6.mateAfter===1 && n6.color==='b', `${n6.cls} ${n6.mateAfter} loss ${n6.loss}`);
  check('4.Qxf7# (brancas): melhor lance, mateAfter = +1, evalAfter +10000', mt.cls==='melhor' && mt.mateBefore===1 && mt.mateAfter===1 && mt.evalAfter===10000 && mt.san==='Qxf7#');
  check('perspectiva: avaliação em centipeões é sempre das brancas (brancas melhor depois de 3.Qh5, pretas pior depois de ...Nf6??)', rp.plies[4].evalAfter>-150 && n6.evalAfter>5000);
  check('relatório serializável e com summary dos dois lados', JSON.parse(JSON.stringify(rp)).summary.white.moves===4 && rp.summary.black.moves===3);

  // 3) reproduzível: mesma partida duas vezes (processos novos) → exatamente os mesmos números
  const game = savedGame('e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3 Na5 Bc2 c5 d4 Qc7');
  const r1 = await review(game), r2 = await review(game);
  check('mesma partida duas vezes = JSON idêntico (22 lances)', JSON.stringify(r1)===JSON.stringify(r2), r1.plies.length+' lances');
  const sum = r1.summary;
  console.log('       precisão brancas/pretas:', sum.white.accuracy, '/', sum.black.accuracy, ' classes:', JSON.stringify(sum.white.counts), JSON.stringify(sum.black.counts));

  // 4) cancelamento no meio: aborta, e o `review` é liberado
  {
    const pool = createPool(env); let n = 0, err = null;
    try { await E.analyzeGameWithSearch(game, D, searchVia(pool), {onProgress:()=>{ n++; }, shouldStop:()=>n>=3}); }
    catch(e){ err = e; }
    const inst = pool.review;
    check('cancelar no meio rejeita com "análise cancelada" depois de 3 lances', err && /cancelada/.test(err.message) && n===3, err&&err.message);
    check('a instância review existia durante a análise', !!inst && inst.child!==null);
    pool.endReview();
    check('endReview libera o processo e a instância', pool.review===null && inst.child===null);
    pool.dispose();
  }

  // 5) bot + avaliação + dica funcionando ao mesmo tempo NÃO derrubam a revisão (e o resultado não muda)
  {
    const pool = createPool(env);
    const rev = E.analyzeGameWithSearch(game, D, searchVia(pool), {});
    await new Promise(r=>setTimeout(r,400));
    const others = await Promise.all([
      pool.bestMove({startFen:START, moves:['e2e4'], elo:null, movetime:300}),
      pool.analyze({startFen:START, moves:['d2d4'], movetime:200, multipv:1}),
      pool.analyze({startFen:START, moves:['c2c4'], movetime:200, multipv:3, purpose:'hint'})
    ]);
    const rc = await rev;
    check('bot, avaliação e dica responderam durante a revisão', others[0].uci && others[1].lines.length===1 && others[2].lines.length===3);
    check('a revisão terminou inteira e com os MESMOS números de uma execução isolada', JSON.stringify(rc)===JSON.stringify(r1));
    pool.endReview(); pool.dispose();
  }

  // 6) falha do engine no meio → a promessa rejeita (o app então refaz tudo no minimax; nada pela metade)
  {
    let calls = 0, err = null;
    try { await E.analyzeGameWithSearch(game, D, async req => { if(++calls===4) throw new Error('stockfish encerrou'); return createPoolOnce(req); }, {}); }
    catch(e){ err = e; }
    check('erro no meio da análise rejeita (sem relatório parcial)', err && /encerrou/.test(err.message));
  }
  console.log(failed ? `\n${failed} falha(s)` : '\ntudo certo');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

// engine real por pedido (só para o teste 6)
function createPoolOnce(req){
  const { StockfishEngine } = require('../stockfish-engine');
  const e = new StockfishEngine({env, hash:8});
  return e.analyze(req).finally(()=>e.dispose());
}
