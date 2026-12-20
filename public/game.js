// Each cell holds its colors from bottom to top.
export function start(colors, hidden, random = Math.random, target = 0) {
  const seats = [...colors]
  for (let i = seats.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[seats[i], seats[j]] = [seats[j], seats[i]]
  }
  return { seats, hidden, target, board: Array.from({length:64}, () => []),
    turn: Math.floor(random() * seats.length), over:false, passed:[] }
}

function adjacent(a,b) {
  return Math.max(Math.abs(a%8-b%8), Math.abs((a>>3)-(b>>3))) === 1
}

export function moves({board, seats, turn, over, legacyStacks, oldPlacement}) {
  if (over) return []
  const color = seats[turn]
  const own = board.flatMap((cell,i) => cell[cell.length-1] === color ? [i] : [])
  const result = []
  board.forEach((cell,to) => {
    if (!cell.length && (!own.length || own.some(i => (legacyStacks || board[i].length===1) && adjacent(i,to)))) {
      result.push({from:null,to})
    }
    if (cell.length === 1 && cell[0] !== color) {
      for (const from of own) {
        if (board[from].length === 1 && adjacent(from,to)) result.push({from,to})
      }
    }
  })
  // A blocked player can restart on any empty square. Captures count as moves.
  if (!oldPlacement && !result.length) {
    board.forEach((cell,to)=>{ if (!cell.length) result.push({from:null,to}) })
  }
  return result
}

export function act(game,from,to) {
  if (!moves(game).some(m => m.from === from && m.to === to)) return false
  if (from !== null) game.board[from].pop()
  game.board[to].push(game.seats[game.turn])
  game.passed = []
  // New rounds end immediately, even with a capture still available.
  if (!game.legacyEnd) {
    game.over = game.board.every(cell=>cell.length>0) ||
      (game.target>0 && scores(game).some(n=>n>=game.target))
    if (!game.over) game.turn = (game.turn+1)%game.seats.length
    return true
  }
  // Replay old logs through their original final move for historical scores.
  for (let i=0; i<game.seats.length; i++) {
    game.turn = (game.turn+1)%game.seats.length
    if (moves(game).length) return true
    game.passed.push(game.seats[game.turn])
  }
  game.over = true
  return true
}

export function scores({board,seats}) {
  const counts = seats.map(c => board.filter(cell => cell[cell.length-1] === c).length)
  return seats.map((_,i) => counts[(i+1)%seats.length] - counts[(i+seats.length-1)%seats.length])
}

// Each legal placement and each distinct capture has equal probability.
export function randomMove(game, random = Math.random) {
  const options = moves(game)
  if (!options.length) return null
  return options[Math.floor(random() * options.length)]
}

export const colors = ['Violet','Coral','Mint','Gold','Blue','Pink','Lime']

export function leaveSeat(game,color) {
  const index = game.seats.indexOf(color)
  if (index < 0 || game.over) return
  game.seats.splice(index,1)
  // Clear single pieces. Permanent stacks stay locked and stop scoring.
  game.board = game.board.map(cell => cell.length===1 && cell[0]===color ? [] : cell)
  if (index < game.turn) game.turn--
  game.turn %= game.seats.length
  game.passed = []
  if (game.seats.length < 3) {
    game.over = true
    game.cancelled = true
    return
  }
  while (!moves(game).length) {
    game.passed.push(game.seats[game.turn])
    game.turn = (game.turn+1)%game.seats.length
    if (game.passed.length===game.seats.length) {
      game.over=true
      break
    }
  }
}
