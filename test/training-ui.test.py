# Teste de interface da aba "erros" (treino dos meus erros). Usa um window.stockfish SIMULADO (como em stockfish-ui.test.py)
# e um Date.now controlável (window.__off, em ms) para simular a passagem dos dias. Rodar: python3 test/training-ui.test.py
from playwright.sync_api import sync_playwright
import pathlib, shutil, json
APP = pathlib.Path(__file__).resolve().parent.parent / 'app' / 'index.html'
fails = []
def check(n, ok, x=''):
    print(('  ok  ' if ok else ' FAIL ') + n + (('  ' + str(x)) if x else ''))
    if not ok: fails.append(n)

# Stockfish simulado: analyze registra o pedido. Na posição do exercício (moves vazio) devolve linhas fixas (nota das BRANCAS);
# depois de um lance (moves=[uci]) devolve a nota combinada em window.__after (padrão: as brancas dão mate).
STUB = """
window.__calls = [];
window.__lines = {'g7g6': 30, 'd8e7': 40, 'd8f6': 45};
window.__after = {'g8h6': 55, 'h5e5': 200, 'c4f7': 99959};
window.stockfish = {
  analyze: async (req) => {
    window.__calls.push(JSON.parse(JSON.stringify(req)));
    if (!req.moves.length) {
      const l = Object.entries(window.__lines).slice(0, req.multipv).map(([uci, cp]) => ({uci, pv: [uci], cp, depth: 14}));
      return {depth: 14, lines: l};
    }
    const cp = window.__after[req.moves[0]];
    return {depth: 14, lines: [{uci: 'a2a3', pv: ['a2a3'], cp: cp === undefined ? 99969 : cp, depth: 14}]};
  },
  bestMove: async () => ({uci: 'e2e4'})
};
"""
# Date.now parte do meio-dia local (o teste nunca cruza a meia-noite) e anda com o relógio real + window.__off.
DATE_STUB = """
window.__off = 0;
(() => { const real = Date.now.bind(Date), base = new Date(2026, 8, 21, 12, 0, 0).getTime(), t0 = real(); Date.now = () => base + (real() - t0) + window.__off; })();
"""
# Falha de gravação sob demanda (window.__failWrites) para testar "armazenamento indisponível".
STORE_STUB = """
window.__failWrites = false;
(() => { const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (window.__failWrites) throw new Error('quota'); return set.call(this, k, v); }; })();
"""
# Semeia, pelo próprio app, duas partidas e os relatórios (formato real de buildAnalysisReport):
#  g1 (vs bot, você de pretas): 3...Nf6?? deixa Qxf7# (capivarada; melhor g6) e 2.Qh5 (do adversário) com um "melhor" diferente;
#  g2 (sozinho): o lance 4 das brancas (Nf3) deixou escapar Qxf7# (mate perdido).
SEED = """
(() => {
  const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const mk = (id, mode, pc, ucis, sans, over) => {
    const g = gameFromFEN(START), positions = [g.toFEN()];
    for (const u of ucis) { g.makeMove(findMoveByUci(g, u)); positions.push(g.toFEN()); }
    const rec = {v: 1, id, date: '2026-01-02T10:00:00.000Z', white: pc === 'b' ? 'Bot (1800)' : 'Jogador', black: pc === 'b' ? 'Jogador' : (mode === 'self' ? 'Jogador 2' : 'Bot (1800)'),
      result: '1-0', termination: 'checkmate', mode, playerColor: mode === 'bot' ? pc : null, botLevel: null, botElo: null, botStyle: null,
      timeControl: 'none', durationMs: 60000, startFen: START, pgn: '', moves: ucis.map((u, i) => ({san: sans[i], uci: u})), positions};
    GameHistory.save(rec);
    const plies = rec.moves.map((m, i) => Object.assign({ply: i + 1, color: i % 2 ? 'b' : 'w', san: m.san, uci: m.uci, evalBefore: 20, evalAfter: 20, mateBefore: null, mateAfter: null,
      bestUci: m.uci, bestSan: m.san, pv: [m.san], loss: 0, accuracy: 100, cls: 'melhor', missed: null, critical: null, special: null, specialInfo: null, depth: 18}, over[i] || {}));
    GameAnalysis._save(buildAnalysisReport(rec, plies, 18, ENGINE_SF));
  };
  mk('g1', 'bot', 'b', ['e2e4', 'e7e5', 'd1h5', 'b8c6', 'f1c4', 'g8f6', 'h5f7'], ['e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'Nf6', 'Qxf7#'], {
    2: {cls: 'bom', loss: 4, bestUci: 'g1f3', bestSan: 'Nf3', pv: ['Nf3', 'Nc6']},
    5: {cls: 'capivarada', loss: 92, bestUci: 'g7g6', bestSan: 'g6', pv: ['g6', 'Qf3', 'Nf6'], evalBefore: -20, evalAfter: -10000, mateAfter: 1}});
  mk('g2', 'self', null, ['e2e4', 'e7e5', 'd1h5', 'b8c6', 'f1c4', 'g8f6', 'g1f3'], ['e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'Nf6', 'Nf3'], {
    6: {cls: 'capivarada', loss: 100, bestUci: 'h5f7', bestSan: 'Qxf7#', pv: ['Qxf7#'], evalBefore: 10000, mateBefore: 1, missed: 'mate'}});
})()
"""
exe = shutil.which('google-chrome') or None
txt = lambda pg, sel: pg.inner_text(sel).strip()
def sqsel(r, c): return f'#tr-board .sq[data-r="{r}"][data-c="{c}"]'
def move(pg, a, b):   # 'e2' → (r=6,c=4)
    f = lambda s: (8 - int(s[1]), 'abcdefgh'.index(s[0]))
    (r1, c1), (r2, c2) = f(a), f(b)
    pg.click(sqsel(r1, c1)); pg.click(sqsel(r2, c2))
store = lambda pg: pg.evaluate("MistakeStore.list()")
item = lambda pg, i: next((x for x in store(pg) if x['id'] == i), None)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=exe) if exe else p.chromium.launch()
    def page(stub=True, w=1280, h=900, seed=True):
        ctx = b.new_context(viewport={'width': w, 'height': h})
        pg = ctx.new_page()
        pg.errors = []
        pg.on('pageerror', lambda e: pg.errors.append(str(e)))
        pg.on('console', lambda m: m.type == 'error' and pg.errors.append(m.text))
        pg.on('dialog', lambda d: d.accept())
        pg.add_init_script(DATE_STUB); pg.add_init_script(STORE_STUB)
        if stub: pg.add_init_script(STUB)
        pg.goto(APP.as_uri()); pg.wait_for_timeout(250)
        if seed: pg.evaluate(SEED); pg.reload(); pg.wait_for_timeout(250)
        return pg
    pg = page()

    # 1) estado vazio amigável
    pg.click('[data-tab=erros]')
    check('abas: jogar / aberturas / partidas / erros', pg.eval_on_selector_all('.tab-btn', 'e=>e.map(x=>x.textContent)') == ['jogar', 'aberturas', 'partidas', 'erros'])
    check('sem exercícios: mensagem amigável e sem painel de treino', pg.is_visible('#tr-empty') and not pg.is_visible('#tr-main') and 'analise uma partida na aba partidas' in txt(pg, '#tr-empty'), txt(pg, '#tr-empty'))

    # 2) revisão: guardar erros (idempotente) e adicionar um lance
    game_before = pg.evaluate('game.toFEN() + "|" + game.history.length')
    pg.click('[data-tab=partidas]'); pg.click('#gm-list .gm-row[data-id="g1"]'); pg.wait_for_timeout(150)
    check('revisão: botão mostra a contagem (só o SEU erro: pretas)', txt(pg, '#rv-savetr') == 'guardar erros no treino (1)', txt(pg, '#rv-savetr'))
    check('o lance 3 "bom" (do adversário) ainda não está no treino', not pg.evaluate("MistakeStore.list().length"))
    pg.click('#rv-savetr'); pg.wait_for_timeout(50)
    check('clicar guarda 1 exercício e desabilita o botão', len(store(pg)) == 1 and txt(pg, '#rv-savetr') == 'erros guardados no treino ✓' and pg.is_disabled('#rv-savetr'), txt(pg, '#rv-savetr'))
    check('guardado com os campos pedidos', (lambda x: x and x['bestUci'] == 'g7g6' and x['playedUci'] == 'g8f6' and x['color'] == 'b' and x['gameId'] == 'g1' and x['ply'] == 6 and x['loss'] == 92 and x['pv'] == ['g6', 'Qf3', 'Nf6'] and x['box'] == 0)(item(pg, 'g1:6')))
    pg.evaluate("MistakeStore.add(collectMistakes(rv.rec, rv.rep))"); pg.evaluate("rvRenderTrainBtn()")
    check('idempotente: guardar de novo não duplica', len(store(pg)) == 1)
    pg.click('#rv-next', force=True) if False else None
    pg.evaluate("rvGoto(3)")
    check('lance 3 mostra "adicionar ao treino"', txt(pg, '#rv-addtr') == 'adicionar ao treino', txt(pg, '#rv-addtr') if pg.query_selector('#rv-addtr') else None)
    pg.click('#rv-addtr'); pg.wait_for_timeout(50)
    check('adicionar ao treino: entra e o botão vira "no treino ✓"', len(store(pg)) == 2 and txt(pg, '#rv-addtr') == 'no treino ✓' and pg.is_disabled('#rv-addtr'))
    pg.evaluate("rvGoto(1)")
    check('lance que já era o melhor: sem botão', pg.query_selector('#rv-addtr') is None)
    check('o game global (partida em curso) não foi tocado', pg.evaluate('game.toFEN() + "|" + game.history.length') == game_before)

    # 3) aba erros: contagens e lista
    pg.click('[data-tab=erros]'); pg.wait_for_timeout(50)
    stats = [x.strip().replace('\n', ' ') for x in pg.eval_on_selector_all('.tr-stat', 'e=>e.map(x=>x.innerText)')]
    check('contagens: novos 2 / aprendendo 0 / dominados 0 / para hoje 2', stats == ['2 novos', '0 aprendendo', '0 dominados', '2 para hoje'], stats)
    check('lista com 2 linhas e botão "treinar agora (2)"', len(pg.query_selector_all('#tr-list .tr-row')) == 2 and txt(pg, '#tr-start') == 'treinar agora (2)')

    # 4) sessão: ordem (maior perda primeiro), dica, erro, solução exibida
    pg.click('#tr-start'); pg.wait_for_timeout(50)
    check('1º exercício = o de maior perda (g1:6, pretas)', pg.evaluate('tr.cur.id') == 'g1:6' and 'pretas' in txt(pg, '#tr-head'), txt(pg, '#tr-head'))
    check('tabuleiro próprio com o lado a jogar embaixo (pretas): 1ª casa desenhada é h1', pg.get_attribute('#tr-board .sq', 'data-r') == '7' and pg.get_attribute('#tr-board .sq', 'data-c') == '7')
    check('a posição é a do exercício, não a da partida em curso', pg.evaluate("tr.g.toFEN().split(' ').slice(0, 4).join(' ') === tr.cur.fen.split(' ').slice(0, 4).join(' ') && tr.g !== game") and pg.evaluate('game.toFEN() + "|" + game.history.length') == game_before)
    check('antes de responder: só "dica", "ver solução" e "pular"; "próximo" desligado', pg.is_enabled('#tr-hint') and pg.is_enabled('#tr-solution') and pg.is_enabled('#tr-skip') and pg.is_disabled('#tr-next'))
    pg.click('#tr-hint')
    check('dica destaca a casa de origem do melhor lance (g7) e só ela', pg.eval_on_selector_all('#tr-board .best-from', 'e=>e.map(x=>x.dataset.r+x.dataset.c)') == ['16'] and pg.query_selector('#tr-board .best-to') is None)
    move(pg, 'a7', 'a6'); pg.wait_for_timeout(100)
    calls = pg.evaluate("__calls.filter(c => c.purpose === 'hint')")   # a barra de avaliação também chama (purpose eval)
    check('lance diferente com Stockfish: busca MultiPV 5 na posição (purpose hint) + busca depois do lance', len(calls) == 2 and calls[0]['purpose'] == 'hint' and calls[0]['multipv'] == 5 and calls[0]['moves'] == [] and calls[0]['startFen'] == pg.evaluate('tr.cur.fen') and calls[1]['moves'] == ['a7a6'] and calls[1]['purpose'] == 'hint', calls)
    check('errou: mostra o melhor lance, a linha, o que jogou na partida e a perda em pp', all(s in txt(pg, '#tr-fb') for s in ['não foi dessa vez', 'g6', 'linha:', '3... g6 4. Df3 Cf6', 'na partida você jogou Cf6', '92,0 pp']), txt(pg, '#tr-fb'))
    check('errou: melhor lance (g7→g6) destacado e casa errada marcada', sorted(pg.eval_on_selector_all('#tr-board .best-from, #tr-board .best-to', 'e=>e.map(x=>x.dataset.r+x.dataset.c)')) == ['16', '26'] and pg.query_selector('#tr-board .sq.wrong') is not None)
    x = item(pg, 'g1:6')
    check('errou: caixa 0, 1 tentativa, 0 acertos, vence hoje', x['box'] == 0 and x['attempts'] == 1 and x['hits'] == 0 and x['last'] == 'errou' and x['due'] == pg.evaluate('trDay(Date.now())'))
    check('depois de responder: dica/solução/pular desligados, "próximo" ligado, tabuleiro travado', pg.is_disabled('#tr-hint') and pg.is_disabled('#tr-solution') and pg.is_disabled('#tr-skip') and pg.is_enabled('#tr-next'))
    n = len(pg.evaluate('__calls')); pg.click(sqsel(1, 6)); pg.click(sqsel(2, 6)); pg.wait_for_timeout(50)
    check('depois de responder, novos cliques no tabuleiro não mudam nada', item(pg, 'g1:6')['attempts'] == 1 and len(pg.evaluate('__calls')) == n)
    check('ver na partida aparece (a partida existe)', pg.query_selector('#tr-fb [data-act=game]') is not None)

    # 5) 2º exercício: acerto exato (sem busca), sobe uma caixa e vence amanhã
    pg.click('#tr-next'); pg.wait_for_timeout(50)
    check('2º exercício = g1:3 (brancas): o tabuleiro vira, brancas embaixo', pg.evaluate('tr.cur.id') == 'g1:3' and pg.get_attribute('#tr-board .sq', 'data-r') == '0' and pg.get_attribute('#tr-board .sq', 'data-c') == '0')
    n = len(pg.evaluate('__calls')); move(pg, 'g1', 'f3'); pg.wait_for_timeout(50)
    x = item(pg, 'g1:3')
    check('lance exato: certo, sem chamar o Stockfish', 'certo' in txt(pg, '#tr-fb') and len(pg.evaluate('__calls')) == n)
    check('acertou sem dica: caixa 1, vence amanhã', x['box'] == 1 and x['hits'] == 1 and x['attempts'] == 1 and x['last'] == 'acertou' and x['due'] == pg.evaluate('trDay(Date.now(), 1)'), x)
    check('botão final vira "concluir"', txt(pg, '#tr-next') == 'concluir')
    pg.click('#tr-next'); pg.wait_for_timeout(50)
    check('resumo da sessão: 1 de 2 certos; painel do exercício some', '1 de 2 certos' in txt(pg, '#tr-fb') and not pg.is_visible('#tr-board'), txt(pg, '#tr-fb'))
    stats = [x.strip().replace('\n', ' ') for x in pg.eval_on_selector_all('.tr-stat', 'e=>e.map(x=>x.innerText)')]
    check('contagens agora: 0 novos / 2 aprendendo / 0 dominados / 1 para hoje', stats == ['0 novos', '2 aprendendo', '0 dominados', '1 para hoje'], stats)

    # 6) lance alternativo (≤ 5 pp) aceito; vira acerto; não duplica busca quando o lance está nas linhas
    pg.evaluate('__calls.length = 0')
    pg.click('#tr-start'); pg.wait_for_timeout(50)
    move(pg, 'd8', 'e7'); pg.wait_for_timeout(100)
    check('lance nas linhas do MultiPV: uma busca só', len(pg.evaluate('__calls')) == 1)
    check('também serve (a ≤ 5 pp): acerto, mostra o melhor', 'também serve' in txt(pg, '#tr-fb') and 'o melhor era g6' in txt(pg, '#tr-fb'), txt(pg, '#tr-fb'))
    x = item(pg, 'g1:6')
    check('lance alternativo conta como acerto: caixa 1', x['box'] == 1 and x['hits'] == 1 and x['last'] == 'acertou')
    pg.click('#tr-next'); pg.wait_for_timeout(50)
    # alternativo que NÃO está nas linhas: 2ª busca (depois do lance); g8h6 fica a ~3 pp
    pg.click('#tr-list .tr-row[data-id="g1:6"] [data-act=train]'); pg.wait_for_timeout(50)
    pg.evaluate('__calls.length = 0'); move(pg, 'g8', 'h6'); pg.wait_for_timeout(100)
    calls = pg.evaluate('__calls')
    check('lance fora das linhas: 2ª busca com o lance', len(calls) == 2 and calls[1]['moves'] == ['g8h6'])
    check('aceito como também boa (≈ 3 pp)', 'também serve' in txt(pg, '#tr-fb') and item(pg, 'g1:6')['box'] == 2, txt(pg, '#tr-fb'))
    pg.click('#tr-next'); pg.wait_for_timeout(50)

    # 7) mate perdido: só aceita lance que mantém o mate; ver solução = caixa 0
    pg.evaluate("MistakeStore.add(collectMistakes(GameHistory.get('g2'), GameAnalysis.get('g2')))")
    check('partida "sozinho": exercício do mate perdido (brancas) guardado', (lambda x: x and x['color'] == 'w' and x['missed'] == 'mate' and x['bestUci'] == 'h5f7')(item(pg, 'g2:7')))
    pg.click('[data-tab=partidas]'); pg.click('[data-tab=erros]')
    pg.click('#tr-list .tr-row[data-id="g2:7"] [data-act=train]'); pg.wait_for_timeout(50)
    move(pg, 'h5', 'e5'); pg.wait_for_timeout(100)
    check('mate perdido: lance que não mantém o mate é recusado', 'não foi dessa vez' in txt(pg, '#tr-fb') and 'não mantém o mate' in txt(pg, '#tr-fb'), txt(pg, '#tr-fb'))
    pg.click('#tr-next'); pg.wait_for_timeout(30)
    pg.click('#tr-list .tr-row[data-id="g2:7"] [data-act=train]'); pg.wait_for_timeout(50)
    move(pg, 'c4', 'f7'); pg.wait_for_timeout(100)
    check('mate perdido: outro lance que mantém o mate é aceito', 'também serve' in txt(pg, '#tr-fb') and 'mantém o mate' in txt(pg, '#tr-fb'), txt(pg, '#tr-fb'))
    pg.click('#tr-next'); pg.wait_for_timeout(30)
    pg.click('#tr-list .tr-row[data-id="g2:7"] [data-act=train]'); pg.wait_for_timeout(50)
    pg.click('#tr-solution'); pg.wait_for_timeout(50)
    x = item(pg, 'g2:7')
    check('ver solução: mostra o lance, vale como erro (caixa 0)', 'solução' in txt(pg, '#tr-fb') and 'Dxf7#' in txt(pg, '#tr-fb') and x['box'] == 0 and x['last'] == 'solucao', txt(pg, '#tr-fb'))
    pg.click('#tr-next'); pg.wait_for_timeout(30)
    pg.click('#tr-list .tr-row[data-id="g2:7"] [data-act=train]'); pg.wait_for_timeout(50)
    pg.click('#tr-hint'); move(pg, 'h5', 'f7'); pg.wait_for_timeout(50)
    check('acertar usando dica: desce uma caixa (já está na 0 → fica na 0)', item(pg, 'g2:7')['box'] == 0 and item(pg, 'g2:7')['last'] == 'dica' and 'com dica' in txt(pg, '#tr-fb'))
    pg.click('#tr-next'); pg.wait_for_timeout(30)

    # 8) pular não muda nada; promoção; dominado
    pg.click('#tr-list .tr-row[data-id="g1:3"] [data-act=train]'); pg.wait_for_timeout(50)
    before = json.dumps(item(pg, 'g1:3'), sort_keys=True)
    pg.click('#tr-skip'); pg.wait_for_timeout(50)
    check('pular não grava nada (caixa/vencimento iguais) e encerra a sessão de 1', json.dumps(item(pg, 'g1:3'), sort_keys=True) == before and not pg.is_visible('#tr-board'))
    pg.evaluate("MistakeStore.update({...MistakeStore.get('g1:3'), box: 4})")
    pg.click('#tr-list .tr-row[data-id="g1:3"] [data-act=train]'); pg.wait_for_timeout(50)
    move(pg, 'g1', 'f3'); pg.wait_for_timeout(50)
    x = item(pg, 'g1:3')
    check('acertar na última caixa = dominado', x['mastered'] is True and x['box'] == 4 and 'dominado' in txt(pg, '#tr-fb'), txt(pg, '#tr-fb'))
    pg.click('#tr-next'); pg.wait_for_timeout(30)
    stats = [x.strip().replace('\n', ' ') for x in pg.eval_on_selector_all('.tr-stat', 'e=>e.map(x=>x.innerText)')]
    check('contagem de dominados sobe e o dominado sai de "para hoje"', stats[2] == '1 dominados' and pg.evaluate("mistakeCounts(MistakeStore.list(), Date.now()).hoje") == int(stats[3].split()[0]), stats)
    # promoção: posição própria, melhor lance é promover a cavalo (e8=N+ ... exercício sintético)
    pg.evaluate("""(() => { const fen='4k3/P7/8/8/8/8/8/4K3 w - - 0 1';
      MistakeStore.add([{id:'p:1',key:trKey(fen,'w'),fen,color:'w',bestUci:'a7a8q',bestSan:'a8=Q+',pv:['a8=Q+'],playedUci:'e1e2',playedSan:'Ke2',loss:50,cls:'erro',missed:null,
      gameId:'gone',ply:1,moveNo:1,white:'x',black:'y',createdAt:Date.now(),box:0,due:trDay(Date.now()),attempts:0,hits:0,last:null,lastAt:null,mastered:false,masteredAt:null}]); trRenderTab(); })()""")
    pg.click('#tr-list .tr-row[data-id="p:1"] [data-act=train]'); pg.wait_for_timeout(50)
    pg.click(sqsel(1, 0)); pg.click(sqsel(0, 0)); pg.wait_for_timeout(50)
    check('promoção: pergunta a peça (4 botões), sem gravar ainda', len(pg.query_selector_all('#tr-promo [data-promo]')) == 4 and item(pg, 'p:1')['attempts'] == 0)
    pg.click('#tr-promo [data-promo=q]'); pg.wait_for_timeout(100)
    check('promoção a dama = lance exato (a7a8q)', item(pg, 'p:1')['last'] == 'acertou' and 'certo' in txt(pg, '#tr-fb'))
    pg.click('#tr-next'); pg.wait_for_timeout(30)
    check('exercício de partida inexistente: sem botão "partida" e sem "ver na partida"', pg.query_selector('#tr-list .tr-row[data-id="p:1"] [data-act=game]') is None)

    # 9) ver na partida; apagar a partida não apaga exercícios
    pg.click('#tr-list .tr-row[data-id="g1:6"] [data-act=game]'); pg.wait_for_timeout(150)
    check('"partida" abre a revisão no lance do erro', pg.evaluate('rv.open && rv.id') == 'g1' and pg.evaluate('rv.ply') == 6 and pg.is_visible('#tab-partidas'))
    n_before = len(store(pg))
    pg.evaluate("GameHistory.remove('g1'); GameAnalysis.remove('g1'); rvClose();")
    pg.click('[data-tab=erros]'); pg.wait_for_timeout(50)
    check('apagar a partida não apaga os exercícios dela', len(store(pg)) == n_before and item(pg, 'g1:6') is not None and pg.query_selector('#tr-list .tr-row[data-id="g1:6"] [data-act=game]') is None)
    pg.click('#tr-list .tr-row[data-id="g1:6"] [data-act=train]'); pg.wait_for_timeout(50)
    move(pg, 'g7', 'g6'); pg.wait_for_timeout(50)
    check('e continuam treináveis (sem "ver na partida")', 'certo' in txt(pg, '#tr-fb') and pg.query_selector('#tr-fb [data-act=game]') is None)
    pg.click('#tr-stop'); pg.wait_for_timeout(30)
    check('encerrar sessão', not pg.is_visible('#tr-board'))

    # 10) remover exercício; persistência; passagem dos dias
    pg.click('#tr-list .tr-row[data-id="p:1"] [data-act=del]'); pg.wait_for_timeout(50)
    check('remover exercício', item(pg, 'p:1') is None)
    saved = json.dumps(store(pg), sort_keys=True)
    pg.reload(); pg.wait_for_timeout(250)
    check('recarregar mantém tudo (chave clubeXadrez.mistakes, v1)', json.dumps(store(pg), sort_keys=True) == saved and pg.evaluate("JSON.parse(localStorage.getItem('clubeXadrez.mistakes')).v") == 1)
    check('nenhum erro de página', not pg.errors, pg.errors)
    pg.close()

    pg = page()
    pg.evaluate("""(() => { const d = trDay(Date.now());
      MistakeStore.add([...collectMistakes(GameHistory.get('g1'), GameAnalysis.get('g1')), exerciseFromPly(GameHistory.get('g1'), GameAnalysis.get('g1'), 3)]);
      const a = MistakeStore.get('g1:6'); MistakeStore.update(leitnerApply(a, 'acertou', Date.now()));      // vence em 1 dia
      const c = MistakeStore.get('g1:3'); MistakeStore.update(leitnerApply(leitnerApply(c, 'acertou', Date.now()), 'acertou', Date.now()));   // vence em 3 dias
    })()""")
    pg.click('[data-tab=erros]'); pg.wait_for_timeout(50)
    check('nada vence hoje: "nada para hoje" e botão desligado', txt(pg, '#tr-start') == 'nada para hoje' and pg.is_disabled('#tr-start') and 'próxima revisão em' in txt(pg, '#tr-startnote'), txt(pg, '#tr-startnote'))
    pg.evaluate("window.__off = 86400000 + 3600000")   # +1 dia
    pg.click('[data-tab=jogar]'); pg.click('[data-tab=erros]'); pg.wait_for_timeout(50)
    check('1 dia depois vence o da caixa 1 (e só ele)', txt(pg, '#tr-start') == 'treinar agora (1)')
    pg.evaluate("window.__off = 3 * 86400000 + 3600000")   # +3 dias
    pg.click('[data-tab=jogar]'); pg.click('[data-tab=erros]'); pg.wait_for_timeout(50)
    check('3 dias depois vencem os dois', txt(pg, '#tr-start') == 'treinar agora (2)')
    pg.close()

    # 11) sem Stockfish (navegador): só vale o lance exato
    pg = page(stub=False)
    pg.evaluate("MistakeStore.add(collectMistakes(GameHistory.get('g1'), GameAnalysis.get('g1')))")
    pg.click('[data-tab=erros]'); pg.click('#tr-start'); pg.wait_for_timeout(50)
    move(pg, 'd8', 'e7'); pg.wait_for_timeout(50)
    check('sem Stockfish: lance diferente é erro e avisa que só vale o exato', 'não foi dessa vez' in txt(pg, '#tr-fb') and 'só vale o lance exato' in txt(pg, '#tr-fb'), txt(pg, '#tr-fb'))
    check('sem Stockfish nenhuma busca foi pedida', pg.evaluate('typeof window.stockfish') == 'undefined')
    check('sem erros de página (navegador)', not pg.errors, pg.errors)
    pg.close()

    # 12) armazenamento quebrado não derruba a aba
    pg = page()
    pg.evaluate("window.__failWrites = true")
    pg.click('[data-tab=partidas]'); pg.click('#gm-list .gm-row[data-id="g1"]'); pg.wait_for_timeout(100)
    pg.click('#rv-savetr'); pg.wait_for_timeout(50)
    check('sem poder gravar: aviso e nenhum erro de página', 'não foi possível gravar' in txt(pg, '#rv-trnote') and not pg.errors, (txt(pg, '#rv-trnote'), pg.errors))
    pg.close()

    # 13) os 5 temas: legibilidade (contraste) e tabuleiro visível; layout estreito sem rolagem horizontal
    pg = page()
    pg.evaluate("MistakeStore.add(collectMistakes(GameHistory.get('g1'), GameAnalysis.get('g1')))")
    pg.click('[data-tab=erros]'); pg.click('#tr-start'); pg.wait_for_timeout(50)
    pg.click('#tr-hint'); move(pg, 'a7', 'a6'); pg.wait_for_timeout(100)
    LUM = """(sel) => {
      const parse = c => { const m = c.match(/[\\d.]+/g).map(Number); return {r:m[0], g:m[1], b:m[2], a: m.length > 3 ? m[3] : 1}; };
      const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
      const bgOf = el => { for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c.a > 0.5) return c; } return parse(getComputedStyle(document.body).backgroundColor); };
      const el = document.querySelector(sel); const fg = parse(getComputedStyle(el).color), bg = bgOf(el);
      const a = lum(fg) + 0.05, b = lum(bg) + 0.05; return Math.max(a, b) / Math.min(a, b);
    }"""
    for th in ['fosforo', 'ambar', 'gelo', 'violeta', 'papel']:
        pg.evaluate(f"document.documentElement.setAttribute('data-theme','{th}')"); pg.wait_for_timeout(300)
        ratios = {s: pg.evaluate(LUM, s) for s in ['#tr-fb', '.tr-row .t', '.tr-row .sub', '.tr-stat b', '.tr-stat span', '#tr-head', '#tr-fb .bad']}
        low = {k: round(v, 2) for k, v in ratios.items() if v < 3.0}
        bd = pg.eval_on_selector('#tr-board', 'e=>{const r=e.getBoundingClientRect();return [Math.round(r.width),Math.round(r.height)]}')
        shadow = pg.evaluate("getComputedStyle(document.querySelector('#tr-board .sq.best-to')).boxShadow")
        check(f'tema {th}: textos legíveis (contraste ≥ 3) e tabuleiro quadrado', not low and abs(bd[0] - bd[1]) <= 1 and bd[0] > 200 and shadow != 'none', (low, bd, shadow))
        pg.screenshot(path=str(pathlib.Path(__file__).resolve().parent / 'shots' / f'erros-{th}.png'))
    pg.evaluate("document.documentElement.setAttribute('data-theme','fosforo')")
    for w in (1280, 820, 420):
        pg.set_viewport_size({'width': w, 'height': 900}); pg.wait_for_timeout(150)
        ov = pg.evaluate('document.documentElement.scrollWidth - window.innerWidth')
        check(f'largura {w}px: sem rolagem horizontal na aba erros', ov <= 0, ov)
    check('sem erros de página (temas/layout)', not pg.errors, pg.errors)
    pg.close()
    b.close()

print('\nFALHAS:', fails if fails else 'nenhuma')
raise SystemExit(1 if fails else 0)
