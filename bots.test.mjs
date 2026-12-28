import test from 'node:test'
import assert from 'node:assert/strict'
import {start,moves,act,simulate,colors,botLevels,scores} from './public/game.js'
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
  assert.deepEqual(replay(saved.doc).game.board[event.to],['Coral'])
  assert.equal(replay(saved.doc).game.habits.Violet.turns,1)
  const reset=await send(saved,'restart')
  assert.equal(replay(reset.doc).game.habits,undefined)
})

for (const level of botLevels) test(level+' takes an immediate winning capture in every personality',()=>{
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
