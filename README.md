<a name="topo"></a>
# clube-de-xadrez

Jogo de xadrez para desktop (Electron): bot com 4 níveis, livro de aberturas com ~810 linhas, análise de partidas
e histórico com revisão. Roda no **Windows**, **Linux** e **macOS**.

## Índice

- [Começo rápido](#começo-rápido)
- [Instalar no Windows e Linux](#instalar-no-windows-e-linux)
- [O que tem](#o-que-tem) — jogar · aberturas · visual e temas · treino dos erros
- [Análise de partidas](#análise-de-partidas)
- [Histórico e revisão de partidas](#histórico-e-revisão-de-partidas)
- [Testes](#testes)
- [Estrutura do projeto](#estrutura-do-projeto)
- [Personalizar](#personalizar) — adicionar aberturas, ajustar o bot
- [Histórico do livro de aberturas](#histórico-do-livro-de-aberturas)

## Começo rápido

Precisa de [Node.js](https://nodejs.org) (LTS) e Git.

```bash
git clone https://github.com/migzai-g/Clube-de-Xadrez.git
cd Clube-de-Xadrez
npm install
npm start          # abre o app
npm test           # roda os testes do engine (não precisa de npm install)
```

Quer um instalador em vez de rodar pelo código? Veja a próxima seção.

[↑ índice](#topo)

## Instalar no Windows e Linux

O instalador de cada sistema precisa ser gerado **nele mesmo**. Depois do "Começo rápido":

```bash
npm run dist       # o resultado aparece em dist/
```

| Sistema | Arquivo gerado | Observação |
|---|---|---|
| Windows | `.exe` (instalador NSIS) | SmartScreen pode avisar: o app não é assinado |
| Linux | `.AppImage` | precisa de FUSE 2 |
| macOS | `.dmg` | gerar num Mac |

### Windows

1. Gere o instalador no próprio Windows (comando acima, no PowerShell ou no CMD).
2. Abra `dist/Clube de Xadrez Setup <versão>.exe` e siga o assistente. Ele cria atalhos no Menu Iniciar e na Área de Trabalho.
3. O app não é assinado digitalmente, então o SmartScreen pode avisar "o Windows protegeu seu computador":
   clique em **Mais informações → Executar assim mesmo**.
4. Para desinstalar: *Configurações → Aplicativos → Clube de Xadrez*.

### Linux

1. Gere o pacote no próprio Linux (comando acima). O arquivo sai como `dist/Clube de Xadrez-<versão>.AppImage`.
2. Dê permissão de execução e abra:

```bash
chmod +x "dist/Clube de Xadrez-"*.AppImage
./"dist/Clube de Xadrez-"*.AppImage
```

3. O AppImage precisa do **FUSE 2**. Se aparecer `dlopen(): error loading libfuse.so.2`, instale:

```bash
sudo apt install libfuse2      # Debian / Ubuntu (em versões novas: libfuse2t64)
sudo pacman -S fuse2           # Arch
sudo dnf install fuse-libs     # Fedora
```

4. Se o Electron reclamar do sandbox (comum em alguns kernels e containers), rode com `--no-sandbox`.
5. Sem instalar nada, dá para só jogar: `npm install && npm start` (veja o [Começo rápido](#começo-rápido)).

[↑ índice](#topo)

## O que tem

### Jogar

- **Bot com Stockfish 19** (WASM lite, roda num processo à parte) com **slider de Elo** (veja
  [Slider de Elo do bot](#slider-de-elo-do-bot)): 1320 a 3190 (`UCI_Elo`, o mínimo do Stockfish é 1320) e uma última posição,
  **máximo** (força total). Os 4 botões (fácil / médio / difícil / mestre) são atalhos: 1320 / 1800 / 2400 / máximo.
  O livro de aberturas continua valendo antes da busca.
  Estilo **Humano** = responde com uma pausa de reflexão; **Máquina** = responde na hora.
  Fora do Electron (abrindo `app/index.html` no navegador) ou se o Stockfish falhar, o bot cai no engine antigo
  descrito abaixo, que também é o plano B da análise de partidas (que, no Electron, usa o Stockfish — veja
  [Análise de partidas](#análise-de-partidas)).
- **Barra/gráfico de avaliação e botão "mostrar melhor jogada" com Stockfish** (nos dois modos, vs bot e sozinho):
  a barra mostra primeiro a avaliação estática, depois uma passada rápida (~0,2 s) e uma mais profunda (~1,2 s) do Stockfish;
  a dica mostra um resultado rápido (~0,3 s) e o refina em seguida (~1,2 s), em força total com 4 linhas (MultiPV), e mostra o melhor lance com nota, o motivo, o **lance humano**
  (o mais provável para um jogador do nível escolhido, calculado sobre as notas do Stockfish), as alternativas
  "também boas" e a profundidade real. A pontuação é sempre do ponto de vista das brancas; mate vira ±(99999 − N×10).
  O app usa até **quatro processos do Stockfish**, cada um com um papel (o build single-thread não aceita `stop` durante a
  busca, então um pedido novo descarta a busca anterior da *mesma* instância; separá-las evita que um uso derrube o outro):
  `play` (lances do bot), `evaluate` (barra/gráfico de avaliação), `hint` (botão de melhor jogada, aquecido na abertura) e
  `review` (análise de partidas, criado sob demanda e descartado ao terminar). Sem Stockfish ou em caso de erro, barra e
  dica usam o engine antigo.
- Engine antigo (fallback), com dois estilos:
  - **Humano** (padrão): joga como uma pessoa — varia os lances, prefere capturas/desenvolvimento/roque,
    às vezes escolhe o 2º ou 3º melhor lance, tem deslizes plausíveis nos níveis baixos, esquece a teoria
    cedo, nem sempre enxerga um mate, e demora mais em posições complicadas (menos em recapturas e
    lances óbvios). Os níveis correspondem a ≈ 800 / 1200 / 1600 / 2000 de Elo.
  - **Máquina**: sempre o melhor lance que a busca encontra (aprofundamento iterativo + quiescence).
- **Nomes de aberturas** em tempo real: ECO, nome em português, descrição, se você ainda está
  "dentro do livro" ou em que lance saiu dele, e as **continuações do livro** (clique para jogar).
  Reconhece transposições (a detecção é por posição, não pela ordem dos lances).
- **Digitar lances**: `e4`, `Cf3`, `O-O`, `exd5`, `e7e8=D` ou coordenadas `e2e4`.
- **Mini gráfico nas continuações** (painel *abertura*, aba jogar): sob cada lance do livro há uma barrinha com o peso dele
  contra os outros lances possíveis na posição (nº de linhas do livro que passam por ele ÷ total). O lance mais frequente
  fica em dourado; o `title` do chip mostra "N de M linhas". É a frequência **dentro do livro do app**, não estatística de partidas reais.
- **Histórico de lances com abertura**: sob a linha em que uma abertura é reconhecida aparece `ECO nome`
  (ex.: `C40 Gambito Elefante`); a consulta é a mesma do painel (por posição, então transposições contam).
- Revisão da partida: clique nos lances do histórico ou use ← → Home End; `F` gira o tabuleiro.
- Dica de melhor jogada com avaliação, lance humano e até 2 alternativas (Stockfish no Electron; engine antigo como fallback).
- Regras completas: roque, en passant, promoção, mate, afogamento, **repetição tripla,
  regra dos 50 lances e material insuficiente**.
- Desfazer, desistir, copiar/baixar **PGN** (com ECO e abertura) e copiar **FEN**.
- **Histórico de partidas**: toda partida concluída (mate, empate ou desistência) é salva sozinha no
  `localStorage` (`clubeXadrez.history`) com jogadores, resultado, data, duração, modo, controle de tempo
  (`none` ou `'5+3'`, veja [Relógio](#relógio-e-controles-de-tempo)), PGN, lances (com o tempo restante, se houve relógio) e a posição (FEN) após cada lance. API no console:
  `GameHistory.list()`, `.get(id)`, `.remove(id)`.
- Notação em português (C, B, T, D, R) ou inglesa (N, B, R, Q, K). As preferências ficam salvas.

### Aberturas

**Aberturas** (aba): ~810 linhas em **árvore de variações** (cada linha nasce da linha-mãe), com descrição e
plano/ideias, categorias (abertas, semiabertas, siciliana, indianas, fechadas, flancos), busca por nome, ECO ou
lances, **favoritos** (salvos no app) e navegação lance a lance (botões, clique nos lances, ← → Home End, F gira).
"Jogar de brancas/pretas" carrega a linha no tabuleiro e o bot continua dali. O **modo treino** deixa você jogar
a linha no tabuleiro: lances fora da linha são recusados e contados como erro; há dica em dois níveis (peça, depois lance).

### Visual e temas

**Visual**: tema "terminal hacker clean" (fundo `#090c0a`, fonte monoespaçada, verde-fósforo discreto, títulos e
botões em minúsculas) e peças desenhadas em SVG puro (`<symbol id="pc-p|n|b|r|q|k">`), sem depender de fontes.

- **Temas visuais**: cinco paletas (fósforo, âmbar, gelo, violeta e papel) trocadas pelos quadradinhos de cor ao lado das
  abas; a escolha fica no `localStorage` (`xadrez-tema`). As cores vivem em variáveis CSS, no bloco `IDENTIDADE v2` do
  `<style>`.

[↑ índice](#topo)

## Análise de partidas

Analisa cada lance de uma partida **salva no histórico** (`GameHistory`) em **profundidade fixa** (nunca por tempo), então o
resultado é reproduzível. No Electron quem analisa é o **Stockfish 19** (`SF_ANALYSIS_DEPTH = 16`); abrindo o HTML no
navegador, ou se o Stockfish falhar, o app usa o engine antigo (minimax, `ANALYSIS_DEPTH = 4`) como plano B.

```js
// console do app (Ctrl+Shift+I), depois de concluir uma partida:
const id = GameHistory.list()[0].id;
const rep = await GameAnalysis.run(id, { onProgress:(feito,total)=>console.log(feito+'/'+total) });
rep.engine; rep.depth;                       // 'stockfish-19' e 16 (ou 'minimax' e 4 no plano B)
rep.summary.white.accuracy; rep.plies; rep.critical; rep.missed;
// opções: { depth (padrão 16 no Stockfish / 4 no minimax), force: true (ignora o cache), engine: 'minimax' (força o antigo), onProgress }
GameAnalysis.get(id); GameAnalysis.remove(id); GameAnalysis.cancel();
```

**Como o Stockfish é usado.** Cada posição da partida (0..n) é buscada **uma vez** com `go depth 16` e MultiPV 2, sempre em
ordem crescente. A nota do lance jogado vem da 1ª linha da posição anterior, da 2ª se o lance for ela,
ou da nota da posição seguinte (já em perspectiva das brancas) se não estiver. Posição terminal (mate,
afogamento, empate por regra) nunca vai para o engine: a nota vem das regras. A 2ª linha é o melhor "outro lance" e basta
para o *lance único* e para o *todo outro lance fica abaixo de X%*. Usar a nota da posição seguinte compara profundidades
diferentes (≈ +1 ply para o lance jogado) — um viés pequeno a favor dele, só nos lances que ficaram fora das duas
melhores linhas. A variação principal (até 8 lances) do Stockfish alimenta `bestSan`/`pv` e o cálculo do sacrifício do
`brilhante`; o `brilhante` ainda ganha uma busca extra com profundidade 17, só nos candidatos.

**Reprodutibilidade.** A análise usa um processo **novo** (`review`): `ucinewgame`, `Threads 1`, Hash fixo de 64 MB e as
posições sempre na mesma ordem. Analisar a mesma partida duas vezes dá exatamente os mesmos números (teste em
`test/review.test.js`). O relatório guarda `engine` (`'stockfish-19'` | `'minimax'`) e `depth`, mostrados na revisão
("Stockfish 19 · prof 16"). O cache (`clubeXadrez.analysis`) compara engine **e** profundidade; relatório de
versão anterior (`v` < 3) é refeito, e um sem o campo `engine` é tratado como `minimax` na tela.

**Thread principal, não Worker.** Workers não enxergam `window.stockfish` (a ponte do `preload.js` só existe na página).
Por isso o caminho do Stockfish é um laço assíncrono com `await` nas chamadas IPC (`analyzeGameWithSearch`): a tela não
trava, porque a busca roda em outro processo. A decisão é pura e fica no trecho ENGINE (`analyzePlyFromSearch`, recebe a
busca como função injetada, testável no Node); o minimax continua no Web Worker. Respeita `GameAnalysis.cancel()`,
`onProgress(feito,total)` e "uma análise por vez". Cancelar ou terminar descarta o processo `review`.

**Plano B.** Sem `window.stockfish`, se o Stockfish falhar no início, ou no meio da análise: tudo que veio do Stockfish é
descartado e a partida inteira é refeita no minimax (`engine: 'minimax'`, profundidade 4), com o progresso voltando a 0.
Nunca fica relatório pela metade nem com dados misturados.

**Profundidade padrão.** Medido nesta máquina (1 núcleo, MultiPV 2) em 3 partidas bot x bot de 70–80 meios-lances
(231 posições): prof 14 ≈ 0,28 s por posição, **prof 16 ≈ 1,0 s** (0,84–1,17 s por partida; a busca mais lenta levou ~7 s).
Numa abertura simples a prof 16 custa só ≈ 0,65 s, e a 18 ≈ 1,3 s. Com 16 uma partida de 80 meios-lances leva cerca de
1 a 1,5 min. Pode mudar `SF_ANALYSIS_DEPTH` (topo do bloco `ANÁLISE DE PARTIDAS`) ou passar `run(id, {depth})`; o limite
aceito pelo engine é 24. O MultiPV é 2 de propósito: com 3 linhas, posições já perdidas (≈ −4000 cp) passavam de 15 s a
partir da prof 14.

Por lance (`rep.plies[i]`): `evalBefore` / `evalAfter` (centipeões, das brancas; ±10000 = mate), `mateBefore` /
`mateAfter` (lances até o mate, + brancas / − pretas), `bestSan` e `pv` (melhor continuação), `loss` (pontos
percentuais de chance de vitória perdidos), `cls` (`melhor`, `excelente`, `bom`, `imprecisao`, `erro`,
`capivarada`), `accuracy`, `missed` (`mate` | `vantagem` | `null`) e `critical` (`unico` e/ou `erro` | `null`).
O resumo traz a precisão de cada lado, a contagem por classe e as listas de momentos críticos e oportunidades
perdidas. O relatório fica em `localStorage` (`clubeXadrez.analysis`), separado do histórico.

Como é calculado: a perda é a diferença de chance de vitória (curva logística do Lichess) entre as duas; classes: ≤ 2 pp excelente, ≤ 5 bom,
≤ 10 imprecisão, ≤ 20 erro, acima disso capivarada; precisão por lance = fórmula do Lichess, e a do jogador é a média.
Limites e constantes ficam no topo do bloco `ANÁLISE DE PARTIDAS` do engine. As classes e os limites são os mesmos do
minimax, mas com o Stockfish em profundidade 16 há bem menos ruído de horizonte (menos "erros" falsos). No plano B
(minimax, profundidade 4) ele continua existindo; `depth: 5` é mais fiel, mas leva ≈ 8 s por lance.

### Classificações especiais

Além da classe por perda (`cls`, que não mudou), cada lance traz `special` (`brilhante` | `grande` | `livro` |
`forcado` | `null`) e `specialInfo`. O resumo ganha `summary.white|black.specials` (contagem) e o relatório a lista
`specials`. Rótulos em `SPECIAL_LABELS`, símbolos em `SPECIAL_SYMBOLS`. Usa só as notas e a melhor linha que a análise
já calcula (Stockfish: linhas do MultiPV e variação principal; minimax: a mesma busca); o livro e o histórico não foram
alterados e `livro`/`forcado` por regra não dependem do engine. Prioridade quando mais
de uma vale: **forçado > livro > brilhante > grande**. As constantes ficam junto de `MOVE_CLASS_LIMITS`.

- **Lance forçado (`forcado`)**: só existe um lance legal, ou o jogador está em xeque, jogou a única defesa e todo outro
  lance seria ≥ 15 pp pior.
- **Melhor do livro (`livro`)**: consulta à base de aberturas do app (`BOOK_POS`), nunca à nota do lance: ser bom não basta,
  e um lance de livro continua livro mesmo que a busca rasa discorde (`cls` fica como a busca calculou).
  Vale quando todas as posições da partida até ali e a posição depois do lance estão na base (reconhece
  transposições; depois de sair do livro não volta). Posição inicial customizada nunca é livro. `specialInfo` traz ECO e nome.
- **Lance brilhante (`brilhante`)**: sacrifício correto. Exige tudo isto: é o melhor lance da busca; cede ≥ 200 cp de
  material que continua cedido ao fim da melhor linha (a troca é seguida até acalmar) **descontando o que já seria
  perdido de qualquer jeito** (peça que já estava pendurada); a posição depois fica ≥ 50% de vitória; **todo outro lance
  fica ≤ 90% e ≥ 8 pp abaixo** (se não precisava sacrificar, ou se já estava ganhando com folga, não é brilhante); uma
  profundidade a mais confirma que continua ≥ 50%. Não vale em xeque nem para o lance que dá mate. `specialInfo.sacrificio` = cp cedidos.
- **Lance excelente/grande (`grande`)**: o melhor lance, e único (todo outro lance ≥ 20 pp pior), numa posição que não
  está perdida (≥ 25%). Não conta captura óbvia (leva peça de valor ≥ ao da que captura), recaptura, promoção nem mate.
  Não confundir com a classe `excelente` de `cls` (perda ≤ 2 pp), que continua existindo.

Pensado para ser raro: em partidas do bot, ≈ 1 `grande` a cada 200–300 lances e `brilhante` só em sacrifícios de verdade.
Limites: no plano B (minimax, profundidade 4) a busca é rasa, então só sacrifícios cujo ganho aparece em ~4 lances são
vistos. Os relatórios salvos por versões anteriores (`v` < 3) são refeitos sozinhos ao rodar de novo.

[↑ índice](#topo)

### Slider de Elo do bot

Só no Electron (com Stockfish). O controle vai de **1320 a 3190, de 10 em 10**, e a posição final é **máximo** (o engine
recebe `elo = null`, sem limite de força). Os botões fácil / médio / difícil / mestre movem o slider para 1320 / 1800 / 2400 /
máximo; em qualquer outro valor nenhum atalho fica marcado. Mudar o Elo vale já no próximo lance do bot, como os botões antes.

Decisões:
- **Representação**: `settings.botElo` é um número de 1320 a 3190 ou **3200 = máximo** (um número só, para o registro e o PGN
  não precisarem de `null`). Valores fora do passo são arredondados; acima de 3190 vira máximo. A decisão pura (normalizar,
  nível mais próximo, tempo por lance, migração) fica em `/*@@ELO-START@@*/`, testada em `test/elo.test.js`.
- **Tempo por lance** (`ms`): interpolação linear entre os valores de `SF_LEVELS` (1320→250, 1800→500, 2400→900) até 3190→2000;
  o máximo usa 2000 ms (o de antes). Ex.: 1850 → 530 ms.
- **Nível 1–4 mais próximo** (distância em Elo, máximo = nível 4; empate cai no mais baixo): é o que o livro de aberturas, o
  estilo humano (atrasos) e o engine antigo usam. Fica em `difficulty`, derivado de `botElo`.
- **Migração**: quem só tinha `difficulty` salvo continua no mesmo nível (1→1320, 2→1800, 3→2400, 4→máximo). O `difficulty`
  continua sendo gravado junto, por compatibilidade.
- **Sem Stockfish** (HTML aberto no navegador): o slider fica escondido e valem só os 4 botões, que usam o engine antigo
  (um Elo intermediário salvo antes marca o nível mais próximo).
- **Histórico/PGN**: o registro ganha `botElo` (e mantém `botLevel`; registros antigos sem `botElo` abrem normalmente); o nome
  do bot vira `Bot (1850, humano)` / `Bot (máximo, máquina)`; o PGN ganha `[WhiteElo]` ou `[BlackElo]` só do lado do bot
  (`3200` = máximo, sem limite).

### Relógio e controles de tempo

Seletor **controle de tempo** na aba *jogar* (vale nos dois modos): **sem relógio** (padrão; o jogo é exatamente o de antes) e
presets bullet `1+0` `2+1` · blitz `3+0` `3+2` `5+0` `5+3` · rápida `10+0` `10+5` `15+10` `30+0`, ou **personalizado** (minutos de 0,5 a
180 e incremento de 0 a 60 s). A escolha vale **a partir da próxima "nova partida"** (não mexe na partida em curso; a dica avisa) e fica em
`settings.timeControl` (`'5+3'` ou `'none'`). Com relógio aparecem duas faixas **nome + tempo** acima e abaixo do tabuleiro, que seguem a
orientação do tabuleiro (`flipped`/jogar de pretas): a do lado da vez fica em destaque, abaixo de 15 s o relógio muda de estilo ("pouco
tempo") e abaixo de 10 s mostra décimos (`0:09.3`). A conta é por timestamps (`Date.now()`, nunca contando ticks); a tela só redesenha a ~10 Hz.
O tempo **continua correndo** se você trocar de aba do app ou estiver revendo lances anteriores.

Decisões:
- **Início**: nada corre antes do 1º lance das brancas; depois dele corre o relógio das pretas, e o das brancas só volta a correr
  depois do 1º lance das pretas (então o 1º lance de cada lado não custa tempo das brancas, mas o das pretas conta o tempo que elas
  pensam). **Sem incremento no 1º lance de cada lado**; depois, incremento Fischer a cada lance.
- **Queda de bandeira**: novo término `timeout` (`game.result='timeout'`, `game.loser` = quem estourou, `game.timeoutDraw`), na camada
  de UI como o `resign()` — o `ChessGame` não mudou. Se o adversário **não tem material para dar mate** vira **empate**
  (`1/2-1/2`): usa a regra de material insuficiente do engine aplicada só às peças dele (rei, rei+peça menor, só bispos da mesma cor
  de casa); com peão, torre, dama, dois cavalos ou bispos de cores diferentes ele ganha. As peças de quem estourou não entram na conta
  (simplificação: pode dar empate em raros casos de "mate cooperado" que o FIDE contaria como vitória). Um lance feito depois de o
  tempo ter acabado não vale: é queda de bandeira.
- **"Voltar jogada" fica desativado em partida com relógio** (devolver o lance seria dar tempo de graça); sem relógio funciona como antes.
  Linhas de abertura carregadas pela aba *aberturas* e posições soltas também começam sem relógio.
- **Bot com relógio**: o relógio dele corre enquanto ele pensa (a latência do IPC entra na conta). Orçamento por lance
  (`botTimeBudget`, função pura): `restante/30 + incremento×0,8`, limitado ao tempo do nível/Elo (`msForElo`), sempre deixando ~150 ms de
  margem e com mínimo de ~50 ms; o orçamento vira o `movetime` do Stockfish. O atraso artificial do estilo humano nunca passa do orçamento;
  **lance de livro ou forçado sai na hora**. Se o Stockfish demorar mais do que o tempo, o bot cai por bandeira como qualquer um.
  No engine antigo (plano B, que é síncrono) um orçamento pequeno escolhe um nível mais leve (`fallbackLevelForBudget`).
- **Histórico/PGN**: o registro grava `timeControl` (`'5+3'`; antes era sempre `'none'`) e, nos `moves`, o campo opcional `clk` (ms que
  restavam a quem jogou, já com o incremento); registros antigos continuam válidos. O PGN ganha `[TimeControl "300+3"]`,
  `[Termination "Time forfeit"]` na queda de bandeira (inclusive quando vira empate) e `{[%clk 0:04:58.3]}` depois de cada lance
  (o lance das pretas depois de um comentário repete o número: `1... e5`). A revisão mostra o término como "tempo esgotado".
- Lógica pura (formato do texto, relógio, orçamento do bot, bandeira × material) em `/*@@CLOCK-START@@*/`, testada em `test/clock.test.js`
  com `now()` injetado.

### Treino dos meus erros (aba "erros")

Os erros que **você** cometeu viram exercícios "ache o melhor lance", revisados com repetição espaçada. Aba nova ao lado de
*jogar / aberturas / partidas* (não confundir com o modo treino da aba *aberturas*).

**Como entram**: na revisão de uma partida já analisada, o botão **guardar erros no treino (N)** guarda os seus lances com
`cls` erro/capivarada ou `missed` (vantagem/mate perdidos); em cada lance há também **adicionar ao treino**. É idempotente: o id é
`idDaPartida:nºDoMeioLance`, e a mesma posição+cor (FEN sem os contadores de lances) não entra duas vezes, nem ao clicar de novo nem ao
reanalisar (o progresso do exercício é mantido). Partida vs bot: só o lado do usuário (`playerColor`; em registro antigo deduz pelo nome);
partida "sozinho": os dois lados, com a cor marcada. Sem análise (ou análise de outra versão da partida) não entra nada.

**Decisões**:
- **"Já perdido"**: ignora o lance se, com o *melhor* lance, quem jogou já estava em ≤ **−500 cp** (`MISTAKE_LOST_CP`, ajustável) ou
  levando mate. Lance de **livro** marcado como erro também é ignorado (a busca rasa discorda da teoria). "Adicionar ao treino" à mão
  ignora o limiar (foi escolha explícita) e vale para qualquer lance cujo melhor lance seja diferente do jogado, inclusive do adversário.
- **Leitner** (`leitnerApply`, puro): caixas 0–4 com intervalos **[0, 1, 3, 7, 21] dias**; o vencimento é o *início do dia local*.
  Acertou sem dica → sobe uma caixa. **Errou ou viu a solução → caixa 0**. **Acertou usando dica → desce uma caixa** (mín. 0).
  Acertar na caixa 4 = **dominado** (sai da fila). **Pular não muda nada.** O primeiro resultado de cada exercício na sessão vale; quem
  errou volta na próxima sessão (vence "hoje"), não na mesma. Fila do dia: vencidos, mais antigos primeiro e depois maior perda.
- **Julgamento**: acerto exato = `bestUci`, sem busca. Lance diferente com Stockfish: busca curta (600 ms, MultiPV 5) com
  `window.stockfish.analyze` e `purpose:'hint'` (nenhum método novo no preload/IPC); se o lance não está entre as linhas, uma 2ª busca na
  posição depois dele. Vale "também serve" se ficar a ≤ **5 pp** de chance de vitória do melhor (`MISTAKE_OK_PP`); em exercício de **mate
  perdido** só vale lance que mantém o mate; dar mate sempre vale. Sem Stockfish: só o lance exato. Promoção pergunta a peça.
- **Tabuleiro próprio** (`tr.g`, um `ChessGame` do FEN do exercício; o `game` global nunca é lido nem alterado), lado a jogar embaixo,
  lance por clique-clique. Botões: dica (destaca a casa de origem), ver solução, pular, próximo/concluir, encerrar.
- **Armazenamento**: `localStorage['clubeXadrez.mistakes']` = `{v:1, items}`; limite de **300** exercícios; cheio, poda os **dominados
  mais antigos** e, se não houver dominados, recusa os novos (avisa; nunca apaga o que ainda está em treino). Itens inválidos são
  descartados, falha de gravação não lança (aviso na revisão) e versão mais nova que a conhecida não é sobrescrita. Cada exercício é uma
  cópia independente: apagar a partida do histórico não apaga os exercícios ("ver na partida" some).
- Lógica pura em `/*@@TRAINING-START@@*/` (testada em `test/training.test.js`); a interface fica depois do trecho GAMES-UI.
- Em telas estreitas (≤ 640 px) a barra de abas quebra linha (com a 4ª aba ela estourava a largura; já estourava 43 px antes).

## Histórico e revisão de partidas

Só interface: lê `GameHistory` (partidas salvas) e `GameAnalysis` (relatório por lance) e desenha. Nenhuma nota, classe ou
avaliação é calculada na tela — o motor, o livro, o histórico e as regras de classificação não foram alterados. O código fica
entre `/*@@GAMES-UI-START@@*/` e `/*@@GAMES-UI-END@@*/` (fora do trecho do engine); o CSS está no bloco `v1.3`.

**Lista** — uma linha por partida: resultado (v / d / e), adversário, desfecho, data, tempo (duração; `timeControl` aparece quando
houve relógio), nº de lances e, se já analisada, a sua precisão.
Filtros por **resultado** (vitórias, derrotas, empates) e **modalidade** (vs bot, 2 jogadores), com contadores que se ajustam
um ao outro. Em partidas de 2 jogadores, vitória/derrota são do jogador 1 (brancas). Apagar pede confirmação (2 cliques).
O fim de uma partida em *jogar* ganha o botão **revisar partida**.

**Revisão** (estilo Game Review) — abre ao clicar numa partida:
- tabuleiro com barra de avaliação, selo da classificação no lance, última jogada marcada e **seta dourada** com o melhor
  lance quando o jogado foi imprecisão, erro ou capivarada; navegação por botões, `←` `→` `Home` `End`, `F` gira, `Esc` volta;
- **precisão** de cada jogador, **gráfico de avaliação** (clique/arraste para navegar; pontos de brilhante, melhor lance, erro
  e capivarada), **lista de lances** com selos, **estatísticas** (contagem por classe e por lance especial, oportunidades
  perdidas) e **destaques** clicáveis: brilhantes, melhores lances, livro, erros e capivaradas;
- **comentário** do lance selecionado (classe, perda em pp, melhor lance e linha, livro/ECO, sacrifício, oportunidade perdida,
  avaliação antes → depois). Selecionar um lance atualiza tabuleiro, barra, gráfico, comentário e listas.

Selos: `!!` brilhante · `!` melhor lance (`grande`) · livro · `□` forçado · ★ melhor · ✓ excelente · ● bom · `?!` imprecisão ·
`?` erro · `??` capivarada. Quando há classificação especial ela é o selo do lance; senão, a classe por perda. "Melhores
lances" nos destaques são os `grande` (o melhor lance, e único); os lances de classe `melhor` aparecem nas estatísticas.

A análise abre sozinha se a partida ainda não foi analisada (Stockfish no Electron, Web Worker no plano B; progresso e botão de cancelar; o tabuleiro já
navega enquanto isso). O relatório fica no cache (`clubeXadrez.analysis`); "reanalisar" refaz. Sair da revisão não cancela
uma análise em andamento; abrir outra partida cancela a anterior (uma análise por vez).

[↑ índice](#topo)

## Testes

```bash
npm test
```

`npm run test:stockfish` testa a integração com o Stockfish e a análise de partidas com ele (`test/review.test.js`: mesma partida
duas vezes = mesmos números, mate do louco e do pastor com `mateAfter` no sinal certo, cancelamento, isolamento). A parte 1 usa um engine UCI de mentira (`test/fake-uci.js`) e
não precisa de `npm install`: parser de `score cp`/`score mate`, conversão para a perspectiva das brancas, MultiPV, limites,
validação de entrada e isolamento entre a instância do bot e a de análise. A parte 2 (precisa de `npm install`) usa o
Stockfish de verdade: lances legais, mate em 1 (cp e mate, brancas e pretas), promoção, partida contra o bot antigo, limite
de Elo, MultiPV e análise no meio da busca do bot.
`python3 test/stockfish-ui.test.py` (Playwright) testa a barra e a dica na interface com um `window.stockfish` simulado,
incluindo o fallback para o engine antigo.

Valida o gerador de lances (perft em 5 posições clássicas), todas as linhas do livro de aberturas,
regras de empate, notação SAN e o bot (mate em 1, uso do livro), o histórico e a análise de partidas
(inclusive as classificações especiais). Não precisa de `npm install`.
O teste de interface da análise (Worker, progresso, cache): `python3 test/analysis-ui.test.py`. O do caminho com Stockfish
(stub de `window.stockfish`: progresso, cancelar, cache por engine, plano B, rótulo): `python3 test/review-ui.test.py`.
O teste de interface do histórico e da revisão (lista, filtros, navegação, gráfico, destaques): `python3 test/games-ui.test.py`.
`node test/elo.test.js` (no `npm test`) cobre a parte pura do slider de Elo; `python3 test/elo-ui.test.py` (Playwright, `window.stockfish` simulado) cobre
o slider na interface: atalhos, persistência, Elo e ms enviados ao engine, nome do bot, `botElo` e `[BlackElo]`/`[WhiteElo]`, migração, registro antigo,
sem Stockfish e os 5 temas.
`node test/clock.test.js` (no `npm test`) cobre o relógio puro com `now()` injetado; `python3 test/clock-ui.test.py` usa o `page.clock` do Playwright (tempo falso, sem esperar de
verdade) e um `window.stockfish` simulado: seletor e persistência, início, destaque do lado, incremento, tempo correndo ao rever lances/trocar de aba, tabuleiro
invertido, décimos e "pouco tempo", queda de bandeira (derrota e empate), lance tardio, registro e PGN, mate/desistência, personalizado, bot (orçamento, relógio dele
correndo, queda com engine travado) e os 5 temas. **Atenção**: com o tempo falso o engine antigo (que mede tempo com `Date.now()`) nunca estouraria o limite,
por isso esse teste sempre usa o Stockfish simulado.
`node test/training.test.js` (no `npm test`) cobre a parte pura do treino: coleta (lados, "já perdido", dedupe, livro, sem análise, registro antigo), Leitner, fila e contagens, lance alternativo (5 pp, mate) e o armazenamento (idempotência, JSON corrompido, versão, quota, limite e poda). `python3 test/training-ui.test.py` (Playwright, `window.stockfish` simulado e `Date.now` deslocável para passar os dias) cobre a aba na interface: guardar/adicionar na revisão, sessão, dica, erro, acerto, alternativo, mate, promoção, dominado, pular, "ver na partida", apagar partida, persistência, vencimentos, sem Stockfish, armazenamento quebrado, os 5 temas (contraste) e larguras 1280/820/420.

[↑ índice](#topo)

## Estrutura do projeto

```
Clube-de-Xadrez/
├── main.js            → processo principal do Electron (abre a janela, ponte IPC; pool do Stockfish: play, evaluate, hint e review)
├── preload.js         → expõe só window.stockfish.bestMove(), analyze() e endReview() para a página
├── stockfish-engine.js → gerencia o Stockfish (processo filho, UCI): bestMove() e analyze() (cp/mate, MultiPV, depth fixa) e o pool
├── package.json       → config do app e do electron-builder
├── app/
│   └── index.html     → o jogo inteiro (HTML + CSS + JS em um arquivo só)
└── test/
    ├── engine.test.js → testes do engine (npm test)
    ├── elo.test.js    → Elo do bot: normalização, nível mais próximo, ms por lance, migração (npm test)
    ├── elo-ui.test.py → slider de Elo na interface, com Stockfish simulado (Playwright)
    ├── clock.test.js  → relógio: início, incremento, bandeira, material insuficiente, orçamento do bot (npm test)
    ├── clock-ui.test.py → relógio na interface com page.clock (tempo falso) e Stockfish simulado (Playwright)
    ├── training.test.js → treino dos erros: coleta, Leitner, julgamento, armazenamento (npm test)
    ├── training-ui.test.py → aba erros na interface, com Stockfish simulado (Playwright)
    ├── stockfish.test.js → integração com o Stockfish (npm run test:stockfish)
    ├── review.test.js → análise de partidas com Stockfish de verdade (npm run test:stockfish)
    ├── review-ui.test.py → análise com Stockfish simulado na interface (Playwright)
    ├── fake-uci.js    → engine UCI de mentira usado pela parte 1 do teste acima
    ├── stockfish-ui.test.py → barra e dica na interface, com Stockfish simulado (Playwright)
    ├── analysis.test.js → testes da análise de partidas (npm test)
    ├── analysis-ui.test.py → análise na interface, com Worker (Playwright)
    ├── games-ui.test.py → histórico e revisão na interface (python3 test/games-ui.test.py)
    └── ui.test.py     → teste de interface com Playwright (python3 test/ui.test.py)
```

Dentro do `app/index.html`, o trecho entre `/*@@ENGINE-START@@*/` e `/*@@ENGINE-END@@*/` é o engine
(regras, busca, livro de aberturas, bot) e é o que os testes carregam. Depois vem a interface.

[↑ índice](#topo)

## Personalizar

- **Adicionar aberturas**: edite a lista `OPENINGS` (bloco `ADIÇÕES`, no fim da lista) — uma linha por abertura:
  `[ECO, nome, lances em SAN inglês, descrição, plano]`. Descrição e plano são opcionais (herdados da linha-mãe).
  Nada além disso precisa mudar: livro do bot, detecção na partida, ECO no PGN, anotação no histórico, aba
  Aberturas (árvore, busca, treino) e contagem leem tudo dessa lista. Categoria e árvore (pai/filhos) são
  calculadas sozinhas pelas posições. Rode `npm test`: ele avisa se algum lance for ilegal ou se duas linhas
  terminarem na mesma posição. Se mudar o total de linhas, atualize o número em `test/ui.test.py` (`contagem`).
- **Ajustar o jeito humano do bot**: `HUMAN_PROFILE` (profundidade, janela de candidatos,
  temperatura, chance de deslize, visão de mate, quanto da teoria segue).

[↑ índice](#topo)

## Histórico do livro de aberturas

<details>
<summary>Ver o que cada versão do livro adicionou (v1.11 a v1.14)</summary>

- **Livro v1.11**: as 10 famílias mais jogadas (Siciliana, Ruy Lopez, Gambito da Dama/Eslava, Francesa, Caro-Kann,
  Italiano, Índia do Rei, Inglesa, Escandinava e Londres) ganharam variantes e continuações; cada bloco de adições
  fica comentado em `OPENINGS`.
- **Livro v1.12**: mais 10 famílias (Escocesa, Petrov, Nimzo-Índia, Catalã, Pirc/Moderna, Grünfeld, Índia da Dama/Bogo-Índia,
  Holandesa, Alekhine e Benoni/Benko) com 117 variantes novas, no bloco `ADIÇÕES v1.12` de `OPENINGS`.
- **Livro v1.13**: mais 10 famílias (Gambito do Rei, Vienense, Trompowsky, Colle, Réti, Philidor, Bird, Larsen,
  Gambito Letão e Semi-Eslava Meran) com variantes e continuações novas, no bloco `ADIÇÕES v1.13` de `OPENINGS`.
  Próximas famílias sugeridas: Siciliana (mais linhas), Defesa Escandinava/Alekhine (aprofundar), Budapeste, Inglesa (aprofundar),
  Catalã (aprofundar), Eslava e Gambito Evans.
- **Livro v1.14**: mais 10 famílias (Taimanov, Kan, Sveshnikov, Ruy Lopez, Alapin, Ponziani, Veresov, Ataque Torre,
  Chigorin, Tarrasch e Leningrado) com 21 linhas novas, no bloco `ADIÇÕES v1.14` de `OPENINGS`.

</details>