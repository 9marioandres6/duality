import {geometry,addedNeighborCount,moves,scores,simulate,simpleMove,botMove,botLevels} from './game.js?v=53'

// The opening cap applies only when entering a new room. Later rounds
// use each bot's cumulative room score and the full five-level range.
export function startingLevel(points) {
  if (points>=200) return 3
  if (points>=100) return 2
  return 1
}

// Archive results are keyed by color. Seats rotate between rounds. Apply one
// adjustment at each boundary, even if the last round alone had the other sign.
export function levelsFor(game,history,round) {
  const levels={},totals={}
  for (const color of game.bots) {
    levels[color]=botLevels.indexOf(game.botLevel)+1
    totals[color]=0
  }
  for (const past of history) {
    if (!past.result || past.round>=round) continue
    for (const color of game.bots) {
      totals[color]+=past.result[color]??0
      levels[color]=Math.max(1,Math.min(5,levels[color]-Math.sign(totals[color])))
    }
  }
  return levels
}

// Preferences influence tradeoffs at the three trained levels. No private player data.
export const personalities={
  Violet:{name:'Vio',role:'Strategist',plan:2},
  Coral:{name:'Coral',role:'Hunter',hunt:9},
  Mint:{name:'Minty',role:'Guardian',guard:3.5},
  Gold:{name:'Golden',role:'Opportunist',profit:10},
  Blue:{name:'Bluemoon',role:'Controller',block:4},
  Pink:{name:'Pinky',role:'Gambler',risk:7},
  Lime:{name:'Lime',role:'Explorer',space:2.7}
}

// Capture frequency and contested placements are observed during this round
// only. Use a neutral prior until the opponent has made several moves.
export function observeMove(game,move,seat=game.turn) {
  const color=game.seats[seat]
  const habits=game.habits??={}
  const stats=habits[color]??={turns:0,captures:0,contested:0}
  stats.turns++
  if (move.from!==null) stats.captures++
  else if (geometry(game).neighbors[move.to].some(i=>game.board[i].length===1 && game.board[i][0]!==color)) stats.contested++
}

// Self-play tuned gain, rival denial, exposure and open space.
export const weights=[16,8,2,3]
const endWeights=[16,8,4,2]
function margin(points,seat) {
  let high=-Infinity
  for (let i=0;i<points.length;i++) if (i!==seat) high=Math.max(high,points[i])
  return points[seat]-high
}

function outcome(game,seat) {
  const points=scores(game)
  const lead=margin(points,seat)
  if (game.over) return (lead>0?100000:lead===0?40000:-100000)+lead
  return lead*14+points[seat]*7-(game.eliminated.has(game.seats[seat])?25:0)
}

// Add captures from different adjacent tokens produce an identical board.
function unique(legal) {
  const added=new Set()
  return legal.filter(m=>{
    if (m.capture!=='add') return true
    if (added.has(m.to)) return false
    added.add(m.to)
    return true
  })
}

// The first few available placements matter most. A player with no way
// to expand may still capture, but the resulting stack cannot spread.
function routes(count) {
  return count?50+6*count+10*Math.min(3,count):0
}

// Split contested cells between the closest seats. Only the scoring neighbors
// directly change our score, but we also need room to avoid being boxed in.
const shareTables=new Map()
function territoryShares(seats,me,left,right) {
  const key=(1<<seats)|me
  if (shareTables.has(key)) return shareTables.get(key)
  const shares=new Float64Array(1<<seats)
  for (let mask=1;mask<shares.length;mask++) {
    let count=0
    for (let m=mask;m;m&=m-1) count++
    shares[mask]=((mask&left?1:0)-(mask&right?1.25:0)+(mask&me?0.42:0))/count
  }
  shareTables.set(key,shares)
  return shares
}

// Flood the empty board outward from every movable token simultaneously.
// A bit per seat lets equally close players share territory without counting
// the same destination twice. A covered token can neither spread nor be crossed.
const reachWeight=[0,1,0.85,0.65,0.4]
function territory(game,seat=game.turn) {
  const {board,seats,eliminated}=game
  const {neighbors}=geometry(game)
  const n=seats.length, length=board.length
  const me=1<<seat, left=1<<((seat+1)%n), right=1<<((seat+n-1)%n)
  const cells=new Int16Array(length)
  for (let i=0;i<length;i++) {
    const cell=board[i]
    if (!cell.length) continue
    cells[i]=cell.length===1 && !game.blocks?.has(i) && !eliminated.has(cell[0]) ? 1<<seats.indexOf(cell[0]) : -1
  }
  const owner=new Int16Array(length),distance=new Uint8Array(length),queue=new Uint32Array(length)
  const shares=territoryShares(n,me,left,right)
  // Only empty neighbors are expansion routes. Capturing a single instead
  // creates a permanent wall, and Move also vacates the source square.
  function evaluate(move) {
    owner.set(cells)
    if (move) {
      owner[move.to]=move.capture?-1:me
      if (move.capture==='move') owner[move.from]=0
    }
    let end=0,own=0,positive=0,negative=0,area=0
    distance.fill(0)
    for (let i=0;i<length;i++) if (owner[i]>0) queue[end++]=i
    for (let at=0;at<end;at++) {
      const i=queue[at],d=distance[i],mask=owner[i]
      if (d) {
        area+=shares[mask]*reachWeight[d]
        if (d===1) {
          if (mask&left) positive++
          if (mask&right) negative++
          if (mask&me) own++
        }
        if (d===reachWeight.length-1) continue
      }
      for (const j of neighbors[i]) {
        if (!owner[j]) {
          owner[j]=mask
          distance[j]=d+1
          queue[end++]=j
        } else if (distance[j]===d+1) owner[j]|=mask
      }
    }
    const score=routes(positive)-1.25*routes(negative)+0.52*routes(own)+area*5
    return {score,negative}
  }
  const before=evaluate()
  return {
    score:before.score,
    change(move) {
      const after=evaluate(move)
      // When either move seals a pocket, keep an extra live token on the
      // board rather than spending the opening turn on a single capture.
      const seal=!move.capture && before.negative>0 && after.negative===0
      return after.score-before.score+(seal?36:0)
    }
  }
}

// Expanding edges cannot serve as walls. Estimate how close a placement
// gets to a scoring capture using grid distance to an unlocked right token.
function captureDistance(game,cells,right) {
  const targets=[]
  game.board.forEach((stack,i)=>{
    if (stack.length===1 && stack[0]===right) targets.push(cells[i])
  })
  if (!targets.length) return null
  return to=>{
    const {q,r}=cells[to]
    let nearest=Infinity
    for (const cell of targets) {
      const x=q-cell.q,y=r-cell.r
      const steps=game.shape==='honeycomb'?Math.max(Math.abs(x),Math.abs(y),Math.abs(x+y)):
        game.diagonals?Math.max(Math.abs(x),Math.abs(y)):Math.abs(x)+Math.abs(y)
      nearest=Math.min(nearest,steps)
    }
    return nearest
  }
}

// A power is a different decision from a capture. Clean the top color
// that costs us points. Relocate a rival away from open space, or free
// an ally. Hidden diamonds all get the same value.
function gemValue(game,index) {
  if (!game.diamonds?.has(index)) return 0
  if (game.diamondVersion<8 || game.mining.endsWith('-hidden')) return 20
  const power=game.diamonds.get(index)
  return {skip:-35,again:30,clean:24,block:18,shift:20,shield:21,grow:6}[power]
}

function rankPower(game,legal) {
  const {board,seats,turn}=game
  const left=seats[(turn+1)%seats.length],right=seats[(turn+seats.length-1)%seats.length]
  const {neighbors}=geometry(game)
  const space=neighbors.map(ns=>ns.filter(i=>!board[i].length).length)
  return legal.map(move=>{
    if (move.capture==='block') {
      const color=board[move.to][0]
      const value=color===right?35:color===left?-35:0
      return {move,value:value+space[move.to]}
    }
    if (move.capture==='clean') {
      const color=board[move.to].at(-1)
      const value=color===right?40:color===left?-40:color===seats[turn]?-10:0
      return {move,value:value+(board[move.to].length===2?1:0)}
    }
    const color=board[move.from][0]
    if (!game.legacyDiamonds && board[move.to].length) {
      // Stacking hides the target's score and immobilizes the source.
      const target=board[move.to][0]
      const gain=target===right?40:target===left?-40:0
      const trap=color===right?8:color===left?-8:color===seats[turn]?-12:0
      return {move,value:gain+trap}
    }
    const weight=color===right?-2:color===left || color===seats[turn]?1:0
    const delta=space[move.to]-space[move.from]
    return {move,value:delta*weight+(game.legacyDiamonds?(game.diamonds.has(move.to)?16:0):gemValue(game,move.to))}
  }).sort((a,b)=>b.value-a.value)
}

function rank(game,legal,random,tuning,forecast=false) {
  if (game.power==='clean' || game.power==='shift' || game.power==='block') return rankPower(game,legal)
  const {board,seats,turn,botLevel,target}=game
  const n=seats.length,me=seats[turn],left=(turn+1)%n,right=(turn+n-1)%n
  const style=personalities[me]??{}
  const basic=botLevel==='basic'
  const [gain,deny,defense,area]=tuning
  const points=scores(game),lead=margin(points,turn)
  const {neighbors,cells}=geometry(game)
  const habits=game.habits?.[me]
  const appetite=forecast && habits?(habits.captures*2+habits.contested+1)/(habits.turns+2):0.5
  let singles=0,empty=0
  for (const cell of board) {
    if (!cell.length) empty++
    else if (cell.length===1 && cell[0]===me) singles++
  }
  const late=empty<=Math.max(4,n) || (target>0 && Math.max(...points)>=target-2)
  // Forecasts use the acting seat’s scoring neighbors, just like real turns.
  const influence=(game.bounds && target) || late?null:territory(game)
  const distance=game.bounds && target?captureDistance(game,cells,seats[right]):null
  const early=Math.min(1,empty/board.length*1.6)
  const candidates=unique(legal).map(move=>{
    const victim=board[move.to][0]
    const changes=points.slice()
    function change(i,amount) {
      changes[(i+n-1)%n]+=amount
      changes[(i+1)%n]-=amount
    }
    if (move.capture!=='move') change(turn,1)
    if (victim) change(seats.indexOf(victim),-1)
    const diff=changes[turn]-points[turn],swing=margin(changes,turn)-lead
    const ends=(empty===1 && !victim) || (target && Math.max(...changes)>=target)
    let space=addedNeighborCount(game,neighbors[move.to]),enemy=0,friends=0,allies=0,threat=0,pressure=0,prey=0
    for (const i of neighbors[move.to]) {
      const cell=board[i]
      if (!cell.length) { space++;continue }
      if (cell.length!==1 || i===move.from) continue
      const color=cell[0]
      if (color===me) { friends++;continue }
      if (game.eliminated.has(color)) continue
      enemy++
      if (color===seats[left]) allies++
      if (color===seats[right]) prey++
      const stats=game.habits?.[color]
      const aggressive=stats?(stats.captures*2+stats.contested+1)/(stats.turns+2):0.5
      pressure+=aggressive
      if (color===seats[left]) threat+=1+aggressive
    }
    const exposed=victim?0:pressure+threat
    const last=move.capture==='move' && singles===1
    const danger=lead>=2?1.5:lead<0?0.8:1
    const variance=(style.risk??0)*(lead<0?1.6:lead>1?0.5:1)
    let value=diff*(gain+(style.profit??0)) + (swing-diff)*(basic?2:deny)
    value+=(style.hunt??0)*(victim?(victim===seats[left]?0:1.4):enemy*0.3)
    value+=(style.guard??0)*(friends+allies-exposed-(victim===seats[left]?3:0))
    value+=(style.block??0)*(enemy+(victim?1:0))
    value+=(style.space??0)*(space-friends)
    value+=(style.plan??0)*(space+Math.min(2,enemy)-exposed)
    if (game.bounds && target && victim===seats[right]) value+=10
    if (distance && !victim) {
      // Multiple adjacent targets give us a second chance if one is
      // covered. Avoid offering the left neighbor a free scoring capture.
      const steps=distance(move.to)
      value+=steps===1?6*Math.min(3,prey):-Math.min(16,4*(steps-2))
      value-=threat*6
    }
    if (!basic) {
      value+=(game.bounds && target?0:space*area)-defense*exposed*danger
      if (botLevel==='advanced') {
        // Keep live anchors rather than spending them on neutral trades.
        // Preserve the positive neighbor and pressure the negative neighbor.
        if (victim) {
          if (victim===seats[left]) value-=15
          if (move.capture==='move') value-=singles<=2?18:4
        } else {
          value+=Math.min(space,4)*2 + prey*3 + (singles<3?9:0) - threat*3
        }
      }
      if (last) value-=40
      if (victim===seats[right]) value+=3
      if (late) value+=swing*7
      if (!victim && threat && target && changes[left]===target-1) value-=60
    }
    if (influence) {
      value+=influence.change(move)*early
      if (victim) value-=empty/board.length*14
    }
    if (forecast) value+=(appetite-0.5)*(victim?20:enemy*3)
    else value+=(random()-0.5)*((basic?22:botLevel==='medium'?13:2)+variance*2)
    value+=gemValue(game,move.to)
    // A direct win takes precedence even for the most adventurous personality.
    if (ends) value=outcome(simulate(game,move),turn)
    return {move,value}
  })
  return candidates.sort((a,b)=>b.value-a.value)
}

// A bounded multiplayer endgame search. Each seat maximizes its own outcome.
// A node budget keeps even a seven-player Choose board affordable on phones.
function endgame(game,depth,budget) {
  if (game.over || !depth || budget.left<=0) return game
  const seat=game.turn
  const candidates=rank(game,moves(game),null,endWeights,true)
  let best=-Infinity,chosen=game
  for (const {move} of candidates.slice(0,4)) {
    if (--budget.left<0) break
    const result=endgame(simulate(game,move),depth-1,budget)
    const value=outcome(result,seat)
    if (value>best) {best=value;chosen=result}
  }
  return chosen
}

export function chooseBot(game,random=Math.random,tuning=weights) {
  if (game.power==='clean' || game.power==='shift' || game.power==='block') return rankPower(game,moves(game))[0]?.move??null
  if (game.botLevel==='novice') return botMove({...game,botLevel:'medium'},random)
  const legal=moves(game)
  if (!legal.length) return null
  if (game.botLevel==='classic') return simpleMove(game,legal,random)
  // Search only information visible on the board. In particular, a
  // simulated move must not reveal a gray gem or predict a future drop.
  if (game.diamondVersion>=8) {
    const diamonds=game.mining.endsWith('-hidden')
      ? new Map(Array.from(game.diamonds.keys(),i=>[i,null])) : game.diamonds
    game={...game,diamonds,nextDrop:Infinity}
  }
  const ranked=rank(game,legal,random,tuning)
  const first=ranked[0]
  if (first.value>=40000 || ranked.length===1) return first.move
  if (game.botLevel==='basic') {
    const safe=ranked.filter(c=>c.value>-40000)
    if (safe.length && random()<0.14) {
      const close=safe.filter(c=>first.value-c.value<12)
      return close[Math.floor(random()*close.length)].move
    }
    return first.move
  }
  const advanced=game.botLevel==='advanced'
  const seat=game.turn,style=personalities[game.seats[seat]]??{}
  const empty=game.board.filter(c=>!c.length).length
  const late=advanced && (empty<=4 ||
    (game.target && Math.max(...scores(game))>=game.target-1))
  const depth=advanced?(style.plan?4:2):1
  const early=advanced && !(game.bounds && game.target) && !late?Math.min(1,empty/game.board.length*1.6):0
  const position=early?territory(game,seat).score:0
  let best=-Infinity,chosen=first.move
  for (const {move,value} of ranked.slice(0,advanced?6:3)) {
    let child=simulate(game,move)
    if (child.over && margin(scores(child),seat)>0) return move
    if (late) child=endgame(child,3,{left:16})
    else for (let i=0;i<depth && !child.over;i++) {
      const reply=rank(child,moves(child),null,tuning,true)[0]
      if (!reply) break
      child=simulate(child,reply.move)
    }
    const projected=outcome(child,seat)
    // Check whether the corridor still exists after the predicted replies.
    const lasting=early && !child.over ? (territory(child,seat).score-position)*early : 0
    const total=child.over?projected:value+projected*(advanced?0.38:0.24)+lasting*0.55
    if (total>best) {best=total;chosen=move}
  }
  return chosen
}
