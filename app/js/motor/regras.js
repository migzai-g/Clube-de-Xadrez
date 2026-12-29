/*@@ENGINE-START@@*/
/* ============== ENGINE DE XADREZ ============== */
// board[row][col], row 0 = rank 8 (top), col 0 = file a
// piece: {type:'p','n','b','r','q','k', color:'w'/'b'}

// peças: SVG puro, definidas no <symbol id="pc-p|n|b|r|q|k"> no topo do <body>
const PIECE_VALUE = {p:100,n:320,b:330,r:500,q:900,k:20000};

// piece-square tables (from white's perspective, row0=rank8)
const PST = {
  p: [
    [0,0,0,0,0,0,0,0],
    [50,50,50,50,50,50,50,50],
    [10,10,20,30,30,20,10,10],
    [5,5,10,25,25,10,5,5],
    [0,0,0,20,20,0,0,0],
    [5,-5,-10,0,0,-10,-5,5],
    [5,10,10,-20,-20,10,10,5],
    [0,0,0,0,0,0,0,0]
  ],
  n: [
    [-50,-40,-30,-30,-30,-30,-40,-50],
    [-40,-20,0,0,0,0,-20,-40],
    [-30,0,10,15,15,10,0,-30],
    [-30,5,15,20,20,15,5,-30],
    [-30,0,15,20,20,15,0,-30],
    [-30,5,10,15,15,10,5,-30],
    [-40,-20,0,5,5,0,-20,-40],
    [-50,-40,-30,-30,-30,-30,-40,-50]
  ],
  b: [
    [-20,-10,-10,-10,-10,-10,-10,-20],
    [-10,0,0,0,0,0,0,-10],
    [-10,0,5,10,10,5,0,-10],
    [-10,5,5,10,10,5,5,-10],
    [-10,0,10,10,10,10,0,-10],
    [-10,10,10,10,10,10,10,-10],
    [-10,5,0,0,0,0,5,-10],
    [-20,-10,-10,-10,-10,-10,-10,-20]
  ],
  r: [
    [0,0,0,0,0,0,0,0],
    [5,10,10,10,10,10,10,5],
    [-5,0,0,0,0,0,0,-5],
    [-5,0,0,0,0,0,0,-5],
    [-5,0,0,0,0,0,0,-5],
    [-5,0,0,0,0,0,0,-5],
    [-5,0,0,0,0,0,0,-5],
    [0,0,0,5,5,0,0,0]
  ],
  q: [
    [-20,-10,-10,-5,-5,-10,-10,-20],
    [-10,0,0,0,0,0,0,-10],
    [-10,0,5,5,5,5,0,-10],
    [-5,0,5,5,5,5,0,-5],
    [0,0,5,5,5,5,0,-5],
    [-10,5,5,5,5,5,0,-10],
    [-10,0,5,0,0,0,0,-10],
    [-20,-10,-10,-5,-5,-10,-10,-20]
  ],
  k: [
    [-30,-40,-40,-50,-50,-40,-40,-30],
    [-30,-40,-40,-50,-50,-40,-40,-30],
    [-30,-40,-40,-50,-50,-40,-40,-30],
    [-30,-40,-40,-50,-50,-40,-40,-30],
    [-20,-30,-30,-40,-40,-30,-30,-20],
    [-10,-20,-20,-20,-20,-20,-20,-10],
    [20,20,0,0,0,0,20,20],
    [20,30,10,0,0,10,30,20]
  ]
};

const PST_K_END = [
  [-50,-30,-30,-30,-30,-30,-30,-50],
  [-30,-30,  0,  0,  0,  0,-30,-30],
  [-30,-10, 20, 30, 30, 20,-10,-30],
  [-30,-10, 30, 40, 40, 30,-10,-30],
  [-30,-10, 30, 40, 40, 30,-10,-30],
  [-30,-10, 20, 30, 30, 20,-10,-30],
  [-30,-20,-10,  0,  0,-10,-20,-30],
  [-50,-40,-30,-20,-20,-30,-40,-50]
];
const PASSED_BONUS = [0,8,15,30,55,90,140,0];

function initialBoard(){
  const b = Array.from({length:8},()=>Array(8).fill(null));
  const back = ['r','n','b','q','k','b','n','r'];
  for(let c=0;c<8;c++){
    b[0][c] = {type:back[c], color:'b'};
    b[1][c] = {type:'p', color:'b'};
    b[6][c] = {type:'p', color:'w'};
    b[7][c] = {type:back[c], color:'w'};
  }
  return b;
}

class ChessGame{
  constructor(){
    this.board = initialBoard();
    this.turn = 'w';
    this.history = []; // move list with notation
    this.moveLog = []; // for undo: {from,to,piece,captured,flags...}
    this.castling = {wk:true,wq:true,bk:true,bq:true};
    this.enPassant = null; // {row,col} target square
    this.kingPos = {w:{row:7,col:4}, b:{row:0,col:4}};
    this.captured = {w:[], b:[]}; // pieces captured BY white, BY black
    this.gameOver = false;
    this.result = null;
    this.halfmove = 0;          // meios-lances desde a última captura/lance de peão (regra dos 50)
    this.uciList = [];          // lances em notação de coordenadas (e2e4)
    this.customStart = false;   // true quando a posição não vem do início padrão
    this.posKeys = [this.positionKey()];   // para repetição tripla
    this.bookKeys = [this.bookKey()];      // para o livro de aberturas
  }

  clone(){
    const g = new ChessGame();
    g.board = this.board.map(r=>r.map(p=>p?{...p}:null));
    g.turn = this.turn;
    g.castling = {...this.castling};
    g.enPassant = this.enPassant?{...this.enPassant}:null;
    g.kingPos = {w:{...this.kingPos.w}, b:{...this.kingPos.b}};
    return g;
  }

  inBounds(r,c){return r>=0&&r<8&&c>=0&&c<8;}

  isSquareAttacked(row,col,byColor,board){
    board = board || this.board;
    // pawn attacks
    const dir = byColor==='w' ? 1 : -1; // pawn attacking from byColor moves opposite; a byColor pawn attacks squares "forward" from its perspective
    const pr = row + dir, pr2 = row + dir;
    for(const dc of [-1,1]){
      const rr = row + dir, cc = col + dc;
      if(this.inBounds(rr,cc)){
        const p = board[rr][cc];
        if(p && p.color===byColor && p.type==='p') return true;
      }
    }
    // knight
    const knightMoves = [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]];
    for(const [dr,dc] of knightMoves){
      const rr=row+dr, cc=col+dc;
      if(this.inBounds(rr,cc)){
        const p = board[rr][cc];
        if(p && p.color===byColor && p.type==='n') return true;
      }
    }
    // king
    for(let dr=-1;dr<=1;dr++)for(let dc=-1;dc<=1;dc++){
      if(dr===0&&dc===0)continue;
      const rr=row+dr, cc=col+dc;
      if(this.inBounds(rr,cc)){
        const p = board[rr][cc];
        if(p && p.color===byColor && p.type==='k') return true;
      }
    }
    // sliders: rook/queen (straight)
    const straight = [[-1,0],[1,0],[0,-1],[0,1]];
    for(const [dr,dc] of straight){
      let rr=row+dr, cc=col+dc;
      while(this.inBounds(rr,cc)){
        const p = board[rr][cc];
        if(p){
          if(p.color===byColor && (p.type==='r'||p.type==='q')) return true;
          break;
        }
        rr+=dr;cc+=dc;
      }
    }
    // sliders: bishop/queen (diag)
    const diag = [[-1,-1],[-1,1],[1,-1],[1,1]];
    for(const [dr,dc] of diag){
      let rr=row+dr, cc=col+dc;
      while(this.inBounds(rr,cc)){
        const p = board[rr][cc];
        if(p){
          if(p.color===byColor && (p.type==='b'||p.type==='q')) return true;
          break;
        }
        rr+=dr;cc+=dc;
      }
    }
    return false;
  }

  isInCheck(color, board){
    board = board || this.board;
    const kp = color==='w' ? this.findKing('w',board) : this.findKing('b',board);
    if(!kp) return false;
    return this.isSquareAttacked(kp.row, kp.col, color==='w'?'b':'w', board);
  }

  findKing(color, board){
    board = board || this.board;
    for(let r=0;r<8;r++)for(let c=0;c<8;c++){
      const p = board[r][c];
      if(p && p.color===color && p.type==='k') return {row:r,col:c};
    }
    return null;
  }

  // generate pseudo-legal moves for a piece at r,c
  pseudoMoves(r,c,board){
    board = board || this.board;
    const p = board[r][c];
    if(!p) return [];
    const moves = [];
    const add = (rr,cc,flags)=>{ if(this.inBounds(rr,cc)) moves.push({from:{row:r,col:c},to:{row:rr,col:cc},...flags}); };

    if(p.type==='p'){
      const dir = p.color==='w' ? -1 : 1;
      const startRow = p.color==='w' ? 6 : 1;
      const promoRow = p.color==='w' ? 0 : 7;
      // forward
      if(this.inBounds(r+dir,c) && !board[r+dir][c]){
        add(r+dir,c,{promotion: (r+dir===promoRow)});
        if(r===startRow && !board[r+2*dir][c]){
          add(r+2*dir,c,{doubleStep:true});
        }
      }
      // captures
      for(const dc of [-1,1]){
        const rr=r+dir, cc=c+dc;
        if(this.inBounds(rr,cc)){
          const target = board[rr][cc];
          if(target && target.color!==p.color){
            add(rr,cc,{capture:true, promotion:(rr===promoRow)});
          } else if(this.enPassant && this.enPassant.row===rr && this.enPassant.col===cc){
            add(rr,cc,{capture:true, enPassantCapture:true});
          }
        }
      }
    } else if(p.type==='n'){
      const knightMoves = [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]];
      for(const [dr,dc] of knightMoves){
        const rr=r+dr, cc=c+dc;
        if(this.inBounds(rr,cc)){
          const t = board[rr][cc];
          if(!t || t.color!==p.color) add(rr,cc,{capture: !!t});
        }
      }
    } else if(p.type==='k'){
      for(let dr=-1;dr<=1;dr++)for(let dc=-1;dc<=1;dc++){
        if(dr===0&&dc===0) continue;
        const rr=r+dr, cc=c+dc;
        if(this.inBounds(rr,cc)){
          const t = board[rr][cc];
          if(!t || t.color!==p.color) add(rr,cc,{capture: !!t});
        }
      }
      // castling
      const row0 = p.color==='w' ? 7 : 0;
      if(r===row0 && c===4){
        const ks = p.color==='w' ? this.castling.wk : this.castling.bk;
        const qs = p.color==='w' ? this.castling.wq : this.castling.bq;
        if(ks && !board[row0][5] && !board[row0][6] && board[row0][7] && board[row0][7].type==='r'){
          if(!this.isSquareAttacked(row0,4,p.color==='w'?'b':'w',board) &&
             !this.isSquareAttacked(row0,5,p.color==='w'?'b':'w',board) &&
             !this.isSquareAttacked(row0,6,p.color==='w'?'b':'w',board)){
            add(row0,6,{castle:'k'});
          }
        }
        if(qs && !board[row0][3] && !board[row0][2] && !board[row0][1] && board[row0][0] && board[row0][0].type==='r'){
          if(!this.isSquareAttacked(row0,4,p.color==='w'?'b':'w',board) &&
             !this.isSquareAttacked(row0,3,p.color==='w'?'b':'w',board) &&
             !this.isSquareAttacked(row0,2,p.color==='w'?'b':'w',board)){
            add(row0,2,{castle:'q'});
          }
        }
      }
    } else {
      // sliders
      let dirs = [];
      if(p.type==='r') dirs=[[-1,0],[1,0],[0,-1],[0,1]];
      if(p.type==='b') dirs=[[-1,-1],[-1,1],[1,-1],[1,1]];
      if(p.type==='q') dirs=[[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[-1,1],[1,-1],[1,1]];
      for(const [dr,dc] of dirs){
        let rr=r+dr, cc=c+dc;
        while(this.inBounds(rr,cc)){
          const t = board[rr][cc];
          if(!t){ add(rr,cc,{}); }
          else{
            if(t.color!==p.color) add(rr,cc,{capture:true});
            break;
          }
          rr+=dr;cc+=dc;
        }
      }
    }
    return moves;
  }

  applyMove(move, board){
    // mutates board in place; returns undo info
    board = board || this.board;
    const {from,to} = move;
    const piece = board[from.row][from.col];
    const captured = board[to.row][to.col];
    let epCaptured = null;

    if(move.enPassantCapture){
      const capRow = piece.color==='w' ? to.row+1 : to.row-1;
      epCaptured = board[capRow][to.col];
      board[capRow][to.col] = null;
    }

    board[to.row][to.col] = {...piece};
    board[from.row][from.col] = null;

    if(move.promotion){
      board[to.row][to.col].type = move.promoteTo || 'q';
    }

    // castling rook move
    if(move.castle==='k'){
      const row0 = piece.color==='w'?7:0;
      board[row0][5] = board[row0][7];
      board[row0][7] = null;
    }
    if(move.castle==='q'){
      const row0 = piece.color==='w'?7:0;
      board[row0][3] = board[row0][0];
      board[row0][0] = null;
    }

    return {piece, captured: captured||epCaptured, epCaptured, from, to};
  }

  // O lance deixa o próprio rei fora de xeque? Faz/desfaz direto no tabuleiro
  // (muito mais rápido do que clonar o tabuleiro a cada lance).
  moveIsLegal(m, color, kingSq){
    const board = this.board;
    const {from,to} = m;
    const row0 = color==='w' ? 7 : 0;
    const sFrom = board[from.row][from.col];
    const sTo = board[to.row][to.col];
    const sEp = m.enPassantCapture ? board[from.row][to.col] : null;
    const kp = sFrom.type==='k' ? to : kingSq;
    let rf = 0, rt = 0, sRF = null, sRT = null;
    if(m.castle){
      rf = m.castle==='k' ? 7 : 0;
      rt = m.castle==='k' ? 5 : 3;
      sRF = board[row0][rf];
      sRT = board[row0][rt];
    }
    this.applyMove(m, board);
    const ok = !this.isSquareAttacked(kp.row, kp.col, color==='w'?'b':'w', board);
    board[from.row][from.col] = sFrom;
    board[to.row][to.col] = sTo;
    if(m.enPassantCapture) board[from.row][to.col] = sEp;
    if(m.castle){ board[row0][rf] = sRF; board[row0][rt] = sRT; }
    return ok;
  }

  // returns legal moves for piece at r,c (filters out moves leaving own king in check)
  legalMoves(r,c,kingSq){
    const p = this.board[r][c];
    if(!p) return [];
    const ks = kingSq || this.findKing(p.color, this.board);
    if(!ks) return this.pseudoMoves(r,c,this.board);
    const legal = [];
    for(const m of this.pseudoMoves(r,c,this.board)){
      if(this.moveIsLegal(m, p.color, ks)) legal.push(m);
    }
    return legal;
  }

  allLegalMoves(color){
    const moves = [];
    const ks = this.findKing(color, this.board);
    for(let r=0;r<8;r++)for(let c=0;c<8;c++){
      const p = this.board[r][c];
      if(p && p.color===color){
        const lm = this.legalMoves(r,c,ks);
        for(const m of lm) moves.push(m);
      }
    }
    return moves;
  }

  // só capturas e promoções legais (usado na quiescence — evita gerar todos os lances)
  tacticalMoves(color){
    const moves = [];
    const ks = this.findKing(color, this.board);
    if(!ks) return moves;
    for(let r=0;r<8;r++)for(let c=0;c<8;c++){
      const p = this.board[r][c];
      if(!p || p.color!==color) continue;
      for(const m of this.pseudoMoves(r,c,this.board)){
        if((m.capture || m.promotion) && this.moveIsLegal(m, color, ks)) moves.push(m);
      }
    }
    return moves;
  }

  makeMove(move){
    const piece = this.board[move.from.row][move.from.col];
    const legalBefore = this.allLegalMoves(piece.color);
    const notation = this.toAlgebraic(move, piece, legalBefore);
    const uci = moveToUci(move);
    const undo = this.applyMove(move, this.board);

    // captured tracking
    if(undo.captured){
      this.captured[piece.color].push(undo.captured);
    }

    // update king pos
    if(piece.type==='k'){
      this.kingPos[piece.color] = {row:move.to.row, col:move.to.col};
    }

    // castling rights update
    if(piece.type==='k'){
      if(piece.color==='w'){this.castling.wk=false; this.castling.wq=false;}
      else{this.castling.bk=false; this.castling.bq=false;}
    }
    if(piece.type==='r'){
      if(move.from.row===7 && move.from.col===0) this.castling.wq=false;
      if(move.from.row===7 && move.from.col===7) this.castling.wk=false;
      if(move.from.row===0 && move.from.col===0) this.castling.bq=false;
      if(move.from.row===0 && move.from.col===7) this.castling.bk=false;
    }
    // rook captured -> lose castling rights for that side
    if(move.to.row===7 && move.to.col===0) this.castling.wq=false;
    if(move.to.row===7 && move.to.col===7) this.castling.wk=false;
    if(move.to.row===0 && move.to.col===0) this.castling.bq=false;
    if(move.to.row===0 && move.to.col===7) this.castling.bk=false;

    // en passant target
    if(move.doubleStep){
      const dir = piece.color==='w' ? -1 : 1;
      this.enPassant = {row: move.from.row+dir, col: move.from.col};
    } else {
      this.enPassant = null;
    }

    // contador da regra dos 50 lances (em meios-lances)
    this.halfmove = (piece.type==='p' || undo.captured) ? 0 : this.halfmove+1;

    this.turn = this.turn==='w' ? 'b' : 'w';
    this.history.push(notation);
    this.moveLog.push(move);
    this.uciList.push(uci);
    const key = this.positionKey();
    this.posKeys.push(key);
    this.bookKeys.push(this.bookKey());

    // fim de jogo: mate, afogamento, repetição, 50 lances, material insuficiente
    const oppColor = this.turn;
    const inCheck = this.isInCheck(oppColor);
    const oppMoves = this.allLegalMoves(oppColor);
    if(inCheck && oppMoves.length===0){
      this.gameOver = true;
      this.result = 'checkmate';
      this.history[this.history.length-1] += '#';
    } else if(inCheck){
      this.history[this.history.length-1] += '+';
    } else if(oppMoves.length===0){
      this.gameOver = true;
      this.result = 'stalemate';
    }
    if(!this.gameOver){
      let reps = 0;
      for(const k of this.posKeys) if(k===key) reps++;
      if(reps>=3){ this.gameOver = true; this.result = 'threefold'; }
      else if(this.halfmove>=100){ this.gameOver = true; this.result = 'fifty'; }
      else if(this.insufficientMaterial()){ this.gameOver = true; this.result = 'insufficient'; }
    }

    return undo;
  }

  // Notação algébrica (SAN) com desambiguação (Cbd7, T1e2, ...)
  toAlgebraic(move, piece, legalList){
    const files='abcdefgh';
    if(move.castle==='k') return 'O-O';
    if(move.castle==='q') return 'O-O-O';
    const dest = files[move.to.col] + (8-move.to.row);
    let s = '';
    if(piece.type==='p'){
      if(move.capture) s = files[move.from.col]+'x'+dest;
      else s = dest;
      if(move.promotion) s += '='+(move.promoteTo||'q').toUpperCase();
    } else {
      const letter = piece.type.toUpperCase();
      let dis = '';
      const list = legalList || this.allLegalMoves(piece.color);
      const others = list.filter(m=>
        m.to.row===move.to.row && m.to.col===move.to.col &&
        !(m.from.row===move.from.row && m.from.col===move.from.col) &&
        this.board[m.from.row][m.from.col].type===piece.type);
      if(others.length){
        const sameFile = others.some(m=>m.from.col===move.from.col);
        const sameRank = others.some(m=>m.from.row===move.from.row);
        if(!sameFile) dis = files[move.from.col];
        else if(!sameRank) dis = String(8-move.from.row);
        else dis = files[move.from.col] + (8-move.from.row);
      }
      s = letter + dis + (move.capture?'x':'') + dest;
    }
    return s;
  }

  boardKey(){
    let s = '';
    for(let r=0;r<8;r++)for(let c=0;c<8;c++){
      const p = this.board[r][c];
      s += p ? (p.color==='w' ? p.type.toUpperCase() : p.type) : '.';
    }
    return s;
  }
  // chave para o livro de aberturas: só peças + vez (casa transposições)
  bookKey(){ return this.boardKey() + this.turn; }
  // chave para repetição: inclui direitos de roque e en passant
  positionKey(){
    const c = this.castling;
    return this.boardKey() + this.turn + (c.wk?'K':'') + (c.wq?'Q':'') + (c.bk?'k':'') + (c.bq?'q':'') +
      (this.enPassant ? 'e'+this.enPassant.col : '');
  }

  insufficientMaterial(){
    const minors = [];
    for(let r=0;r<8;r++)for(let c=0;c<8;c++){
      const p = this.board[r][c];
      if(!p || p.type==='k') continue;
      if(p.type==='p' || p.type==='r' || p.type==='q') return false;
      minors.push({t:p.type, sq:(r+c)%2});
    }
    if(minors.length<=1) return true; // K x K, K+peça menor x K
    if(minors.every(m=>m.t==='b' && m.sq===minors[0].sq)) return true; // só bispos da mesma cor de casa
    return false;
  }

  toFEN(){
    const rows = [];
    for(let r=0;r<8;r++){
      let s='', e=0;
      for(let c=0;c<8;c++){
        const p = this.board[r][c];
        if(!p){ e++; continue; }
        if(e){ s+=e; e=0; }
        s += p.color==='w' ? p.type.toUpperCase() : p.type;
      }
      if(e) s+=e;
      rows.push(s);
    }
    const cs = this.castling;
    const cast = (cs.wk?'K':'')+(cs.wq?'Q':'')+(cs.bk?'k':'')+(cs.bq?'q':'') || '-';
    const ep = this.enPassant ? 'abcdefgh'[this.enPassant.col]+(8-this.enPassant.row) : '-';
    return `${rows.join('/')} ${this.turn} ${cast} ${ep} ${this.halfmove} ${Math.floor(this.history.length/2)+1}`;
  }

  // Avaliação estática (centipawns, + = melhor p/ brancas):
  // material + tabelas de casas + rei ativo no final + estrutura de peões + par de bispos
  evaluate(){
    const b = this.board;
    let score = 0, npm = 0, wBish = 0, bBish = 0;
    let wk = null, bk = null;
    const cntW = [0,0,0,0,0,0,0,0], cntB = [0,0,0,0,0,0,0,0];
    const wMaxRow = [-1,-1,-1,-1,-1,-1,-1,-1], bMinRow = [8,8,8,8,8,8,8,8];
    const wp = [], bp = [];
    for(let r=0;r<8;r++){
      const row = b[r];
      for(let c=0;c<8;c++){
        const p = row[c];
        if(!p) continue;
        const t = p.type;
        const white = p.color==='w';
        if(t==='k'){ if(white) wk=[r,c]; else bk=[r,c]; continue; }
        const val = PIECE_VALUE[t] + PST[t][white ? r : 7-r][c];
        score += white ? val : -val;
        if(t==='p'){
          if(white){ cntW[c]++; if(r>wMaxRow[c]) wMaxRow[c]=r; wp.push(r,c); }
          else { cntB[c]++; if(r<bMinRow[c]) bMinRow[c]=r; bp.push(r,c); }
        } else {
          npm += PIECE_VALUE[t];
          if(t==='b'){ if(white) wBish++; else bBish++; }
        }
      }
    }
    // rei: tabela de meio-jogo (se esconder) ↔ final (ir ao centro)
    const eg = Math.max(0, Math.min(1, (4000-npm)/2500));
    if(wk) score += (1-eg)*PST.k[wk[0]][wk[1]] + eg*PST_K_END[wk[0]][wk[1]];
    if(bk) score -= (1-eg)*PST.k[7-bk[0]][bk[1]] + eg*PST_K_END[7-bk[0]][bk[1]];

    // estrutura de peões
    for(let i=0;i<wp.length;i+=2){
      const r = wp[i], c = wp[i+1];
      if(cntW[c]>1) score -= 10;
      if(!(c>0 && cntW[c-1]) && !(c<7 && cntW[c+1])) score -= 12;
      let passed = true;
      for(let f=c-1;f<=c+1;f++){ if(f>=0 && f<8 && bMinRow[f]<r){ passed=false; break; } }
      if(passed) score += PASSED_BONUS[6-r]*(1+eg*0.6);
    }
    for(let i=0;i<bp.length;i+=2){
      const r = bp[i], c = bp[i+1];
      if(cntB[c]>1) score += 10;
      if(!(c>0 && cntB[c-1]) && !(c<7 && cntB[c+1])) score += 12;
      let passed = true;
      for(let f=c-1;f<=c+1;f++){ if(f>=0 && f<8 && wMaxRow[f]>r){ passed=false; break; } }
      if(passed) score -= PASSED_BONUS[r-1]*(1+eg*0.6);
    }
    if(wBish>=2) score += 30;
    if(bBish>=2) score -= 30;
    return Math.round(score);
  }
}

function moveToUci(m){
  const f='abcdefgh';
  return f[m.from.col]+(8-m.from.row)+f[m.to.col]+(8-m.to.row)+(m.promotion?(m.promoteTo||'q'):'');
}

// Acha o lance legal que corresponde a uma notação SAN (ex.: "Nf3", "exd5", "O-O")
function sanToMove(game, san){
  const clean = san.replace(/[+#!?]/g,'');
  const legal = game.allLegalMoves(game.turn);
  for(const m of legal){
    const p = game.board[m.from.row][m.from.col];
    if(game.toAlgebraic(m, p, legal)===clean) return m;
  }
  return null;
}

