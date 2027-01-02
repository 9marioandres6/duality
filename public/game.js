export const captureModes = ['move','add','choose']
export const trainedLevels = ['basic','medium','advanced']
export const botLevels = ['classic','novice',...trainedLevels]

export const boardSizes={square:[6,8,10],honeycomb:[6,8,10]}
export const defaultSize=shape=>shape==='honeycomb'?6:8
const layouts=new Map()

// Coordinates stay anchored to the initial board. In particular adding a
// column on the left must not flip the stagger of every honeycomb column.
function columnName(x) {
  if (x<0) return '-'+columnName(-x-1)
  let name=''
  do {
    name=String.fromCharCode(65+x%26)+name
    x=Math.floor(x/26)-1
  } while (x>=0)
  return name
}

let cachedCells=0
export function geometry({shape='square',size=defaultSize(shape),diagonals=true,bounds}) {
  const hex=shape==='honeycomb'
  if (hex) diagonals=false
  const {cols=size,rows=size,x0=0,y0=0}=bounds??{}
  const key=[shape,size,diagonals,cols,rows,x0,y0].join('/')
  if (layouts.has(key)) return layouts.get(key)
  // Existing 12 × 12 square rooms still replay, but cannot be created.
  if (!(shape==='square' && size===12) && (!Object.hasOwn(boardSizes,shape) || !boardSizes[shape].includes(size))) {
    throw new RangeError('Invalid board size')
  }
  const directions=hex ? [[1,0],[0,1],[-1,1],[-1,0],[0,-1],[1,-1]]
    : [[1,0],[0,1],[-1,0],[0,-1]]
  if (diagonals) directions.push([1,1],[-1,1],[-1,-1],[1,-1])
  const height=hex?rows+0.5:rows
  const stride=hex?Math.sqrt(3)/2:1
  const width=hex?(cols-1)*stride+2/Math.sqrt(3):cols
  const cells=[],neighbors=[]
  for(let row=0;row<rows;row++) {
    for(let col=0;col<cols;col++) {
      const q=x0+col,r=y0+row-(hex?Math.ceil(q/2):0)
      const x=hex?1/Math.sqrt(3)+col*stride:col+0.5
      const y=row+0.5+(hex && q%2===0?0.5:0)
      const border=!row || !col || row===rows-1 || col===cols-1
      cells.push({q,r,x,y,border,label:columnName(q)+(y0+row+1)})
      const adjacent=[]
      for (const [dx,dy] of directions) {
        const u=col+dx,v=r+dy-y0+(hex?Math.ceil((q+dx)/2):0)
        if (u>=0 && u<cols && v>=0 && v<rows) adjacent.push(v*cols+u)
      }
      neighbors.push(adjacent.sort((a,b)=>a-b))
    }
  }
  const layout={width,height,cells,neighbors,cols,rows,stride}
  // Bound memory across games and the many hypothetical bot positions.
  while (layouts.size && cachedCells+cells.length>60000) {
    const oldest=layouts.keys().next().value
    cachedCells-=layouts.get(oldest).cells.length
    layouts.delete(oldest)
  }
  layouts.set(key,layout)
  cachedCells+=cells.length
  return layout
}

// Each cell holds its colors from bottom to top.
export function start(colors, hidden, random = Math.random, target = 0, captureMode = 'move', botLevel = 'basic', diagonals = true, shape = 'square', size = defaultSize(shape), expanding = target>0) {
  if (expanding && target>0) size=10
  if (shape==='honeycomb') diagonals=false
  const seats = [...colors]
  for (let i = seats.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[seats[i], seats[j]] = [seats[j], seats[i]]
  }
  return { seats, hidden, target, captureMode, botLevel, diagonals, shape, size,
    ...(expanding && target>0?{bounds:{cols:size,rows:size,x0:0,y0:0}}:{}),
    board:geometry({shape,size,diagonals}).cells.map(()=>[]), auto:new Set(),
    turn: Math.floor(random() * seats.length), over:false, passed:[], eliminated:new Set(), lastMove:null }
}

export function waitingFor(game) {
  return [...(game.away??[])].filter(color=>!game.auto?.has(color))
}

export function paused(game) {
  return !game.over && !game.legacyMoves && !!(game.vote || (game.away?.size && waitingFor(game).length))
}

export function moves(game) {
  return paused(game) ? [] : options(game)
}

// A direct tap places or adds. Selecting a token first limits the next tap
// to its Move captures. Keep the legal source for Add so old logs replay.
export function boardActions(legal,selected=null) {
  const sources=new Set(), destinations=new Map()
  for (const move of legal) {
    if (move.capture==='move' || move.capture==='shift') {
      sources.add(move.from)
      if (move.from===selected) destinations.set(move.to,move)
    } else if (selected===null && !destinations.has(move.to)) {
      // Several friendly neighbors can enable the same Add.
      destinations.set(move.to,move)
    }
  }
  return {sources,destinations}
}

// A diamond layout is derived from a separate, replayable random stream.
// The action log only needs the power's target (and source when moving).
export const diamondVersion=15
export const miningModes=['batch','batch-hidden','gradual','gradual-hidden']
// The first three / four entries also define the v6 / v7 draw order.
export const diamondColors={again:'Lime',clean:'Pink',shift:'Blue',shield:'Gold',skip:'Coral',block:'Violet',grow:'Mint'}
const powers=Object.keys(diamondColors)
// Linear weights go from 7..1 to 1..7, with equal odds at halfway.
// Reserve one row and column for every Mint already on the board.
export const progression=['block','shield','skip','clean','shift','again','grow']
function weightedPower(game) {
  const progress=game.target?Math.max(...scores(game))/game.target:
    game.board.filter(cell=>cell.length).length/game.board.length
  const cap=game.diamondVersion===13?12:10
  const count=game.target || game.size+game.growthDrops>=cap?6:7
  const weights=progression.slice(0,count).map((power,i)=>{
    const weight=(7-i)*(1-progress)+(i+1)*progress
    if (!game.dropCounts) return weight
    if (power==='clean' && game.placements<4) return 0
    // Count appearances, even unclaimed ones. Discount the most recent
    // color again, so a streak is unlikely without forbidding repeats.
    const seen=game.dropCounts[power]??0
    return weight/((1+seen)**2 * (power===game.lastDrop?4:1))
  })
  let ticket=gemRandom(game)*weights.reduce((sum,n)=>sum+n,0)
  for (let i=0;i<count;i++) {
    ticket-=weights[i]
    if (ticket<0 || i===count-1) {
      const power=progression[i]
      if (power==='grow') game.growthDrops++
      if (game.dropCounts) {
        game.dropCounts[power]=(game.dropCounts[power]??0)+1
        game.lastDrop=power
      }
      return power
    }
  }
}
function drawPower(game) {
  if (game.diamondVersion>=13) return weightedPower(game)
  if (game.diamondVersion<8) return powers[drawNumber(game,game.legacyDiamonds?3:4)]
  // Grow is last. Count drops, including unclaimed diamonds, so a
  // player cannot stockpile more than two expansions in a round.
  // Reserve space for unclaimed Mint diamonds too. An infinite board
  // already expands on border moves and never needs this power.
  const cap=game.diamondVersion>=12?10:12
  const limit=game.diamondVersion>=11?(game.target?0:Math.min(2,(cap-game.size)/2)):2
  const count=game.growthDrops>=limit?powers.length-1:powers.length
  const power=powers[drawNumber(game,count)]
  // On a finite board each extra ring creates more opportunities for
  // another ring. Taper repeat growth so Full Board games can still end.
  if (power==='grow' && !game.target && game.bounds) {
    const rings=(game.bounds.cols-game.size)/2
    if (drawNumber(game,(1+rings)**2)>0) return powers[drawNumber(game,powers.length-1)]
  }
  if (power==='grow' && game.diamondVersion>=9) game.growthDrops++
  return power
}
function dropInterval(game) {
  return game.legacyDiamonds?3+drawNumber(game,4):5+drawNumber(game,6)
}
function gemRandom(game) {
  game.gemSeed=(Math.imul(game.gemSeed,1664525)+1013904223)>>>0
  return game.gemSeed/4294967296
}
function drawNumber(game,count) {
  return Math.floor(gemRandom(game)*count)
}
export function enableMining(game,mode,seed,version=diamondVersion) {
  if (!miningModes.includes(mode)) throw new RangeError('Invalid diamond settings.')
  // Pre-v7 rounds retain their original stream, drop schedule and targets.
  game.diamondVersion=version
  if (version>=9) game.growthDrops=0
  if (version>=14) {
    game.dropCounts={}
    delete game.lastDrop
  }
  game.legacyDiamonds=version<7
  if (version>=8) {
    game.blocks=new Map()
    game.skips=version>=13?new Map():new Set()
    game.shieldTurns=new Map()
  }
  game.shields=new Set()
  game.mining=mode
  game.gemSeed=(seed^0x67a5d947)>>>0
  game.diamonds=new Map()
  game.placed=new Set()
  game.placements=0
  game.nextDrop=game.legacyDiamonds && mode.startsWith('batch')?game.seats.length:dropInterval(game)
  return game
}
function dropDiamonds(game) {
  if (game.placements<game.nextDrop) return
  const gradual=!game.legacyDiamonds || game.mining.startsWith('gradual')
  const available=[]
  game.board.forEach((cell,i)=>{
    if (!cell.length && !game.diamonds.has(i)) available.push(i)
  })
  const total=gradual?1:Math.round(game.size*game.size/8)
  for (let i=0;i<total && available.length;i++) {
    const index=drawNumber(game,available.length)
    game.diamonds.set(available[index],drawPower(game))
    available[index]=available.at(-1)
    available.pop()
  }
  game.nextDrop=gradual?game.placements+dropInterval(game):Infinity
}

function powerMoves(game) {
  const empty=[],sources=[],result=[]
  game.board.forEach((cell,i)=>{
    if (game.power==='again') {
      if (!cell.length) result.push({from:null,to:i})
    } else if (game.power==='clean') {
      if (cell.length) result.push({from:null,to:i,capture:'clean'})
    } else if (game.power==='block') {
      if (cell.length===1 && cell[0]!==game.seats[game.turn] && !game.blocks.has(i)) {
        result.push({from:null,to:i,capture:'block'})
      }
    } else if ((cell.length===1 || (cell.length===2 && game.diamondVersion>=13)) && !game.blocks?.has(i)) sources.push(i)
    else if (!cell.length && game.legacyDiamonds) empty.push(i)
  })
  const {neighbors}=geometry(game)
  for (const from of sources) {
    for (const to of game.legacyDiamonds?empty:neighbors[from]) {
      const target=game.board[to]
      if (game.legacyDiamonds || (game.diamondVersion>=8 && !target.length) ||
          (game.board[from].length===1 && target.length===1 && target[0]!==game.board[from][0] && !game.shields?.has(target[0]))) {
        result.push({from,to,capture:'shift'})
      }
    }
  }
  return result
}

// The bottom half of a capture still counts as having placed a token.
// A buried first token must never grant a second opening move.
function options(game) {
  const {board,seats,turn,over,eliminated,captureMode,legacyMoves,legacyStacks,oldPlacement}=game
  const {neighbors,cells}=geometry(game)
  const color = seats[turn]
  if (over || eliminated.has(color)) return []
  if (game.power==='clean' || game.power==='shift' || game.power==='block' ||
      (game.power==='again' && game.diamondVersion>=13)) return powerMoves(game)
  const first = !legacyMoves && !(game.placed?.has(color) || board.some(cell=>cell.includes(color)))
  const reopen = legacyMoves && !board.some(cell=>cell[cell.length-1]===color)
  const result = []
  board.forEach((cell,to) => {
    if (!cell.length) {
      if (first && game.target && game.bounds && cells[to].border) return
      const place = first ? neighbors[to].every(i=>!board[i].length) : reopen ||
        neighbors[to].some(i=>!game.blocks?.has(i) && (legacyStacks || board[i].length===1) && board[i][board[i].length-1]===color)
      if (place) result.push({from:null,to})
    } else if (cell.length === 1 && cell[0] !== color && !game.shields?.has(cell[0])) {
      for (const from of neighbors[to]) {
        if (game.blocks?.has(from) || board[from].length !== 1 || board[from][0]!==color) continue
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

// A power can open routes for several sleeping seats at once. Check
// ordinary moves in their own colors, never the collector's pending power.
// Keep the original turn order and the record of prior opening placements.
function wakePlayers(game) {
  if (!game.mining || game.diamondVersion<12 || !game.eliminated.size) return
  const probe={...game,eliminated:new Set(),power:undefined}
  for (const color of game.eliminated) {
    probe.turn=game.seats.indexOf(color)
    if (options(probe).length) game.eliminated.delete(color)
  }
}

// A turn ends after the whole power chain. Skipped turns count as well.
// Store remaining turns per owner so extra actions never shorten a round.
function endSeatTurn(game,color) {
  if (!game.shieldTurns) return
  const protections=game.shields.size+game.blocks.size
  const remaining=game.shieldTurns.get(color)
  if (remaining>1) game.shieldTurns.set(color,remaining-1)
  else {
    game.shields.delete(color)
    game.shieldTurns.delete(color)
  }
  for (const [index,count] of game.blocks) {
    if (game.board[index][0]!==color) continue
    if (count>1) game.blocks.set(index,count-1)
    else game.blocks.delete(index)
  }
  if (protections>game.shields.size+game.blocks.size) wakePlayers(game)
}

// Keep the original seating circle for scoring. If every seat is
// temporarily stuck, allow all timers to expire before the final pass.
export function selectTurn(game) {
  const limit=game.seats.length*(game.diamondVersion>=13?4:game.blocks?3:1)
  for (let i=0;i<limit;i++) {
    const color=game.seats[game.turn]
    const remaining=game.diamondVersion>=13?game.skips.get(color):0
    if (remaining>1) game.skips.set(color,remaining-1)
    else if (!game.skips?.delete(color)) {
      if (options(game).length) return
      const temporary=game.shields?.size || game.blocks?.size
      if (!temporary || !options({...game,shields:null,blocks:null}).length) {
        game.eliminated.add(color)
        game.shields?.delete(color)
      }
    }
    endSeatTurn(game,color)
    if (game.blocks && game.eliminated.size===game.seats.length) break
    game.turn=(game.turn+1)%game.seats.length
  }
  game.over=true
}

export function act(game,from,to,{capture,autoFinish=true,onPassive}={}) {
  // Captures in the original move-only logs had no method recorded.
  if (from!==null && capture===undefined && game.captureMode==='move') capture='move'
  const move=moves(game).find(m => m.from === from && m.to === to && m.capture === capture)
  if (!move) return false
  applyMove(game,move,onPassive)
  if (autoFinish) finishAlone(game)
  return true
}

// Add can have multiple legal origins but just one possible outcome.
export function onlyMove(game) {
  const legal=moves(game)
  const first=legal[0]
  if (legal.length===1) return first
  if (first?.capture==='add' && legal.every(m=>m.capture==='add' && m.to===first.to)) return first
  return null
}

// A diamond can reopen moves for another seat. Only earlier diamond
// logs depend on reconstructing unrecorded final placements.
export function usesAutoFill(game) {
  return !game.mining || game.diamondVersion<15
}

function canAutoFill(game) {
  return usesAutoFill(game) && !game.over && !game.power &&
    !paused(game) && game.eliminated.size===game.seats.length-1
}

// Once placements become automatic, the last player cannot choose
// whether to take a power. Older logs still need their original drops.
function stopFinalDrops(game) {
  if (game.diamondVersion>=10) {
    game.diamonds.clear()
    game.nextDrop=Infinity
  }
}

export function finishStep(game) {
  if (!canAutoFill(game)) return false
  const legal=options(game)
  if (!legal.length) {
    selectTurn(game)
    return false
  }
  stopFinalDrops(game)
  applyMove(game,legal.find(m=>m.from===null) ?? legal[0])
  game.filled=(game.filled??0)+1
  return true
}

// Settle the result atomically. During live play the client can walk the
// exact same sequence from this snapshot without writing per-token events.
export function finishAlone(game,remember=false) {
  if (!canAutoFill(game)) return
  stopFinalDrops(game)
  if (remember) game.beforeFill=copyPosition(game)
  while (finishStep(game)) {}
}

// Indices in a logged action belong to the board just before that action.
// Remap occupied cells and the last move together, leaving the log untouched.
function extend(game,ring=false) {
  const {cols,rows,x0,y0}=game.bounds??{cols:game.size,rows:game.size,x0:0,y0:0}
  const {to,from}=game.lastMove
  const col=to%cols,row=Math.floor(to/cols)
  const single=ring && game.diamondVersion>=13
  const left=single?drawNumber(game,2):Number(ring || col===0)
  const top=single?drawNumber(game,2):Number(ring || row===0)
  const width=cols+(single?1:left+Number(ring || col===cols-1))
  const height=rows+(single?1:top+Number(ring || row===rows-1))
  if (width===cols && height===rows) return
  const index=i=>(Math.floor(i/cols)+top)*width+(i%cols)+left
  const board=Array.from({length:width*height},()=>[])
  game.board.forEach((cell,i)=>{if (cell.length) board[index(i)]=cell})
  game.bounds={cols:width,rows:height,x0:x0-left,y0:y0-top}
  game.board=board
  if (game.diamonds) game.diamonds=new Map([...game.diamonds].map(([i,p])=>[index(i),p]))
  if (game.blocks) game.blocks=new Map([...game.blocks].map(([i,n])=>[index(i),n]))
  game.lastMove.to=index(to)
  if (from!==null) game.lastMove.from=index(from)
}

function putToken(board,color,{from,to,capture}) {
  if (capture==='move') board[from]=[]
  board[to]=[...board[to],color]
}

function applyMove(game,move,onPassive) {
  game.turns=(game.turns??0)+1
  const {from,to}=move
  const color=game.seats[game.turn]
  game.lastMove={from,to,color}
  if (!game.shieldTurns) game.shields?.delete(color)
  if (game.power) game.lastMove.used=game.power
  // A covered or removed piece takes its individual block with it.
  game.blocks?.delete(to)
  if (move.capture==='block') {
    game.blocks.set(to,game.diamondVersion>=13?3:2)
  } else if (move.capture==='clean') {
    game.lastMove.removed=game.board[to]
    game.board[to]=[]
  } else if (move.capture==='shift') {
    game.board[to]=[...game.board[to],...game.board[from]]
    game.board[from]=[]
  } else putToken(game.board,color,move)
  if (game.mining) {
    // The second selection is a continuation, never a second pickup.
    const repeat=game.powerLeft===2
    delete game.powerLeft
    game.power=game.diamonds.get(to)
    if (game.power) {
      game.diamonds.delete(to)
      game.lastMove.bonus=game.power
      if (game.diamondVersion>=13 && ['block','clean'].includes(game.power)) game.powerLeft=2
    } else if (repeat) {
      game.power=game.lastMove.used
      game.powerLeft=1
    }
    if (move.capture!=='clean' && move.capture!=='shift' && move.capture!=='block') {
      game.placed.add(color)
      game.placements++
    }
  }
  if (onPassive && ['grow','skip','shield'].includes(game.power)) {
    onPassive({...copyPosition(game),lastMove:{...game.lastMove}})
  }
  if (game.power==='grow') {
    const cap=game.diamondVersion===13?12:10
    if (game.diamondVersion<12 || (!game.target && (game.bounds?.cols??game.size)<cap)) extend(game,true)
  } else if (game.target && game.bounds && move.capture!=='clean' && move.capture!=='block') extend(game)
  if (game.power==='grow' || ['clean','shift','again'].includes(game.lastMove.used)) wakePlayers(game)
  game.passed = []
  // New rounds end immediately, even with a capture still available.
  if (!game.legacyEnd) {
    game.over = game.board.every(cell=>cell.length>0) ||
      (game.target>0 && scores(game).some(n=>n>=game.target))
    if (game.over) {
      if (game.mining) {delete game.power;delete game.powerLeft;delete game.lastMove.bonus}
      return
    }
    if (game.mining) {
      dropDiamonds(game)
      const bonus=game.power
      if (bonus==='shield' || bonus==='grow' || bonus==='skip') {
        delete game.power
      } else if (bonus) {
        if (options(game).length) return
        delete game.power
        delete game.powerLeft
        if (game.legacyDiamonds) delete game.lastMove.bonus
        else game.lastMove.unavailable=true
      }
      endSeatTurn(game,color)
      if (bonus==='shield') {
        game.shields.add(color)
        game.shieldTurns?.set(color,game.diamondVersion>=13?3:2)
      }
      if (bonus==='skip') {
        if (game.diamondVersion>=13) game.skips.set(color,3)
        else game.skips.add(color)
      }
    }
    game.turn = (game.turn+1)%game.seats.length
    if (!game.legacyMoves) selectTurn(game)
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

// Read the two scoring seats in order: the left adds, the right subtracts.
export function scoringNeighbors(seats,i) {
  return [seats[(i+1)%seats.length],seats[(i+seats.length-1)%seats.length]]
}

export function scores({board,seats}) {
  const counts = seats.map(c => board.filter(cell => cell[cell.length-1] === c).length)
  return seats.map((_,i) => {
    const [left,right]=scoringNeighbors(counts,i)
    return left-right
  })
}

export function winnerColors(game,points=scores(game)) {
  if (!game.over || game.cancelled) return []
  const high=Math.max(...points)
  return game.seats.filter((_,i)=>points[i]===high)
}

// Each legal placement and each distinct capture has equal probability.
export function randomMove(game, random = Math.random) {
  const options = moves(game)
  if (!options.length) return null
  return options[Math.floor(random() * options.length)]
}

// A border placement creates the missing neighbors immediately. Count
// them as open even before simulating the move and remapping its index.
export function addedNeighborCount(game,neighbors) {
  if (!game.bounds || !game.target) return 0
  const degree=game.shape==='honeycomb'?6:game.diagonals?8:4
  return degree-neighbors.length
}

// Every device replays every bot move. Calculate the current scores once,
// then adjust only the neighbors of colors gained or lost by each candidate.
function rateMoves(game,legal) {
  const {turn,seats,botLevel,target,board}=game
  const {neighbors}=geometry(game)
  const n=seats.length, me=seats[turn], left=(turn+1)%n
  const points=scores(game)
  const lastSpace=board.filter(cell=>!cell.length).length===1
  const singles=board.filter(cell=>cell.length===1 && cell[0]===me).length
  return legal.map(move=>{
    const after=points.slice()
    function change(seat,delta) {
      after[(seat+n-1)%n]+=delta
      after[(seat+1)%n]-=delta
    }
    if (move.capture!=='move') change(turn,1)
    if (move.capture) change(seats.indexOf(board[move.to][0]),-1)
    const rival=Math.max(...after.filter((_,i)=>i!==turn))
    if ((lastSpace && move.from===null) || (target && Math.max(...after)>=target)) {
      return after[turn]>rival ? 10000 : after[turn]===rival ? 5000 : -10000
    }

    // Medium favors points, keeps a playable token and expands into open space.
    let value=after[turn]*16
    if (move.capture==='move' && singles===1) value-=24
    const nearby=neighbors[move.to]
    if (move.from===null) {
      value+=addedNeighborCount(game,nearby)
      for (const i of nearby) if (!board[i].length) value++
    }
    if (botLevel==='advanced') {
      // Avoid helping the strongest rival or giving the left player a free point.
      value-=rival*10
      if (move.from===null && !game.eliminated.has(seats[left]) &&
          nearby.some(i=>board[i].length===1 && board[i][0]===seats[left])) {
        value-=target && after[left]===target-1 ? 1000 : 10
      }
    }
    return value
  })
}

export function botMove(game, random = Math.random) {
  const legal=moves(game)
  if (!legal.length) return null
  if (game.botLevel==='medium' || game.botLevel==='advanced') {
    const values=rateMoves(game,legal)
    const best=Math.max(...values)
    const pool=legal.filter((_,i)=>values[i]===best)
    return pool[Math.floor(random()*pool.length)]
  }
  // Preserve the old 15% exploratory draw only when replaying legacy games.
  return simpleMove(game,legal,random,random()<0.85)
}

export function simpleMove(game,legal,random,preferGain=true) {
  const {seats,turn,board}=game
  const [left,right]=scoringNeighbors(seats,turn)
  const gain=move=>board[move.to][0]===right ? 1 : board[move.to][0]===left ? -1 : 0
  const best=Math.max(...legal.map(gain))
  const pool=preferGain ? legal.filter(move=>gain(move)===best) : legal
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

// putToken replaces whole stacks and extend replaces the bounds, so both
// can be shared until the next move. Elimination mutates its set in place.
export function copyPosition(game) {
  return {...game,board:game.board.slice(),eliminated:new Set(game.eliminated),
    ...(game.dropCounts?{dropCounts:{...game.dropCounts}}:{}),
    ...(game.mining?{diamonds:new Map(game.diamonds),placed:new Set(game.placed),shields:new Set(game.shields)}:{}),
    ...(game.blocks?{blocks:new Map(game.blocks),skips:game.diamondVersion>=13?new Map(game.skips):new Set(game.skips),shieldTurns:new Map(game.shieldTurns)}:{})}
}

export function simulate(game,move) {
  const next=copyPosition(game)
  applyMove(next,move)
  finishAlone(next)
  return next
}
