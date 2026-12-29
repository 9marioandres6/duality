// Reproducible, browser-free self-play. No player data or Firebase connections.
import {start,act,scores,colors,botLevels} from '../public/game.js'
import {chooseBot,observeMove,weights} from '../public/bots.js'

function rng(seed) {
  let x=seed
  return ()=>{ x=(Math.imul(1664525,x)+1013904223)>>>0;return x/4294967296 }
}
const random=rng(Number(process.argv[3]??40526))
function match(index,seed,variants) {
  const roll=rng(seed)
  const picks=colors.slice()
  for(let i=6;i>0;i--) {
    const j=Math.floor(roll()*(i+1))
    ;[picks[i],picks[j]]=[picks[j],picks[i]]
  }
  const n=3+index%5, size=[6,6,6,8,10][Math.floor(index/5)%5]
  // Keep the original fixed boards and turn bounds for reproducible comparisons.
  const game=start(picks.slice(0,n),false,roll,[0,6,9,12,15][Math.floor(index/7)%5],
    ['move','add','choose'][index%3],'basic',index%4!==0,index%2?'square':'honeycomb',size,false)
  const lineup=game.seats.map((color,i)=>variants(i,color))
  const streams=game.seats.map(()=>rng(Math.floor(roll()*4294967296)))
  while (!game.over) {
    const {level,tuning}=lineup[game.turn]
    game.botLevel=level
    const move=chooseBot(game,streams[game.turn],tuning)
    observeMove(game,move)
    if(!act(game,move.from,move.to,move) || game.turns>3*size*size) throw Error(JSON.stringify({index,seed,move,turns:game.turns,size}))
  }
  const values=scores(game),top=Math.max(...values),winners=values.filter(v=>v===top).length
  return lineup.map((bot,i)=>({...bot,color:game.seats[i],points:values[i],win:values[i]===top?1/winners:0,expected:1/n}))
}

const stats=()=>({games:0,wins:0,expected:0,points:0})
function tally(sum,entry) {
  sum.games++;sum.wins+=entry.win;sum.points+=entry.points;sum.expected+=entry.expected
}
function trial(start,count,before,after) {
  const results=[stats(),stats()]
  for(let i=start;i<start+count;i++) {
    const seed=Math.floor(random()*4294967296)
    const level=i%6===0?'advanced':'medium'
    for(const flip of [0,1]) {
      const players=match(i,seed,j=>{
        const side=(j+flip)%2
        return {level,side,tuning:side?after:before}
      })
      for (const entry of players) tally(results[entry.side],entry)
    }
  }
  return results
}

if(process.argv[2]==='train') {
  const baseline=[16,8,4,2]
  let current=baseline
  for (let round=0;round<8;round++) {
    const candidate=current.slice()
    candidate[round%4]+=[4,3,2,1,-4,-3,-2,-1][round]
    const [a,b]=trial(100*round,100,current,candidate)
    if(b.wins>a.wins+1 || (b.wins>=a.wins && b.points>a.points)) current=candidate
    console.log({round,candidate,a,b,current})
  }
  console.log('Held out, original vs selected',current,trial(5000,300,baseline,current))
} else {
  const levels=botLevels
  const summary=Object.fromEntries([...levels,...colors].map(k=>[k,stats()]))
  const count=Number(process.argv[2]??300)
  for(let i=0;i<count;i++) {
    const seed=Math.floor(random()*4294967296)
    for(let offset=0;offset<levels.length;offset++){
      const players=match(i,seed,j=>({level:levels[(offset+j)%levels.length],tuning:weights}))
      for(const entry of players) {
        tally(summary[entry.level],entry)
        tally(summary[entry.color],entry)
      }
    }
  }
  console.log({matches:count*levels.length,weights,summary})
}
