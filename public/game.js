export const captureModes = ['move','add','choose']
export const botLevels = ['basic','medium','advanced']

// Each cell holds its colors from bottom to top.
export function start(colors, hidden, random = Math.random, target = 0, captureMode = 'move', botLevel = 'basic', diagonals = true) {
  const seats = [...colors]
  for (let i = seats.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[seats[i], seats[j]] = [seats[j], seats[i]]
  }
  return { seats, hidden, target, captureMode, botLevel, diagonals, board: Array.from({length:64}, () => []),
    turn: Math.floor(random() * seats.length), over:false, passed:[], eliminated:new Set(), lastMove:null }
}

function adjacent(a,b,diagonals=true) {
  const dx=Math.abs(a%8-b%8), dy=Math.abs((a>>3)-(b>>3))
  return diagonals ? Math.max(dx,dy)===1 : dx+dy===1
}

export function paused(game) {
  return !game.over && !game.legacyMoves && !!(game.away?.size || game.vote)
}

export function moves(game) {
  return paused(game) ? [] : options(game)
}

// A direct tap places or adds. Selecting a token first limits the next tap
// to its Move captures. Keep the legal source for Add so old logs replay.
export function boardActions(legal,selected=null) {
  const sources=new Set(), destinations=new Map()
  for (const move of legal) {
    if (move.capture==='move') {
      sources.add(move.from)
      if (move.from===selected) destinations.set(move.to,move)
    } else if (selected===null && !destinations.has(move.to)) {
      // Several friendly neighbors can enable the same Add.
      destinations.set(move.to,move)
    }
  }
  return {sources,destinations}
}

// Every token stays on the board, including the bottom half of a capture.
// A buried first token must never grant a second opening move.
function options({board, seats, turn, over, eliminated, captureMode, diagonals, legacyMoves, legacyStacks, oldPlacement}) {
  const color = seats[turn]
  if (over || eliminated.has(color)) return []
  const own = board.flatMap((cell,i) => cell[cell.length-1] === color ? [i] : [])
  const first = !legacyMoves && !own.length && !board.some(cell=>cell.includes(color))
  const result = []
  board.forEach((cell,to) => {
    if (!cell.length) {
      const place = first ? !board.some((other,i)=>other.length && adjacent(i,to,diagonals)) :
        (legacyMoves && !own.length) || own.some(i=>(legacyStacks || board[i].length===1) && adjacent(i,to,diagonals))
      if (place) result.push({from:null,to})
    } else if (cell.length === 1 && cell[0] !== color) {
      for (const from of own) {
        if (board[from].length !== 1 || !adjacent(from,to,diagonals)) continue
        if (captureMode==='move' || captureMode==='choose') result.push({from,to,capture:'move'})
        if (captureMode==='add' || captureMode==='choose') result.push({from,to,capture:'add'})
      }
    }
  })
  if (legacyMoves && !oldPlacement && !result.length) {
    board.forEach((cell,to)=>{ if (!cell.length) result.push({from:null,to}) })
  }
  return result
}

// Keep the original seating circle for scoring, even after a player is out.
export function selectTurn(game) {
  for (let i=0; i<game.seats.length; i++) {
    if (options(game).length) return
    game.eliminated.add(game.seats[game.turn])
    game.turn=(game.turn+1)%game.seats.length
  }
  game.over=true
}

export function act(game,from,to,{capture,autoFinish=true}={}) {
  // Captures in the original move-only logs had no method recorded.
  if (from!==null && capture===undefined && game.captureMode==='move') capture='move'
  const move=moves(game).find(m => m.from === from && m.to === to && m.capture === capture)
  if (!move) return false
  applyMove(game,move)
  if (autoFinish) finishAlone(game)
  return true
}

// Only legal placements can fill reachable spaces. Resolve the entire tail
// locally in board order, checking for the score target after every move.
export function finishAlone(game) {
  if (paused(game) || game.eliminated.size!==game.seats.length-1) return
  while (!game.over) {
    const legal=options(game)
    if (!legal.length) {
      selectTurn(game)
      return
    }
    const move=legal.find(m=>m.from===null) ?? legal[0]
    applyMove(game,move)
    game.filled=(game.filled??0)+1
  }
}

// Replace cells so bots can evaluate a shallow board copy safely.
function putToken(board,color,{from,to,capture}) {
  if (capture==='move') board[from]=[]
  board[to]=[...board[to],color]
}

function applyMove(game,move) {
  const {from,to}=move
  putToken(game.board,game.seats[game.turn],move)
  game.lastMove={from,to,color:game.seats[game.turn]}
  game.passed = []
  // New rounds end immediately, even with a capture still available.
  if (!game.legacyEnd) {
    game.over = game.board.every(cell=>cell.length>0) ||
      (game.target>0 && scores(game).some(n=>n>=game.target))
    if (!game.over) {
      game.turn = (game.turn+1)%game.seats.length
      if (!game.legacyMoves) selectTurn(game)
    }
    return
  }
  // Replay old logs through their original final move for historical scores.
  for (let i=0; i<game.seats.length; i++) {
    game.turn = (game.turn+1)%game.seats.length
    if (moves(game).length) return
    game.passed.push(game.seats[game.turn])
  }
  game.over = true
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

// Rate one move without advancing the turn or consuming any random draws.
function rateMove(game,move) {
  const {turn,seats,botLevel,target}=game
  const me=seats[turn]
  const board=game.board.slice()
  putToken(board,me,move)
  const points=scores({board,seats})
  const rival=Math.max(...points.filter((_,i)=>i!==turn))
  if (board.every(cell=>cell.length) || (target && Math.max(...points)>=target)) {
    return points[turn]>rival ? 10000 : points[turn]===rival ? 5000 : -10000
  }

  // Medium favors points, keeps a playable token and expands into open space.
  let value=points[turn]*16
  if (!board.some(cell=>cell.length===1 && cell[0]===me)) value-=24
  if (move.from===null) {
    board.forEach((cell,i)=>{ if (!cell.length && adjacent(i,move.to,game.diagonals)) value++ })
  }
  if (botLevel==='advanced') {
    // Avoid helping the strongest rival or giving the left player a free point.
    value-=rival*10
    const left=(turn+1)%seats.length
    if (move.from===null && !game.eliminated.has(seats[left]) &&
        board.some((cell,i)=>cell.length===1 && cell[0]===seats[left] && adjacent(i,move.to,game.diagonals))) {
      value-=target && points[left]===target-1 ? 1000 : 10
    }
  }
  return value
}

export function botMove(game, random = Math.random) {
  const legal=moves(game)
  if (!legal.length) return null
  if (game.botLevel==='medium' || game.botLevel==='advanced') {
    const values=legal.map(move=>rateMove(game,move))
    const best=Math.max(...values)
    const pool=legal.filter((_,i)=>values[i]===best)
    return pool[Math.floor(random()*pool.length)]
  }
  // Preserve Basic's original preferences and seeded draws for existing logs.
  const {seats,turn,board}=game
  const right=seats[(turn+seats.length-1)%seats.length]
  const left=seats[(turn+1)%seats.length]
  const gain=move=>board[move.to][0]===right ? 1 : board[move.to][0]===left ? -1 : 0
  const best=Math.max(...legal.map(gain))
  const pool=random()<0.85 ? legal.filter(move=>gain(move)===best) : legal
  return pool[Math.floor(random()*pool.length)]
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
