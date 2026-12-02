/* Testes da integração com o Stockfish: node test/stockfish.test.js
   Parte 1 (engine UCI falso, test/fake-uci.js): parser, perspectiva, MultiPV e isolamento das instâncias — não precisa do pacote.
   Parte 2 (Stockfish de verdade): precisa de `npm install` (pacote stockfish). Roda o engine num processo filho, sem Electron. */
const fs = require('fs'), vm = require('vm'), path = require('path');
const { StockfishEngine, createPool, parseInfoLine, toWhiteScore, sideToMove, depthTimeout, MAX_DEPTH } = require('../stockfish-engine');

const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8');
const code = html.slice(html.indexOf('/*@@ENGINE-START@@*/'), html.indexOf('/*@@ENGINE-END@@*/'));
const ctx = vm.createContext({console, Math, Date});
const E = vm.runInContext(code + ';({ChessGame,gameFromFEN,findMoveByUci,moveToUci,applyMoveToGame,chooseBotMove})', ctx);
const {ChessGame, gameFromFEN, findMoveByUci, moveToUci} = E;

let failed = 0;
function check(name, ok, extra=''){ console.log((ok?'  ok  ':' FAIL ')+name+(extra?'  '+extra:'')); if(!ok) failed++; }

(async () => {
  /* ===== Parte 1: camada de análise com engine UCI falso ===== */
  const FAKE = path.join(__dirname, 'fake-uci.js');
  const startPos = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const blackFen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
  const mateFen = '8/8/8/8/8/8/8/7K w - - 0 1';

  // parser e conversão (funções puras)
  let pi = parseInfoLine('info depth 14 seldepth 20 multipv 2 score cp -34 nodes 9 pv e7e5 g1f3 b8c6');
  check('parseia info com cp, multipv, depth e pv', pi && pi.cp===-34 && pi.multipv===2 && pi.depth===14 && pi.pv.join(' ')==='e7e5 g1f3 b8c6');
  pi = parseInfoLine('info depth 9 score mate -2 pv a1a2');
  check('parseia score mate (negativo = quem joga leva mate)', pi && pi.mate===-2 && pi.multipv===1);
  check('ignora lowerbound/upperbound, linhas sem pv e linhas que não são info',
    parseInfoLine('info depth 9 score cp 10 lowerbound pv e2e4')===null && parseInfoLine('info depth 9 score cp 10 upperbound pv e2e4')===null &&
    parseInfoLine('info depth 1 score cp 10')===null && parseInfoLine('bestmove e2e4')===null && parseInfoLine('info string NNUE')===null);
  check('cp: brancas jogam = igual, pretas jogam = sinal invertido', toWhiteScore({cp:50}, true)===50 && toWhiteScore({cp:50}, false)===-50);
  check('mate em N preserva a distância e passa de 90000',
    toWhiteScore({mate:3}, true)===99969 && toWhiteScore({mate:3}, false)===-99969 && toWhiteScore({mate:-2}, true)===-99979 && toWhiteScore({mate:-2}, false)===99979 && toWhiteScore({mate:0}, true)===-99999);
  check('vez de quem joga: FEN + paridade dos lances', sideToMove(startPos,0)==='w' && sideToMove(startPos,3)==='b' && sideToMove(blackFen,0)==='b' && sideToMove(blackFen,1)==='w');

  // analyze() de ponta a ponta
  const fa = new StockfishEngine({ enginePath: FAKE, hash: 4 });
  let an = await fa.analyze({startFen:startPos, moves:[], movetime:60, multipv:3});
  check('MultiPV 3: três linhas, melhor primeiro, profundidade da última info',
    an.lines.length===3 && an.depth===3 && an.lines.map(l=>l.uci).join(' ')==='e2e4 d2d4 g1f3' && an.lines.map(l=>l.cp).join(' ')==='50 20 -10', JSON.stringify(an.lines.map(l=>[l.uci,l.cp])));
  check('pv devolvida e linha lowerbound ignorada', an.lines[0].pv[0]==='e2e4' && an.lines[0].cp===50);
  an = await fa.analyze({startFen:blackFen, moves:[], movetime:60, multipv:1});
  check('pretas jogam: +50 de quem joga vira -50 para as brancas', an.lines.length===1 && an.lines[0].cp===-50, ''+an.lines[0].cp);
  an = await fa.analyze({startFen:startPos, moves:['e2e4'], movetime:60, multipv:1});
  check('a vez vem de FEN + lances (1 lance depois = pretas)', an.lines[0].cp===-50, ''+an.lines[0].cp);
  an = await fa.analyze({startFen:mateFen, moves:[], movetime:60, multipv:2});
  check('mate em 3 para as brancas = +99969; as outras linhas seguem em cp', an.lines[0].cp===99969 && an.lines[1].cp===20, an.lines.map(l=>l.cp).join(' '));
  an = await fa.analyze({startFen:mateFen.replace(' w ',' b '), moves:[], movetime:60, multipv:1});
  check('mate em 3 para as pretas = -99969', an.lines[0].cp===-99969, ''+an.lines[0].cp);
  an = await fa.analyze({startFen:startPos, moves:[], movetime:60, multipv:99});
  check('multipv é limitado a 5', an.lines.length===5);
  let rj = 0;
  for(const bad of [{startFen:'x\nquit', moves:[]}, {startFen:startPos, moves:['e2e4\nquit']}, {startFen:startPos, moves:'e2e4'}, null]){
    try { await fa.analyze(bad); } catch(e){ rj++; }
  }
  check('analyze rejeita entrada inválida / injeção de comando', rj===4);
  an = await fa.analyze({startFen:startPos, moves:[], movetime:60, multipv:1});
  check('depois de uma análise com MultiPV alto, o bestMove não herda o MultiPV', (await fa.bestMove({startFen:startPos, moves:[], elo:null, movetime:40})).uci==='e2e4');
  // profundidade fixa (go depth N): o engine devolve a profundidade pedida; limite máximo; movetime é ignorado quando há depth
  an = await fa.analyze({startFen:startPos, moves:[], depth:7, multipv:2});
  check('depth 7: profundidade alcançada = 7 e 2 linhas', an.depth===7 && an.lines.length===2 && an.lines[0].depth===7, 'depth '+an.depth);
  an = await fa.analyze({startFen:startPos, moves:[], depth:99, movetime:5000, multipv:1});
  check('depth é limitado a '+MAX_DEPTH+' e vence o movetime (não espera 5 s)', an.depth===MAX_DEPTH, 'depth '+an.depth);
  check('timeout de segurança cresce com a profundidade e tem piso/teto', depthTimeout(8)>=15000 && depthTimeout(20)>depthTimeout(12) && depthTimeout(24)<=120000);
  fa.dispose();

  // pool: 4ª instância `review`, criada sob demanda, isolada e descartável
  const rp = createPool({}, o => new StockfishEngine({ ...o, enginePath: FAKE }));
  check('pool: review não existe até o primeiro pedido', rp.review === null);
  const rr = await rp.analyze({startFen:startPos, moves:[], depth:9, multipv:3, purpose:'review'});
  check('pool: purpose review cria a instância própria (distinta das outras três), deterministic e Hash fixo',
    rr.depth===9 && rp.review && ![rp.play, rp.evaluate, rp.hint].includes(rp.review) && rp.review.deterministic===true && rp.review.hash===64 && rp.evaluate.child===null);
  const revInst = rp.review;
  await rp.analyze({startFen:startPos, moves:['e2e4'], movetime:60, multipv:1});            // avaliação
  await rp.analyze({startFen:startPos, moves:[], movetime:60, multipv:1, purpose:'hint'});  // dica
  check('pool: avaliação e dica não mexem na instância review', rp.review === revInst && revInst.child !== null);
  rp.endReview();
  check('pool: endReview descarta o processo e libera a instância', rp.review === null && revInst.child === null);
  await rp.analyze({startFen:startPos, moves:[], depth:5, multipv:1, purpose:'review'});
  const revInst2 = rp.review;
  check('pool: nova revisão sobe um processo NOVO (sem estado herdado)', revInst2 !== revInst && revInst2.child !== null);
  rp.dispose();
  check('pool: dispose também encerra o review', rp.review === null && revInst2.child === null);

  // isolamento: a instância de análise não derruba a busca do bot (e uma análise nova substitui a anterior da MESMA instância)
  const botE = new StockfishEngine({ enginePath: FAKE }), anaE = new StockfishEngine({ enginePath: FAKE, hash: 4 });
  const botP = botE.bestMove({startFen:startPos, moves:[], elo:1500, movetime:700});
  await new Promise(r=>setTimeout(r,250));          // o bot já está no meio da busca
  const a1 = anaE.analyze({startFen:startPos, moves:[], movetime:60, multipv:1});
  const a1r = await a1;
  const botR = await botP;
  check('análise em outra instância não derruba o lance do bot', botR.uci==='e2e4' && a1r.lines.length===1);
  const long = anaE.analyze({startFen:startPos, moves:[], movetime:3000, multipv:1});
  let longErr = null; long.catch(e=>{ longErr = e; });
  await new Promise(r=>setTimeout(r,250));
  const t1 = Date.now();
  const fresh = await anaE.analyze({startFen:startPos, moves:['e2e4'], movetime:60, multipv:1});
  check('análise nova substitui a antiga sem esperar (e a antiga rejeita com motivo)', Date.now()-t1 < 2000 && longErr && /substituída/.test(longErr.message) && fresh.lines.length===1, (Date.now()-t1)+'ms '+(longErr&&longErr.message));
  botE.dispose(); anaE.dispose();

  // pool: a dica tem instância própria (purpose:'hint'), aquecida com warm(), e não disputa com a avaliação
  const pool = createPool({}, o => new StockfishEngine({ ...o, enginePath: FAKE }));
  check('pool: três instâncias distintas (bot, avaliação, dica)', new Set([pool.play, pool.evaluate, pool.hint]).size === 3);
  check('pool: antes do warm a dica não tem processo; depois do warm tem', pool.hint.child === null && (await pool.warmHint(), pool.hint.child !== null && pool.evaluate.child === null));
  const evLong = pool.analyze({startFen:startPos, moves:[], movetime:3000, multipv:1});   // avaliação ocupando a instância dela
  let evErr = null; evLong.catch(e=>{ evErr = e; });
  await new Promise(r=>setTimeout(r,250));
  const th = Date.now();
  const hr = await pool.analyze({startFen:startPos, moves:['e2e4'], movetime:60, multipv:3, purpose:'hint'});
  check('pool: pedido de dica NÃO derruba a avaliação em andamento e responde rápido', !evErr && hr.lines.length === 3 && Date.now()-th < 1500, (Date.now()-th)+'ms '+(evErr&&evErr.message));
  const hr2 = await pool.analyze({startFen:startPos, moves:[], movetime:60, multipv:1, purpose:'qualquer-outra-coisa'});
  check('pool: purpose desconhecido cai na instância de avaliação (e substitui a busca dela)', hr2.lines.length === 1 && evErr && /substituída/.test(evErr.message));
  pool.dispose();
  check('pool: dispose encerra todos os processos', !pool.play.child && !pool.evaluate.child && !pool.hint.child);

  const hasSF = (()=>{ try { require.resolve('stockfish/package.json'); return true; } catch(e){ return false; } })();
  if(!hasSF){
    console.log('  SKIP  Parte 2 (Stockfish real): pacote `stockfish` não instalado — rode `npm install`');
    console.log(failed ? `\n${failed} falha(s)` : '\ntudo certo (só a parte 1)');
    process.exit(failed ? 1 : 0);
  }

  /* ===== Parte 2: Stockfish de verdade ===== */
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

  // 7) análise de verdade: score cp, mate, perspectiva e MultiPV
  const sa = new StockfishEngine({ hash: 8 });
  const askA = (fen, moves, ms=300, mpv=1) => sa.analyze({startFen:fen, moves, movetime:ms, multipv:mpv});
  let ar = await askA(start, [], 300, 3);
  check('MultiPV 3 na posição inicial: 3 lances legais distintos', ar.lines.length===3 && new Set(ar.lines.map(l=>l.uci)).size===3 && ar.lines.every(l=>!!findMoveByUci(new ChessGame(), l.uci)), ar.lines.map(l=>l.uci+':'+l.cp).join(' '));
  check('profundidade real devolvida', ar.depth>=5, 'depth '+ar.depth);
  check('linhas em ordem (melhor primeiro) e score de abertura perto de zero', ar.lines[0].cp>=ar.lines[1].cp-1 && Math.abs(ar.lines[0].cp)<150, ar.lines.map(l=>l.cp).join(' '));
  g = gameFromFEN('r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4');
  ar = await askA(g.toFEN(), [], 400);
  check('mate em 1 das brancas: Qxf7# com score +99989', ar.lines[0].uci==='h5f7' && ar.lines[0].cp===99989, ar.lines[0].uci+' '+ar.lines[0].cp);
  g = gameFromFEN('rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2');
  ar = await askA(g.toFEN(), [], 400);
  check('mate em 1 das pretas: Qh4# com score -99989 (perspectiva das brancas)', ar.lines[0].uci==='d8h4' && ar.lines[0].cp===-99989, ar.lines[0].uci+' '+ar.lines[0].cp);
  // mesma posição material, lados trocados: vantagem de dama para as brancas = positivo; para as pretas = negativo
  const qW = (await askA('4k3/8/8/8/8/8/8/3QK3 w - - 0 1', [], 250)).lines[0].cp;
  const qB = (await askA('3qk3/8/8/8/8/8/8/4K3 b - - 0 1', [], 250)).lines[0].cp;
  check('dama a mais: + para as brancas, − para as pretas', qW>500 && qB<-500, qW+' / '+qB);
  // a vez também vem dos lances: depois de e2e4, quem joga são as pretas
  const afterE4 = await askA(start, ['e2e4'], 250);
  check('depois de e2e4 a posição é avaliada com as pretas jogando e a pontuação continua em perspectiva das brancas', Math.abs(afterE4.lines[0].cp)<150 && !!findMoveByUci(gameFromFEN('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1'), afterE4.lines[0].uci), afterE4.lines[0].uci+' '+afterE4.lines[0].cp);

  // 8) isolamento com Stockfish real: a instância de análise não derruba a do bot
  const botSF = new StockfishEngine();
  const botSearch = botSF.bestMove({startFen:start, moves:[], elo:null, movetime:1500});
  await new Promise(r=>setTimeout(r,500));
  const mid = await askA(start, ['d2d4'], 200);                 // análise no meio da busca do bot
  const botRes = await botSearch;                                // o bot tem que terminar normalmente
  check('análise no meio da busca do bot: o bot responde e a análise também', /^[a-h][1-8][a-h][1-8]/.test(botRes.uci) && mid.lines.length===1, botRes.uci+' / '+mid.lines[0].uci);
  const botAfter = await botSF.bestMove({startFen:start, moves:[], elo:1320, movetime:100});
  check('bestMove segue funcionando depois do analyze (MultiPV volta a 1)', /^[a-h][1-8][a-h][1-8]/.test(botAfter.uci), botAfter.uci);
  botSF.dispose(); sa.dispose();

  // 9) profundidade fixa com Stockfish de verdade
  const sd = new StockfishEngine({ hash: 16, deterministic: true });
  const d10 = await sd.analyze({startFen:start, moves:['e2e4'], depth:10, multipv:3});
  check('go depth 10 com Stockfish real: 3 linhas na profundidade 10', d10.lines.length===3 && d10.lines.every(l=>l.depth>=10), d10.lines.map(l=>l.uci+':'+l.cp+'@'+l.depth).join(' '));
  const dm = await sd.analyze({startFen:'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4', moves:[], depth:8, multipv:2});
  check('depth + mate: Qxf7# com +99989 e a 2ª linha existe', dm.lines[0].uci==='h5f7' && dm.lines[0].cp===99989 && dm.lines.length===2, dm.lines.map(l=>l.uci+':'+l.cp).join(' '));
  sd.dispose();
  // reproduzível: dois processos novos, mesma sequência de posições → números idênticos
  const seq = async () => { const e = new StockfishEngine({ hash: 16, deterministic: true }); const out = [];
    for (const m of [[], ['e2e4'], ['e2e4','e7e5'], ['e2e4','e7e5','g1f3']]) out.push(await e.analyze({startFen:start, moves:m, depth:10, multipv:3}));
    e.dispose(); return JSON.stringify(out); };
  check('mesma sequência de posições em dois processos novos = exatamente os mesmos números', (await seq()) === (await seq()));

  sf.dispose();
  console.log(failed ? `\n${failed} falha(s)` : '\ntudo certo');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
