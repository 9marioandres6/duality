// Pass a local bots.js from a previous release next to its matching game.js.
// Every initial position is played twice, exchanging the engines in every seat.
import {pathToFileURL} from 'node:url'
import {start,act,scores,colors,moves,botLevels} from '../public/game.js'
import {chooseBot,observeMove} from '../public/bots.js'

const [path,count='300',seed='355681',level='advanced']=process.argv.slice(2)
if (!path || !Number.isSafeInteger(+count) || +count<1 || !botLevels.includes(level))
  throw Error('Usage: node tools/compare-bots.mjs path/to/previous/bots.js [pairs] [seed] [level]')
const {chooseBot:previous}=await import(pathToFileURL(path))
function rng(state) {
  return ()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296}
}
const random=rng(+seed)
const results=['previous','current'].map(engine=>({engine,seats:0,wins:0,openings:0,exitDifference:0}))
for (let i=0;i<+count;i++) {
  const initial=Math.floor(random()*4294967296)
  const n=3+i%5, size=[6,8,10][Math.floor(i/5)%3]
  const capture=['move','add','choose'][Math.floor(i/2)%3]
  const shape=i%2?'square':'honeycomb'
  const target=i%7<4?0:[6,9,12,15][Math.floor(i/7)%4]
  for(const flip of [0,1]) {
    const roll=rng(initial)
    const picks=colors.slice()
    for(let j=6;j>0;j--) {
      const k=Math.floor(roll()*(j+1))
      ;[picks[j],picks[k]]=[picks[k],picks[j]]
    }
    // Keep the original fixed boards and turn bounds for reproducible comparisons.
    const g=start(picks.slice(0,n),false,roll,target,capture,level,i%4!==1,shape,size,false)
    const streams=g.seats.map(()=>rng(Math.floor(roll()*4294967296)))
    const engines=g.seats.map((_,j)=>Number((j+i)%n<Math.ceil(n/2))^flip)
    while(!g.over){
      const choose=engines[g.turn]?chooseBot:previous
      const move=choose(g,streams[g.turn])
      observeMove(g,move)
      if(!act(g,move.from,move.to,move) || g.turns>3*size*size) throw Error('Invalid turn')
      // Count distinct empty destinations. Captures lock a cell and do not
      // create a new anchor. Exclude games already over at the checkpoint.
      if(g.turns===n*3 && !g.over){
        const exits=g.seats.map((_,turn)=>moves({...g,turn}).filter(m=>m.from===null).length)
        engines.forEach((engine,j)=>{
          results[engine].exitDifference+=exits[(j+1)%n]-exits[(j+n-1)%n]
          results[engine].openings++
        })
      }
    }
    const values=scores(g),top=Math.max(...values),winners=values.filter(v=>v===top).length
    engines.forEach((engine,j)=>{
      results[engine].seats++
      if (values[j]===top) results[engine].wins+=1/winners
    })
  }
}
console.log({games:2*count,seed,level})
console.table(results.map(({engine,seats,wins,exitDifference,openings})=>({
  engine,seats,wins,winShare:wins/(2*count),meanLeftMinusRight:exitDifference/openings
})))
