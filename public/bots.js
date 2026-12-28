import {geometry,moves,scores,simulate} from './game.js?v=24'

// Preferences influence tradeoffs at all three strengths. No private player data.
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

function rank(game,legal,random,tuning,forecast=false) {
  const {board,seats,turn,botLevel,target}=game
  const n=seats.length,me=seats[turn],left=(turn+1)%n,right=(turn+n-1)%n
  const style=personalities[me]??{}
  const basic=botLevel==='basic'
  const [gain,deny,defense,area]=tuning
  const points=scores(game),lead=margin(points,turn)
  const neighbors=geometry(game).neighbors
  const habits=game.habits?.[me]
  const appetite=forecast && habits?(habits.captures*2+habits.contested+1)/(habits.turns+2):0.5
  let singles=0,empty=0
  for (const cell of board) {
    if (!cell.length) empty++
    else if (cell.length===1 && cell[0]===me) singles++
  }
  const late=empty<=Math.max(4,n) || (target>0 && Math.max(...points)>=target-2)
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
    let space=0,enemy=0,friends=0,allies=0,threat=0,pressure=0,prey=0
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
    if (!basic) {
      value+=space*area-defense*exposed*danger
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
    if (forecast) value+=(appetite-0.5)*(victim?20:enemy*3)
    else value+=(random()-0.5)*((basic?22:botLevel==='medium'?13:2)+variance*2)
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
  const legal=moves(game)
  if (!legal.length) return null
  const ranked=rank(game,legal,random,tuning)
  const first=ranked[0]
  if (first.value>=40000 || ranked.length===1) return first.move
  if (game.botLevel==='basic') {
    const safe=ranked.filter(c=>c.value>-40000)
    if (safe.length && random()<0.14) return safe[Math.floor(random()*safe.length)].move
    return first.move
  }
  const advanced=game.botLevel==='advanced'
  const seat=game.turn,style=personalities[game.seats[seat]]??{}
  const late=advanced && (game.board.filter(c=>!c.length).length<=4 ||
    (game.target && Math.max(...scores(game))>=game.target-1))
  const depth=advanced?(style.plan?4:2):1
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
    const total=child.over?projected:value+projected*(advanced?0.38:0.24)
    if (total>best) {best=total;chosen=move}
  }
  return chosen
}
