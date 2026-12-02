# Teste da análise na interface (Playwright para Python): python3 test/analysis-ui.test.py
# Joga uma partida pela interface, analisa a partida salva e confere Worker, progresso, cache e plano B.
from playwright.sync_api import sync_playwright
import pathlib, json
APP = pathlib.Path(__file__).resolve().parent.parent / 'app' / 'index.html'
errs=[]; fails=[]
def check(n,ok,x=''):
    print(('  ok  ' if ok else ' FAIL ')+n+(('  '+str(x)) if x else ''))
    if not ok: fails.append(n)
with sync_playwright() as p:
    b=p.chromium.launch(); pg=b.new_context().new_page()
    pg.on('console',lambda m: errs.append(m.text) if m.type in('error','warning') else None)
    pg.on('pageerror',lambda e: errs.append('PAGEERROR '+str(e)))
    pg.goto(APP.as_uri()); pg.wait_for_timeout(400)
    # partida real jogada pela interface (2 jogadores): mate do pastor com erro das pretas
    pg.click('#mode-self')
    for mv in ['e4','e5','Dh5','Cc6','Bc4','Cf6','Dxf7']:
        pg.fill('#move-input',mv); pg.press('#move-input','Enter'); pg.wait_for_timeout(120)
    pg.wait_for_timeout(300)
    n = pg.evaluate("GameHistory.list().length")
    check('partida concluída foi salva pela interface', n==1, n)
    gid = pg.evaluate("GameHistory.list()[0].id")
    # monitora travamentos da thread principal durante a análise
    pg.evaluate("""()=>{ window.__gaps=[]; let last=performance.now(); window.__iv=setInterval(()=>{const t=performance.now(); window.__gaps.push(t-last); last=t;},20);
        window.__workers=0; const W=window.Worker; window.Worker=function(...a){window.__workers++; return new W(...a);}; window.Worker.prototype=W.prototype; }""")
    res = pg.evaluate("""async (id)=>{ const prog=[]; const t0=performance.now();
        const rep = await GameAnalysis.run(id,{depth:4,onProgress:(d,t)=>prog.push(d+'/'+t)});
        return {rep, prog, ms:performance.now()-t0, gaps:window.__gaps.slice(), workers:window.__workers}; }""", gid)
    rep=res['rep']
    print('   análise: %d ms, %d lances, depth %d' % (res['ms'], len(rep['plies']), rep['depth']))
    check('usou Web Worker', res['workers']==1, res['workers'])
    check('progresso 1/7..7/7', res['prog']==['%d/7'%i for i in range(1,8)], res['prog'])
    mg=max(res['gaps']); print('   maior intervalo entre ticks da UI: %.0f ms (análise levou %.0f ms)'%(mg,res['ms']))
    check('thread da interface não travou (maior gap < 250 ms)', mg<250, round(mg))
    check('Nf6?? = capivarada e Qxf7# = melhor', rep['plies'][5]['cls']=='capivarada' and rep['plies'][6]['cls']=='melhor' and rep['plies'][6]['san']=='Qxf7#')
    check('classificações especiais vêm do Worker: 1.e4 e 1...e5 = livro, Qxf7# sem rótulo', rep['plies'][0]['special']=='livro' and rep['plies'][1]['special']=='livro' and rep['plies'][6]['special'] is None and rep['summary']['white']['specials'].get('livro')==1 and rep['v']==3 and rep['engine']=='minimax', [p['special'] for p in rep['plies']])
    check('partida analisada = partida salva', rep['gameId']==gid and rep['movesKey']=='e2e4 e7e5 d1h5 b8c6 f1c4 g8f6 h5f7')
    check('relatório cacheado em localStorage', pg.evaluate("(id)=>!!GameAnalysis.get(id)", gid))
    r2 = pg.evaluate("""async (id)=>{ const t=performance.now(); const r=await GameAnalysis.run(id,{depth:4}); return {ms:performance.now()-t, workers:window.__workers, same:r.depth===4}; }""", gid)
    check('segunda chamada vem do cache (sem novo worker, instantânea)', r2['workers']==1 and r2['ms']<50, r2)
    # plano B (sem Worker)
    pg.evaluate("()=>{ window.Worker=undefined; }")
    r3 = pg.evaluate("""async (id)=>{ const prog=[]; const r=await GameAnalysis.run(id,{depth:3,force:true,onProgress:(d,t)=>prog.push(d)}); return {prog, n:r.plies.length, depth:r.depth}; }""", gid)
    check('sem Worker: analisa em fatias na thread principal', r3['n']==7 and r3['prog']==[1,2,3,4,5,6,7] and r3['depth']==3, r3)
    # cancelar
    pg.evaluate("()=>{ delete window.Worker; }")
    c = pg.evaluate("""async (id)=>{ const p=GameAnalysis.run(id,{depth:4,force:true}); GameAnalysis.cancel(); try{ await p; return 'resolveu'; }catch(e){ return e.message; } }""", gid)
    check('cancelar rejeita a promessa', 'cancelada' in c, c)
    e = pg.evaluate("""async ()=>{ try{ await GameAnalysis.run('nao-existe'); return 'ok'; }catch(e){ return e.message; } }""")
    check('id inexistente → erro claro', 'não encontrada' in e, e)
    check('remove() apaga o relatório', pg.evaluate("(id)=>{ GameAnalysis.remove(id); return GameAnalysis.get(id)===null; }", gid))
    check('sem erros no console', not errs, errs[:3])
    b.close()
print('\nFALHAS:',fails if fails else 'nenhuma')
raise SystemExit(1 if fails else 0)
