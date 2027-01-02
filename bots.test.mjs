import test from 'node:test'
import assert from 'node:assert/strict'
import {start,geometry,addedNeighborCount,moves,act,simulate,colors,botLevels,trainedLevels,scores} from './public/game.js'
import {chooseBot,personalities,observeMove} from './public/bots.js'
import {avatar} from './public/portraits.js'
import {roomDefaults,shuffled,replay} from './public/spark.js'
import {soloTurn} from './public/solo.js'

test('seven unique identities and shuffled color choices leave the canonical palette untouched',()=>{
  const original=colors.slice()
  assert.equal(roomDefaults.botLevel,'basic')
  assert.equal(new Set(colors.map(c=>personalities[c].role)).size,7)
  assert.equal(new Set(colors.map(c=>avatar(c,'white'))).size,7)
  assert.notDeepEqual(shuffled(colors,()=>0),original)
  assert.deepEqual(colors,original)
})

const doc={version:6,started:true,players:[{uid:'a'}],picks:{a:'Gold'},capacity:4,hidden:false,
  seed:400,botLevel:'advanced',captureMode:'choose',log:[]}

test('legacy seed and 12 original bot events reproduce the pre-upgrade board',()=>{
  const log=['auto',...Array(12).fill('bot')].map(kind=>({uid:'a',kind,rules:7,...(kind==='auto'?{enabled:true}:{})}))
  const g=replay({...doc,log}).game
  assert.deepEqual(g.seats,['Gold','Coral','Mint','Violet'])
  assert.deepEqual(g.board.flatMap((x,i)=>x.length?[[i,x[0]]]:[]),
    [[11,'Gold'],[19,'Gold'],[21,'Violet'],[26,'Gold'],[30,'Violet'],[35,'Mint'],[36,'Mint'],
      [38,'Violet'],[42,'Mint'],[52,'Coral'],[53,'Coral'],[54,'Coral']])
})

test('all available colors appear as bots, with a stable roster within a room',()=>{
  const seen=new Set()
  for (let seed=0;seed<100;seed++) {
    const sample={...doc,seed,botVersion:1,capacity:3}
    const first=replay(sample).game.bots
    assert.deepEqual(replay({...sample,round:1}).game.bots,first)
    for(const c of first) seen.add(c)
  }
  assert.deepEqual(seen,new Set(colors.filter(c=>c!=='Gold')))
})

test('new saves store and replay the actual bot choice, even if heuristics change',async()=>{
  const send=(saved,action,fields)=>soloTurn('a','player',saved,{code:saved?.id,action,round:0,revision:saved?.doc.log.length,...fields})
  let saved=await send(null,'quick')
  saved=await send(saved,'move',{from:null,to:0})
  saved=await send(saved,'bot')
  const event=saved.doc.log.at(-1)
  assert.equal(event.kind,'bot')
  assert.equal(event.from,null)
  assert.ok(Number.isInteger(event.to))
  event.to=event.to===63?62:63
  assert.deepEqual(replay(saved.doc).game.board[event.to],['Mint'])
  assert.equal(replay(saved.doc).game.habits.Violet.turns,1)
  const reset=await send(saved,'restart')
  assert.equal(replay(reset.doc).game.habits,undefined)
})

for (const level of trainedLevels) test(level+' takes an immediate winning capture in every personality',()=>{
  for (const color of colors) {
    const seats=[color,...colors.filter(c=>c!==color).slice(0,2)]
    const game={...start(seats,false,()=>0,6,'move',level),seats,turn:0}
    game.board[0]=[color]
    game.board[1]=[seats[2]]
    for (let i=20;i<26;i++) game.board[i]=[seats[1]]
    const before=structuredClone(game)
    const move=chooseBot(game,()=>0.3)
    assert.equal(move.to,1)
    const result=simulate(game,move)
    assert.ok(result.over)
    assert.equal(scores(result)[0],6)
    assert.deepEqual(game,before)
  }
})

test('lookahead and memory do not mutate real moves and all variants finish legally',()=>{
  for (const shape of ['square','honeycomb']) for (const mode of ['move','add','choose']) {
    const game=start(colors,true,()=>0.42,0,mode,'advanced',false,shape,6)
    while(!game.over) {
      const before=structuredClone(game)
      const choice=chooseBot(game,()=>0.65)
      assert.deepEqual(game,before)
      assert.ok(moves(game).some(m=>m.from===choice.from && m.to===choice.to && m.capture===choice.capture))
      observeMove(game,choice)
      const next=simulate(game,choice)
      assert.ok(act(game,choice.from,choice.to,choice))
      assert.deepEqual(game,next)
      assert.ok(game.turns<=3*game.board.length)
    }
  }
})

// Positions use the scoring ring, not fixed colors. The symbols M, L and R
// mean our seat, the positive left neighbor and the negative right neighbor.
function position(rows,me,level,shape='square',diagonals=true,mode='add') {
  const seats=[me,...colors.filter(c=>c!==me).slice(0,2)]
  const board=rows.join('').split('').map(cell=>{
    if (cell==='.') return []
    if (cell==='#') return [seats[2],me]
    return [seats['MLR'.indexOf(cell)]]
  })
  return {...start(seats,false,()=>0,0,mode,level,diagonals,shape,6),board,turn:0,seats}
}
function exits(game,turn) {
  return moves({...game,turn}).filter(move=>move.from===null).map(move=>move.to)
}
for (const level of trainedLevels) {
  test(level+' blocks the last right exit before capturing, but preserves the identical left exit',()=>{
    for (const me of colors) for (const [shape,diagonals] of [['square',true],['square',false],['honeycomb',false]]) {
      const trap=position(['RR....','MMM...','......','......','......','.....L'],me,level,shape,diagonals)
      const free=position(['LL....','MMM...','......','......','......','.....R'],me,level,shape,diagonals)
      assert.deepEqual(exits(trap,2),[2])
      assert.ok(moves(trap).some(move=>move.capture==='add'))
      for(const roll of [0.01,0.5,0.95]) {
        const block=chooseBot(trap,()=>roll)
        assert.deepEqual(block,{from:null,to:2})
        assert.deepEqual(exits(simulate(trap,block),2),[])
        const other=chooseBot(free,()=>roll)
        assert.deepEqual(exits(simulate(free,other),1),[2])
      }
    }
  })

  test(level+' vacates the left player’s blocked exit instead of adding a stack from the same source',()=>{
    for (const me of colors) {
      const game=position(['L#....','MR....','M.....','M.....','......','......'],me,level,'square',false,'choose')
      const add=moves(game).find(m=>m.capture==='add' && m.to===7)
      assert.deepEqual(exits(simulate(game,add),1),[])
      const move=chooseBot(game,()=>0.5)
      assert.deepEqual(move,{from:6,to:7,capture:'move'})
      assert.deepEqual(exits(simulate(game,move),1),[6])
    }
  })

  test(level+' advances toward the right opponent before contact is possible',()=>{
    for(const me of colors) {
      const game=position(['R.....','......','...M..','......','......','.....L'],me,level)
      const reversed=position(['L.....','......','...M..','......','......','.....R'],me,level)
      assert.equal(chooseBot(game,()=>0.5).to,8)
      assert.equal(chooseBot(reversed,()=>0.5).to,22)
    }
  })
}

test('growing edges expose the same exits that the simulated placement creates',()=>{
  for (const [shape,diagonals] of [['square',true],['square',false],['honeycomb',false]]) {
    const game=start(colors.slice(0,3),false,()=>0,9,'add','novice',diagonals,shape)
    game.board[11]=[game.seats[game.turn]]
    const {neighbors,cells}=geometry(game)
    for (const move of moves(game).filter(m=>cells[m.to].border)) {
      const near=neighbors[move.to]
      const after=simulate(game,move)
      assert.equal(near.length+addedNeighborCount(game,near),geometry(after).neighbors[after.lastMove.to].length)
    }
    assert.equal(addedNeighborCount({...game,bounds:undefined},neighbors[0]),0)
  }
})

for (const level of trainedLevels) {
  test(level+' pursues scoring captures on expanding boards for every personality',()=>{
    for (const me of colors) for (const [shape,diagonals] of [['square',true],['square',false],['honeycomb',false]]) {
      const seats=[me,...colors.filter(c=>c!==me).slice(0,2)]
      const g={...start(seats,false,()=>0,9,'add',level,diagonals,shape),turn:0,seats}
      g.board[44]=[me]
      g.board[88]=[seats[1]]
      g.board[14]=[seats[2]]
      // Only advancing one row brings the right neighbor within two steps.
      assert.equal(Math.floor(chooseBot(g,()=>0.5).to/10),3)
      g.board[44]=g.board[14]=[]
      for (const i of [21,22,23]) g.board[i]=[me]
      for (const i of [11,12]) g.board[i]=[seats[2]]
      const move=chooseBot(g,()=>0.5)
      assert.equal(move.capture,'add')
      assert.equal(scores(simulate(g,move))[0],scores(g)[0]+1)
    }
  })

  test(level+' still pins against real edges in older fixed Points rooms',()=>{
    const game=position(['RR....','MMM...','......','......','......','.....L'],'Gold',level)
    game.target=9
    assert.deepEqual(chooseBot(game,()=>0.5),{from:null,to:2})
  })
}

test('career score bands and lowest human set the common starting level',async()=>{
  const {startingLevel,levelsFor}=await import('./public/bots.js')
  assert.deepEqual([-200,-1,0,1,99,100,101,199,200,201,10000].map(startingLevel),[1,1,1,1,1,2,2,2,3,3,3])
  for (const points of [[300,99,200],[300,199,200],[200,300,400]]) {
    const players=points.map((score,i)=>({uid:'abc'[i],level:startingLevel(score)}))
    const {game}=replay({...doc,botVersion:1,players,capacity:7,picks:{a:'Gold',b:'Pink',c:'Blue'}})
    const opening=startingLevel(Math.min(...points))
    assert.deepEqual(Object.values(levelsFor(game,[],0)),Array(4).fill(opening))
  }
})

test('saved rooms retain their original opening levels, including levels 4 and 5',async()=>{
  const {levelsFor}=await import('./public/bots.js')
  for (const [i,expected] of botLevels.entries()) {
    const players=[{uid:'a',level:5},{uid:'b',level:i+1},{uid:'c',level:5}]
    const {game}=replay({...doc,botVersion:1,players,capacity:7,picks:{a:'Gold',b:'Pink',c:'Blue'}})
    assert.equal(game.botLevel,expected)
    assert.deepEqual(Object.values(levelsFor(game,[],0)),Array(4).fill(i+1))
  }
})

test('levels follow cumulative room points by color, once per round, including ties and limits',async()=>{
  const {levelsFor}=await import('./public/bots.js')
  const game={botLevel:'basic',bots:new Set(['Blue','Gold','Lime'])}
  const history=[[-5,5,0],[1,-1,0],[1,-1,0],[3,-3,0],[1,-1,0]].map(([Blue,Gold,Lime],round)=>({round,result:{Blue,Gold,Lime}}))
  const expected=[[3,3,3],[4,2,3],[5,1,3],[5,1,3],[5,1,3],[4,2,3]]
  for (const [round,[Blue,Gold,Lime]] of expected.entries()) {
    assert.deepEqual(levelsFor(game,history,round),{Blue,Gold,Lime})
  }
})

test('classic takes a favorable capture and never samples an inferior move',()=>{
  const game=position(['......','......','..RM..','...L..','......','......'],'Gold','classic')
  for (const roll of [0,0.3,0.85,0.9999]) assert.equal(chooseBot(game,()=>roll).to,14)
})

test('introductory bots use the original simple and one-ply policies',async()=>{
  const {botMove,randomMove}=await import('./public/game.js')
  const game=start(colors.slice(0,3),false,()=>0.3)
  for (let i=0;i<20 && !game.over;i++) {
    const draw=()=>0.65
    const move=randomMove(game,draw)
    assert.deepEqual(chooseBot({...game,botLevel:'classic'},draw),botMove({...game,botLevel:'basic'},draw))
    assert.deepEqual(chooseBot({...game,botLevel:'novice'},draw),botMove({...game,botLevel:'medium'},draw))
    act(game,move.from,move.to,move)
  }
})

for (const version of [6,7,8,9,10,11,12,13,14,15]) test('all bot levels replay diamond actions in version '+version,()=>{
  const powers=new Set()
  for (const [i,botLevel] of botLevels.entries()) {
    const saved={...doc,botVersion:1,botLevel,seed:100+i,shape:i%2?'honeycomb':'square',
      version,mining:i%2?'gradual-hidden':version>=7?'gradual':'batch',log:[{rules:7,uid:'a',kind:'auto',enabled:true}]}
    let state=replay(saved).game
    while (!state.over && saved.log.length<(version>=8?500:180)) {
      if (state.lastMove?.bonus) powers.add(state.lastMove.bonus)
      const move=chooseBot(state,()=>.42)
      assert.ok(move)
      assert.ok(act(state,move.from,move.to,{capture:move.capture}))
      saved.log.push({uid:'a',kind:'bot',rules:7,...move})
      const restored=replay(saved).game
      assert.deepEqual(restored.board,state.board)
      assert.deepEqual(restored.diamonds,state.diamonds)
      for (const key of ['shields','shieldTurns','growthDrops','blocks','skips','bounds','powerLeft','dropCounts','lastDrop']) {
        assert.deepEqual(restored[key],state[key])
      }
      assert.equal(restored.power,state.power)
      assert.equal(restored.turn,state.turn)
      assert.equal(restored.over,state.over)
      state=restored
    }
    assert.ok(state.over)
    assert.equal(scores(state).reduce((a,b)=>a+b),0)
  }
  const expected=['again','clean','shift']
  if (version>=7) expected.push('shield')
  if (version>=8) expected.push('grow','block','skip')
  assert.deepEqual(powers,new Set(expected))
})

test('bot forecasts cannot distinguish gray diamond powers',()=>{
  const g=replay({...doc,version:8,botVersion:1,mining:'gradual-hidden'}).game
  const [a,b,c]=g.seats
  g.board[0]=[a]
  g.board[7]=[b]
  g.board[63]=[c]
  g.turn=0
  const choices=[]
  for (const power of ['skip','shield','shift','grow','again','clean','block']) {
    g.diamonds.set(1,power)
    const move=chooseBot(g,()=>0.5)
    assert.ok(move)
    assert.equal(g.diamonds.get(1),power)
    choices.push(move)
  }
  for (const move of choices) assert.deepEqual(move,choices[0])
})
