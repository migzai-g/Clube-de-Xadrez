# Teste de interface da avaliação e da dica com o Stockfish SIMULADO (window.stockfish de mentira, sem Electron).
# Playwright para Python; usa o Chrome do sistema se existir. Rodar: python3 test/stockfish-ui.test.py
from playwright.sync_api import sync_playwright
import pathlib, shutil
APP = pathlib.Path(__file__).resolve().parent.parent / 'app' / 'index.html'
fails = []
def check(n, ok, x=''):
    print(('  ok  ' if ok else ' FAIL ') + n + (('  ' + str(x)) if x else ''))
    if not ok: fails.append(n)

# Stub: analyze devolve até `multipv` lances legais da posição (cp das BRANCAS decrescendo p/ quem joga), depth 22;
# bestMove devolve o 1º lance legal depois de 600 ms. Tudo registrado em window.__calls.
STUB = """
window.__calls = {analyze: [], best: 0, mode: 'ok'};
const uciOf = m => 'abcdefgh'[m.from.col] + (8-m.from.row) + 'abcdefgh'[m.to.col] + (8-m.to.row) + (m.promotion ? 'q' : '');
window.stockfish = {
  analyze: async (req) => {
    window.__calls.analyze.push({ms: req.movetime, mpv: req.multipv, purpose: req.purpose});
    if (window.__calls.mode === 'fail') throw new Error('boom');
    await new Promise(r => setTimeout(r, (window.__calls.stockfishDelay && req.movetime > 300) ? window.__calls.stockfishDelay : 60));
    const sign = game.turn === 'w' ? 1 : -1;
    const legal = game.allLegalMoves(game.turn).slice(0, req.multipv);
    return {depth: 22, lines: legal.map((m, i) => ({uci: uciOf(m), pv: [uciOf(m)], cp: sign * (40 - 15 * i), depth: 22}))};
  },
  bestMove: async (req) => {
    window.__calls.best++;
    await new Promise(r => setTimeout(r, 600));
    return {uci: uciOf(game.allLegalMoves(game.turn)[0])};
  }
};
"""
play = lambda pg, mv: (pg.fill('#move-input', mv), pg.press('#move-input', 'Enter'))
exe = shutil.which('google-chrome') or None
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=exe) if exe else p.chromium.launch()
    def page(stub=True):
        pg = b.new_context(viewport={'width': 1280, 'height': 900}).new_page()
        pg.errors = []
        pg.on('pageerror', lambda e: pg.errors.append(str(e)))
        if stub: pg.add_init_script(STUB)
        pg.goto(APP.as_uri()); pg.wait_for_timeout(400)
        return pg

    # 1) sozinho (2p): a barra usa o Stockfish
    pg = page(); pg.click('#mode-self'); pg.wait_for_timeout(1500)
    pg.evaluate('window.__calls.analyze.length = 0'); play(pg, 'e4'); pg.wait_for_timeout(1800)   # só as chamadas depois do lance
    lab = pg.inner_text('#evalbar-label')
    check('barra de avaliação usa o Stockfish (prof 22)', 'prof 22' in lab, lab)
    n = pg.evaluate('window.__calls.analyze.length')
    check('avaliação NÃO usa a instância da dica (purpose != hint)', pg.evaluate('window.__calls.analyze.every(c=>c.purpose !== "hint")'), pg.evaluate('JSON.stringify(window.__calls.analyze)'))
    check('avaliação pediu 2 passadas (rápida e profunda) com MultiPV 1', n == 2 and pg.evaluate('window.__calls.analyze.map(c=>c.mpv)') == [1, 1], pg.evaluate('JSON.stringify(window.__calls.analyze)'))
    # pretas jogam: cp das brancas = -(40) → barra negativa
    check('pontuação em perspectiva das brancas (pretas jogam: −0.4)', lab.startswith('−0.4') or lab.startswith('-0.4'), lab)
    check('gráfico recebeu o valor do Stockfish', abs(pg.evaluate('evalHistory[evalHistory.length-1]') + 40) < 1, pg.evaluate('evalHistory[evalHistory.length-1]'))

    # 2) botão de melhor jogada
    pg.click('#best-move'); pg.wait_for_timeout(600)
    box = pg.inner_text('#best-move-status')
    check('dica mostra "Calculado 22 lances à frente" (profundidade real)', 'Calculado 22 lances à frente' in box and 'Stockfish' in box, box)
    check('dica mostra o lance humano', 'Lance humano' in box, box)
    check('dica mostra alternativas "Também boas"', 'Também boas' in box, box)
    check('dica pediu 2 passadas (rápida 300 ms e refinada 1200 ms) com MultiPV 4', pg.evaluate('window.__calls.analyze.slice(-2).map(c=>c.ms+":"+c.mpv)') == ['300:4', '1200:4'], pg.evaluate('JSON.stringify(window.__calls.analyze.slice(-2))'))
    check('dica pede as duas passadas à instância dedicada (purpose=hint)', pg.evaluate('window.__calls.analyze.slice(-2).map(c=>c.purpose)') == ['hint', 'hint'], pg.evaluate('JSON.stringify(window.__calls.analyze.slice(-2))'))
    check('lance sugerido é legal e fica destacado', pg.evaluate('!!bestMoveHint && game.allLegalMoves(game.turn).some(m=>m.from.row===bestMoveHint.from.row&&m.to.col===bestMoveHint.to.col)') and pg.locator('.best-from').count() == 1)
    check('botão volta ao normal', pg.inner_text('#best-move') == 'mostrar melhor jogada' and pg.is_enabled('#best-move'))
    # a dica rápida aparece antes da refinada
    pg.evaluate('window.__calls.stockfishDelay = 700'); pg.click('#best-move'); pg.wait_for_timeout(450)
    check('resultado rápido aparece enquanto refina', pg.is_visible('#best-move-status') and 'refinando' in pg.inner_text('#best-move-status') and pg.inner_text('#best-move') == 'refinando...', pg.inner_text('#best-move'))
    pg.wait_for_timeout(1800); pg.evaluate('window.__calls.stockfishDelay = 0')
    check('depois refina e libera o botão', 'refinando' not in pg.inner_text('#best-move-status') and pg.is_enabled('#best-move'))
    # jogar enquanto a dica calcula: resposta antiga é descartada
    pg.evaluate('window.__calls.mode="ok"'); play(pg, 'e5'); pg.wait_for_timeout(300)
    pg.click('#best-move'); play(pg, 'Cf3'); pg.wait_for_timeout(900)
    check('lance durante o cálculo descarta a dica antiga', pg.locator('.best-from').count() == 0 and pg.is_enabled('#best-move') and not pg.is_visible('#best-move-status'))
    check('sem erros de página', not pg.errors, pg.errors)

    # 3) vs bot: bot joga (instância dele) e a avaliação roda ao mesmo tempo
    pg = page(); pg.click('#mode-bot'); pg.click('#color-white'); pg.click('#diff-1'); pg.click('#new-game')
    pg.evaluate('settings.book = false; window.__calls.analyze.length = 0')   # sem livro: o bot tem que buscar pelo Stockfish
    pg.evaluate(''); play(pg, 'e4'); pg.wait_for_timeout(2600)
    hist = pg.evaluate('game.history.length')
    check('vs bot: o bot respondeu pelo Stockfish enquanto a avaliação rodava', hist == 2 and pg.evaluate('window.__calls.best') >= 1 and pg.evaluate('window.__calls.analyze.length') >= 2, f'{hist} lances, best={pg.evaluate("window.__calls.best")}, analyze={pg.evaluate("window.__calls.analyze.length")}')
    check('barra com valor do Stockfish após a resposta do bot', 'prof 22' in pg.inner_text('#evalbar-label'), pg.inner_text('#evalbar-label'))

    # 4) falha do Stockfish → cai no engine antigo (barra e dica)
    pg = page(); pg.click('#mode-self'); pg.evaluate('window.__calls.mode="fail"'); play(pg, 'e4'); pg.wait_for_timeout(2500)
    lab = pg.inner_text('#evalbar-label')
    check('avaliação cai no engine antigo se o Stockfish falhar', 'prof ' in lab and 'prof 22' not in lab, lab)
    pg.click('#best-move'); pg.wait_for_timeout(5000)
    box = pg.inner_text('#best-move-status')
    check('dica cai no engine antigo se o Stockfish falhar (com lance humano)', 'capturas seguintes' in box and 'Lance humano' in box, box)

    # 5) sem window.stockfish (navegador): tudo pelo engine antigo
    pg = page(stub=False); pg.click('#mode-self'); play(pg, 'e4'); pg.wait_for_timeout(2500)
    check('sem Stockfish: barra pelo engine antigo', 'prof ' in pg.inner_text('#evalbar-label'), pg.inner_text('#evalbar-label'))
    pg.click('#best-move'); pg.wait_for_timeout(5000)
    check('sem Stockfish: dica pelo engine antigo', 'capturas seguintes' in pg.inner_text('#best-move-status'), pg.inner_text('#best-move-status'))
    check('sem erros de página (fallback)', not pg.errors, pg.errors)
    b.close()
print('\n%d falha(s)' % len(fails) if fails else '\ntudo certo')
raise SystemExit(1 if fails else 0)
