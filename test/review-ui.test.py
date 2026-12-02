# Teste do caminho NOVO da análise na interface (Playwright para Python): python3 test/review-ui.test.py
# Usa um window.stockfish SIMULADO (o Worker não enxerga a ponte do preload; o laço assíncrono roda na thread principal).
# Confere: Stockfish usado com purpose:'review' e profundidade fixa, progresso, cancelar (libera o review), cache por engine,
# plano B (minimax) quando o stub falha no início ou no meio, e o rótulo "Stockfish 19 · prof N" na tela de revisão.
from playwright.sync_api import sync_playwright
import pathlib
APP = pathlib.Path(__file__).resolve().parent.parent / 'app' / 'index.html'
errs=[]; fails=[]
def check(n,ok,x=''):
    print(('  ok  ' if ok else ' FAIL ')+n+(('  '+str(x)) if x else ''))
    if not ok: fails.append(n)

STUB = """()=>{
  window.__calls=[]; window.__ended=0; window.__failAt=0; window.__workers=0;
  const W=window.Worker; window.Worker=function(...a){window.__workers++; return new W(...a);}; window.Worker.prototype=W.prototype;
  window.__stub = {
    bestMove: async()=>{ throw new Error('nao usado'); },
    endReview: async()=>{ window.__ended++; },
    analyze: async req=>{
      window.__calls.push(req);
      await new Promise(r=>setTimeout(r,15));
      if(window.__failAt && window.__calls.length>=window.__failAt) throw new Error('stockfish encerrou');
      const g=gameFromFEN(req.startFen); for(const u of req.moves) g.makeMove(findMoveByUci(g,u));
      const sign=g.turn==='w'?1:-1, r=analyzePosition(g,2);
      return {depth:req.depth, lines:r.list.slice(0,req.multipv).map(x=>({uci:x.uci, pv:[x.uci], cp:sign*x.score, depth:req.depth}))};
    }
  };
  window.stockfish = window.__stub;
}"""
RESET = "()=>{ window.__calls=[]; window.__ended=0; window.__failAt=0; window.__workers=0; window.stockfish=window.__stub; }"

with sync_playwright() as p:
    b=p.chromium.launch(); pg=b.new_context().new_page()
    pg.on('console',lambda m: errs.append(m.text) if m.type in('error','warning') else None)
    pg.on('pageerror',lambda e: errs.append('PAGEERROR '+str(e)))
    pg.goto(APP.as_uri()); pg.wait_for_timeout(400)
    pg.click('#mode-self')
    for mv in ['e4','e5','Dh5','Cc6','Bc4','Cf6','Dxf7']:
        pg.fill('#move-input',mv); pg.press('#move-input','Enter'); pg.wait_for_timeout(120)
    pg.wait_for_timeout(300)
    gid = pg.evaluate("GameHistory.list()[0].id")
    pg.evaluate(STUB)

    # 1) caminho do Stockfish
    r = pg.evaluate("""async (id)=>{ const prog=[]; const rep=await GameAnalysis.run(id,{onProgress:(d,t)=>prog.push(d+'/'+t)});
        return {rep, prog, calls:window.__calls.slice(), ended:window.__ended, workers:window.__workers}; }""", gid)
    rep=r['rep']
    check('relatório do Stockfish: engine, profundidade padrão 16 e versão 3', rep['engine']=='stockfish-19' and rep['depth']==16 and rep['v']==3, (rep['engine'],rep['depth'],rep['v']))
    check('progresso 1/7..7/7 e nenhum Worker (laço assíncrono na thread principal)', r['prog']==['%d/7'%i for i in range(1,8)] and r['workers']==0, r['prog'])
    check("todo pedido usa purpose:'review', depth 16 e multipv 2", r['calls'] and all(c['purpose']=='review' and c['depth']==16 and c['multipv']==2 for c in r['calls']), len(r['calls']))
    check('no máximo uma busca por posição (≤ 8 posições + confirmações)', len(r['calls'])<=8+2, len(r['calls']))
    check('terminou: processo review descartado (endReview)', r['ended']>=1, r['ended'])
    check('lances com depth/formato esperados', all(k in rep['plies'][0] for k in ['evalBefore','evalAfter','mateBefore','mateAfter','bestUci','bestSan','pv','loss','accuracy','cls','missed','critical','special','specialInfo','depth']))
    check('Qxf7# = melhor, mateAfter +1 (perspectiva das brancas)', rep['plies'][6]['san']=='Qxf7#' and rep['plies'][6]['mateAfter']==1 and rep['plies'][6]['cls']=='melhor', rep['plies'][6])

    # 2) cache: mesma engine/profundidade = instantâneo, sem novas buscas
    pg.evaluate(RESET)
    r2 = pg.evaluate("""async (id)=>{ const t=performance.now(); await GameAnalysis.run(id,{}); return {ms:performance.now()-t, calls:window.__calls.length}; }""", gid)
    check('segunda chamada vem do cache (0 buscas)', r2['calls']==0 and r2['ms']<50, r2)
    r2b = pg.evaluate("""async (id)=>{ const rep=await GameAnalysis.run(id,{depth:12,force:true}); return {d:rep['depth'], c:window.__calls.every(c=>c.depth===12)}; }""", gid)
    check('run(id,{depth}) continua aceitando profundidade', r2b['d']==12 and r2b['c'], r2b)

    # 3) cache considera a engine
    pg.evaluate(RESET)
    r3 = pg.evaluate("""async (id)=>{ window.stockfish=undefined; const a=await GameAnalysis.run(id,{});   // sem Stockfish: minimax (profundidade antiga)
        window.stockfish=window.__stub; const calls0=window.__calls.length; const c=await GameAnalysis.run(id,{});   // com Stockfish: o cache do minimax não vale
        return {a:[a.engine,a.depth], c:[c.engine,c.depth], refeito: window.__calls.length>calls0}; }""", gid)
    check('sem window.stockfish: minimax com ANALYSIS_DEPTH', r3['a']==['minimax',4], r3['a'])
    check('voltou o Stockfish: relatório do minimax em cache NÃO é reaproveitado', r3['c']==['stockfish-19',16] and r3['refeito'], r3)

    # 4) cancelar no meio e rodar de novo
    pg.evaluate(RESET)
    r4 = pg.evaluate("""async (id)=>{ let n=0; const p=GameAnalysis.run(id,{force:true,onProgress:d=>{ n=d; if(d===3) GameAnalysis.cancel(); }});
        let msg; try{ await p; msg='resolveu'; }catch(e){ msg=e.message; }
        await new Promise(r=>setTimeout(r,200));
        const callsAfterCancel=window.__calls.length; await new Promise(r=>setTimeout(r,200));
        return {msg, n, job:GameAnalysis._job, ended:window.__ended, parou:window.__calls.length===callsAfterCancel}; }""", gid)
    check('cancelar no meio rejeita, libera o review e a busca para', 'cancelada' in r4['msg'] and r4['job'] is None and r4['ended']>=1 and r4['parou'], r4)
    pg.evaluate(RESET)
    r4b = pg.evaluate("""async (id)=>{ const rep=await GameAnalysis.run(id,{force:true}); return [rep.engine, rep.plies.length]; }""", gid)
    check('rodar de novo depois de cancelar funciona', r4b==['stockfish-19',7], r4b)

    # 5) plano B: o stub falha logo no início e no meio — nunca dados misturados
    for label, at in [('no início',1), ('no meio',5)]:
        pg.evaluate(RESET)
        r5 = pg.evaluate("""async ([id,at])=>{ window.__failAt=at; const prog=[]; const rep=await GameAnalysis.run(id,{force:true,onProgress:d=>prog.push(d)});
            return {engine:rep.engine, depth:rep.depth, n:rep.plies.length, depths:[...new Set(rep.plies.map(p=>p.depth))], prog, ended:window.__ended, v:rep.v, saved:GameAnalysis.get(id).engine}; }""", [gid, at])
        check('stub falha %s: refaz tudo no minimax (engine minimax, depth 4, 7 lances, todos com a mesma profundidade)'%label,
              r5['engine']=='minimax' and r5['depth']==4 and r5['n']==7 and all(d<=4 for d in r5['depths']) and r5['saved']=='minimax', r5)
        check('stub falha %s: processo review descartado e progresso recomeça do zero'%label, r5['ended']>=1 and r5['prog'][-1]==7 and (at==1 or 0 in r5['prog']), r5['prog'])

    # 6) tela de revisão: rótulo discreto "Stockfish 19 · prof N" e relatório antigo (sem engine) não quebra
    pg.evaluate(RESET)
    pg.evaluate("async (id)=>{ await GameAnalysis.run(id,{force:true}); }", gid)
    pg.evaluate("(id)=>rvOpen(id)", gid); pg.wait_for_timeout(300)
    txt = pg.inner_text('#rv-acc')
    check('revisão mostra "Stockfish 19 · prof 16"', 'Stockfish 19 · prof 16' in txt, txt)
    pg.evaluate("""(id)=>{ const all=GameAnalysis._read(); const r=all[id]; delete r.engine; localStorage.setItem(ANALYSIS_KEY, JSON.stringify(all)); }""", gid)
    pg.evaluate("(id)=>{ rv.rep=GameAnalysis.get(id); rvRenderAll(); }", gid)
    txt2 = pg.inner_text('#rv-acc')
    check('relatório sem campo engine não quebra a tela (mostra o motor do app)', 'motor do app' in txt2, txt2)
    check('sem erros no console', not errs, errs[:3])
    b.close()
print('\nFALHAS:',fails if fails else 'nenhuma')
raise SystemExit(1 if fails else 0)
