const FILES = "abcdefgh";

function startBoard() {
  const board = Array.from({ length: 8 }, () => Array(8).fill(null));
  const back = ["r", "n", "b", "q", "k", "b", "n", "r"];
  for (let x = 0; x < 8; x++) {
    board[0][x] = { t: back[x], c: "b" };
    board[1][x] = { t: "p", c: "b" };
    board[6][x] = { t: "p", c: "w" };
    board[7][x] = { t: back[x], c: "w" };
  }
  return board;
}

function inside(x, y) {
  return x >= 0 && x < 8 && y >= 0 && y < 8;
}

function cloneBoard(board) {
  return board.map((row) => row.map((cell) => (cell ? { ...cell } : null)));
}

function attacks(board, x, y, color) {
  const moves = pseudo(board, color, true);
  return moves.some((m) => m.tx === x && m.ty === y);
}

function findKing(board, color) {
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const p = board[y][x];
      if (p && p.t === "k" && p.c === color) return { x, y };
    }
  }
  return null;
}

function inCheck(board, color) {
  const king = findKing(board, color);
  if (!king) return true;
  return attacks(board, king.x, king.y, color === "w" ? "b" : "w");
}

function pseudo(board, color, captureOnlyKing) {
  const moves = [];
  const dirR = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const dirB = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
  const knight = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const p = board[y][x];
      if (!p || p.c !== color) continue;
      const add = (tx, ty) => {
        if (!inside(tx, ty)) return false;
        const hit = board[ty][tx];
        if (hit && hit.c === color) return false;
        moves.push({ x, y, tx, ty, capture: !!hit });
        return !hit;
      };
      const slide = (dirs) => {
        dirs.forEach(([dx, dy]) => {
          let tx = x + dx;
          let ty = y + dy;
          while (inside(tx, ty)) {
            if (!add(tx, ty)) break;
            tx += dx;
            ty += dy;
          }
        });
      };
      if (p.t === "p") {
        const step = color === "w" ? -1 : 1;
        const start = color === "w" ? 6 : 1;
        if (!captureOnlyKing) {
          if (inside(x, y + step) && !board[y + step][x]) {
            moves.push({ x, y, tx: x, ty: y + step });
            if (y === start && !board[y + step * 2][x]) moves.push({ x, y, tx: x, ty: y + step * 2 });
          }
        }
        [-1, 1].forEach((dx) => {
          const tx = x + dx;
          const ty = y + step;
          if (!inside(tx, ty)) return;
          const hit = board[ty][tx];
          if (captureOnlyKing || (hit && hit.c !== color)) moves.push({ x, y, tx, ty, capture: !!hit });
        });
      } else if (p.t === "n") {
        knight.forEach(([dx, dy]) => add(x + dx, y + dy));
      } else if (p.t === "b") slide(dirB);
      else if (p.t === "r") slide(dirR);
      else if (p.t === "q") slide(dirR.concat(dirB));
      else if (p.t === "k") {
        dirR.concat(dirB).forEach(([dx, dy]) => add(x + dx, y + dy));
      }
    }
  }
  return moves;
}

function legalMoves(board, color) {
  return pseudo(board, color, false).filter((m) => {
    const next = cloneBoard(board);
    const piece = next[m.y][m.x];
    next[m.ty][m.tx] = piece;
    next[m.y][m.x] = null;
    if (piece.t === "p" && (m.ty === 0 || m.ty === 7)) next[m.ty][m.tx] = { t: "q", c: color };
    const king = findKing(next, color);
    if (!king) return false;
    return !attacks(next, king.x, king.y, color === "w" ? "b" : "w");
  });
}

function applyMove(board, move) {
  const next = cloneBoard(board);
  const piece = next[move.y][move.x];
  const taken = next[move.ty][move.tx];
  next[move.ty][move.tx] = piece;
  next[move.y][move.x] = null;
  if (piece.t === "p" && (move.ty === 0 || move.ty === 7)) next[move.ty][move.tx] = { t: "q", c: piece.c };
  return { board: next, taken };
}

const VALUE = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };

function evaluate(board) {
  let score = 0;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const p = board[y][x];
      if (!p) continue;
      const center = (3.5 - Math.abs(3.5 - x) + 3.5 - Math.abs(3.5 - y)) * (p.t === "p" ? 4 : 2);
      const value = VALUE[p.t] + center;
      score += p.c === "w" ? value : -value;
    }
  }
  if (inCheck(board, "w")) score -= 40;
  if (inCheck(board, "b")) score += 40;
  return score;
}

function pickAiMove(board, level) {
  const moves = legalMoves(board, "b");
  if (!moves.length) return null;
  if (level === "easy" && Math.random() < 0.45) {
    return moves[Math.floor(Math.random() * moves.length)];
  }
  let best = moves[0];
  let bestScore = Infinity;
  moves.forEach((move) => {
    const next = applyMove(board, move).board;
    let score = evaluate(next);
    if (level !== "easy") {
      const replies = legalMoves(next, "w");
      if (!replies.length) score = inCheck(next, "w") ? -9999 : 0;
      else {
        let worst = -Infinity;
        replies.forEach((reply) => {
          const after = applyMove(next, reply).board;
          worst = Math.max(worst, evaluate(after));
        });
        score = worst;
      }
    } else if (move.capture) {
      score -= 30;
    }
    if (score < bestScore) {
      bestScore = score;
      best = move;
    }
  });
  return best;
}

function squareName(x, y) {
  return `${FILES[x]}${8 - y}`;
}

const GLYPH = {
  wk: "♔", wq: "♕", wr: "♖", wb: "♗", wn: "♘", wp: "♙",
  bk: "♚", bq: "♛", br: "♜", bb: "♝", bn: "♞", bp: "♟",
};

function deck() {
  const cards = [];
  ["♠", "♥", "♦", "♣"].forEach((suit) => {
    for (let rank = 1; rank <= 13; rank++) cards.push({ suit, rank });
  });
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}

function rankName(rank) {
  return ({ 1: "A", 11: "J", 12: "Q", 13: "K" })[rank] || String(rank);
}

function freshChess(level = "club") {
  return {
    board: startBoard(),
    turn: "w",
    sel: null,
    targets: [],
    over: null,
    last: null,
    history: [],
    takenW: [],
    takenB: [],
    level,
    hint: null,
    note: "Your move. White.",
  };
}

function portrait(host) {
  const c = document.createElement("canvas");
  c.width = 96;
  c.height = 96;
  const g = c.getContext("2d");
  g.fillStyle = "#f3d2b0";
  g.beginPath();
  g.arc(48, 48, 44, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#1a1424";
  g.font = "700 36px Palatino Linotype, Georgia, serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText((host?.name || "?").slice(0, 1), 48, 52);
  return c.toDataURL();
}

function hostBar(host, place, invite) {
  return `
    <div class="host-bar">
      <img alt="" src="${portrait(host)}" />
      <div>
        <p class="kicker">${place}</p>
        <h2>${host?.name || "Townsfolk"}</h2>
        <p class="play-status">${invite}</p>
      </div>
    </div>
  `;
}

export function mountGames(root, hooks = {}) {
  let chess = null;
  let cards = null;
  let draughts = null;
  let four = null;
  let host = null;
  let reported = false;

  function report(game, result) {
    if (reported) return;
    reported = true;
    hooks.onResult?.(game, result);
  }

  function close() {
    root.classList.add("hidden");
    root.innerHTML = "";
    chess = null;
    cards = null;
    draughts = null;
    four = null;
    host = null;
    reported = false;
  }

  function finishIfNeeded() {
    const moves = legalMoves(chess.board, chess.turn);
    if (moves.length) return;
    if (inCheck(chess.board, chess.turn)) {
      chess.over = chess.turn === "w" ? `Checkmate. ${host?.name || "The innkeeper"} wins.` : "Checkmate. You win.";
      report("chess", chess.turn === "w" ? "loss" : "win");
    } else {
      chess.over = "Stalemate. The board is quiet.";
      report("chess", "draw");
    }
  }

  function renderChess() {
    const check = !chess.over && inCheck(chess.board, chess.turn);
    const status = chess.over
      ? chess.over
      : check
        ? `${chess.turn === "w" ? "You are" : `${host?.name || "The innkeeper"} is`} in check.`
        : chess.note;
    root.innerHTML = `
      <div class="play-card">
        ${hostBar(host, "Lantern Inn · Chess", chess.over || `${host?.name || "Tomas"} waits across the board.`)}
        <p class="play-status">${status}</p>
        <p class="captured">You took: ${chess.takenW.map((p) => GLYPH["b" + p]).join(" ") || "—"}</p>
        <p class="captured">Town took: ${chess.takenB.map((p) => GLYPH["w" + p]).join(" ") || "—"}</p>
        <div class="chess" id="chess-board"></div>
        <div class="chess-tools">
          <button class="btn" type="button" id="chess-undo">Undo</button>
          <button class="btn" type="button" id="chess-hint">Hint</button>
          <button class="btn" type="button" id="chess-level">${chess.level === "club" ? "Club" : "Easy"}</button>
          <button class="btn" type="button" id="chess-new">New game</button>
        </div>
        <div class="dialog-actions">
          <button class="btn" type="button" id="play-close">Leave the table</button>
        </div>
      </div>
    `;
    const boardEl = root.querySelector("#chess-board");
    const king = findKing(chess.board, chess.turn);
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const sq = document.createElement("button");
        sq.type = "button";
        sq.className = "sq" + ((x + y) % 2 ? " dark" : "");
        sq.dataset.x = String(x);
        sq.dataset.y = String(y);
        if (chess.sel && chess.sel.x === x && chess.sel.y === y) sq.classList.add("sel");
        if (chess.targets.some((m) => m.tx === x && m.ty === y)) sq.classList.add("hot");
        if (chess.last && ((chess.last.x === x && chess.last.y === y) || (chess.last.tx === x && chess.last.ty === y))) {
          sq.classList.add("last");
        }
        if (chess.hint && ((chess.hint.x === x && chess.hint.y === y) || (chess.hint.tx === x && chess.hint.ty === y))) {
          sq.classList.add("hint");
        }
        if (check && king && king.x === x && king.y === y) sq.classList.add("check");
        const piece = chess.board[y][x];
        sq.textContent = piece ? GLYPH[piece.c + piece.t] : "";
        sq.addEventListener("click", () => onSquare(x, y));
        boardEl.appendChild(sq);
      }
    }
    root.querySelector("#play-close").addEventListener("click", close);
    root.querySelector("#chess-undo").addEventListener("click", undoChess);
    root.querySelector("#chess-hint").addEventListener("click", hintChess);
    root.querySelector("#chess-level").addEventListener("click", () => {
      chess.level = chess.level === "club" ? "easy" : "club";
      chess.note = chess.level === "club" ? "Club strength. The townsfolk look ahead." : "Easy game. They play more loosely.";
      renderChess();
    });
    root.querySelector("#chess-new").addEventListener("click", () => {
      reported = false;
      chess = freshChess(chess.level);
      renderChess();
    });
  }

  function remember(move, taken) {
    chess.history.push({
      board: cloneBoard(chess.board),
      turn: chess.turn,
      last: chess.last,
      takenW: chess.takenW.slice(),
      takenB: chess.takenB.slice(),
      over: chess.over,
      note: chess.note,
    });
    chess.last = move;
    chess.hint = null;
    if (taken) {
      if (taken.c === "b") chess.takenW.push(taken.t);
      else chess.takenB.push(taken.t);
    }
  }

  function undoChess() {
    if (!chess || !chess.history.length) return;
    const steps = chess.turn === "w" && chess.history.length > 1 ? 2 : 1;
    let snap = null;
    for (let i = 0; i < steps && chess.history.length; i++) snap = chess.history.pop();
    if (!snap) return;
    chess.board = snap.board;
    chess.turn = snap.turn;
    chess.last = snap.last;
    chess.takenW = snap.takenW;
    chess.takenB = snap.takenB;
    chess.over = null;
    chess.sel = null;
    chess.targets = [];
    chess.hint = null;
    chess.note = "Move taken back. Your move.";
    renderChess();
  }

  function hintChess() {
    if (!chess || chess.over || chess.turn !== "w") return;
    const moves = legalMoves(chess.board, "w");
    let best = moves[0];
    let bestScore = -Infinity;
    moves.forEach((move) => {
      const next = applyMove(chess.board, move).board;
      const score = evaluate(next) + (move.capture ? 20 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = move;
      }
    });
    chess.hint = best;
    chess.note = best ? `Try ${squareName(best.x, best.y)} to ${squareName(best.tx, best.ty)}.` : chess.note;
    renderChess();
  }

  function onSquare(x, y) {
    if (!chess || chess.over || chess.turn !== "w") return;
    const hit = chess.targets.find((m) => m.tx === x && m.ty === y);
    if (chess.sel && hit) {
      const played = applyMove(chess.board, hit);
      remember(hit, played.taken);
      chess.board = played.board;
      chess.sel = null;
      chess.targets = [];
      chess.turn = "b";
      finishIfNeeded();
      if (chess.over) {
        renderChess();
        return;
      }
      chess.note = `${host?.name || "Tomas"} is thinking.`;
      renderChess();
      setTimeout(() => {
        if (!chess || chess.over || chess.turn !== "b") return;
        const pick = pickAiMove(chess.board, chess.level);
        if (!pick) {
          finishIfNeeded();
          renderChess();
          return;
        }
        const reply = applyMove(chess.board, pick);
        remember(pick, reply.taken);
        chess.board = reply.board;
        chess.turn = "w";
        chess.note = `${host?.name || "Tomas"} played ${squareName(pick.x, pick.y)} to ${squareName(pick.tx, pick.ty)}.`;
        finishIfNeeded();
        renderChess();
      }, 320);
      return;
    }
    const piece = chess.board[y][x];
    if (piece && piece.c === "w") {
      chess.sel = { x, y };
      chess.targets = legalMoves(chess.board, "w").filter((m) => m.x === x && m.y === y);
    } else {
      chess.sel = null;
      chess.targets = [];
    }
    renderChess();
  }

  function renderCards() {
    const you = cards.you.map((c) => `${rankName(c.rank)}${c.suit}`).join("  ");
    const them = cards.revealed ? cards.them.map((c) => `${rankName(c.rank)}${c.suit}`).join("  ") : "🂠  🂠  🂠";
    root.innerHTML = `
      <div class="play-card">
        ${hostBar(host, "Lantern Inn · Cards", `${host?.name || "Lea"} keeps the deck.`)}
        <p>Highest card wins the hand. You ${cards.scoreYou} · ${host?.name || "Lea"} ${cards.scoreThem}</p>
        <p class="hand">Town: ${them}</p>
        <p class="hand">You: ${you}</p>
        <p class="play-status">${cards.note}</p>
        <div class="dialog-actions">
          <button class="btn btn-gold" type="button" id="card-play" ${cards.revealed ? "disabled" : ""}>Play the hand</button>
          <button class="btn" type="button" id="card-next">Deal again</button>
          <button class="btn" type="button" id="play-close">Leave the table</button>
        </div>
      </div>
    `;
    root.querySelector("#play-close").addEventListener("click", close);
    root.querySelector("#card-next").addEventListener("click", () => {
      reported = false;
      dealCards(true);
    });
    root.querySelector("#card-play").addEventListener("click", () => {
      if (cards.revealed) return;
      const best = (hand) => Math.max(...hand.map((c) => (c.rank === 1 ? 14 : c.rank)));
      const a = best(cards.you);
      const b = best(cards.them);
      cards.revealed = true;
      if (a > b) {
        cards.scoreYou += 1;
        cards.note = `${host?.name || "Lea"}: Your high card takes it.`;
        report("cards", "win");
      } else if (b > a) {
        cards.scoreThem += 1;
        cards.note = `${host?.name || "Lea"}: My high card, this hand.`;
        report("cards", "loss");
      } else {
        cards.note = `${host?.name || "Lea"}: The high cards match.`;
        report("cards", "draw");
      }
      renderCards();
    });
  }

  function dealCards(keepScore) {
    const pack = deck();
    cards = {
      you: pack.slice(0, 3),
      them: pack.slice(3, 6),
      revealed: false,
      scoreYou: keepScore && cards ? cards.scoreYou : 0,
      scoreThem: keepScore && cards ? cards.scoreThem : 0,
      note: "Play when you are ready.",
    };
    renderCards();
  }

  function startDraughts() {
    const board = Array.from({ length: 8 }, () => Array(8).fill(null));
    for (let y = 0; y < 3; y++) for (let x = 0; x < 8; x++) if ((x + y) % 2) board[y][x] = { c: "b", k: false };
    for (let y = 5; y < 8; y++) for (let x = 0; x < 8; x++) if ((x + y) % 2) board[y][x] = { c: "w", k: false };
    draughts = { board, turn: "w", sel: null, over: null, note: `${host?.name || "Mira"} offers the first move.` };
  }

  function draughtMoves(board, color) {
    const moves = [];
    const dirs = color === "w" ? [[-1, -1], [1, -1]] : [[-1, 1], [1, 1]];
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const p = board[y][x];
        if (!p || p.c !== color) continue;
        const steps = p.k ? [[-1, -1], [1, -1], [-1, 1], [1, 1]] : dirs;
        steps.forEach(([dx, dy]) => {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx > 7 || ny > 7) return;
          if (!board[ny][nx]) moves.push({ x, y, tx: nx, ty: ny, jump: false });
          const jx = x + dx * 2;
          const jy = y + dy * 2;
          if (jx < 0 || jy < 0 || jx > 7 || jy > 7) return;
          const mid = board[ny][nx];
          if (mid && mid.c !== color && !board[jy][jx]) moves.push({ x, y, tx: jx, ty: jy, jump: true, cx: nx, cy: ny });
        });
      }
    }
    const jumps = moves.filter((m) => m.jump);
    return jumps.length ? jumps : moves;
  }

  function applyDraught(board, move) {
    const next = board.map((row) => row.map((cell) => (cell ? { ...cell } : null)));
    const piece = next[move.y][move.x];
    next[move.ty][move.tx] = piece;
    next[move.y][move.x] = null;
    if (move.jump) next[move.cy][move.cx] = null;
    if (piece.c === "w" && move.ty === 0) piece.k = true;
    if (piece.c === "b" && move.ty === 7) piece.k = true;
    return next;
  }

  function renderDraughts() {
    root.innerHTML = `
      <div class="play-card">
        ${hostBar(host, "Bakery café · Draughts", draughts.note)}
        <div class="chess" id="draught-board"></div>
        <div class="dialog-actions">
          <button class="btn" type="button" id="play-again">Rematch</button>
          <button class="btn" type="button" id="play-close">Leave the table</button>
        </div>
      </div>
    `;
    const boardEl = root.querySelector("#draught-board");
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const sq = document.createElement("button");
        sq.type = "button";
        sq.className = "sq" + ((x + y) % 2 ? " dark" : "");
        sq.dataset.x = String(x);
        sq.dataset.y = String(y);
        const piece = draughts.board[y][x];
        sq.textContent = piece ? (piece.c === "w" ? (piece.k ? "◉" : "●") : (piece.k ? "◎" : "○")) : "";
        sq.addEventListener("click", () => onDraught(x, y));
        boardEl.appendChild(sq);
      }
    }
    root.querySelector("#play-close").addEventListener("click", close);
    root.querySelector("#play-again").addEventListener("click", () => {
      reported = false;
      startDraughts();
      renderDraughts();
    });
  }

  function finishDraughts() {
    const white = draughtMoves(draughts.board, "w").length;
    const black = draughtMoves(draughts.board, "b").length;
    const wCount = draughts.board.flat().filter((p) => p?.c === "w").length;
    const bCount = draughts.board.flat().filter((p) => p?.c === "b").length;
    if (!wCount || (!white && draughts.turn === "w")) {
      draughts.over = `${host?.name || "Mira"} wins the draughts.`;
      report("draughts", "loss");
    } else if (!bCount || (!black && draughts.turn === "b")) {
      draughts.over = "You win the draughts.";
      report("draughts", "win");
    }
  }

  function onDraught(x, y) {
    if (!draughts || draughts.over || draughts.turn !== "w") return;
    const moves = draughtMoves(draughts.board, "w");
    if (draughts.sel) {
      const hit = moves.find((m) => m.x === draughts.sel.x && m.y === draughts.sel.y && m.tx === x && m.ty === y);
      if (hit) {
        draughts.board = applyDraught(draughts.board, hit);
        draughts.sel = null;
        draughts.turn = "b";
        finishDraughts();
        if (draughts.over) {
          draughts.note = draughts.over;
          renderDraughts();
          return;
        }
        draughts.note = `${host?.name || "Mira"} studies the jump.`;
        renderDraughts();
        setTimeout(() => {
          if (!draughts || draughts.over) return;
          const options = draughtMoves(draughts.board, "b");
          const pick = options.find((m) => m.jump) || options[Math.floor(Math.random() * options.length)];
          if (!pick) {
            finishDraughts();
            renderDraughts();
            return;
          }
          draughts.board = applyDraught(draughts.board, pick);
          draughts.turn = "w";
          draughts.note = `${host?.name || "Mira"}: Your turn at the café.`;
          finishDraughts();
          if (draughts.over) draughts.note = draughts.over;
          renderDraughts();
        }, 280);
        return;
      }
    }
    draughts.sel = moves.some((m) => m.x === x && m.y === y) ? { x, y } : null;
    renderDraughts();
  }

  function startFour() {
    four = {
      board: Array.from({ length: 6 }, () => Array(7).fill(null)),
      turn: "w",
      over: null,
      note: `${host?.name || "Nia"} nods at the market board.`,
    };
  }

  function dropFour(board, col, color) {
    for (let y = 5; y >= 0; y--) {
      if (!board[y][col]) {
        board[y][col] = color;
        return y;
      }
    }
    return -1;
  }

  function fourWin(board, color) {
    const dirs = [[1, 0], [0, 1], [1, 1], [1, -1]];
    for (let y = 0; y < 6; y++) {
      for (let x = 0; x < 7; x++) {
        if (board[y][x] !== color) continue;
        if (dirs.some(([dx, dy]) => {
          for (let i = 1; i < 4; i++) {
            const nx = x + dx * i;
            const ny = y + dy * i;
            if (ny < 0 || ny > 5 || nx < 0 || nx > 6 || board[ny][nx] !== color) return false;
          }
          return true;
        })) return true;
      }
    }
    return false;
  }

  function fourScore(board, col) {
    if (board[0][col]) return -99;
    const trial = board.map((row) => row.slice());
    dropFour(trial, col, "b");
    if (fourWin(trial, "b")) return 50;
    const reply = board.map((row) => row.slice());
    dropFour(reply, col, "w");
    if (fourWin(reply, "w")) return 40;
    return 6 - Math.abs(3 - col);
  }

  function renderFour() {
    root.innerHTML = `
      <div class="play-card">
        ${hostBar(host, "Market · Four in a row", four.note)}
        <div class="four" id="four-board"></div>
        <div class="dialog-actions">
          <button class="btn" type="button" id="play-again">Rematch</button>
          <button class="btn" type="button" id="play-close">Leave the stall</button>
        </div>
      </div>
    `;
    const boardEl = root.querySelector("#four-board");
    for (let y = 0; y < 6; y++) {
      for (let x = 0; x < 7; x++) {
        const cell = document.createElement("button");
        cell.type = "button";
        cell.className = "four-cell";
        cell.dataset.col = String(x);
        const mark = four.board[y][x];
        cell.textContent = mark === "w" ? "●" : mark === "b" ? "○" : "";
        cell.addEventListener("click", () => onFour(x));
        boardEl.appendChild(cell);
      }
    }
    root.querySelector("#play-close").addEventListener("click", close);
    root.querySelector("#play-again").addEventListener("click", () => {
      reported = false;
      startFour();
      renderFour();
    });
  }

  function onFour(col) {
    if (!four || four.over || four.turn !== "w") return;
    if (dropFour(four.board, col, "w") < 0) return;
    if (fourWin(four.board, "w")) {
      four.over = "You win four in a row.";
      four.note = four.over;
      report("four", "win");
      renderFour();
      return;
    }
    if (four.board.every((row) => row.every(Boolean))) {
      four.over = "The board is full. A draw.";
      four.note = four.over;
      report("four", "draw");
      renderFour();
      return;
    }
    four.turn = "b";
    four.note = `${host?.name || "Nia"} counts the columns.`;
    renderFour();
    setTimeout(() => {
      if (!four || four.over) return;
      let best = 0;
      let bestScore = -Infinity;
      for (let c = 0; c < 7; c++) {
        const score = fourScore(four.board, c);
        if (score > bestScore) {
          bestScore = score;
          best = c;
        }
      }
      dropFour(four.board, best, "b");
      if (fourWin(four.board, "b")) {
        four.over = `${host?.name || "Nia"} wins four in a row.`;
        report("four", "loss");
      } else if (four.board.every((row) => row.every(Boolean))) {
        four.over = "The board is full. A draw.";
        report("four", "draw");
      }
      four.turn = "w";
      four.note = four.over || `${host?.name || "Nia"} dropped in column ${best + 1}.`;
      renderFour();
    }, 280);
  }

  return {
    openChess(nextHost) {
      host = nextHost || { name: "Tomas" };
      reported = false;
      chess = freshChess("club");
      cards = null;
      draughts = null;
      four = null;
      root.classList.remove("hidden");
      renderChess();
    },
    openCards(nextHost) {
      host = nextHost || { name: "Lea" };
      reported = false;
      chess = null;
      draughts = null;
      four = null;
      root.classList.remove("hidden");
      dealCards(false);
    },
    openDraughts(nextHost) {
      host = nextHost || { name: "Mira" };
      reported = false;
      chess = null;
      cards = null;
      four = null;
      startDraughts();
      root.classList.remove("hidden");
      renderDraughts();
    },
    openFour(nextHost) {
      host = nextHost || { name: "Nia" };
      reported = false;
      chess = null;
      cards = null;
      draughts = null;
      startFour();
      root.classList.remove("hidden");
      renderFour();
    },
    close,
    isOpen() {
      return !root.classList.contains("hidden");
    },
    state() {
      return {
        chess: !!chess,
        cards: !!cards,
        draughts: !!draughts,
        four: !!four,
        host: host?.name || null,
        turn: chess?.turn || draughts?.turn || four?.turn || null,
        note: chess?.note || cards?.note || draughts?.note || four?.note || chess?.over || null,
        over: chess?.over || draughts?.over || four?.over || null,
        last: chess?.last || null,
        level: chess?.level || null,
        history: chess?.history.length || 0,
        check: chess ? inCheck(chess.board, chess.turn) : false,
      };
    },
  };
}
