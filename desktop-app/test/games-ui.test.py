# Teste da interface de histórico e revisão: python3 test/games-ui.test.py   (Playwright para Python)
# Joga uma partida pela interface, abre a revisão pelo botão do fim da partida e confere lista, filtros,
# navegação lance a lance, avaliação, gráfico, comentários, estatísticas e destaques.
from playwright.sync_api import sync_playwright
import pathlib, os
ROOT = pathlib.Path(__file__).resolve().parent.parent
APP = ROOT / 'app' / 'index.html'
SHOTS = pathlib.Path(os.environ.get('SHOTS', '/tmp/shots-games')); SHOTS.mkdir(parents=True, exist_ok=True)
errs=[]; fails=[]
def check(n,ok,x=''):
    print(('  ok  ' if ok else ' FAIL ')+n+(('  '+str(x)) if x else ''))
    if not ok: fails.append(n)

with sync_playwright() as p:
    b=p.chromium.launch(); ctx=b.new_context(viewport={'width':1280,'height':900}); pg=ctx.new_page()
    pg.on('console',lambda m: errs.append(m.text) if m.type in('error','warning') else None)
    pg.on('pageerror',lambda e: errs.append('PAGEERROR '+str(e)))
    pg.goto(APP.as_uri()); pg.wait_for_timeout(400)

    # --- aba e estado vazio ---
    check('aba "partidas" existe e está em minúsculas', pg.inner_text('[data-tab=partidas]')=='partidas')
    pg.click('[data-tab=partidas]'); pg.wait_for_timeout(100)
    check('estado vazio orienta o jogador', 'nenhuma partida concluída' in pg.inner_text('#gm-list'))
    pg.screenshot(path=str(SHOTS/'1-vazio.png'))

    # --- partida real (mate do pastor com erro das pretas) e botão de revisão no fim ---
    pg.click('[data-tab=jogar]'); pg.click('#mode-self')
    for mv in ['e4','e5','Dh5','Cc6','Bc4','Cf6','Dxf7']:
        pg.fill('#move-input',mv); pg.press('#move-input','Enter'); pg.wait_for_timeout(120)
    pg.wait_for_timeout(300)
    check('fim da partida oferece "revisar partida"', pg.locator('.end-overlay button', has_text='revisar partida').count()==1)
    pg.click('.end-overlay button:has-text("revisar partida")'); pg.wait_for_timeout(300)
    check('abriu a tela de revisão', pg.is_visible('#rv-view') and not pg.is_visible('#gm-list-view'))
    check('tabuleiro navegável já durante a análise (32 peças)', pg.locator('#rv-board svg.pc').count()==32, pg.locator('#rv-board svg.pc').count())
    check('mostra progresso da análise', 'analisando' in pg.inner_text('#rv-acc') or pg.locator('#rv-acc .rv-acc').count()==1)
    pg.screenshot(path=str(SHOTS/'2-analisando.png'))
    pg.wait_for_selector('#rv-acc .rv-acc', timeout=60000); pg.wait_for_timeout(200)
    gid = pg.evaluate("GameHistory.list()[0].id")

    # --- seleção de lances atualiza tabuleiro, avaliação e comentário ---
    check('começa na posição inicial', 'posição inicial' in pg.inner_text('#rv-nav-info') and pg.locator('#rv-board svg.pc').count()==32)
    check('precisão das duas cores', pg.locator('#rv-acc .rv-acc-box').count()==2)
    acc = pg.evaluate("[...document.querySelectorAll('.rv-acc-num')].map(e=>parseFloat(e.textContent.replace(',','.')))")
    check('precisão brancas > pretas', acc[0]>acc[1], acc)
    pg.press('body','End'); pg.wait_for_timeout(100)
    check('End vai ao último lance (7)', 'lance 7 de 7' in pg.inner_text('#rv-nav-info'))
    check('último lance: avaliação "mate"', pg.inner_text('#rv-evallabel')=='mate')
    pg.press('body','ArrowLeft'); pg.wait_for_timeout(100)     # lance 6: Cf6
    cm = pg.inner_text('#rv-comment')
    check('Cf6 = capivarada, com melhor lance e perda', 'Capivarada' in cm and 'Melhor era' in cm and 'pp' in cm, cm[:140])
    check('selo no tabuleiro e na lista', pg.locator('#rv-board .bdg.ic-capivarada').count()==1 and pg.locator('.rv-mv[data-ply="6"].k-capivarada').count()==1)
    check('seta do melhor lance no tabuleiro', pg.locator('#rv-arrows line').count()==1)
    lab6 = pg.inner_text('#rv-evallabel')
    pg.press('body','Home'); pg.wait_for_timeout(100)
    check('Home volta ao início', 'posição inicial' in pg.inner_text('#rv-nav-info') and pg.locator('#rv-board svg.pc').count()==32)
    pg.click('.rv-mv[data-ply="1"]'); pg.wait_for_timeout(100)
    cm1 = pg.inner_text('#rv-comment')
    check('1.e4 = lance de livro', 'livro' in cm1.lower() and 'Lance de livro' in cm1, cm1[:120])
    check('lance selecionado destacado na lista', pg.locator('.rv-mv.cur').count()==1 and pg.get_attribute('.rv-mv.cur','data-ply')=='1')
    check('último lance marcado no tabuleiro', pg.locator('#rv-board .sq.lastmove').count()==2)
    check('avaliação mudou entre lances', pg.inner_text('#rv-evallabel')!=lab6, (pg.inner_text('#rv-evallabel'), lab6))
    # gráfico: clique navega
    box = pg.locator('#rv-graph').bounding_box()
    pg.mouse.click(box['x']+box['width']*0.5, box['y']+box['height']*0.5); pg.wait_for_timeout(100)
    check('clique no gráfico seleciona o lance', pg.get_attribute('.rv-mv.cur','data-ply') in ('3','4'), pg.get_attribute('.rv-mv.cur','data-ply'))
    check('cursor do gráfico acompanha', float(pg.get_attribute('#rv-gl','x1'))>200)
    # destaques e estatísticas
    check('destaques: 5 grupos', pg.locator('#rv-hl .rv-hl-group').count()==5)
    check('destaque de capivarada lista Cf6', 'Cf6' in pg.inner_text('#rv-hl .k-capivarada') or 'Nf6' in pg.inner_text('#rv-hl .k-capivarada'))
    pg.click('#rv-hl .k-capivarada .chip'); pg.wait_for_timeout(100)
    check('clicar no destaque vai ao lance', pg.get_attribute('.rv-mv.cur','data-ply')=='6')
    st = pg.inner_text('#rv-stats')
    check('estatísticas: classes, especiais e oportunidades', all(w in st for w in ['capivarada','brilhante','livro','forçado','oportunidades perdidas']), st[:80])
    pg.screenshot(path=str(SHOTS/'3-revisao.png'), full_page=True)
    pg.press('body','f'); pg.wait_for_timeout(100)
    check('F gira o tabuleiro (barra de avaliação invertida)', 'flip' in pg.get_attribute('#rv-evalbar','class'))
    pg.press('body','f')
    # voltar
    pg.press('body','Escape'); pg.wait_for_timeout(150)
    check('Esc volta à lista', pg.is_visible('#gm-list-view') and pg.locator('.gm-row').count()==1)
    check('lista mostra precisão depois de analisada', '%' in pg.inner_text('.gm-row .gm-acc'))

    # --- vários registros: resultado, adversário, data, tempo + filtros ---
    pg.evaluate("""(id)=>{
      const base = GameHistory.get(id);
      const mk=(sfx,o)=>GameHistory.save(Object.assign({}, base, {id:id+sfx}, o));
      mk('a',{mode:'bot',playerColor:'w',white:'Jogador',black:'Bot (Difícil, humano)',result:'1-0',termination:'checkmate',date:'2026-11-20T10:00:00.000Z',durationMs:754000});
      mk('b',{mode:'bot',playerColor:'b',white:'Bot (Médio, humano)',black:'Jogador',result:'1-0',termination:'checkmate',date:'2026-11-19T10:00:00.000Z',durationMs:61000});
      mk('c',{mode:'bot',playerColor:'w',white:'Jogador',black:'Bot (Fácil, máquina)',result:'1/2-1/2',termination:'stalemate',date:'2026-11-18T10:00:00.000Z',durationMs:3725000});
      mk('d',{mode:'bot',playerColor:'b',white:'Bot (Mestre, máquina)',black:'Jogador',result:'1-0',termination:'resign',date:'2026-11-17T10:00:00.000Z',durationMs:0});
    }""", gid)
    pg.click('[data-tab=jogar]'); pg.click('[data-tab=partidas]'); pg.wait_for_timeout(150)
    check('lista com 5 partidas', pg.locator('.gm-row').count()==5, pg.locator('.gm-row').count())
    check('mais recente primeiro (a partida jogada agora)', 'Jogador 1 × Jogador 2' in pg.inner_text('.gm-table .gm-row >> nth=0'))
    second = pg.inner_text('.gm-table .gm-row >> nth=1')
    check('linha traz adversário, desfecho, data e tempo', 'Bot (Difícil, humano)' in second and '1-0' in second and 'xeque-mate' in second and '20/11/2026' in second and '12 min 34 s' in second, second.replace('\n',' | '))
    cnt = lambda sel: pg.inner_text(sel)
    check('contadores dos filtros', cnt('[data-res=all]').strip().endswith('5') and cnt('[data-res=win]').strip().endswith('2') and cnt('[data-res=loss]').strip().endswith('2') and cnt('[data-res=draw]').strip().endswith('1') , [cnt('[data-res=all]'),cnt('[data-res=win]'),cnt('[data-res=loss]'),cnt('[data-res=draw]')])
    pg.click('[data-res=win]'); pg.wait_for_timeout(80)
    check('filtro vitórias (ponto de vista de quem jogou)', pg.locator('.gm-row').count()==2 and pg.locator('.gm-row .gm-res.win').count()==2)
    pg.click('[data-res=loss]'); pg.wait_for_timeout(80)
    check('filtro derrotas', pg.locator('.gm-row').count()==2 and pg.locator('.gm-row .gm-res.loss').count()==2)
    pg.click('[data-res=draw]'); pg.wait_for_timeout(80)
    check('filtro empates', pg.locator('.gm-row').count()==1 and pg.locator('.gm-row .gm-res.draw').count()==1)
    pg.click('[data-res=all]'); pg.click('[data-mode=self]'); pg.wait_for_timeout(80)
    check('filtro modalidade 2 jogadores', pg.locator('.gm-row').count()==1)
    pg.click('[data-mode=bot]'); pg.wait_for_timeout(80)
    check('filtro modalidade vs bot', pg.locator('.gm-row').count()==4)
    pg.click('[data-res=draw]'); pg.click('[data-mode=self]'); pg.wait_for_timeout(80)
    check('combinação sem resultado → estado vazio com "limpar filtros"', pg.locator('.gm-row').count()==0 and 'limpar filtros' in pg.inner_text('#gm-list'))
    pg.click('#gm-list [data-go=clear]'); pg.wait_for_timeout(80)
    check('limpar filtros volta a lista toda', pg.locator('.gm-row').count()==5)
    pg.screenshot(path=str(SHOTS/'4-lista.png'), full_page=True)

    # --- revisão de partida das pretas: tabuleiro gira ---
    pg.click(f'.gm-row[data-id="{gid}b"]'); pg.wait_for_timeout(300)
    first_sq = pg.evaluate("document.querySelector('#rv-board .sq .lbl.rank')?.textContent")
    check('jogou de pretas → tabuleiro começa com as pretas embaixo', first_sq=='1', first_sq)
    check('barra do jogador: "você" no lado certo', 'você' in pg.inner_text('#rv-pbot') and 'Bot' in pg.inner_text('#rv-ptop'), (pg.inner_text('#rv-pbot'), pg.inner_text('#rv-ptop')))
    pg.wait_for_selector('#rv-acc .rv-acc', timeout=60000)   # relatório da mesma sequência de lances sai do cache ou é refeito
    pg.screenshot(path=str(SHOTS/'5-revisao-pretas.png'), full_page=True)
    pg.click('#rv-back'); pg.wait_for_timeout(100)

    # --- apagar (confirmação em dois cliques) ---
    pg.click(f'.gm-del[data-id="{gid}d"]'); pg.wait_for_timeout(80)
    check('primeiro clique pede confirmação', 'apagar?' in pg.inner_text(f'.gm-del[data-id="{gid}d"]') and pg.locator('.gm-row').count()==5)
    pg.click(f'.gm-del[data-id="{gid}d"]'); pg.wait_for_timeout(80)
    check('segundo clique apaga', pg.locator('.gm-row').count()==4 and pg.evaluate("(id)=>GameHistory.get(id)===null", gid+'d'))

    # --- notação e janela estreita ---
    pg.click('[data-tab=jogar]'); pg.click('#not-en'); pg.click('[data-tab=partidas]'); pg.click(f'.gm-row[data-id="{gid}"]'); pg.wait_for_timeout(300)
    check('notação inglesa na lista de lances', 'Qxf7#' in pg.inner_text('#rv-moves'))
    pg.click('#rv-back'); pg.click('[data-tab=jogar]'); pg.click('#not-pt'); pg.click('[data-tab=partidas]')
    pg.set_viewport_size({'width':720,'height':900}); pg.wait_for_timeout(150)
    pg.screenshot(path=str(SHOTS/'6-lista-estreita.png'), full_page=True)
    pg.click(f'.gm-row[data-id="{gid}"]'); pg.wait_for_timeout(300)
    check('janela estreita: sem rolagem horizontal', pg.evaluate("document.documentElement.scrollWidth<=document.documentElement.clientWidth+1"))
    pg.screenshot(path=str(SHOTS/'7-revisao-estreita.png'), full_page=True)

    check('sem erros no console', not errs, errs[:3])
    b.close()
print('\nFALHAS:',fails if fails else 'nenhuma')
raise SystemExit(1 if fails else 0)
