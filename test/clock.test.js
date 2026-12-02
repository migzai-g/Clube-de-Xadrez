/* Testes do relógio (sem dependências): node test/clock.test.js
   Carrega o trecho ENGINE (regras, para o material insuficiente) e o trecho /*@@CLOCK-START@@*\/../*@@CLOCK-END@@*\/ de app/index.html
   num contexto isolado. O tempo é injetado (now()), então nada aqui espera de verdade. */
const fs = require('fs'), vm = require('vm'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8');
const cut = (a, b) => html.slice(html.indexOf(a), html.indexOf(b));
const engine = cut('/*@@ENGINE-START@@*/', '/*@@ENGINE-END@@*/'), clockCode = cut('/*@@CLOCK-START@@*/', '/*@@CLOCK-END@@*/');
const E = vm.runInContext(engine + clockCode + `;({ChessGame,gameFromFEN,TIME_PRESETS,parseTimeControl,normalizeTimeControl,pgnTimeControl,timeControlLabel,
  formatClock,formatPgnClk,createClock,botTimeBudget,botDelayWithin,fallbackLevelForBudget,flagOutcome,sideCanMate,CLOCK_LOW_MS,BOT_SAFETY_MS,BOT_MIN_MS})`,
  vm.createContext({console, Math, Date, Number, String, Infinity}));

let failed = 0;
function check(name, ok, extra=''){ console.log((ok?'  ok  ':' FAIL ')+name+(extra?'  '+extra:'')); if(!ok) failed++; }
let T = 0; const now = () => T;
const mk = (base, inc) => { T = 1000; return E.createClock({baseMs:base, incMs:inc, now, key:'x'}); };

console.log('Controle de tempo (texto)');
const pk = E.TIME_PRESETS.map(p=>p.key).join();
check('presets pedidos', pk==='1+0,2+1,3+0,3+2,5+0,5+3,10+0,10+5,15+10,30+0', pk);
check('grupos bullet / blitz / rápida', E.TIME_PRESETS.filter(p=>p.group==='bullet').length===2 && E.TIME_PRESETS.filter(p=>p.group==='blitz').length===4 && E.TIME_PRESETS.filter(p=>p.group==='rápida').length===4);
let tc = E.parseTimeControl('5+3');
check('5+3 → 300000 ms + 3000 ms', tc && tc.baseMs===300000 && tc.incMs===3000 && tc.key==='5+3');
check('aceita meio minuto e espaços (0.5 + 0 → 30 s)', E.parseTimeControl(' 0.5 + 0 ').baseMs===30000 && E.parseTimeControl('0.5+0').key==='0.5+0');
check('minutos arredondados a 0,5', E.parseTimeControl('2.7+0').key==='2.5+0');
check('rejeita none, lixo, fora dos limites', ['none','','abc','5','5+','-1+0','0+0','0.2+1','181+0','5+61',null,undefined,5].every(s=>E.parseTimeControl(s)===null));
check('normalizeTimeControl: lixo vira none', E.normalizeTimeControl('zzz')==='none' && E.normalizeTimeControl('10+5')==='10+5' && E.normalizeTimeControl(' 7 + 2 ')==='7+2');
check('tag PGN TimeControl em segundos', E.pgnTimeControl('5+3')==='300+3' && E.pgnTimeControl('0.5+0')==='30+0' && E.pgnTimeControl('none')===null);
check('rótulo', E.timeControlLabel('none')==='sem relógio' && E.timeControlLabel('3+2')==='blitz · 3+2' && E.timeControlLabel('7+2')==='7+2');

console.log('Formatação');
check('mm:ss', E.formatClock(298000)==='4:58' && E.formatClock(60000)==='1:00' && E.formatClock(10000)==='0:10' && E.formatClock(125999)==='2:05');
check('horas', E.formatClock(3723000)==='1:02:03');
check('abaixo de 10 s mostra décimos', E.formatClock(9300)==='0:09.3' && E.formatClock(9999)==='0:09.9' && E.formatClock(950)==='0:00.9' && E.formatClock(0)==='0:00.0');
check('nunca negativo', E.formatClock(-50)==='0:00.0');
check('comentário PGN %clk', E.formatPgnClk(298300)==='0:04:58.3' && E.formatPgnClk(300000)==='0:05:00.0' && E.formatPgnClk(3723450)==='1:02:03.4' && E.formatPgnClk(-1)==='0:00:00.0');

console.log('Início e incremento');
let c = mk(300000, 3000);
check('antes do 1º lance nada corre', c.running()===null && c.remaining('w')===300000 && (T+=60000, c.remaining('w')===300000 && c.remaining('b')===300000));
let r = c.press('w');
check('1º lance das brancas: sem desconto e sem incremento', r.ok && c.remaining('w')===300000 && c.log[0]===300000);
check('depois dele corre o das pretas, o das brancas não', c.running()==='b' && (T+=5000, c.remaining('b')===295000 && c.remaining('w')===300000));
r = c.press('b');
check('1º lance das pretas: desconta o tempo, sem incremento', r.ok && c.remaining('b')===295000 && c.log[1]===295000);
T += 10000; r = c.press('w');
check('2º lance das brancas: desconta 10 s e soma o incremento (+3 s)', c.remaining('w')===293000 && c.log[2]===293000);
T += 2000; c.press('b');
check('2º lance das pretas: 295 − 2 + 3', c.remaining('b')===296000);
check('relógio das pretas é independente', c.remaining('w')===293000);
c = mk(60000, 0); c.press('w'); T+=1000; c.press('b'); T+=4000; c.press('w');
check('sem incremento (1+0): só desconta', c.remaining('w')===56000 && c.remaining('b')===59000);
c = mk(300000, 3000); c.press('w'); T+=1000; c.press('b'); T+=100; c.press('w'); T+=100; c.press('b');
check('lances rápidos rendem tempo líquido (incremento > gasto)', c.remaining('w')===300000-100+3000 && c.remaining('b')===300000-1000-100+3000);

console.log('Queda de bandeira');
c = mk(10000, 0); c.press('w'); T+=9999;
check('com 1 ms sobrando ainda não caiu', c.flagged()===null && c.remaining('b')===1);
T+=1;
check('em 0 ms caiu: pretas', c.flagged()==='b' && c.remaining('b')===0);
T+=5000;
check('depois de cair o relógio congela (0)', c.remaining('b')===0 && c.flagged()==='b' && c.isOver() && c.running()===null);
check('lance depois da queda não conta', c.press('b').ok===false && c.log.length===1);
c = mk(10000, 0); c.press('w'); T+=12000;
r = c.press('b');
check('lance feito depois de acabar o tempo = queda (não vale o lance)', r.ok===false && r.flagged==='b' && c.log.length===1 && c.flagged()==='b');
c = mk(10000, 0); c.press('w'); T+=12000;
check('a tela pode ver o tempo estourar sem ninguém ter chamado press', c.remaining('b')===0 && c.flagged()==='b');
c = mk(10000, 5000); c.press('w'); T+=1000; c.press('b'); T+=100; c.press('w'); T+=8000; r = c.press('b');
check('lance com o tempo quase no fim ainda vale e leva o incremento (9000 − 8000 + 5000)', r.ok && c.remaining('b')===6000 && c.flagged()===null);
c = mk(60000, 0); c.press('w'); T+=3000; c.stop(); const frozen = c.remaining('b'); T+=99999;
check('stop() (mate/desistência) congela o relógio', frozen===57000 && c.remaining('b')===57000 && c.flagged()===null && c.isOver());
c = mk(5000, 0);
check('brancas podem demorar no 1º lance sem cair (relógio ainda parado)', (T+=999999, c.flagged()===null && c.remaining('w')===5000));
c = mk(5000, 0); c.press('w'); c.press('b'); T+=6000;
check('brancas caem no 2º lance', c.flagged()==='w');

console.log('Bandeira × material insuficiente');
const board = f => E.gameFromFEN(f).board;
const out = (fen, who) => E.flagOutcome(board(fen), who);
check('adversário com dama: derrota de quem estourou', out('4k3/8/8/8/8/8/8/3QK3 w - - 0 1','b').draw===false && out('4k3/8/8/8/8/8/8/3QK3 w - - 0 1','b').loser==='b');
check('adversário só com o rei: empate', out('4k3/8/8/8/8/8/8/4K3 w - - 0 1','b').draw===true);
check('adversário com rei + cavalo: empate', out('4k3/8/8/8/8/8/8/3NK3 w - - 0 1','b').draw===true);
check('adversário com rei + bispo: empate', out('4k3/8/8/8/8/8/8/3BK3 w - - 0 1','b').draw===true);
check('adversário com peão: derrota', out('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1','b').draw===false);
check('adversário com torre: derrota', out('4k3/8/8/8/8/8/8/3RK3 w - - 0 1','b').draw===false);
check('adversário com dois cavalos: derrota (há mate possível)', out('4k3/8/8/8/8/8/8/2NNK3 w - - 0 1','b').draw===false);
check('adversário com bispos de cores diferentes: derrota', out('4k3/8/8/8/8/8/8/2B1KB2 w - - 0 1','b').draw===false);
check('adversário com bispos da mesma cor: empate', out('4k3/8/8/8/8/8/8/1B2KB2 w - - 0 1','b').draw===true);
check('só importa o material do ADVERSÁRIO (quem estourou tem dama, o outro só o rei: empate)', out('3qk3/8/8/8/8/8/8/4K3 w - - 0 1','b').draw===true);
check('quem estourou são as brancas: olha o material das pretas', out('3qk3/8/8/8/8/8/8/4K3 w - - 0 1','w').draw===false && out('3qk3/8/8/8/8/8/8/4K3 w - - 0 1','w').loser==='w');
check('o resultado é sempre o término timeout', out('4k3/8/8/8/8/8/8/4K3 w - - 0 1','w').result==='timeout');

console.log('Orçamento do bot');
const B = E.botTimeBudget;
check('restante/30 + incremento×0,8 (5+3 com 300 s e nível lento: 12,4 s)', B({remainingMs:300000, incMs:3000, levelMs:99999})===12400);
check('limitado ao tempo do nível/Elo', B({remainingMs:300000, incMs:3000, levelMs:900})===900 && B({remainingMs:600000, incMs:0, levelMs:2000})===2000);
check('com pouco tempo encolhe junto (1 s e sem incremento → 33 ms → mínimo 50)', B({remainingMs:1000, incMs:0, levelMs:2000})===50);
check('respeita a margem de segurança (restante 400 ms, incremento grande)', B({remainingMs:400, incMs:10000, levelMs:2000})===250);
check('mínimo de 50 ms mesmo quase sem tempo', B({remainingMs:120, incMs:0, levelMs:2000})===50 && B({remainingMs:0, incMs:0, levelMs:2000})===50);
check('1+0 com 60 s: 2 s por lance no máximo', B({remainingMs:60000, incMs:0, levelMs:2000})===2000);
check('1+0 com 20 s: ~667 ms', B({remainingMs:20000, incMs:0, levelMs:2000})===667);
let ok = true; for(let rem=0; rem<=300000; rem+=500) for(const inc of [0,1000,5000]) for(const lv of [250,900,2000]){ const b = B({remainingMs:rem, incMs:inc, levelMs:lv}); if(b<50 || (rem>=200 && b>Math.max(50, rem-150)) || b>Math.max(50,lv)) ok = false; }
check('invariantes: ≥ 50 ms, ≤ nível, nunca passa de restante − margem', ok);
check('atraso humano nunca passa do orçamento', E.botDelayWithin(1200, 500)===500 && E.botDelayWithin(300, 500)===300 && E.botDelayWithin(0, 500)===0 && E.botDelayWithin(900, 50)===50);
check('engine antigo: com pouco orçamento usa nível mais leve', E.fallbackLevelForBudget(4, 5000)===4 && E.fallbackLevelForBudget(4, 1000)===2 && E.fallbackLevelForBudget(4, 100)===1 && E.fallbackLevelForBudget(2, 800)===2 && E.fallbackLevelForBudget(1, 10)===1 && E.fallbackLevelForBudget(3, 900)===2);

console.log(failed ? `\n${failed} teste(s) falharam` : '\ntudo certo');
process.exit(failed ? 1 : 0);
