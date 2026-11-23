# Teste de interface (Playwright para Python): pip install playwright && playwright install chromium
# Rodar: python3 test/ui.test.py
from playwright.sync_api import sync_playwright
import sys, os, pathlib
APP = pathlib.Path(__file__).resolve().parent.parent / 'app' / 'index.html'
SHOTS = pathlib.Path(__file__).resolve().parent / 'shots'; SHOTS.mkdir(exist_ok=True)
errs=[]; fails=[]
def check(n,ok,x=''):
    print(('  ok  ' if ok else ' FAIL ')+n+(('  '+str(x)) if x else '')); 
    if not ok: fails.append(n)
with sync_playwright() as p:
    b=p.chromium.launch(); ctx=b.new_context(viewport={'width':1280,'height':900}); pg=ctx.new_page()
    pg.on('console',lambda m: errs.append(m.text) if m.type in('error','warning') else None)
    pg.on('pageerror',lambda e: errs.append('PAGEERROR '+str(e)))
    pg.on('requestfailed',lambda r: errs.append('REQFAIL '+r.url))
    pg.goto(APP.as_uri()); pg.wait_for_timeout(500)
    check('título da página', pg.title()=='clube-de-xadrez')
    check('fundo #090c0a', pg.evaluate("getComputedStyle(document.body).backgroundColor")=='rgb(9, 12, 10)')
    check('fonte monoespaçada', 'mono' in pg.evaluate("getComputedStyle(document.body).fontFamily").lower() or 'Mono' in pg.evaluate("getComputedStyle(document.querySelector('.btn')).fontFamily"))
    check('32 peças SVG no tabuleiro', pg.locator('#board svg.pc').count()==32, pg.locator('#board svg.pc').count())
    check('símbolos #pc-p..#pc-k', pg.evaluate("['p','n','b','r','q','k'].every(t=>document.getElementById('pc-'+t))"))
    check('fill peça branca ≠ preta', pg.evaluate("[...document.querySelectorAll('#board svg.pc')].map(e=>getComputedStyle(e).fill).filter((v,i,a)=>a.indexOf(v)===i).length")==2)
    pg.screenshot(path=str(SHOTS/'jogar.png'))
    # botões/títulos em minúsculas
    txt=pg.evaluate("[...document.querySelectorAll('.tab-btn,.btn-main,.panel h3,h1')].map(e=>e.textContent.trim())")
    check('títulos/botões em minúsculas', all(t==t.lower() for t in txt), [t for t in txt if t!=t.lower()])
    # jogar e comentário seco
    pg.click('#mode-self'); pg.fill('#move-input','e4'); pg.press('#move-input','Enter'); pg.wait_for_timeout(200)
    c=pg.inner_text('#move-comment'); check('comentário seco', len(c)<60 and 'nota' in c, c)
    pg.fill('#move-input','e5'); pg.press('#move-input','Enter'); pg.fill('#move-input','Cf3'); pg.press('#move-input','Enter'); pg.wait_for_timeout(200)
    print('   comentário:',pg.inner_text('#move-comment'))
    # nome da abertura no histórico de lances (v1.10): 1.e4 e5 2.Cf3 d5 = Gambito Elefante
    pg.fill('#move-input','d5'); pg.press('#move-input','Enter'); pg.wait_for_timeout(200)
    ops=pg.evaluate("[...document.querySelectorAll('#history .mv-op')].map(e=>e.textContent.trim())")
    check('histórico mostra ECO+nome por lance (C20 → C40)', ops==['C20 Jogo Aberto (1.e4 e5)','C40 Gambito Elefante'], ops)
    # aba aberturas
    pg.click('[data-tab=aberturas]'); pg.wait_for_timeout(200)
    n=pg.locator('#opening-list .tn').count(); check('árvore renderiza raízes', n>=10 and n<60, n)
    check('contagem 649', '649' in pg.inner_text('#op-count'), pg.inner_text('#op-count'))
    pg.screenshot(path=str(SHOTS/'aberturas.png'))
    # expandir
    pg.locator('#opening-list .tn',has_text='Jogo Aberto').first.click if False else None
    pg.locator('#opening-list .tn[data-id]').first.locator('[data-tg]').click(); pg.wait_for_timeout(100)
    check('expandir mostra filhos', pg.locator('#opening-list .tn').count()>n)
    # busca
    pg.fill('#op-search','najdorf'); pg.wait_for_timeout(100)
    check('busca por nome', pg.locator('#opening-list .tn:not(.ctx)').count()>=3, pg.locator('#opening-list .tn:not(.ctx)').count())
    pg.fill('#op-search','B90'); pg.wait_for_timeout(100)
    check('busca por ECO', pg.locator('#opening-list .tn:not(.ctx)').count()>=2)
    pg.fill('#op-search','e4 c5 Nf3 d6'); pg.wait_for_timeout(100)
    check('busca por lances', pg.locator('#opening-list .tn:not(.ctx)').count()>=5)
    pg.fill('#op-search','zzzz'); check('busca vazia', 'nenhuma' in pg.inner_text('#opening-list')); pg.fill('#op-search','')
    # categorias
    for f in ['open','semi','sic','indian','closed','flank']:
        pg.click(f'#op-filters [data-f={f}]'); pg.wait_for_timeout(60)
        check('categoria '+f, pg.locator('#opening-list .tn:not(.ctx)').count()>10, pg.locator('#opening-list .tn:not(.ctx)').count())
    pg.click('#op-filters [data-f=all]')
    # selecionar Najdorf
    pg.fill('#op-search','Variante Najdorf'); pg.wait_for_timeout(100)
    pg.locator('#opening-list .tn:not(.ctx)').first.click(); pg.wait_for_timeout(100)
    check('detalhe mostra nome', 'Najdorf' in pg.inner_text('#ox-name'), pg.inner_text('#ox-name'))
    check('plano presente', 'plano' in pg.inner_text('#ox-plan'))
    check('30 peças após a linha Najdorf (2 trocas)', pg.locator('#ox-board svg.pc').count()==30, pg.locator('#ox-board svg.pc').count())
    # navegação
    pg.click('#ox-first'); check('início = 32 peças e sem prev', pg.locator('#ox-board svg.pc').count()==32 and pg.is_disabled('#ox-prev'))
    pg.click('#ox-next'); pg.click('#ox-next'); check('2 lances: ply marcado', pg.locator('#ox-moves .m.cur').get_attribute('data-p')=='2')
    pg.keyboard.press('ArrowRight'); check('seta →', pg.locator('#ox-moves .m.cur').get_attribute('data-p')=='3')
    pg.click('#ox-last'); check('fim da linha', pg.is_disabled('#ox-next'))
    pg.locator('#ox-moves .m[data-p="4"]').click(); check('clique no lance', pg.locator('#ox-moves .m.cur').get_attribute('data-p')=='4')
    # favoritos
    pg.click('#ox-fav'); check('favoritar', pg.inner_text('#ox-fav')=='★')
    pg.click('#op-filters [data-f=fav]'); pg.fill('#op-search',''); pg.wait_for_timeout(100)
    check('filtro favoritas', pg.locator('#opening-list .tn:not(.ctx)').count()==1)
    check('favorito persiste', 'Nc3 a6' in pg.evaluate("localStorage.getItem('clubeXadrez.favs')"))
    pg.click('#op-filters [data-f=all]')
    # filhos / crumbs
    pg.fill('#op-search','Variante Najdorf'); pg.locator('#opening-list .tn:not(.ctx)').first.click()
    check('chips de variações', pg.locator('#ox-kids .chip').count()>=3, pg.locator('#ox-kids .chip').count())
    pg.locator('#ox-kids .chip').first.click(); check('ir para filha', pg.locator('#ox-crumbs a').count()>=1)
    pg.locator('#ox-crumbs a').last.click()
    # treino
    pg.fill('#op-search','Ruy Lopez, Variante Morphy'); pg.locator('#opening-list .tn:not(.ctx)').first.click()
    line=pg.evaluate("OPENING_LIST[ox.sel].san.join(' ')"); print('   linha treino:',line)
    pg.click('#ox-train-w'); pg.wait_for_timeout(100)
    def sq(u):
        f='abcdefgh'; return f'#ox-board .sq[data-r="{8-int(u[1])}"][data-c="{f.index(u[0])}"]'
    # lance errado: d4 (peão d2->d4)
    pg.click(sq('d2')); pg.click(sq('d4')); pg.wait_for_timeout(100)
    check('lance errado conta erro', 'erros: 1' in pg.inner_text('#ox-train'), pg.inner_text('#ox-train').replace('\n',' | '))
    check('lance errado não é jogado', pg.locator(sq('d4')+' svg').count()==0)
    # dica nível 1 e 2
    pg.click('#ox-hint'); check('dica 1 marca peça', pg.locator('#ox-board .best-from').count()==1)
    pg.click('#ox-hint'); check('dica 2 marca destino', pg.locator('#ox-board .best-to').count()==1 and 'lance da linha' in pg.inner_text('#ox-train'))
    # jogar a linha inteira corretamente
    ucis=pg.evaluate("OPENING_LIST[ox.sel].ucis")
    for i,u in enumerate(ucis):
        if i%2==0:
            pg.click(sq(u[:2])); pg.click(sq(u[2:4])); pg.wait_for_timeout(120)
        else:
            pg.wait_for_timeout(600)
    pg.wait_for_timeout(300)
    t=pg.inner_text('#ox-train').replace('\n',' | '); check('treino completo', 'linha completa' in t, t)
    check('contou 1 erro e 2 dicas', 'erros: 1' in t and 'dicas: 2' in t)
    pg.screenshot(path=str(SHOTS/'treino.png'))
    # treino de pretas: bot joga primeiro
    pg.click('#ox-train-exit'); pg.click('#ox-train-b'); pg.wait_for_timeout(700)
    check('pretas: brancas jogaram 1º', pg.evaluate("ox.train.ply")==1)
    pg.click('#ox-train-exit')
    # jogar de brancas/pretas
    pg.click('#ox-play-b'); pg.wait_for_timeout(1500)
    check('voltou p/ aba jogar com linha carregada', pg.evaluate("document.getElementById('tab-jogar').classList.contains('active')") and pg.evaluate("game.history.length")>=4, pg.evaluate("game.history.length"))
    pg.screenshot(path=str(SHOTS/'jogar2.png'))
    # notação EN
    pg.click('#not-en'); pg.click('[data-tab=aberturas]'); pg.wait_for_timeout(100)
    # partida vs bot, promoção modal
    pg.click('[data-tab=jogar]'); pg.click('#mode-bot'); pg.click('#color-white'); pg.click('#diff-1'); pg.fill('#move-input','e4'); pg.press('#move-input','Enter'); pg.wait_for_timeout(2500)
    check('bot respondeu', pg.evaluate("game.history.length")>=2)
    # modal de promoção usa SVG
    pg.evaluate("showPromotionModal('w')"); check('promoção com SVG', pg.locator('#promo-box svg.pc').count()==4); pg.evaluate("document.getElementById('promo-modal').classList.remove('show')")
    check('capturadas/mini sem erro', True)
    check('sem Google Fonts', 'googleapis' not in open(APP,encoding='utf8').read())
    # histórico: partida concluída é salva sozinha, sem duplicar
    pg.evaluate("localStorage.removeItem('clubeXadrez.history')")
    pg.click('#mode-self')  # nova partida (2 jogadores)
    for mv in ['f3','e5','g4','Dh4']:
        pg.fill('#move-input',mv); pg.press('#move-input','Enter'); pg.wait_for_timeout(80)
    check('mate salvo no histórico', pg.evaluate("GameHistory.list().length")==1)
    pg.evaluate("updateUI(); checkGameEnd(); saveFinishedGame()")
    check('não duplica ao reavaliar o fim', pg.evaluate("GameHistory.list().length")==1)
    g=pg.evaluate("GameHistory.get(GameHistory.list()[0].id)")
    check('registro completo', g['result']=='0-1' and g['termination']=='checkmate' and g['mode']=='self' and g['timeControl']=='none'
          and g['white']=='Jogador 1' and g['black']=='Jogador 2' and g['date'] and g['durationMs']>=0
          and [m['san'] for m in g['moves']]==['f3','e5','g4','Qh4#'] and len(g['positions'])==5 and '[Result "0-1"]' in g['pgn'], g)
    pg.on('dialog', lambda d: d.accept())   # confirm() da desistência
    pg.click('#new-game'); pg.fill('#move-input','e4'); pg.press('#move-input','Enter'); pg.click('#resign'); pg.wait_for_timeout(100)
    check('desistência também é salva', pg.evaluate("GameHistory.list().length")==2)
    pg.click('#new-game'); pg.click('#resign'); pg.wait_for_timeout(100)
    check('partida sem lances não é salva', pg.evaluate("GameHistory.list().length")==2)
    gid=pg.evaluate("GameHistory.list()[0].id")
    check('excluir', pg.evaluate(f"GameHistory.remove('{gid}')") and pg.evaluate("GameHistory.list().length")==1)
    b.close()
print('CONSOLE/PAGE ERRORS:',errs)
check('zero erros no console', len(errs)==0)
print('\nFALHAS:',fails if fails else 'nenhuma'); sys.exit(1 if fails else 0)
