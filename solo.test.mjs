import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {botLevels} from './public/game.js'
import {soloTurn,isSolo} from './public/solo.js'
import {automatic,replay,finalScores,standings,roomCards} from './public/spark.js'

const player='local-player'
function client(){
  let record
  const state=()=>replay(record.doc)
  async function send(action,fields={}) {
    const data={action,code:record?.id,revision:record?.doc.log.length,round:record?.doc.round??0,...fields}
    record=await soloTurn(player,'you',structuredClone(record),data)
    return record
  }
  return {state,send}
}

test('solo quick start, saved moves, stale tabs, pause, restart and identity isolation',async()=>{
  const {send,state}=client()
  const first=await send('quick')
  assert.ok(isSolo(first.id))
  assert.ok(!isSolo(first.id.slice(5)))
  assert.equal(state().room.botLevel,'basic')
  assert.equal(state().game.bots.size,2)
  assert.equal(state().game.seats[state().game.turn],'Violet')
  const moved=await send('move',{from:null,to:0})
  assert.deepEqual(state().game.board[0],['Violet'])
  assert.ok(automatic(state().game))
  assert.deepEqual(await send('bot',{revision:0}),moved)
  const bot=await send('bot')
  assert.deepEqual(await send('bot',{revision:1}),bot)
  await assert.rejects(soloTurn('other','different',bot,{code:bot.id,action:'open'}),/unavailable/)
  await send('away')
  assert.ok(!automatic(state().game))
  await send('open')
  assert.ok(automatic(state().game))
  await send('restart')
  assert.deepEqual(state().game.board,replay(first.doc).game.board)
})

for(const [shape,capacity,captureMode,botLevel] of [['square',3,'move','basic'],['honeycomb',7,'choose','advanced'],['square',5,'add','medium']]) {
  test('saved solo '+shape+' with '+capacity+' seats keeps settings and counts completed rounds once',async()=>{
    const {send,state}=client()
    const settings={shape,capacity,captureMode,botLevel,size:6,diagonals:false,target:0,hidden:true}
    const initial=await send('create',{...settings,color:'Pink'})
    assert.equal(state().game.bots.size,capacity-1)
    await send('auto',{enabled:true})
    await send('away')
    let finished
    for(let i=0;i<110 && !state().game.over;i++) {
      assert.ok(automatic(state().game))
      finished=await send('bot')
    }
    const result=finalScores(state().game)
    assert.ok(result)
    await send('open')
    assert.equal((await send('leave')).id,initial.id)
    await send('open')
    const next=await send('again')
    for (const [key,value] of Object.entries(settings)) assert.equal(state().room[key],value)
    assert.equal(next.history.length,1)
    assert.deepEqual(next.history[0].result,result)
    assert.deepEqual(finalScores(replay(finished.doc).game),result)
    assert.equal(state().game.auto.size,0)
    assert.equal(standings(next.doc,state(),next.history,{},next.id,player).earned,result.Pink)
    await assert.rejects(send('bot',{round:0}),/Round changed/)
  })
}
test('local and online rooms are sorted together by activity',()=>{
  const rooms=new Map([['web',{game:{},totals:{},doc:{playedAt:{toMillis:()=>123}}}],
    ['solo-012345',{game:{},totals:{},doc:{playedAt:124}}]])
  assert.equal(roomCards(rooms,1).visible[0][0],'solo-012345')
  rooms.get('web').doc.playedAt={toMillis:()=>125}
  assert.equal(roomCards(rooms,1).visible[0][0],'web')
})

test('all versioned shell assets are available to the offline worker',async()=>{
  const worker=await readFile('public/sw.js','utf8')
  const sources=await Promise.all(['index.html','app.js','playback.js','tutorial.js','solo.js','spark.js','style.css','language.js'].map(path=>readFile('public/'+path,'utf8')))
  const version=worker.match(/\?v=(\d+)/)[1]
  for (const [,file,release] of sources.join('\n').matchAll(/([\w.]+)\?v=(\d+)/g)) {
    assert.ok(worker.includes("'"+file+"'"),file)
    assert.equal(release,version,file)
    await readFile('public/'+file)
  }
})

test('rematches record decisions from each adjusted level and restarts keep them',async()=>{
  const {levelsFor,chooseBot}=await import('./public/bots.js')
  const {send,state}=client()
  let record=await send('create',{color:'Gold',level:2,capacity:5,size:6})
  assert.equal(state().game.botLevel,'novice')
  for (let round=0;round<3;round++) {
    if (round) record=await send('again')
    const before=levelsFor(state().game,record.history,round)
    record=await send('restart')
    assert.deepEqual(levelsFor(state().game,record.history,round),before)
    record=await send('auto',{enabled:true})
    while (!state().game.over) {
      const {game,room}=state()
      const level=before[game.seats[game.turn]]
      if (level) game.botLevel=botLevels[level-1]
      let seed=record.doc.seed^Math.imul(round+1,22695477)^Math.imul(room.revision,2654435761)
      const move=chooseBot(game,()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296))
      record=await send('bot')
      assert.deepEqual(record.doc.log.at(-1),{uid:player,kind:'bot',rules:7,...move})
    }
  }
})

test('existing solo saves contribute once before and after archiving, including zero scores',async()=>{
  const {initialCheckpoint}=await import('./public/solo.js')
  const {careerScore}=await import('./public/spark.js')
  const {state,send}=client()
  await send('quick',{level:1})
  assert.equal(state().game.botLevel,'classic')
  let record=await send('auto',{enabled:true})
  while (!state().game.over) record=await send('bot')
  const score=finalScores(state().game).Violet
  const expected={id:'browser',score,rounds:1}
  assert.deepEqual(initialCheckpoint([record],player,'browser'),expected)
  const again=await send('again')
  assert.deepEqual(initialCheckpoint([again],player,'browser'),expected)
  assert.equal(initialCheckpoint([again],'someone-else','browser').score,0)
  const checkpoint={...expected,rounds:2,score:0}
  const performance={totalScore:10+score,solo:{browser:{rounds:1,score}}}
  assert.equal(careerScore(performance,expected),10+score)
  assert.equal(careerScore(performance,checkpoint),10)
  assert.equal(careerScore({totalScore:10,solo:{browser:checkpoint}},expected),10)
})

for (const shape of ['square','honeycomb']) test('solo Points uses a growing '+shape+' and saves the opening',async()=>{
  const {send,state}=client()
  await send('create',{shape,target:9,color:'Pink',size:6})
  assert.equal(state().room.expanding,true)
  assert.equal(state().room.size,10)
  assert.equal(state().game.board.length,100)
  while (automatic(state().game)) await send('bot')
  await assert.rejects(send('move',{from:null,to:0}),/Turn changed/)
  const saved=await send('away')
  await send('open')
  assert.deepEqual(state().game.board,replay(saved.doc).game.board)
  await send('restart')
  assert.equal(state().game.board.length,100)
})

test('new solo games reject opening levels above three while level three can still advance to five',async()=>{
  const {send,state}=client()
  for (const level of [4,5]) await assert.rejects(send('quick',{level}),/Invalid starting level/)
  await send('quick',{level:3})
  const {levelsFor}=await import('./public/bots.js')
  const {game}=state()
  const [up,down]=game.bots
  const history=[0,1].map(round=>({round,result:{[up]:-1,[down]:1}}))
  for (let round=0;round<=2;round++) {
    assert.deepEqual(levelsFor(game,history,round),{[up]:3+round,[down]:3-round})
  }
})

test('a public lobby handed to the offline engine stays private',async()=>{
  const {send}=client()
  const saved=await send('create',{color:'Coral',isPublic:true})
  assert.equal(saved.doc.isPublic,undefined)
})

test('regional defaults, localized titles and the direct tutorial',async()=>{
  const {deviceLanguage,gameName}=await import('./public/language.js')
  const {lines}=await import('./public/phrases.js')
  assert.equal(deviceLanguage(['en-US'],'America/Argentina/Buenos_Aires'),'es')
  assert.equal(deviceLanguage(['pt-BR'],'UTC'),'pt')
  assert.equal(deviceLanguage(['en-US'],'Asia/Tokyo'),'ja')
  assert.equal(deviceLanguage(['zh-Hant-TW'],'Asia/Taipei'),'zh')
  assert.equal(deviceLanguage(['ko-KR'],'Asia/Seoul'),'ko')
  assert.equal(deviceLanguage(['en-GB'],'Europe/London'),'en')
  assert.equal(gameName('en'),'Duality')
  assert.equal(gameName('es'),'Dualidad')
  assert.equal(gameName('fr'),'Dualité')
  assert.equal(gameName('ja'),'二元性')
  const html=await readFile(new URL('./public/index.html',import.meta.url),'utf8')
  assert.doesNotMatch(html,/id="(rules-menu|rules-options|read-rules|watch-tutorial|instructions|lesson-retry)"/)
  for (const line of lines.trim().split('\n')) assert.ok(line.split('|').every(x=>x.trim()))
})

test('solo diamond games use the new rules and reject obsolete batch settings',async()=>{
  const {send,state}=client()
  await assert.rejects(send('create',{color:'Blue',mining:'batch'}),/Invalid diamond settings/)
  const record=await send('create',{color:'Blue',mining:'gradual-hidden'})
  assert.equal(record.doc.version,15)
  assert.equal(state().game.legacyDiamonds,false)
  assert.equal(replay({...record.doc,version:6}).game.legacyDiamonds,true)
})

test('solo defaults start at Level 1, keep attempts and advance only on a top score',async()=>{
  for (const action of ['quick','create']) {
    const {send,state}=client()
    await send(action,action==='quick'?{}:{color:'Pink',tournament:true})
    assert.equal(state().room.stage,1)
    await send('auto',{enabled:true})
    for(let i=0;i<200 && !state().game.over;i++) await send('bot')
    const {game,room}=state()
    const results=finalScores(game)
    const won=results[room.players[0].color]===Math.max(...Object.values(results))
    const next=await send('again')
    assert.equal(next.history[0].stage,1)
    await send('open')
    assert.equal(state().room.round,1)
    assert.equal(state().room.stage,won?2:1)
    assert.equal(state().room.shape,won?'honeycomb':'square')
  }
  const {send,state}=client()
  await send('create',{color:'Pink',tournament:false})
  assert.equal(state().room.stage,undefined)
})

test('both score questions use distinct boards with fixed seats and exactly one correct option',async()=>{
  const {exampleGame,steps}=await import('./public/tutorial.js')
  const {scores}=await import('./public/game.js')
  const {lines}=await import('./public/phrases.js')
  const messages=new Set(lines.trim().split('\n').map(row=>row.split('|')[0]))
  assert.deepEqual(steps.map(s=>s.focus),['table','table','table','table','demo','capture','quiz'])
  for (const key of [...steps.map(s=>s.message),steps[5].after,'Congratulations!','Maybe next time…']) {
    assert.ok(messages.has(key),key)
  }
  const first=exampleGame()
  const questions=steps.filter(s=>s.options)
  assert.equal(questions.length,2)
  for (const [i,{options,rows}] of questions.entries()) {
    const g=exampleGame(rows)
    assert.deepEqual(g.seats,first.seats)
    assert.equal(g.board.length,36)
    if (i) assert.notDeepEqual(g.board,first.board)
    else assert.deepEqual(g.board,first.board)
    const counts=['Mint','Coral'].map(c=>g.board.filter(cell=>cell.at(-1)===c).length)
    assert.deepEqual(counts,i?[3,5]:[5,4])
    const score=scores(g)[0]
    assert.equal(score,i?-2:1)
    assert.equal(new Set(options).size,4)
    assert.equal(options.filter(n=>n===score).length,1)
  }
})

test('three laps of adjacent placements end in one legal Coral capture that forms a Violet stack',async()=>{
  const {demonstration,captureTarget,scoringChoices}=await import('./public/tutorial.js')
  const {scores,act}=await import('./public/game.js')
  const g=demonstration()
  const last=new Map()
  for (let i=1;i<=15;i++) {
    const frame=demonstration(i)
    const {to,color}=frame.lastMove
    if (last.has(color)) {
      const prior=last.get(color)
      const dx=Math.abs(to%6-prior%6)
      const dy=Math.abs(Math.floor(to/6)-Math.floor(prior/6))
      assert.equal(dx+dy,1)
    }
    last.set(color,to)
    assert.equal(frame.board.flat().length,i)
    assert.equal(frame.lastMove.color,g.seats[(i-1)%5])
    assert.equal(frame.board[frame.lastMove.to].length,1)
  }
  assert.deepEqual(g.board,demonstration(15).board)
  assert.equal(g.seats[g.turn],'Violet')
  assert.equal(scores(g)[0],0)
  const captures=[...scoringChoices(g).values()].filter(m=>m.capture)
  assert.deepEqual(captures.map(m=>m.to),[captureTarget])
  const move=captures[0]
  assert.ok(act(g,move.from,move.to,move))
  assert.deepEqual(g.board[captureTarget],['Coral','Violet'])
  assert.equal(scores(g)[0],1)
})

test('the scoring lesson offers every legal move and scores Coral, Minty and empty squares',async()=>{
  const {exampleGame,scoringChoices}=await import('./public/tutorial.js')
  const {scores,act}=await import('./public/game.js')
  const example=exampleGame()
  assert.equal(example.size,6)
  assert.equal(example.board.filter(c=>c.at(-1)==='Mint').length,5)
  assert.equal(example.board.filter(c=>c.at(-1)==='Coral').length,4)
  assert.equal(scores(example)[0],1)
  const targets=new Set()
  for (const [to,move] of scoringChoices(example)) {
    const g=exampleGame()
    const target=g.board[to][0]
    targets.add(target)
    assert.equal(move.capture,target?'add':undefined)
    assert.ok(act(g,move.from,to,move))
    assert.deepEqual(g.board[to],target?[target,'Violet']:['Violet'])
    assert.equal(scores(g)[0],target==='Mint'?0:target==='Coral'?2:1)
    assert.deepEqual(exampleGame(),example)
  }
  assert.deepEqual(targets,new Set(['Mint','Coral',undefined]))
  const {moves}=await import('./public/game.js')
  const choices=scoringChoices(example)
  assert.deepEqual(new Set(choices.keys()),new Set(moves(example).map(m=>m.to)))
  assert.ok(!choices.has(2)) // empty but too far from a free Violet token
})

test('Play now after the lesson starts an empty Level 1 with the same five seats',async()=>{
  const {exampleGame}=await import('./public/tutorial.js')
  for (const repeat of [false,true]) {
    const {state,send}=client()
    await send('quick',{tutorial:true,repeat})
    const {game,room}=state()
    assert.equal(room.stage,1)
    assert.equal(room.shape,'square')
    assert.equal(room.captureMode,'add')
    assert.equal(game.board.length,64)
    assert.ok(game.board.every(cell=>!cell.length))
    assert.equal(game.bots.size,4)
    assert.deepEqual(game.seats,exampleGame().seats)
    assert.equal(game.seats[game.turn],'Violet')
    assert.ok(!automatic(game))
  }
})
