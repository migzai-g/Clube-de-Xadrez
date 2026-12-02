/* Engine UCI de mentira, só para testar a camada do stockfish-engine.js sem o pacote `stockfish`.
   Imita o build single-thread: durante o "go" não responde a nada (nem "stop"); ao fim imprime as linhas info e o bestmove.
   As pontuações são do ponto de vista de quem joga, como no UCI de verdade. */
let multipv = 1, pos = '';
require('readline').createInterface({ input: process.stdin }).on('line', line => {
  const t = line.trim().split(/\s+/);
  if (t[0] === 'uci') console.log('id name fake\nuciok');
  else if (t[0] === 'isready') console.log('readyok');
  else if (t[0] === 'setoption' && t[2] === 'MultiPV') multipv = +t[4];
  else if (t[0] === 'position') pos = line;
  else if (t[0] === 'go') {
    const byDepth = t[1] === 'depth', maxD = byDepth ? +t[2] : 3;          // go depth N: sobe até a profundidade N
    const ms = byDepth ? 20 + maxD : (+t[2] || 100);
    setTimeout(() => {
      const mate = /fen 8\/8\/8\/8\/8\/8\/8\/7K/.test(pos);   // posição "de mate": 1ª linha é mate em 3 para quem joga
      const mv = ['e2e4', 'd2d4', 'g1f3', 'c2c4', 'b1c3'];
      const cps = [50, 20, -10, -40, -90];
      for (let d = 1; d <= maxD; d++) for (let k = 1; k <= multipv; k++) {
        const score = mate && k === 1 ? 'mate 3' : 'cp ' + cps[k - 1];
        console.log(`info depth ${d} seldepth ${d} multipv ${k} score ${score} nodes 1 nps 1 pv ${mv[k - 1]} e7e5`);
        if (d === maxD && k === 1) console.log(`info depth ${d} multipv ${k} score cp 999 lowerbound pv h2h4`);   // deve ser ignorada
      }
      console.log('bestmove ' + mv[0] + ' ponder e7e5');
    }, ms);
  } else if (t[0] === 'quit') process.exit(0);
});
