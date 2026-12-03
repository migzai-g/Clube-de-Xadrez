# Teste de interface do relógio. Usa page.clock (tempo falso do Playwright) para simular o tempo sem esperar de verdade
# e um window.stockfish SIMULADO (como em stockfish-ui.test.py). Rodar: python3 test/clock-ui.test.py
from playwright.sync_api import sync_playwright
import pathlib, shutil, json
APP = pathlib.Path(__file__).resolve().parent.parent / 'app' / 'index.html'
fails = []
def check(n, ok, x=''):
    print(('  ok  ' if ok else ' FAIL ') + n + (('  ' + str(x)) if x else ''))
    if not ok: fails.append(n)

# Stub: bestMove registra o pedido e devolve o 1º lance legal depois de STUB_DELAY ms (window.__delay); analyze devolve linhas simples.
STUB = """
window.__calls = {best: []}; window.__delay = 50;
const uciOf = m => 'abcdefgh'[m.from.col] + (8-m.from.row) + 'abcdefgh'[m.to.col] + (8-m.to.row) + (m.promotion ? 'q' : '');
window.stockfish = {
  analyze: async (req) => {
    await new Promise(r => setTimeout(r, 30));
    const sign = game.turn === 'w' ? 1 : -1;
    const legal = game.allLegalMoves(game.turn).slice(0, req.multipv);
    return {depth: 22, lines: legal.map((m, i) => ({uci: uciOf(m), pv: [uciOf(m)], cp: sign * (40 - 15 * i), depth: 22}))};
  },
  bestMove: async (req) => {
    window.__calls.best.push({elo: req.elo, movetime: req.movetime, t: Date.now()});
    await new Promise(r => setTimeout(r, window.__delay));
    return {uci: uciOf(game.allLegalMoves(game.turn)[0])};
  }
};
"""
play = lambda pg, mv: (pg.fill('#move-input', mv), pg.press('#move-input', 'Enter'))
exe = shutil.which('google-chrome') or None
txt = lambda pg, sel: pg.inner_text(sel).strip()
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=exe) if exe else p.chromium.launch()
    def page(stub=True, saved=None, fake_time=True):
        ctx = b.new_context(viewport={'width': 1280, 'height': 900})
        pg = ctx.new_page()
        pg.errors = []
        pg.on('pageerror', lambda e: pg.errors.append(str(e)))
        pg.on('dialog', lambda d: d.accept())
        if fake_time: pg.clock.install(time=1_700_000_000)   # segundos desde 1970
        if saved is not None:
            pg.add_init_script("if(!localStorage.getItem('__seeded')){localStorage.setItem('clubeXadrez.v2', %s);localStorage.setItem('__seeded','1');}" % json.dumps(json.dumps(saved)))
        if stub: pg.add_init_script(STUB)
        pg.goto(APP.as_uri()); pg.clock.run_for(400)
        return pg
    # 1) padrão: sem relógio, nada muda
    pg = page(fake_time=False)
    check('padrão: sem relógio', pg.evaluate('clock') is None and pg.evaluate("settings.timeControl") == 'none' and txt(pg, '#tc-select') != '')
    check('padrão: faixas de relógio escondidas', not pg.is_visible('#pl-top') and not pg.is_visible('#pl-bot'))
    play(pg, 'e4'); pg.wait_for_timeout(200)
    check('sem relógio o "voltar jogada" funciona', pg.is_enabled('#undo-move'))
    pg.click('#undo-move'); pg.wait_for_timeout(100)
    check('sem relógio o voltar jogada desfaz', pg.evaluate('game.history.length') == 0)
    check('seletor mostra as opções pedidas', pg.eval_on_selector_all('#tc-select option', 'os=>os.map(o=>o.value)') == ['none', '1+0', '2+1', '3+0', '3+2', '5+0', '5+3', '10+0', '10+5', '15+10', '30+0', 'custom'])

    # 2) escolher não mexe na partida em curso; vale na próxima
    pg = page()
    play(pg, 'e4'); pg.clock.run_for(100)
    pg.select_option('#tc-select', '5+3'); pg.clock.run_for(50)
    check('mudar o controle não cria relógio na partida em curso', pg.evaluate('clock') is None and not pg.is_visible('#pl-bot'))
    check('dica avisa que vale na próxima partida', 'próxima nova partida' in txt(pg, '#tc-hint'), txt(pg, '#tc-hint'))
    check('persistiu em settings.timeControl', pg.evaluate("JSON.parse(localStorage.getItem('clubeXadrez.v2')).settings.timeControl") == '5+3')
    pg.click('#new-game'); pg.clock.run_for(100)
    check('nova partida cria o relógio 5+3', pg.evaluate('clock && clock.key') == '5+3' and pg.is_visible('#pl-top') and pg.is_visible('#pl-bot'))
    check('relógios mostram 5:00 antes do 1º lance', txt(pg, '#pl-top .pl-clock') == '5:00' and txt(pg, '#pl-bot .pl-clock') == '5:00')
    check('dica não avisa mais (já está em uso)', 'próxima' not in txt(pg, '#tc-hint'), txt(pg, '#tc-hint'))
    pg.reload(); pg.clock.run_for(400)
    check('recarregar mantém a escolha e já abre com relógio', pg.input_value('#tc-select') == '5+3' and pg.evaluate('clock && clock.key') == '5+3')

    # 3) início, destaque do lado ativo, incremento (tempo falso)
    pg = page(saved={'settings': {'timeControl': '5+3', 'style': 'machine', 'book': False, 'notation': 'pt', 'sound': False}, 'mode': 'self', 'playerColor': 'w'})
    pg.click('#new-game'); pg.clock.run_for(100)
    pg.clock.run_for(20000)
    check('antes do 1º lance nada corre (20 s parados)', txt(pg, '#pl-bot .pl-clock') == '5:00' and txt(pg, '#pl-top .pl-clock') == '5:00')
    check('brancas embaixo e destacadas (vez delas)', 'active' in pg.get_attribute('#pl-bot', 'class') and 'active' not in pg.get_attribute('#pl-top', 'class'))
    play(pg, 'e4'); pg.clock.run_for(100)
    check('depois do 1º lance das brancas corre o das pretas', 'running' in pg.get_attribute('#pl-top', 'class') and 'active' in pg.get_attribute('#pl-top', 'class') and 'running' not in pg.get_attribute('#pl-bot', 'class'))
    pg.clock.run_for(7000)
    t = txt(pg, '#pl-top .pl-clock')
    check('o relógio das pretas desceu ~7 s (4:52 ou 4:53)', t in ('4:52', '4:53'), t)
    check('brancas continuam em 5:00 (sem incremento no 1º lance)', txt(pg, '#pl-bot .pl-clock') == '5:00')
    play(pg, 'e5'); pg.clock.run_for(100)
    pg.clock.run_for(4000); play(pg, 'Cf3'); pg.clock.run_for(100)
    w = pg.evaluate('clock.remaining("w")')
    check('2º lance das brancas: gastou ~4 s e ganhou +3 s de incremento (~299 s)', 298000 <= w <= 299000, w)
    check('lado ativo troca', 'active' in pg.get_attribute('#pl-top', 'class'))
    pg.clock.run_for(60000)
    pg.click('#nav-first'); pg.clock.run_for(5000)
    b1 = pg.evaluate('clock.remaining("b")'); pg.clock.run_for(5000); b2 = pg.evaluate('clock.remaining("b")')
    check('revendo lances anteriores o relógio continua correndo', b1 - b2 >= 4900 and pg.evaluate('viewIdx') is not None, (b1, b2))
    pg.click('[data-tab=partidas]'); pg.clock.run_for(5000); b3 = pg.evaluate('clock.remaining("b")')
    check('em outra aba do app o relógio continua correndo', b2 - b3 >= 4900, (b2, b3))
    pg.click('[data-tab=jogar]'); pg.click('#nav-last')
    check('"voltar jogada" desativado com relógio', pg.is_disabled('#undo-move') and 'relógio' in (pg.get_attribute('#undo-move', 'title') or ''))
    pg.evaluate('undoMove()'); check('undoMove() chamado direto também não faz nada', pg.evaluate('game.history.length') == 3)

    # 4) tabuleiro invertido: relógios seguem o tabuleiro
    pg.click('#flip-board'); pg.clock.run_for(200)
    check('girar o tabuleiro troca as faixas (pretas embaixo)', 'Jogador 2' in txt(pg, '#pl-bot .pl-name') and 'Jogador 1' in txt(pg, '#pl-top .pl-name'), (txt(pg, '#pl-bot .pl-name'), txt(pg, '#pl-top .pl-name')))
    check('relógio de baixo é o das pretas', txt(pg, '#pl-bot .pl-clock') == pg.evaluate('formatClock(clock.remaining("b"))'))

    # 5) abaixo de 10 s: décimos e "pouco tempo"
    pg = page(saved={'settings': {'timeControl': '1+0', 'style': 'machine', 'book': False, 'notation': 'pt', 'sound': False}, 'mode': 'self', 'playerColor': 'w'})
    pg.click('#new-game'); pg.clock.run_for(100)
    play(pg, 'e4'); pg.clock.run_for(100)
    pg.clock.run_for(40000)
    pg.clock.run_for(8000)
    cls = pg.get_attribute('#pl-top .pl-clock', 'class'); t = txt(pg, '#pl-top .pl-clock')
    check('com ~12 s: pouco tempo e sem décimos', 'low' in cls and '.' not in t, (cls, t))
    pg.clock.run_for(3000)
    t = txt(pg, '#pl-top .pl-clock')
    check('abaixo de 10 s mostra décimos (0:0x.y)', t.startswith('0:0') and '.' in t, t)
    t1 = txt(pg, '#pl-top .pl-clock'); pg.clock.run_for(300); t2 = txt(pg, '#pl-top .pl-clock')
    check('os décimos andam (atualiza a ~10 Hz)', t1 != t2, (t1, t2))

    # 6) queda de bandeira: pretas estouram (adversário tem material → derrota)
    pg.clock.run_for(20000)
    check('bandeira: partida encerra com timeout', pg.evaluate('game.gameOver && game.result') == 'timeout' and pg.evaluate('game.loser') == 'b')
    st = txt(pg, '#status')
    check('mensagem de fim de jogo', 'perderam por tempo' in st and 'Pretas' in st and 'Brancas vencem' in st, st)
    check('relógio zerado e marcado', txt(pg, '#pl-top .pl-clock') == '0:00.0' and 'flag' in pg.get_attribute('#pl-top .pl-clock', 'class'))
    check('lances bloqueados depois da queda', (play(pg, 'e5'), pg.clock.run_for(100), pg.evaluate('game.history.length'))[2] == 1 and 'terminou' in txt(pg, '#input-msg'), txt(pg, '#input-msg'))
    check('overlay de fim de jogo aparece', pg.locator('.end-overlay').count() == 1)
    check('barra de avaliação final: brancas vencem (+M)', txt(pg, '#evalbar-label') == '+M', txt(pg, '#evalbar-label'))
    rec = pg.evaluate("GameHistory.get(GameHistory.list()[0].id)")
    check('registro: termination=timeout, result=1-0, timeControl=1+0', rec and rec['termination'] == 'timeout' and rec['result'] == '1-0' and rec['timeControl'] == '1+0', rec and (rec['termination'], rec['result'], rec['timeControl']))
    check('PGN: [TimeControl "60+0"], [Termination "Time forfeit"], resultado 1-0', rec and '[TimeControl "60+0"]' in rec['pgn'] and '[Termination "Time forfeit"]' in rec['pgn'] and rec['pgn'].strip().endswith('1-0'), rec and rec['pgn'])
    check('PGN: comentário %clk no 1º lance', rec and '1. e4 {[%clk 0:01:00.0]}' in rec['pgn'].replace('\n', ' '), rec and rec['pgn'])
    check('moves guardam clk (ms) e o 1º é 60000', rec and rec['moves'][0].get('clk') == 60000, rec and rec['moves'])
    pg.click('[data-tab=partidas]'); pg.clock.run_for(300)
    body = pg.inner_text('#tab-partidas')
    check('lista mostra o controle de tempo e o término', '1+0' in body and 'tempo esgotado' in body, body[:200])
    check('sem erros de página', not pg.errors, pg.errors)

    # 7) queda com adversário sem material → empate
    pg = page(saved={'settings': {'timeControl': '1+0', 'style': 'machine', 'book': False, 'notation': 'pt', 'sound': False}, 'mode': 'self', 'playerColor': 'w'})
    pg.click('#new-game'); pg.clock.run_for(100)
    # brancas só com rei + cavalo; pretas com dama (a posição não é empate por material): pretas estouram → empate
    pg.evaluate("""(() => { const g = gameFromFEN('3qk3/8/8/8/8/8/8/3NK3 w - - 0 1'); game.board = g.board; game.kingPos = {w: game.findKing('w'), b: game.findKing('b')}; game.castling = {wk:false,wq:false,bk:false,bq:false}; })()""")
    play(pg, 'Cc3'); pg.clock.run_for(100); pg.clock.run_for(61000)
    check('bandeira com adversário sem material para o mate = empate', pg.evaluate('game.result') == 'timeout' and pg.evaluate('game.timeoutDraw') is True and pg.evaluate('resultToken()') == '1/2-1/2', pg.evaluate('[game.result, game.timeoutDraw, resultToken()]'))
    check('mensagem de empate', 'Empate' in txt(pg, '#status') and 'material' in txt(pg, '#status'), txt(pg, '#status'))
    rec = pg.evaluate("GameHistory.get(GameHistory.list()[0].id)")
    check('registro do empate por tempo: result 1/2-1/2 e termination timeout', rec and rec['result'] == '1/2-1/2' and rec['termination'] == 'timeout', rec and (rec['result'], rec['termination']))

    # 8) lance depois do tempo (sem o tick ter rodado) = bandeira, o lance não é feito
    pg = page(saved={'settings': {'timeControl': '1+0', 'style': 'machine', 'book': False, 'notation': 'pt', 'sound': False}, 'mode': 'self', 'playerColor': 'w'})
    pg.click('#new-game'); pg.clock.run_for(100)
    play(pg, 'e4'); pg.clock.run_for(100)
    pg.evaluate("clearInterval(clockTimer)")                       # nenhum tick: só o próprio lance percebe o estouro
    pg.clock.run_for(61000)
    play(pg, 'e5'); pg.clock.run_for(100)
    check('lance tardio não vale: caiu por tempo e o lance não foi feito', pg.evaluate('game.result') == 'timeout' and pg.evaluate('game.history.length') == 1 and pg.evaluate('game.loser') == 'b')

    # 9) fim por mate/desistência para o relógio e grava o tempo por lance
    pg = page(saved={'settings': {'timeControl': '3+2', 'style': 'machine', 'book': False, 'notation': 'pt', 'sound': False}, 'mode': 'self', 'playerColor': 'w'})
    pg.click('#new-game'); pg.clock.run_for(100)
    for mv, dt in [('f3', 1000), ('e5', 2000), ('g4', 1500), ('Dh4', 500)]:
        pg.clock.run_for(dt); play(pg, mv); pg.clock.run_for(50)
    check('mate encerra a partida', pg.evaluate('game.result') == 'checkmate')
    r1 = pg.evaluate('clock.remaining("w")'); pg.clock.run_for(30000); r2 = pg.evaluate('clock.remaining("w")')
    check('relógio parado depois do mate', r1 == r2 and pg.evaluate('clock.isOver()'))
    rec = pg.evaluate("GameHistory.get(GameHistory.list()[0].id)")
    clks = [m.get('clk') for m in rec['moves']]
    check('registro: timeControl 3+2 e clk em todos os lances', rec['timeControl'] == '3+2' and all(isinstance(c, int) for c in clks), clks)
    check('clk: brancas 1º lance = 180000, 2º = +2 s de incremento', clks[0] == 180000 and clks[2] > 175000 and clks[2] <= 180000 - 1500 + 2000, clks)
    check('PGN com [TimeControl "180+2"] e comentários nos dois lados', '[TimeControl "180+2"]' in rec['pgn'] and rec['pgn'].count('[%clk') == 4 and '1... e5' in rec['pgn'].replace('\n', ' '), rec['pgn'])
    check('PGN: sem [Termination] no mate', '[Termination' not in rec['pgn'])
    pg = page(saved={'settings': {'timeControl': '3+2', 'style': 'machine', 'book': False, 'notation': 'pt', 'sound': False}, 'mode': 'self', 'playerColor': 'w'})
    pg.click('#new-game'); pg.clock.run_for(100); play(pg, 'e4'); pg.clock.run_for(100); play(pg, 'e5'); pg.clock.run_for(100)
    pg.click('#resign'); pg.clock.run_for(100)
    rr = pg.evaluate('clock.remaining("w")'); pg.clock.run_for(20000)
    check('desistência: relógio congela e o registro leva o tempo', pg.evaluate('clock.remaining("w")') == rr and pg.evaluate("GameHistory.get(GameHistory.list()[0].id).moves[0].clk") == 180000)

    # 10) personalizado
    pg = page()
    pg.select_option('#tc-select', 'custom'); pg.clock.run_for(50)
    check('personalizado mostra os campos', pg.is_visible('#tc-custom') and pg.is_visible('#tc-min') and pg.is_visible('#tc-inc'))
    pg.fill('#tc-min', '7'); pg.fill('#tc-inc', '2'); pg.dispatch_event('#tc-inc', 'change'); pg.clock.run_for(50)
    check('7+2 vira a escolha (e continua em "personalizado")', pg.evaluate('settings.timeControl') == '7+2' and pg.input_value('#tc-select') == 'custom')
    pg.fill('#tc-min', '5'); pg.fill('#tc-inc', '0'); pg.dispatch_event('#tc-inc', 'change'); pg.clock.run_for(50)
    check('personalizado que coincide com um preset não fecha os campos', pg.input_value('#tc-select') == 'custom' and pg.is_visible('#tc-min'))
    pg.fill('#tc-min', '999'); pg.dispatch_event('#tc-min', 'change'); pg.clock.run_for(50)
    check('fora do limite é limitado (180 min)', pg.evaluate('settings.timeControl') == '180+0', pg.evaluate('settings.timeControl'))
    pg.fill('#tc-min', '0.5'); pg.fill('#tc-inc', '0'); pg.dispatch_event('#tc-inc', 'change'); pg.click('#new-game'); pg.clock.run_for(100)
    check('0.5+0: 0:30 no relógio', txt(pg, '#pl-bot .pl-clock') == '0:30', txt(pg, '#pl-bot .pl-clock'))
    pg.reload(); pg.clock.run_for(400)
    check('personalizado persiste e reabre os campos', pg.input_value('#tc-select') == 'custom' and pg.input_value('#tc-min') == '0.5')
    pg.select_option('#tc-select', 'none'); pg.click('#new-game'); pg.clock.run_for(100)
    check('voltar a "sem relógio" esconde as faixas', pg.evaluate('clock') is None and not pg.is_visible('#pl-bot') and pg.is_enabled('#undo-move') == False)

    # 11) vs bot (Stockfish simulado)
    pg = page(saved={'settings': {'timeControl': '5+3', 'style': 'human', 'book': False, 'notation': 'pt', 'sound': False, 'botElo': 3200}, 'mode': 'bot', 'playerColor': 'w'})
    pg.click('#new-game'); pg.clock.run_for(100)
    play(pg, 'e4'); pg.clock.run_for(100)
    check('o relógio do bot corre enquanto ele pensa', 'running' in pg.get_attribute('#pl-top', 'class') and 'active' in pg.get_attribute('#pl-top', 'class'))
    pg.clock.run_for(3000)
    calls = pg.evaluate('window.__calls.best')
    check('bot usou o orçamento (≤ 2000 ms, nível máximo) em vez do tempo cheio', len(calls) == 1 and calls[0]['movetime'] <= 2000 and calls[0]['movetime'] >= 50 and calls[0]['elo'] is None, calls)
    check('bot respondeu', pg.evaluate('game.history.length') == 2)
    check('nome do bot na faixa', 'Bot (máximo' in txt(pg, '#pl-top .pl-name'), txt(pg, '#pl-top .pl-name'))
    # pouco tempo: orçamento mínimo
    pg2 = page(saved={'settings': {'timeControl': '1+0', 'style': 'human', 'book': True, 'notation': 'pt', 'sound': False, 'botElo': 1800}, 'mode': 'bot', 'playerColor': 'b'})
    pg2.click('#new-game'); pg2.clock.run_for(1500)
    check('bot de brancas abriu (pelo livro, instantâneo com relógio) sem chamar o Stockfish', pg2.evaluate('game.history.length') == 1 and len(pg2.evaluate('window.__calls.best')) == 0)
    check('bot de brancas: o relógio dele ainda não correu', pg2.evaluate('clock.remaining("w")') == 60000)

    # 12) bot estoura o tempo (Stockfish lento) → bot perde
    pg = page(saved={'settings': {'timeControl': '1+0', 'style': 'machine', 'book': False, 'notation': 'pt', 'sound': False, 'botElo': 3200}, 'mode': 'bot', 'playerColor': 'w'})
    pg.click('#new-game'); pg.clock.run_for(100)
    pg.evaluate('window.__delay = 120000')              # o engine "trava"
    play(pg, 'e4'); pg.clock.run_for(100)
    pg.clock.run_for(61000)
    check('bot sem tempo cai por bandeira e o jogador vence', pg.evaluate('game.result') == 'timeout' and pg.evaluate('game.loser') == 'b' and pg.evaluate('resultToken()') == '1-0')
    pg.evaluate('window.__delay = 50'); pg.clock.run_for(130000)
    check('resposta tardia do bot é descartada (nenhum lance depois da queda)', pg.evaluate('game.history.length') == 1)

    # 13) os 5 temas: faixas legíveis
    for th in ['fosforo', 'ambar', 'gelo', 'violeta', 'papel']:
        pg = page(saved={'settings': {'timeControl': '5+0', 'style': 'machine', 'book': False, 'notation': 'pt', 'sound': False}, 'mode': 'self', 'playerColor': 'w'})
        pg.evaluate(f"document.documentElement.setAttribute('data-theme', '{th}')")
        pg.click('#new-game'); pg.clock.run_for(100)
        box = pg.locator('#pl-bot .pl-clock').bounding_box()
        col = pg.evaluate("getComputedStyle(document.querySelector('#pl-bot .pl-clock')).color")
        bg = pg.evaluate("getComputedStyle(document.querySelector('#pl-bot .pl-clock')).backgroundColor")
        check(f'tema {th}: relógio ativo visível e com cor própria', box and box['width'] > 60 and col != bg and col != 'rgba(0, 0, 0, 0)', f'{box} {col} {bg}')
    b.close()
print('\n%d falha(s)' % len(fails) if fails else '\ntudo certo')
raise SystemExit(1 if fails else 0)
