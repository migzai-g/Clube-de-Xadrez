/* Testes do Elo do bot (sem dependências): node test/elo.test.js
   Carrega só o trecho /*@@ELO-START@@*\/../*@@ELO-END@@*\/ de app/index.html (decisão pura, sem window/DOM). */
const fs = require('fs'), vm = require('vm'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8');
const code = html.slice(html.indexOf('/*@@ELO-START@@*/'), html.indexOf('/*@@ELO-END@@*/'));
const E = vm.runInContext(code + `;({ELO_MIN,ELO_MAX,ELO_LIMIT,ELO_DEFAULT,SF_LEVELS,LEVEL_ELOS,normalizeElo,isMaxElo,engineElo,
  levelForElo,msForElo,eloText,sfEloLabel,migrateBotElo})`, vm.createContext({Math, Number, isFinite, Infinity}));

let failed = 0;
function check(name, ok, extra=''){ console.log((ok?'  ok  ':' FAIL ')+name+(extra?'  '+extra:'')); if(!ok) failed++; }

console.log('Elo do bot');
check('intervalo 1320–3190 + máximo (3200)', E.ELO_MIN===1320 && E.ELO_LIMIT===3190 && E.ELO_MAX===3200);
check('atalhos: fácil 1320, médio 1800, difícil 2400, mestre máximo', E.LEVEL_ELOS[1]===1320 && E.LEVEL_ELOS[2]===1800 && E.LEVEL_ELOS[3]===2400 && E.LEVEL_ELOS[4]===3200);
check('normalizeElo arredonda ao passo de 10', E.normalizeElo(1853)===1850 && E.normalizeElo('1857')===1860);
check('normalizeElo limita embaixo', E.normalizeElo(900)===1320 && E.normalizeElo(-5)===1320);
check('normalizeElo: acima de 3190 vira máximo', E.normalizeElo(3195)===3200 && E.normalizeElo(5000)===3200 && E.normalizeElo(3190)===3190);
check('normalizeElo rejeita lixo', E.normalizeElo(null)===null && E.normalizeElo(undefined)===null && E.normalizeElo('abc')===null && E.normalizeElo(true)===null && E.normalizeElo('')===null && E.normalizeElo(NaN)===null);
check('engineElo: máximo = null (sem limite); resto passa direto', E.engineElo(3200)===null && E.engineElo(1850)===1850 && E.engineElo(3190)===3190);

console.log('Nível mais próximo (livro / estilo humano / engine antigo)');
check('atalhos mapeiam para o próprio nível', [1320,1800,2400,3200].map(E.levelForElo).join()==='1,2,3,4');
check('Elo intermediário vai ao nível mais próximo', E.levelForElo(1500)===1 && E.levelForElo(1600)===2 && E.levelForElo(2000)===2 && E.levelForElo(2150)===3 && E.levelForElo(2700)===3 && E.levelForElo(2900)===4 && E.levelForElo(3190)===4);
check('empate (ponto médio) cai no nível mais baixo', E.levelForElo(1560)===1);

console.log('Tempo por lance acompanha o Elo');
check('nos atalhos é o valor de SF_LEVELS', E.msForElo(1320)===250 && E.msForElo(1800)===500 && E.msForElo(2400)===900);
check('máximo = o atual (2000 ms)', E.msForElo(3200)===2000 && E.SF_LEVELS[4].ms===2000);
check('interpola entre os níveis (1560 → 380, 2100 → 700)', E.msForElo(1560)===380 && E.msForElo(2100)===700, E.msForElo(1560)+' '+E.msForElo(2100));
let mono = true; for(let e=1320;e<3190;e+=10) if(E.msForElo(e+10) < E.msForElo(e)) mono = false;
check('nunca diminui quando o Elo sobe', mono);
check('3190 já usa o tempo do máximo', E.msForElo(3190)===2000);

console.log('Rótulos');
check('texto do Elo', E.eloText(1850)==='1850' && E.eloText(3200)==='máximo');
check('rótulo do hint: atalhos mantêm o de sempre', E.sfEloLabel(1320)==='≈ 1300' && E.sfEloLabel(1800)==='≈ 1800' && E.sfEloLabel(3200)==='força máxima' && E.sfEloLabel(1850)==='Elo 1850');

console.log('Migração das configurações salvas');
check('só `difficulty` antigo → mesmo nível', [1,2,3,4].map(d=>E.migrateBotElo({difficulty:d})).join()==='1320,1800,2400,3200');
check('botElo novo tem prioridade sobre difficulty', E.migrateBotElo({settings:{botElo:1850}, difficulty:3})===1850);
check('botElo novo é normalizado', E.migrateBotElo({settings:{botElo:1853}})===1850 && E.migrateBotElo({settings:{botElo:9999}})===3200);
check('botElo inválido cai no difficulty antigo', E.migrateBotElo({settings:{botElo:'x'}, difficulty:3})===2400);
check('nada salvo / lixo → padrão (1800 = médio)', E.migrateBotElo(null)===1800 && E.migrateBotElo({})===1800 && E.migrateBotElo({difficulty:9})===1800 && E.migrateBotElo('x')===1800 && E.ELO_DEFAULT===1800);
check('o nível derivado do Elo migrado é o mesmo de antes', [1,2,3,4].every(d=>E.levelForElo(E.migrateBotElo({difficulty:d}))===d));

console.log(failed ? `\n${failed} teste(s) falharam` : '\ntudo certo');
process.exit(failed ? 1 : 0);
