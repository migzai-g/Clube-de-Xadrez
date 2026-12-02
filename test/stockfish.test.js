/* Testes da integração com o Stockfish: node test/stockfish.test.js
   Precisa de `npm install` (pacote stockfish). Roda o engine num processo filho, sem Electron. */
const fs = require('fs'), vm = require('vm'), path = require('path');
const { StockfishEngine } = require('../stockfish-engine');

const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8');
const code = html.slice(html.indexOf('/*@@ENGINE-START@@*/'), html.indexOf('/*@@ENGINE-END@@*/'));
const ctx = vm.createContext({console, Math, Date});
const E = vm.runInContext(code + ';({ChessGame,gameFromFEN,findMoveByUci,moveToUci,applyMoveToGame,chooseBotMove})', ctx);
const {ChessGame, gameFromFEN, findMoveByUci, moveToUci} = E;

let failed = 0;
function check(name, ok, extra=''){ console.log((ok?'  ok  ':' FAIL ')+name+(extra?'  '+extra:'')); if(!ok) failed++; }

(async () => {
  const sf = new StockfishEngine();
  const start = new ChessGame().toFEN();
  const ask = (g, moves, elo=null, ms=150) => sf.bestMove({startFen:start, moves, elo, movetime:ms});

  // 1) responde com um lance legal na posição inicial
  let g = new ChessGame();
  let r = await ask(g, []);
  check('lance legal na posição inicial', !!findMoveByUci(g, r.uci), r.uci);

  // 2) acha mate em 1 (Dama h5 → mate do pastor já montado)
  g = gameFromFEN('r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4');
  r = await sf.bestMove({startFen:g.toFEN(), moves:[], elo:null, movetime:300});
  check('acha o mate em 1 (Qxf7#)', r.uci==='h5f7', r.uci);

  // 3) promoção: única jogada legal é promover; o 5º caractere do UCI vira promoteTo no lance do app
  g = gameFromFEN('8/P7/4k3/8/8/6q1/8/7K w - - 0 1');
  r = await sf.bestMove({startFen:g.toFEN(), moves:[], elo:null, movetime:200});
  const pm = findMoveByUci(g, r.uci);
  check('promoção mapeada', !!pm && pm.promotion && /^a7a8[qrbn]$/.test(moveToUci(pm)) && moveToUci(pm)===r.uci, r.uci);
  const un = findMoveByUci(gameFromFEN('8/P7/4k3/8/8/6q1/8/7K w - - 0 1'), 'a7a8n');
  check('subpromoção a7a8n vira cavalo', !!un && un.promoteTo==='n');

  // 4) partida completa: Stockfish (brancas, força total) x bot antigo nível 2 — só lances legais, termina ou segue sem erro
  g = new ChessGame(); let bad = 0, plies = 0;
  while(!g.gameOver && plies < 60){
    let mv;
    if(g.turn==='w'){
      const res = await ask(g, g.uciList.slice(), null, 120);
      mv = findMoveByUci(g, res.uci);
      if(!mv){ bad++; break; }
    } else {
      mv = E.chooseBotMove(g, 1, {style:'machine', book:false}).move;
    }
    if(mv.promotion && !mv.promoteTo) mv.promoteTo='q';
    g.makeMove(mv); plies++;
  }
  check('60 lances (ou fim) sem nenhum lance ilegal', bad===0, `${plies} meios-lances, resultado: ${g.result||'em andamento'}`);
  const whiteWins = g.gameOver && g.result==='checkmate' && g.turn==='b';
  check('Stockfish não perde pro bot antigo nível 1', !(g.gameOver && g.result==='checkmate' && g.turn==='w'));

  // 5) limite de força e validação de entrada
  r = await ask(new ChessGame(), [], 1320, 100);
  check('aceita UCI_Elo 1320', /^[a-h][1-8][a-h][1-8]/.test(r.uci), r.uci);
  let rejected = 0;
  for(const bad of [{startFen:'x\nquit', moves:[]}, {startFen:start, moves:['e2e4\nquit']}, {startFen:start, moves:'e2e4'}]){
    try { await sf.bestMove(bad); } catch(e){ rejected++; }
  }
  check('rejeita entrada com injeção de comando', rejected===3);

  // 6) nova busca descarta a anterior (que rejeita) e responde rápido, sem travar a fila
  const slow = sf.bestMove({startFen:start, moves:[], elo:null, movetime:5000});
  let slowRejected = false; slow.catch(()=>{ slowRejected = true; });
  await new Promise(r=>setTimeout(r,300));
  const t0 = Date.now();
  const quick = await sf.bestMove({startFen:start, moves:['e2e4'], elo:null, movetime:100});
  check('busca nova não espera a longa (<2s) e a antiga rejeita', Date.now()-t0 < 2000 && slowRejected, (Date.now()-t0)+'ms '+quick.uci);
  const after = await ask(new ChessGame(), [], null, 100);
  check('engine segue funcionando depois do descarte', /^[a-h][1-8][a-h][1-8]/.test(after.uci), after.uci);

  sf.dispose();
  console.log(failed ? `\n${failed} falha(s)` : '\ntudo certo');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
