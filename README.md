<a name="topo"></a>
# clube-de-xadrez

Jogo de xadrez para desktop (Electron): bot com 4 níveis, livro de aberturas com ~810 linhas, análise de partidas
e histórico com revisão. Roda no **Windows**, **Linux** e **macOS**.

## Índice

- [Começo rápido](#começo-rápido)
- [Instalar no Windows e Linux](#instalar-no-windows-e-linux)
- [O que tem](#o-que-tem) — jogar · aberturas · visual e temas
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

- **Bot com Stockfish 19** (WASM lite, roda num processo à parte): 4 níveis — ≈ 1300 / ≈ 1800 / ≈ 2400 Elo (`UCI_Elo`,
  o mínimo do Stockfish é 1320) e **força máxima** no *mestre*. O livro de aberturas continua valendo antes da busca.
  Estilo **Humano** = responde com uma pausa de reflexão; **Máquina** = responde na hora.
  Fora do Electron (abrindo `app/index.html` no navegador) ou se o Stockfish falhar, o bot cai no engine antigo
  descrito abaixo, que também segue sendo o motor da análise de partidas (que não usa o Stockfish).
- **Barra/gráfico de avaliação e botão "mostrar melhor jogada" com Stockfish** (nos dois modos, vs bot e sozinho):
  a barra mostra primeiro a avaliação estática, depois uma passada rápida (~0,2 s) e uma mais profunda (~1,2 s) do Stockfish;
  a dica mostra um resultado rápido (~0,3 s) e o refina em seguida (~1,2 s), em força total com 4 linhas (MultiPV), e mostra o melhor lance com nota, o motivo, o **lance humano**
  (o mais provável para um jogador do nível escolhido, calculado sobre as notas do Stockfish), as alternativas
  "também boas" e a profundidade real. A pontuação é sempre do ponto de vista das brancas; mate vira ±(99999 − N×10).
  São **dois processos do Stockfish**: um joga pelo bot e outro (Hash de 8 MB) só analisa — o build single-thread não aceita
  `stop` durante a busca, então uma análise nova descarta a anterior da *mesma* instância, e separá-las evita que a avaliação
  derrube o lance do bot (ou o contrário). Sem Stockfish ou em caso de erro, barra e dica usam o engine antigo.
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
  (`none`, o app não tem relógio), PGN, lances e a posição (FEN) após cada lance. API no console:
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

Analisa cada lance de uma partida **salva no histórico** (`GameHistory`) com o próprio engine do bot
(`rootScores` / `minimax` / quiescence), em profundidade fixa e sem limite de tempo — o resultado é
reproduzível. Roda num Web Worker (a tela não trava); sem Worker, cai para fatias na thread principal.

```js
// console do app (Ctrl+Shift+I), depois de concluir uma partida:
const id = GameHistory.list()[0].id;
const rep = await GameAnalysis.run(id, { onProgress:(feito,total)=>console.log(feito+'/'+total) });
rep.summary.white.accuracy; rep.plies; rep.critical; rep.missed;
// opções: { depth: 4 (padrão), force: true (ignora o cache), onProgress }
GameAnalysis.get(id); GameAnalysis.remove(id); GameAnalysis.cancel();
```

Por lance (`rep.plies[i]`): `evalBefore` / `evalAfter` (centipeões, das brancas; ±10000 = mate), `mateBefore` /
`mateAfter` (lances até o mate, + brancas / − pretas), `bestSan` e `pv` (melhor continuação), `loss` (pontos
percentuais de chance de vitória perdidos), `cls` (`melhor`, `excelente`, `bom`, `imprecisao`, `erro`,
`capivarada`), `accuracy`, `missed` (`mate` | `vantagem` | `null`) e `critical` (`unico` e/ou `erro` | `null`).
O resumo traz a precisão de cada lado, a contagem por classe e as listas de momentos críticos e oportunidades
perdidas. O relatório fica em `localStorage` (`clubeXadrez.analysis`), separado do histórico.

Como é calculado: a nota do melhor lance e a do lance jogado saem da **mesma busca, na mesma profundidade**; a perda
é a diferença de chance de vitória (curva logística do Lichess) entre as duas; classes: ≤ 2 pp excelente, ≤ 5 bom,
≤ 10 imprecisão, ≤ 20 erro, acima disso capivarada; precisão por lance = fórmula do Lichess, e a do jogador é a média.
Limites e constantes ficam no topo do bloco `ANÁLISE DE PARTIDAS` do engine. A qualidade acompanha a do engine:
na profundidade 4 (≈ 1 s por lance) há ruído de horizonte; `depth: 5` é bem mais fiel, mas leva ≈ 8 s por lance.

### Classificações especiais

Além da classe por perda (`cls`, que não mudou), cada lance traz `special` (`brilhante` | `grande` | `livro` |
`forcado` | `null`) e `specialInfo`. O resumo ganha `summary.white|black.specials` (contagem) e o relatório a lista
`specials`. Rótulos em `SPECIAL_LABELS`, símbolos em `SPECIAL_SYMBOLS`. Usa só as notas e a melhor linha que a análise
já calcula (mesma busca, mesma profundidade); o motor, o livro e o histórico não foram alterados. Prioridade quando mais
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
Limites: na profundidade 4 a busca é rasa, então só sacrifícios cujo ganho aparece em ~4 lances são vistos
(`depth: 5` enxerga mais). Os relatórios salvos pela versão anterior (`v: 1`) são refeitos sozinhos ao rodar de novo.

[↑ índice](#topo)

## Histórico e revisão de partidas

Só interface: lê `GameHistory` (partidas salvas) e `GameAnalysis` (relatório por lance) e desenha. Nenhuma nota, classe ou
avaliação é calculada na tela — o motor, o livro, o histórico e as regras de classificação não foram alterados. O código fica
entre `/*@@GAMES-UI-START@@*/` e `/*@@GAMES-UI-END@@*/` (fora do trecho do engine); o CSS está no bloco `v1.3`.

**Lista** — uma linha por partida: resultado (v / d / e), adversário, desfecho, data, tempo (duração; o app ainda não tem
relógio, então `timeControl` só aparece se um dia deixar de ser `none`), nº de lances e, se já analisada, a sua precisão.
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

A análise abre sozinha se a partida ainda não foi analisada (Web Worker, progresso e botão de cancelar; o tabuleiro já
navega enquanto isso). O relatório fica no cache (`clubeXadrez.analysis`); "reanalisar" refaz. Sair da revisão não cancela
uma análise em andamento; abrir outra partida cancela a anterior (uma análise por vez).

[↑ índice](#topo)

## Testes

```bash
npm test
```

`npm run test:stockfish` testa a integração com o Stockfish. A parte 1 usa um engine UCI de mentira (`test/fake-uci.js`) e
não precisa de `npm install`: parser de `score cp`/`score mate`, conversão para a perspectiva das brancas, MultiPV, limites,
validação de entrada e isolamento entre a instância do bot e a de análise. A parte 2 (precisa de `npm install`) usa o
Stockfish de verdade: lances legais, mate em 1 (cp e mate, brancas e pretas), promoção, partida contra o bot antigo, limite
de Elo, MultiPV e análise no meio da busca do bot.
`python3 test/stockfish-ui.test.py` (Playwright) testa a barra e a dica na interface com um `window.stockfish` simulado,
incluindo o fallback para o engine antigo.

Valida o gerador de lances (perft em 5 posições clássicas), todas as linhas do livro de aberturas,
regras de empate, notação SAN e o bot (mate em 1, uso do livro), o histórico e a análise de partidas
(inclusive as classificações especiais). Não precisa de `npm install`.
O teste de interface da análise (Worker, progresso, cache): `python3 test/analysis-ui.test.py`.
O teste de interface do histórico e da revisão (lista, filtros, navegação, gráfico, destaques): `python3 test/games-ui.test.py`.

[↑ índice](#topo)

## Estrutura do projeto

```
Clube-de-Xadrez/
├── main.js            → processo principal do Electron (abre a janela, ponte IPC; duas instâncias do Stockfish: bot e análise)
├── preload.js         → expõe só window.stockfish.bestMove() e analyze() para a página
├── stockfish-engine.js → gerencia o Stockfish (processo filho, UCI): bestMove() e analyze() (score cp/mate, MultiPV)
├── package.json       → config do app e do electron-builder
├── app/
│   └── index.html     → o jogo inteiro (HTML + CSS + JS em um arquivo só)
└── test/
    ├── engine.test.js → testes do engine (npm test)
    ├── stockfish.test.js → integração com o Stockfish (npm run test:stockfish)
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