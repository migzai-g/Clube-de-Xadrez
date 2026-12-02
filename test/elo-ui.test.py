# Teste de interface do slider de Elo do bot, com o Stockfish SIMULADO (window.stockfish de mentira, sem Electron).
# Rodar: python3 test/elo-ui.test.py
from playwright.sync_api import sync_playwright
import pathlib, shutil, json
APP = pathlib.Path(__file__).resolve().parent.parent / 'app' / 'index.html'
fails = []
def check(n, ok, x=''):
    print(('  ok  ' if ok else ' FAIL ') + n + (('  ' + str(x)) if x else ''))
    if not ok: fails.append(n)

# Stub: bestMove registra {elo, movetime} do pedido e devolve o 1º lance legal; analyze devolve linhas simples.
STUB = """
window.__calls = {best: []};
const uciOf = m => 'abcdefgh'[m.from.col] + (8-m.from.row) + 'abcdefgh'[m.to.col] + (8-m.to.row) + (m.promotion ? 'q' : '');
window.stockfish = {
  analyze: async (req) => {
    await new Promise(r => setTimeout(r, 30));
    const sign = game.turn === 'w' ? 1 : -1;
    const legal = game.allLegalMoves(game.turn).slice(0, req.multipv);
    return {depth: 22, lines: legal.map((m, i) => ({uci: uciOf(m), pv: [uciOf(m)], cp: sign * (40 - 15 * i), depth: 22}))};
  },
  bestMove: async (req) => {
    window.__calls.best.push({elo: req.elo, movetime: req.movetime});
    await new Promise(r => setTimeout(r, 50));
    return {uci: uciOf(game.allLegalMoves(game.turn)[0])};
  }
};
"""
play = lambda pg, mv: (pg.fill('#move-input', mv), pg.press('#move-input', 'Enter'))
exe = shutil.which('google-chrome') or None
def set_slider(pg, v):
    pg.evaluate("v => { const s = document.getElementById('elo-slider'); s.value = v; s.dispatchEvent(new Event('input', {bubbles: true})); }", v)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=exe) if exe else p.chromium.launch()
    def page(stub=True, saved=None, theme=None):
        ctx = b.new_context(viewport={'width': 1280, 'height': 900})
        pg = ctx.new_page()
        pg.errors = []
        pg.on('dialog', lambda d: d.accept())   # confirm('Desistir da partida?')
        pg.on('pageerror', lambda e: pg.errors.append(str(e)))
        if saved is not None:
            pg.add_init_script("if(!localStorage.getItem('__seeded')){localStorage.setItem('clubeXadrez.v2', %s);localStorage.setItem('__seeded','1');}" % json.dumps(json.dumps(saved)))
        if theme:
            pg.add_init_script("try{localStorage.setItem('xadrez-tema', %s)}catch(e){}" % json.dumps(theme))
        if stub: pg.add_init_script(STUB)
        pg.goto(APP.as_uri()); pg.wait_for_timeout(400)
        return pg

    # 1) padrão e atalhos movem o slider
    pg = page()
    check('slider visível com Stockfish', pg.is_visible('#elo-slider'))
    check('padrão = médio (1800)', pg.input_value('#elo-slider') == '1800' and pg.inner_text('#elo-value') == '1800')
    check('slider vai de 1320 a 3200 (passo 10)', pg.get_attribute('#elo-slider', 'min') == '1320' and pg.get_attribute('#elo-slider', 'max') == '3200' and pg.get_attribute('#elo-slider', 'step') == '10')
    for btn, val, txt in [('#diff-1', '1320', '1320'), ('#diff-3', '2400', '2400'), ('#diff-4', '3200', 'máximo'), ('#diff-2', '1800', '1800')]:
        pg.click(btn)
        check(f'atalho {btn} move o slider para {txt}', pg.input_value('#elo-slider') == val and pg.inner_text('#elo-value') == txt, pg.input_value('#elo-slider'))
    check('atalho ativo fica marcado', 'active' in (pg.get_attribute('#diff-2', 'class') or ''))

    # 2) slider em valor intermediário: texto, hint, atalhos desmarcados, persistência
    set_slider(pg, 1850)
    check('mostra o Elo escolhido', pg.inner_text('#elo-value') == '1850')
    check('hint mostra o Elo', 'Elo 1850' in pg.inner_text('#level-hint'), pg.inner_text('#level-hint'))
    check('nenhum atalho marcado em Elo intermediário', pg.evaluate("[1,2,3,4].every(d => !document.getElementById('diff-'+d).classList.contains('active'))"))
    check('nível derivado = mais próximo (médio)', pg.evaluate('difficulty') == 2)
    saved = pg.evaluate("JSON.parse(localStorage.getItem('clubeXadrez.v2'))")
    check('persistiu settings.botElo (e difficulty p/ compatibilidade)', saved['settings']['botElo'] == 1850 and saved['difficulty'] == 2, saved)
    pg.reload(); pg.wait_for_timeout(400)
    check('recarregar mantém o Elo', pg.input_value('#elo-slider') == '1850')

    # 3) o bot joga no Elo escolhido, com ms proporcional
    pg = page()
    pg.click('#mode-bot'); pg.click('#color-white'); pg.evaluate('settings.book = false; settings.style = "machine"'); pg.click('#new-game')
    set_slider(pg, 1850)
    play(pg, 'e4'); pg.wait_for_timeout(1200)
    calls = pg.evaluate('window.__calls.best')
    check('bot pediu elo=1850', len(calls) >= 1 and calls[-1]['elo'] == 1850, calls)
    check('ms interpolado (1850 → 530)', calls and calls[-1]['movetime'] == 530, calls)
    set_slider(pg, 3200); play(pg, 'd4'); pg.wait_for_timeout(1200)
    calls = pg.evaluate('window.__calls.best')
    check('máximo: elo=null e 2000 ms', len(calls) >= 2 and calls[-1]['elo'] is None and calls[-1]['movetime'] == 2000, calls)
    set_slider(pg, 3190); play(pg, 'Cf3'); pg.wait_for_timeout(1200)
    calls = pg.evaluate('window.__calls.best')
    check('3190: ainda limitado (elo=3190)', len(calls) >= 3 and calls[-1]['elo'] == 3190, calls)

    # 4) registro, nome do bot e PGN (bot de pretas, humano de brancas)
    pg = page()
    pg.click('#mode-bot'); pg.click('#color-white'); pg.evaluate('settings.style = "machine"'); pg.click('#new-game')
    set_slider(pg, 1850)
    names = pg.evaluate('playerNames()')
    check('nome do bot com o Elo', names['black'] == 'Bot (1850, máquina)' and names['white'] == 'Jogador', names)
    pg.evaluate('settings.style = "human"'); names = pg.evaluate('playerNames()')
    check('nome do bot humano com o Elo', names['black'] == 'Bot (1850, humano)', names)
    pg.evaluate('settings.style = "machine"')
    # joga um lance e desiste
    pg.click('#new-game'); play(pg, 'e4'); pg.wait_for_timeout(900); pg.click('#resign'); pg.wait_for_timeout(300)
    rec = pg.evaluate("GameHistory.list().length ? GameHistory.get(GameHistory.list()[0].id) : null")
    check('registro grava botElo e mantém botLevel', rec and rec['botElo'] == 1850 and rec['botLevel'] == 2, rec and {k: rec[k] for k in ('botElo', 'botLevel')})
    check('PGN traz [BlackElo] só do lado do bot', rec and '[BlackElo "1850"]' in rec['pgn'] and '[WhiteElo' not in rec['pgn'], rec and rec['pgn'])
    set_slider(pg, 3200)
    pg.click('#color-black'); pg.wait_for_timeout(300); pg.evaluate('settings.book = false'); pg.wait_for_timeout(1200)
    play(pg, 'e5') if pg.evaluate('game.turn') == 'b' else None
    pg.wait_for_timeout(900)
    pg.click('#resign'); pg.wait_for_timeout(300)
    recs = pg.evaluate("GameHistory.list().map(g => GameHistory.get(g.id))")
    mx = [r for r in recs if r.get('botElo') == 3200]
    check('bot máximo + humano de pretas: [WhiteElo "3200"] e nome com "máximo"', mx and '[WhiteElo "3200"]' in mx[0]['pgn'] and 'Bot (máximo' in mx[0]['white'], [r['pgn'][:200] for r in mx])
    check('sem erros de página', not pg.errors, pg.errors)

    # 5) migração: usuário antigo só com `difficulty`
    for d, elo in [(1, 1320), (3, 2400), (4, 3200)]:
        pg = page(saved={'settings': {'style': 'human', 'book': True, 'notation': 'pt', 'sound': True}, 'mode': 'bot', 'playerColor': 'w', 'difficulty': d})
        check(f'migração: difficulty {d} → Elo {elo}', pg.input_value('#elo-slider') == str(elo) and pg.evaluate('difficulty') == d, pg.input_value('#elo-slider'))
        check(f'migração: atalho do nível {d} marcado', 'active' in (pg.get_attribute(f'#diff-{d}', 'class') or ''))

    # 6) registro antigo (sem botElo) continua abrindo na lista/revisão
    pg = page()
    old = {'v': 1, 'id': 'velho', 'date': '2026-01-01T10:00:00.000Z', 'white': 'Jogador', 'black': 'Bot (Médio, humano)', 'result': '1-0', 'termination': 'checkmate',
           'mode': 'bot', 'playerColor': 'w', 'botLevel': 2, 'botStyle': 'human', 'timeControl': 'none', 'durationMs': 1000, 'startFen': 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
           'pgn': '1. e4 e5 1-0', 'moves': [{'san': 'e4', 'uci': 'e2e4'}, {'san': 'e5', 'uci': 'e7e5'}],
           'positions': ['rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1', 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq e6 0 2']}
    pg.evaluate("r => GameHistory.save(r)", old)
    pg.click('[data-tab=partidas]'); pg.wait_for_timeout(400)
    check('registro antigo aparece na lista', pg.locator('.gm-row, .gm-item, [data-gid]').count() >= 1 or 'Bot (Médio' in pg.inner_text('body'))
    pg.evaluate("rvOpen('velho')"); pg.wait_for_timeout(400)
    check('registro antigo (sem botElo) abre na revisão', pg.evaluate("document.getElementById('rv-board') && document.getElementById('rv-board').children.length > 0"))
    check('sem erros ao abrir registro antigo', not pg.errors, pg.errors)

    # 7) sem Stockfish (navegador): slider escondido, os 4 botões valem (engine antigo)
    pg = page(stub=False)
    check('sem Stockfish o slider fica escondido', not pg.is_visible('#elo-slider'))
    pg.click('#diff-3')
    check('sem Stockfish os atalhos funcionam e marcam o nível', pg.evaluate('difficulty') == 3 and 'active' in (pg.get_attribute('#diff-3', 'class') or ''))
    pg2 = page(stub=False, saved={'settings': {'botElo': 1850}, 'mode': 'bot', 'playerColor': 'w', 'difficulty': 2})
    check('sem Stockfish com Elo salvo intermediário: marca o nível mais próximo', 'active' in (pg2.get_attribute('#diff-2', 'class') or ''))
    pg.click('#mode-bot'); pg.click('#color-white'); pg.evaluate('settings.book = false'); pg.click('#diff-1'); pg.click('#new-game'); play(pg, 'e4'); pg.wait_for_timeout(4000)
    check('sem Stockfish o bot responde pelo engine antigo', pg.evaluate('game.history.length') >= 2)
    check('sem erros de página (fallback)', not pg.errors, pg.errors)

    # 8) os 5 temas: o slider aparece e usa a cor de destaque do tema
    for th in ['fosforo', 'ambar', 'gelo', 'violeta', 'papel']:
        pg = page(theme=th)
        pg.evaluate(f"document.documentElement.setAttribute('data-theme', '{th}')")
        box = pg.locator('#elo-slider').bounding_box()
        col = pg.evaluate("getComputedStyle(document.getElementById('elo-value')).color")
        acc = pg.evaluate("(()=>{const d=document.createElement('i');d.style.color=getComputedStyle(document.documentElement).getPropertyValue('--accent-hi');document.body.appendChild(d);const c=getComputedStyle(d).color;d.remove();return c})()")
        check(f'tema {th}: slider visível e cor do tema', box and box['width'] > 80 and box['height'] > 4 and col == acc, f'{box} {col} {acc}')
    b.close()
print('\n%d falha(s)' % len(fails) if fails else '\ntudo certo')
raise SystemExit(1 if fails else 0)
