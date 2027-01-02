import {boardPlayback} from './public/playback.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import {roomDirectory,commands,replay,automatic,botDelay,nextStage,defaultName,guestName,cardSeats,roomCards,roomTotals,standings,finalScores,readRound,rematchRequester,retiredHexagon,removeRetiredRoom} from './public/spark.js'
import {audienceIds,postChat,isCommentOwner,chatBadge} from './public/community.js'
import {scores,moves,paused} from './public/game.js'

test('bot delay drops by 200 ms each round until it reaches 400 ms',()=>{
  assert.deepEqual([0,1,2,3,4,20].map(round=>botDelay(round)),[1000,800,600,400,400,400])
})

test('bots wait one second for powers and one more second before the next bot',()=>{
  for (const round of [0,1,2,3,5]) {
    assert.equal(botDelay(round,{forced:true}),1000)
    assert.equal(botDelay(round,{lastMove:{bot:true,used:'clean'}}),1000)
    assert.equal(botDelay(round,{lastMove:{bot:true,bonus:'shield'}}),2000)
    assert.equal(botDelay(round,{lastMove:{bonus:'shield'}}),botDelay(round))
    for (const bonus of ['shield','grow','skip']) {
      assert.equal(botDelay(round,{revealed:true,lastMove:{bonus,bot:true}}),1000)
    }
    for (const power of ['again','clean','shift','block']) {
      for (const forced of [false,true]) {
        assert.equal(botDelay(round,{forced,power}),1000)
        assert.equal(botDelay(round,{forced,power,revealed:true}),0)
        assert.equal(botDelay(round,{forced,lastMove:{bot:true,used:power}}),1000)
      }
    }
  }
})

// Minimal transactional adapter for offline tests. The same cases can run
// against the Firestore Web SDK with a local emulator.
function memory(){
  const data=new Map()
  const fs={
    doc:(_, ...path)=>path.join('/'),
    runTransaction:async (_,work)=>{
      const copy=structuredClone(data)
      const result=await work({
        get:key=>({data:()=>copy.get(key),exists:()=>copy.has(key)}),
        set:(key,value,options)=>copy.set(key,options?.merge?{...copy.get(key),...value}:value),
        update:(key,value)=>Object.assign(copy.get(key),value),
        delete:key=>copy.delete(key)
      })
      data.clear()
      for(const [key,value] of copy) data.set(key,value)
      return result
    }
  }
  return {fs,db:null,read:async (collection,id)=>data.get(collection+'/'+id)}
}

async function backend(){
  if(!process.env.FIRESTORE_EMULATOR_HOST) return memory()
  const [host,port]=process.env.FIRESTORE_EMULATOR_HOST.split(':')
  assert.equal(host,'127.0.0.1')
  const sdk=await import('firebase/app')
  const fs=await import('firebase/firestore')
  const projectId='demo-spark'
  const app=sdk.initializeApp({projectId},crypto.randomUUID())
  const db=fs.getFirestore(app)
  fs.connectFirestoreEmulator(db,host,Number(port))
  return {fs,db,read:async (collection,id)=>(await fs.getDoc(fs.doc(db,collection,id))).data(),
    close:()=>sdk.deleteApp(app)}
}

async function setup(t,count,captureMode,botLevel){
  const {fs,db,read,close}=await backend()
  if(close) t.after(close)
  const users=Array.from({length:count},()=>crypto.randomUUID().slice(0,8))
  const send=(uid,action,params={})=>commands(fs,db,uid)({action,...params})
  for(const uid of users) await send(uid,'register',{name:uid})
  await assert.rejects(send('another','register',{name:users[0]}),/taken/)
  const code=await send(users[0],'create',{capacity:4,color:'Violet',hidden:true,captureMode,botLevel})
  return {users,code,send,read,room:()=>read('sparkRooms',code)}
}

for(const level of ['basic','medium','advanced']) test(level+' bots keep the room level through replay, restart and rematch',async t=>{
  const {users:[a],code,send,room,read}=await setup(t,1,'choose',level)
  assert.equal(replay(await room()).room.botLevel,level)
  await send(a,'start',{code,botLevel:'other'})
  await send(a,'restart',{code,round:0,revision:0})
  assert.equal(replay(await room()).game.botLevel,level)
  const result=await finish(room,send,code,a)
  const doc=await room()
  assert.ok(doc.log.some(e=>e.kind==='bot'))
  assert.deepEqual(replay(structuredClone(doc)).game,result)
  if (level==='basic') {
    const legacy=structuredClone(doc)
    delete legacy.botLevel
    assert.deepEqual(replay(legacy).game,result)
  }
  await send(a,'again',{code,round:0})
  const next=await room()
  assert.equal(replay(next).game.botLevel,level)
  assert.deepEqual(readRound(next,await read('sparkRooms',code+'/rounds/0')).game,result)
})

for(const mode of ['move','add','choose']) test(mode+' captures survive reloads, archives and rematches',async t=>{
  const {users:[a,b,c,d],code,send,room,read}=await setup(t,4,mode)
  for(const [uid,color] of [[b,'Mint'],[c,'Gold'],[d,'Blue']]) {
    await send(uid,'join',{code,color,captureMode:'other'})
  }
  assert.equal(replay(await room()).room.captureMode,mode)
  await send(a,'start',{code})
  async function play(from,to,capture) {
    const {room:r,game}=replay(await room())
    const actor=r.players.find(p=>p.color===game.seats[game.turn]).uid
    return send(actor,'move',{code,round:0,revision:r.revision,from,to,capture})
  }
  for(const to of [0,2,4,6,1]) await play(null,to)
  const method=mode==='move'?'move':'add'
  await assert.rejects(play(2,1,mode==='choose'?undefined:mode==='move'?'add':'move'),/changed/)
  await play(2,1,method)
  const doc=await room()
  assert.equal(doc.log.at(-1).capture,method)
  const game=replay(doc).game
  assert.equal(game.board[2].length,method==='move'?0:1)
  assert.equal(game.board[1].length,2)
  if(mode==='move') {
    const legacy=structuredClone(doc)
    delete legacy.captureMode
    delete legacy.log.at(-1).capture
    assert.deepEqual(replay(legacy).game,game)
  }
  await play(null,5)
  await play(6,5,mode==='add'?'add':'move')
  assert.equal(replay(await room()).game.board[6].length,mode==='add'?1:0)
  const result=await finish(room,send,code,a)
  await send(a,'again',{code,round:0})
  const next=await room()
  assert.equal(replay(next).game.captureMode,mode)
  assert.deepEqual(readRound(next,await read('sparkRooms',code+'/rounds/0')).game,result)
})

test('join, locked settings, deterministic replay, stale moves and departures',async t=>{
  const {users,code,send,room,read}=await setup(t,5)
  const [a,b,c,d,e]=users
  await send(b,'join',{code,color:'Blue'})
  await send(a,'leave',{code})
  assert.equal(replay(await room()).game,null)
  assert.match(code,/^[0-9]{6}$/)
  await assert.rejects(send(c,'join',{code,color:'Blue'}),/taken/)
  for(const [i,uid] of [c,d,e].entries()) await send(uid,'join',{code,color:['Gold','Mint','Pink'][i],hidden:false})
  await assert.rejects(send(c,'start',{code}),/host/)
  assert.equal(replay(await room()).game,null)
  await send(b,'start',{code})
  const doc=await room()
  assert.equal(doc.hidden,true)
  assert.deepEqual(replay(doc),replay(structuredClone(doc)))
  const {game,room:r}=replay(doc)
  const actor=r.players.find(p=>p.color===game.seats[game.turn]).uid
  const params={code,round:0,revision:0,from:null,to:0}
  await assert.rejects(send(actor===b?c:b,'move',params),/changed/)
  await send(actor,'move',params)
  await assert.rejects(send(actor,'move',params),/changed/)
  await send(b,'away',{code,round:0})
  const left=replay(await room()).game
  assert.equal(left.seats.length,4)
  assert.ok(left.away.has('Blue'))
  await send(b,'back',{code,round:0})
  assert.equal(replay(await room()).game.away.size,0)
  await assert.rejects(send(b,'leave',{code,round:0}),/progress/)
})

async function finish(read,send,code,member) {
  for(let i=0;i<=338;i++) {
    const {room:r,game}=replay(await read())
    if(game.over) return game
    const tick={code,round:r.round,revision:r.revision}
    if(automatic(game)) {
      await send(member,'bot',tick)
      await send(member,'bot',tick)
    } else {
      const actor=r.players.find(p=>p.color===game.seats[game.turn]).uid
      await send(actor,'move',{...tick,...moves(game)[0]})
    }
    assert.equal((await read()).log.length,r.revision+1)
  }
  assert.fail('round did not finish')
}

test('leaving pauses everyone, rematches wait for humans and settle once',async t=>{
  const {users:[a,b],send,code,read,room}=await setup(t,2)
  await send(b,'join',{code,color:'Mint'})
  await send(a,'start',{code})
  for(const uid of [a,b]) await send(uid,'away',{code,round:0})
  const waiting=replay(await room())
  assert.ok(paused(waiting.game))
  assert.deepEqual(moves(waiting.game),[])
  assert.equal(automatic(waiting.game),false)
  await send(a,'bot',{code,round:0,revision:2})
  assert.equal((await room()).log.length,2)
  await send(a,'back',{code})
  await assert.rejects(send(a,'move',{code,round:0,revision:3,from:null,to:0}),/Waiting/)
  await send(b,'back',{code})
  const result=await finish(room,send,code,a)
  assert.ok(result.over)
  const first=await room()
  const before=standings(first,replay(first),[],{},code,b)
  assert.equal(before.earned,scores(result)[result.seats.indexOf('Mint')])
  await send(a,'again',{code,round:0})
  assert.equal(rematchRequester(await room(),a),null)
  assert.equal(rematchRequester(await room(),b),a)
  const next=replay(await room()).game
  assert.ok(next.board.every(cell=>!cell.length))
  assert.ok(next.away.has('Mint'))
  assert.ok(paused(next))
  assert.equal(automatic(next),false)
  const archived=await read('sparkRooms',code+'/rounds/0')
  assert.deepEqual(replay({...await room(),...archived}).game,result)
  await assert.rejects(send(a,'again',{code,round:0}),/changed/)
  await send(b,'leave',{code,round:0})
  await send(b,'view',{code})
  assert.equal((await read('sparkProfiles',b)).round,0)
  assert.equal(rematchRequester(await room(),b),a)
  await send(b,'leave',{code,round:0})
  const history=[{...archived,result:finalScores(readRound(await room(),archived).game)}]
  const after=async()=>standings(await room(),replay(await room()),history,{},code,b)
  assert.deepEqual(await after(),before)
  await send(b,'rename',{name:'new_'+b})
  await send(b,'rejoin',{code})
  assert.equal(rematchRequester(await room(),b),null)
  assert.equal(replay(await room()).room.players[1].name,'new_'+b)
  assert.equal(replay(await room()).game.away.size,0)
  assert.deepEqual(await after(),before)
  await assert.rejects(send(a,'move',{code,round:0,revision:2,from:null,to:0}),/changed/)
})

test('names come from the email prefix and stay unique across edits',async t=>{
  const {users:[a,b],send,room,read}=await setup(t,2)
  assert.equal(defaultName('Alex.R@example.com'),'alex_r')
  await send('other','register',{name:a,auto:true})
  assert.notEqual((await read('sparkProfiles','other')).name,a)
  await assert.rejects(send(a,'rename',{name:b}),/taken/)
  await send(a,'rename',{name:'u_'+a})
  assert.equal(replay(await room()).room.players[0].name,'u_'+a)
  assert.equal(await read('sparkHandles','handle-'+a),undefined)
})

test('quick play starts a guest with two basic bots and keeps the same game after registration',async t=>{
  const {users:[member],send,read}=await setup(t,1)
  const name=guestName()
  assert.match(name,/^anonymous_\d{6}$/)
  await send('guest','register',{name,auto:true})
  const code=await send('guest','quick')
  const saved=()=>read('sparkRooms',code)
  const {room,game}=replay(await saved())
  assert.equal(room.capacity,3)
  assert.equal(room.botLevel,'basic')
  assert.equal(room.shape,'square')
  assert.equal(room.size,8)
  assert.equal(game.board.length,64)
  assert.equal(game.seats[game.turn],'Violet')
  assert.equal(game.seats[(game.turn+1)%3],'Mint')
  assert.deepEqual([...game.bots],['Coral','Mint'])
  await assert.rejects(send('guest','quick'),/Already in a room/)
  await send('guest','move',{code,revision:0,round:0,from:null,to:27})
  await send('guest','rename',{name:member,auto:true})
  const linked=await read('sparkProfiles','guest')
  assert.equal(linked.room,code)
  assert.notEqual(linked.name,member)
  assert.equal(await read('sparkHandles','handle-'+name),undefined)
  assert.deepEqual(replay(await saved()).game.board[27],['Violet'])
})

test('card ranking uses cumulative points and leaves the actual seating unchanged',()=>{
  const seats=['Violet','Mint','Coral','Blue']
  assert.deepEqual(cardSeats(seats,{Violet:-7,Mint:3,Coral:1,Blue:3}),['Mint','Blue','Coral','Violet'])
  assert.deepEqual(seats,['Violet','Mint','Coral','Blue'])
})

test('each room size fills missing seats with bots',()=>{
  for(let capacity=3;capacity<=7;capacity++){
    const doc={capacity,seed:12345,players:[{uid:'a',name:'abc'}],members:['a'],
      picks:{a:'Lime'},started:true,hidden:true,version:4,log:[]}
    const {game}=replay(doc)
    assert.equal(game.seats.length,capacity)
    assert.equal(game.bots.size,capacity-1)
    assert.equal(game.hidden,true)
    assert.deepEqual(game,replay(structuredClone(doc)).game)
  }
})

test('ten-character games preserve the earlier assignment and rules',()=>{
  const doc={roles:['Human','Random','Random','Off','Off','Off','Off'],
    players:[{name:'abc',uid:'a'}],hidden:false,log:[],seed:42}
  const {game,room}=replay(doc)
  assert.ok(game.seats.includes('Violet'))
  assert.equal(room.players[0].color,'Violet')
  assert.equal(game.seats.length,3)
})

test('other rooms remain paused when playing elsewhere',async t=>{
  const {users:[a],send,room,code,read}=await setup(t,1)
  await send(a,'start',{code})
  await send(a,'away',{code,round:0})
  await assert.rejects(send(a,'create',{capacity:3,color:'Mint',hidden:false,captureMode:'other'}),/capture/)
  await assert.rejects(send(a,'create',{capacity:3,color:'Mint',hidden:false,botLevel:'expert'}),/bot intelligence/)
  for(const target of [4,5,7,10,13,16,5.5]) await assert.rejects(
    send(a,'create',{capacity:3,color:'Mint',hidden:false,target}),/target/)
  // Keep this Points game reproducible even when
  // the test player always chooses the first available (outermost) cell.
  const random=crypto.getRandomValues.bind(crypto)
  const seed=t.mock.method(crypto,'getRandomValues',a=>a instanceof Uint32Array?a.fill(1):random(a))
  const other=await send(a,'create',{capacity:3,color:'Mint',hidden:false,target:6})
  seed.mock.restore()
  await send(a,'start',{code:other})
  await assert.rejects(send(a,'back',{code}),/unavailable/)
  await send(a,'bot',{code,round:0,revision:1})
  assert.equal((await room()).log.length,1)
  assert.equal((await read('sparkProfiles',a)).room,other)
  await send(a,'away',{code:other,round:0})
  await send(a,'back',{code})
  const second=async()=>read('sparkRooms',other)
  assert.ok(paused(replay(await second()).game))
  await send(a,'away',{code,round:0})
  await send(a,'back',{code:other})
  const finished=await finish(second,send,other,a)
  assert.ok(finished.over && Math.max(...scores(finished))>=6)
  assert.ok(finished.board.length>100)
  await send(a,'leave',{code:other,round:0})
  await send(a,'rejoin',{code:other})
  assert.equal(replay(await second()).game.target,6)
  assert.equal(replay(await second()).game.board.length,100)
  assert.deepEqual(readRound(await second(),await read('sparkRooms',other+'/rounds/0')).game,finished)
  assert.equal((await second()).round,1)
})

test('ring totals stop before the reviewed round even when a rematch has archived it',()=>{
  const history=[
    {round:0,result:{Blue:4,Pink:-6,Mint:2}},
    {round:1,result:{Mint:-2,Blue:5,Pink:-3}},
    {round:2,result:{Pink:7,Mint:-4,Blue:-3}},
    {round:3,result:null}
  ]
  assert.equal(roomTotals(history,0).Blue,0)
  assert.equal(roomTotals(history,1).Blue,4)
  const prior=roomTotals(history,2)
  assert.deepEqual([prior.Blue,prior.Pink,prior.Mint],[9,-9,0])
  assert.equal(roomTotals(history).Blue,6)
})

test('legacy settled points stay in profile while unclaimed results count once',()=>{
  const room={round:1,players:[{uid:'u',color:'Gold'}]}
  const history=[{round:0,version:4,result:{Gold:6}},{round:1,version:5,result:{Gold:3}}]
  const compute=legacy=>standings({}, {room}, history,{legacy},'123456','u')
  assert.equal(compute(null).earned,3)
  assert.equal(compute(null).totals.Gold,9)
  assert.equal(compute({room:'123456',round:0}).earned,9)
})

test('a pre-upgrade room preserves prior moves but stops replacing absent people',()=>{
  const doc={capacity:3,seed:2,players:[{uid:'a',name:'alice'}],members:['a'],
    picks:{a:'Gold'},started:true,hidden:false,version:5,
    log:[{uid:'a',kind:'away'},...Array.from({length:6},()=>({uid:'a',kind:'bot'}))]}
  const before=replay(doc).game
  assert.equal(before.board.flat().length>=3,true)
  assert.ok(paused(before))
  doc.log.push({uid:'a',kind:'bot',rules:6})
  assert.deepEqual(replay(doc).game,before)
  doc.log.push({uid:'a',kind:'back',rules:6})
  assert.equal(paused(replay(doc).game),false)
  assert.deepEqual(replay(doc).game.board,before.board)
})

test('three humans, one bot: restarting requires all humans, even after a reload',async t=>{
  const {users:[a,b,c],code,send,room,read}=await setup(t,3,'choose')
  await send(b,'join',{code,color:'Gold'})
  await send(c,'join',{code,color:'Blue'})
  await send(a,'start',{code})
  const {room:r,game}=replay(await room())
  const tick={code,round:0,revision:0}
  if(automatic(game)) await send(a,'bot',tick)
  else await send(r.players.find(p=>p.color===game.seats[game.turn]).uid,'move',{...tick,from:null,to:12})
  const original=replay(await room()).game
  await send(b,'restart',{...tick,revision:1})
  const vote={code,round:0,proposal:2}
  assert.deepEqual(replay(await room()).game.vote,{id:2,yes:[b]})
  await send(a,'agree',vote)
  await assert.rejects(send(a,'agree',vote),/Already/)
  const pending=replay(await room()).game
  assert.ok(paused(pending))
  assert.equal(automatic(pending),false)
  assert.deepEqual(moves(pending),[])
  await send(a,'bot',{...tick,revision:3})
  await assert.rejects(send(c,'move',{...tick,revision:3,from:null,to:7}),/vote/)
  await send(c,'decline',vote)
  assert.deepEqual(replay(await room()).game,original)
  await send(a,'restart',{...tick,revision:4})
  await assert.rejects(send(b,'agree',vote),/closed/)
  await send(b,'agree',{...vote,proposal:5})
  await send(c,'agree',{...vote,proposal:5})
  const result=replay(await room())
  assert.deepEqual(result.game,game)
  assert.equal(result.room.round,0)
  assert.equal(result.room.revision,7)
  assert.equal(await read('sparkRooms',code+'/rounds/0'),undefined)
  assert.equal(finalScores(result.game),null)
  assert.ok(result.room.hidden)
  await send(a,'restart',{...tick,revision:7})
  await send(c,'away',tick)
  assert.equal(replay(await room()).game.vote,undefined)
  await send(c,'back',{code})
  assert.deepEqual(replay(await room()).game,game)
})

test('a solo player restarts immediately, with stale attempts ignored',async t=>{
  const {users:[uid],code,send,room}=await setup(t,1)
  await send(uid,'start',{code})
  const initial=replay(await room()).game
  const tick={code,round:0,revision:0}
  if(automatic(initial)) await send(uid,'bot',tick)
  else await send(uid,'move',{...tick,from:null,to:32})
  await send(uid,'restart',{...tick,revision:1})
  assert.deepEqual(replay(await room()).game,initial)
  await assert.rejects(send(uid,'restart',{...tick,revision:1}),/changed/)
  await send(uid,'bot',tick)
  assert.equal((await room()).log.length,2)
})

test('new defaults and locked side-only play survive restarts, archives and rematches',async t=>{
  const {users:[a],send,code,read}=await setup(t,1)
  await send(a,'leave',{code})
  const id=await send(a,'create',{color:'Blue'})
  const defaults=await read('sparkRooms',id)
  assert.equal(defaults.capacity,3)
  assert.equal(defaults.botLevel,'basic')
  assert.equal(defaults.captureMode,'add')
  assert.equal(defaults.diagonals,true)
  delete defaults.diagonals
  assert.equal(replay(defaults).room.diagonals,true)
  await send(a,'leave',{code:id})
  await assert.rejects(send(a,'create',{color:'Mint',diagonals:0}),/settings/)
  const side=await send(a,'create',{color:'Mint',diagonals:false,target:0})
  const room=()=>read('sparkRooms',side)
  await send(a,'start',{code:side,diagonals:true})
  await send(a,'restart',{code:side,round:0,revision:0})
  assert.equal(replay(await room()).game.diagonals,false)
  const result=await finish(room,send,side,a)
  await send(a,'again',{code:side,round:0})
  const doc=await room()
  assert.equal(replay(doc).game.diagonals,false)
  assert.equal(rematchRequester(doc,a),null)
  assert.deepEqual(readRound(doc,await read('sparkRooms',side+'/rounds/0')).game,result)
})

test('Google photo defaults never overwrite an upload or an explicit removal',async t=>{
  const {users:[a],send,read}=await setup(t,1)
  const initial={initial:true,photo:'https://lh3.googleusercontent.com/a/photo=s96-c'}
  await send(a,'photo',initial)
  const avatar=async()=>(await read('sparkAvatars',a)).photo
  assert.equal(await avatar(),initial.photo)
  const photo='data:image/jpeg;base64,/9j/2Q=='
  await send(a,'photo',{photo})
  await send(a,'photo',initial)
  assert.equal(await avatar(),photo)
  await send(a,'photo',{photo:null})
  await send(a,'photo',initial)
  assert.equal(await avatar(),null)
  for(const bad of ['https://lh3.googleusercontent.com.example.org/x','data:image/svg+xml,bad','data:image/jpeg;base64,'+'a'.repeat(32768)])
    await assert.rejects(send(a,'photo',{photo:bad}),/photo/)
})

test('only the opting-in human is covered, across departures, reloads and stale bot ticks',async t=>{
  const {users,code,send,room}=await setup(t,4)
  for(const [i,uid] of users.slice(1).entries()) await send(uid,'join',{code,color:['Mint','Blue','Coral'][i]})
  await send(users[0],'start',{code})
  const {game,room:r}=replay(await room())
  const me=game.seats[game.turn]
  const actor=r.players.find(p=>p.color===me).uid
  const other=users.find(uid=>uid!==actor)
  const tick={code,round:0}
  const toggle=enabled=>send(actor,'auto',{...tick,enabled})
  await assert.rejects(toggle('true'),/unavailable/)
  await toggle(true)
  assert.ok(automatic(replay(await room()).game))
  await assert.rejects(send(actor,'move',{...tick,from:null,to:0,revision:1}),/changed/)
  await toggle(false)
  await send(actor,'bot',{...tick,revision:1})
  assert.equal((await room()).log.length,2)
  assert.ok(!automatic(replay(await room()).game))
  await toggle(true)
  await send(actor,'away',tick)
  await assert.rejects(toggle(false),/unavailable/)
  let state=replay(await room())
  assert.ok(state.game.away.has(me) && !paused(state.game) && automatic(state.game))
  await send(other,'away',tick)
  assert.ok(paused(replay(await room()).game))
  await send(other,'back',{code})
  state=replay(await room())
  for(const uid of [actor,other]) await send(uid,'bot',{...tick,revision:state.room.revision})
  const covered=replay(await room()).game
  assert.equal(covered.board.flat().length,1)
  assert.equal(covered.lastMove.color,me)
  assert.equal(automatic(covered),false)
  await send(actor,'back',{code})
  assert.deepEqual(replay(await room()).game.auto,new Set([me]))
  await toggle(false)
  assert.equal(replay(await room()).game.auto.size,0)
  await send(actor,'away',tick)
  assert.ok(paused(replay(await room()).game))
})

test('honeycomb room and automation replay correctly across a restart and rematch',async t=>{
  const {users:[a],code,send,read}=await setup(t,1)
  await send(a,'leave',{code})
  for(const [shape,size] of [['square',4],['square',12],['honeycomb',4],['honeycomb',12],['other',8],['square','6']])
    await assert.rejects(send(a,'create',{color:'Mint',shape,size}),/board/)
  const id=await send(a,'create',{shape:'honeycomb',color:'Mint',target:0})
  const room=()=>read('sparkRooms',id)
  await send(a,'start',{code:id})
  await send(a,'auto',{code:id,round:0,enabled:true})
  await send(a,'restart',{code:id,round:0,revision:1})
  const current=replay(await room())
  assert.equal(current.room.size,6)
  assert.equal(current.game.board.length,36)
  assert.equal(current.game.diagonals,false)
  assert.equal(retiredHexagon(await room()),false)
  assert.ok(current.game.auto.has('Mint') && automatic(current.game))
  const result=await finish(room,send,id,a)
  await send(a,'again',{code:id,round:0})
  const doc=await room()
  assert.equal(replay(doc).game.auto.size,0)
  assert.equal(replay(doc).game.board.length,36)
  assert.deepEqual(readRound(doc,await read('sparkRooms',id+'/rounds/0')).game,result)
})

test('eleven rooms including six ongoing games appear in batches of five, newest first',()=>{
  const rooms=new Map()
  for (let i=0;i<11;i++) rooms.set(i,{game:{over:i%2===1},totals:{},doc:{playedAt:{toMillis:()=>i}}})
  rooms.set(11,{game:null,totals:{},doc:{}})
  for (const limit of [5,10,15]) {
    const {visible,hasMore}=roomCards(rooms,limit)
    assert.deepEqual(visible.map(([id])=>id),[10,9,8,7,6,5,4,3,2,1,0].slice(0,limit))
    assert.equal(hasMore,limit<11)
  }
})

test('retirement removes only old hexagons and archives and clears stale active room links',async()=>{
  const {fs,db,read}=memory()
  const old='123456'
  const profile='sparkProfiles/alice'
  const makeRoom=(shape,size,extra={})=>({shape,size,members:['alice','bob'],round:17,...extra})
  await fs.runTransaction(db,tx=>{
    tx.set(profile,{room:old,round:17,name:'alice',points:16})
    tx.set('sparkProfiles/bob',{room:old,round:17})
    tx.set('sparkRooms/'+old,makeRoom('honeycomb',6))
    tx.set('sparkRooms/234567',makeRoom('square',12))
    tx.set('sparkRooms/345678',makeRoom('honeycomb',6,{zigzag:true}))
    for(let i=0;i<17;i++) tx.set('sparkRooms/'+old+'/rounds/'+i,{round:i})
  })
  for(const code of ['234567','345678']) {
    await removeRetiredRoom(fs,db,'alice',code)
    assert.ok(await read('sparkRooms',code))
  }
  await removeRetiredRoom(fs,db,'eve',old)
  assert.ok(await read('sparkRooms',old))
  await removeRetiredRoom(fs,db,'alice',old)
  assert.equal(await read('sparkRooms',old),undefined)
  for(let i=0;i<17;i++) assert.equal(await read('sparkRooms',old+'/rounds/'+i),undefined)
  assert.deepEqual(await read('sparkProfiles','alice'),{room:null,round:0,name:'alice',points:16})
  assert.equal((await read('sparkProfiles','bob')).room,old)
  await removeRetiredRoom(fs,db,'bob',old)
  assert.equal((await read('sparkProfiles','bob')).room,null)
})

test('opening a card resumes play or shows its result until the next round is requested',async t=>{
  const {users:[a,b],send,code,read,room}=await setup(t,2)
  await send(b,'join',{code,color:'Pink'})
  await send(a,'start',{code})
  await send(a,'away',{code,round:0})
  await send(a,'open',{code})
  assert.equal(replay(await room()).game.away.size,0)
  await finish(room,send,code,a)
  const finished=await room()
  await send(a,'leave',{code,round:0})
  await send(a,'open',{code})
  assert.deepEqual(await room(),finished)
  assert.equal((await read('sparkProfiles',a)).round,0)

  await send(a,'again',{code,round:0})
  const next=await room()
  // An exit sent just before the rematch must not touch the new board.
  await send(b,'away',{code,round:0})
  assert.equal((await read('sparkProfiles',b)).room,null)
  await send(b,'open',{code})
  assert.equal((await read('sparkProfiles',b)).round,0)
  assert.deepEqual(await room(),next)
  await send(b,'again',{code,round:0})
  assert.equal((await read('sparkProfiles',b)).round,1)
  await assert.rejects(send(b,'away',{code,round:0}),/changed/)
  assert.equal((await read('sparkProfiles',b)).room,code)
  assert.equal(replay(await room()).game.away.size,0)
})

test('three human seats replay a growing board while old Points logs keep their size and edge openings',async t=>{
  const {users:[a,b,c],send,read,code}=await setup(t,3)
  await send(a,'leave',{code})
  const id=await send(a,'create',{capacity:3,color:'Blue',target:9,size:6})
  await send(b,'join',{code:id,color:'Pink'})
  await send(c,'join',{code:id,color:'Gold'})
  await send(a,'start',{code:id})
  const get=()=>read('sparkRooms',id)
  for (const to of [11,44,88,0,61,107]) {
    const {room,game}=replay(await get())
    const actor=room.players.find(p=>p.color===game.seats[game.turn]).uid
    const turn={code:id,round:0,revision:room.revision,from:null}
    if (room.revision<3) await assert.rejects(send(actor,'move',{...turn,to:9}),/Turn changed/)
    await send(actor,'move',{...turn,to})
  }
  const doc=await get()
  assert.deepEqual(replay(doc).game.bounds,{cols:11,rows:11,x0:-1,y0:-1})
  assert.equal(replay(doc).game.board[107].length,1)
  const old={...doc,size:6,log:[{...doc.log[0],to:0}]}
  delete old.expanding
  assert.equal(replay(old).game.board.length,36)
  assert.equal(replay(old).game.board[0].length,1)
})

test('public discovery is opt-in, covers lobby edits and closes at the first start',async t=>{
  const {users:[a,b,c,d],code,send,read}=await setup(t,4)
  const card=id=>read('sparkPublic',id)
  assert.equal(await card(code),undefined)
  await assert.rejects(send(b,'join',{code,color:'Gold',publicOnly:true}),/no longer open/)
  await send(a,'leave',{code})
  const id=await send(a,'create',{color:'Blue',capacity:3,target:9,isPublic:true})
  const listing=await card(id)
  assert.deepEqual(listing,{size:10,shape:'square',capacity:3,seats:1,target:9,diagonals:true,
    captureMode:'add',hidden:false,started:false,picks:{[a]:'Blue'},round:0,bots:[],playedAt:listing.playedAt,openAt:listing.playedAt})
  await send(b,'join',{code:id,color:'Gold'})
  await send(c,'join',{code:id,color:'Pink'})
  assert.deepEqual((await card(id)).picks,{[a]:'Blue',[b]:'Gold',[c]:'Pink'})
  assert.equal((await card(id)).seats,3)
  assert.equal((await card(id)).openAt,undefined)
  await assert.rejects(send(d,'join',{code:id,color:'Coral'}),/full/)
  await send(a,'leave',{code:id})
  assert.ok((await card(id)).openAt)
  await send(b,'start',{code:id,localIfAlone:true})
  assert.equal((await card(id)).openAt,undefined)
  assert.equal((await card(id)).started,true)
  assert.deepEqual((await card(id)).picks,{[b]:'Gold',[c]:'Pink'})
  assert.deepEqual((await card(id)).bots,[...replay(await read('sparkRooms',id)).game.bots])
  await assert.rejects(send(d,'join',{code:id,color:'Coral'}),/started/)
  const next=await send(a,'create',{color:'Pink',isPublic:true})
  await send(a,'start',{code:next,localIfAlone:true})
  assert.equal((await card(next)).live,true)
  const hosted=await read('sparkRooms',next)
  assert.equal(hosted.started,true)
  assert.equal(replay(hosted).game.bots.size,2)
  assert.equal((await read('sparkProfiles',a)).room,next)
})

test('mixed cards keep member scores, filter by visibility and never expose a closed seat as open',()=>{
  const member=(playedAt,isPublic)=>({doc:{playedAt,isPublic},game:{},totals:{}})
  const mine=new Map([['private',member(3,false)],['shared',member(6,true)],['solo-123456',member(1,false)]])
  const published=new Map([['full',{seats:3,capacity:3,playedAt:5}],['open',{seats:1,capacity:3,playedAt:4}],
    ['shared',{started:true,seats:2,capacity:3,playedAt:6}],['closed',{started:true,seats:2,capacity:4,playedAt:2}]])
  const ids=filter=>roomCards(mine,10,published,filter).visible.map(([id])=>id)
  assert.deepEqual(ids('all'),['shared','full','open','private','closed','solo-123456'])
  assert.deepEqual(ids('private'),['private','solo-123456'])
  assert.deepEqual(ids('public'),['shared','full','open','closed'])
  assert.deepEqual(ids('open'),['open'])
  const {visible,hasMore}=roomCards(mine,5,published)
  assert.equal(hasMore,true)
  assert.equal(visible[0][1],mine.get('shared'))
  assert.equal(visible[1][1].listing,true)
})

test('player cards keep photo and score on a rename and share no private history',async t=>{
  const {users:[a],send,read}=await setup(t,1)
  const photo='data:image/jpeg;base64,/9j/2Q=='
  const card=()=>read('sparkAvatars',a)
  assert.deepEqual(await card(),{name:a,totalScore:0})
  await send(a,'photo',{photo,initial:true})
  await send(a,'rename',{name:'player_'+a})
  assert.deepEqual(await card(),{name:'player_'+a,totalScore:0,photo})
  await send(a,'photo',{photo:null})
  assert.deepEqual(await card(),{name:'player_'+a,totalScore:0,photo:null})
})

test('a pre-join cache snapshot cannot unsubscribe the waiting room',()=>{
  let receive,stops=0
  const delivered=[]
  const fs={collection:()=>null,query:()=>null,orderBy:()=>null,limit:()=>null,doc:()=>1,
    onSnapshot(ref,options,callback){
      if (ref) {
        assert.ok(options.includeMetadataChanges)
        receive=callback
        return ()=>stops++
      }
      return ()=>{}
    }}
  const directory=roomDirectory(fs,null,'guest',{onRoom:snap=>delivered.push(snap.data()),onError:assert.fail})
  directory.watch('123456')
  const emit=(members,fromCache,hasPendingWrites=false)=>receive({exists:()=>true,
    data:()=>({members}),metadata:{fromCache,hasPendingWrites}})
  emit(['host'],true)
  emit(['host','guest'],true,true)
  assert.equal(stops,0)
  assert.equal(delivered.length,0)
  emit(['host','guest'],false)
  assert.deepEqual(delivered,[{members:['host','guest']}])
  emit(['host'],false)
  assert.equal(stops,1)
  directory.stop()
})

test('viewer counts expire even when the browser disappears without a delete',()=>{
  const now=1000000
  const viewer=(id,age)=>({id,data:()=>({seen:{toMillis:()=>now-age}})})
  const docs=[viewer('present',40000),viewer('leaving',89999),viewer('stale',90000)]
  assert.deepEqual(audienceIds(docs,now),['present','leaving'])
  assert.deepEqual(audienceIds(docs,now+1),['present'])
  assert.deepEqual(audienceIds(docs,now+50000),[])
})

test('chat trims each channel independently and preserves the latest 30 in order',async()=>{
  const {fs,read}=memory()
  fs.serverTimestamp=()=>123
  await postChat(fs,'channels/viewers','guest','guest',' Hi ','friend')
  for (let i=0;i<34;i++) await postChat(fs,'channels/players','host','host',String(i))
  const players=await read('channels','players')
  assert.equal(players.messages.length,30)
  assert.deepEqual(players.messages.map(m=>m.text),Array.from({length:30},(_,i)=>String(i+4)))
  assert.equal(players.peer,null)
  assert.deepEqual(await read('channels','viewers'),{
    messages:[{uid:'guest',name:'guest',text:'Hi'}],peer:'friend',at:123})
})

test('inbox requires the verified owner email, not a matching profile name',()=>{
  const email='mario.chalita@mi.unc.edu.ar'
  assert.equal(isCommentOwner({email,emailVerified:true}),true)
  assert.equal(isCommentOwner({email,emailVerified:false}),false)
  assert.equal(isCommentOwner({displayName:email,emailVerified:true}),false)
  assert.equal(isCommentOwner({email:'someone@example.com',emailVerified:true}),false)
  assert.equal(isCommentOwner(null),false)
})

test('chat badge ignores own posts and distinguishes repeated messages in a full chat',()=>{
  const data={at:{toMillis:()=>100},messages:Array(30).fill({uid:'other',text:'Hello'})}
  assert.deepEqual(chatBadge(null,'me',0),{time:0,unread:false})
  assert.deepEqual(chatBadge(data,'me',90),{time:100,unread:true})
  assert.equal(chatBadge(data,'me',100).unread,false)
  assert.equal(chatBadge(data,'other',90).unread,false)
  assert.equal(chatBadge({...data,at:101},'me',100).unread,true)
})

test('level promotion depends on this attempt and stops at level nine',()=>{
  const game={seats:['Violet','Mint','Coral'],over:true}
  const room={players:[{color:'Violet'}],stage:5,round:20}
  for(const [board,level] of [[[['Mint']],6],[[['Mint'],['Coral']],5],[[['Coral']],5]]) {
    assert.equal(nextStage({room,game:{...game,board}}),level)
  }
  assert.equal(nextStage({room:{...room,stage:9},game:{...game,board:[['Mint']]}}),9)
  assert.equal(nextStage({room:{...room,stage:undefined},game}),null)
})

test('public room cards report diamonds in both modes without publishing the power layout',async t=>{
  const {users:[a],code,send,read}=await setup(t,3)
  await send(a,'leave',{code})
  for (const mining of ['gradual','gradual-hidden']) {
    const id=await send(a,'create',{color:'Blue',isPublic:true,mining})
    const card=await read('sparkPublic',id)
    assert.equal(card.diamonds,true)
    assert.equal(card.mining,undefined)
    assert.equal(card.seed,undefined)
    await send(a,'leave',{code:id})
  }
})

// A real round-five pickup. Replace the omitted controls with the same
// effective seat settings. One board update can contain the entire sequence.
function diamondState(n) {
  const log=[{uid:'host',rules:7,kind:'back'},{uid:'host',rules:7,kind:'auto',enabled:true}]
  const moves=[57,21,62,23,50,12,54,31,58,29,50,53,22,51]
  for (const [i,to] of moves.slice(0,n).entries()) {
    log.push({uid:'host',rules:7,kind:'bot',from:null,to,...(i===10?{capture:'clean'}:{})})
  }
  const doc={capacity:4,hidden:false,target:0,captureMode:'add',botLevel:'basic',botVersion:1,
    shape:'square',size:8,diagonals:true,seed:9,players:[{uid:'host',name:'abc',level:1}],
    members:['host'],log,picks:{host:'Mint'},mining:'gradual',round:4,version:11,started:true}
  return {...replay(doc),doc}
}

function playbackTest() {
  let alarm
  const events=[]
  const board=boardPlayback({
    paint:(_,g)=>events.push(g.lastMove?.to),
    announce:move=>events.push(move.bonus),
    wait(ms,done) {
      assert.equal(alarm,undefined,'there must be only one clock')
      alarm={ms,done}
      return ()=>{alarm=undefined}
    },
    ready:entry=>assert.ok(board.isReady(entry))
  })
  function tick(ms) {
    assert.equal(alarm?.ms,ms)
    const {done}=alarm
    alarm=undefined
    done()
  }
  return {board,events,tick,sleeping:()=>!!alarm}
}

test('a five-move burst keeps a one-second interval throughout a diamond game',()=>{
  const {board,events,tick}=playbackTest()
  board.update(diamondState(9))
  const final=diamondState(14)
  board.update(final)
  assert.deepEqual(events,[58])
  tick(1000)
  assert.deepEqual(events,[58,29,'clean'])
  board.update(diamondState(10)) // a stale snapshot
  board.update({...final})       // a duplicate
  assert.deepEqual(events,[58,29,'clean'])
  tick(1000)
  assert.deepEqual(events,[58,29,'clean',50])
  tick(1000)
  assert.deepEqual(events,[58,29,'clean',50,53])
  tick(1000)
  tick(1000)
  assert.deepEqual(events,[58,29,'clean',50,53,22,51])
})

test('a local bot cannot schedule its power or its successor before the display releases it',()=>{
  const {board,events,tick,sleeping}=playbackTest()
  board.update(diamondState(9))
  tick(1000)
  const landing=diamondState(10)
  board.update(landing)
  assert.equal(board.isReady(landing),false)
  tick(1000)
  assert.equal(board.isReady(landing),true)
  assert.deepEqual(events,[58,29,'clean'])
  const applied=diamondState(11)
  board.update(applied)
  assert.equal(board.isReady(applied),false)
  tick(1000)
  assert.equal(board.isReady(applied),true)
  board.update(diamondState(12))
  board.reset()
  assert.equal(sleeping(),false)
  assert.equal(board.isReady(applied),false)
})

test('passive powers reveal between two waits and revisiting a room skips historical animations',()=>{
  const {board,events,tick}=playbackTest()
  board.update(diamondState(9))
  tick(1000)
  const pickup=diamondState(10)
  pickup.beforePower={...pickup.game,lastMove:{...pickup.game.lastMove,bonus:'shield'}}
  pickup.game={...pickup.game,power:undefined,lastMove:{...pickup.game.lastMove,bonus:'shield'}}
  board.update(pickup)
  board.update({...pickup})
  assert.deepEqual(events,[58,29,'shield'])
  tick(1000)
  assert.deepEqual(events,[58,29,'shield',29])
  tick(1000)
  board.reset()
  board.update(diamondState(14))
  assert.deepEqual(events,[58,29,'shield',29,51])
})

test('diamond boards wait one second even before the first drop and at later levels',()=>{
  for (const mining of ['gradual','gradual-hidden']) for (const n of [0,1,2,3,19]) {
    assert.equal(botDelay(n,{mining}),1000)
    assert.equal(botDelay(n,{mining,power:'clean',revealed:true}),0)
    assert.equal(botDelay(n,{mining,lastMove:{used:'shift'}}),1000)
    assert.equal(botDelay(n,{mining,lastMove:{bonus:'grow'},revealed:true}),1000)
  }
})

test('human powers announce immediately, then release controls once after a second',()=>{
  for (const passive of [false,true]) {
    const frames=[]
    let next
    const board=boardPlayback({
      paint:(_,g,animate,pending)=>frames.push(pending?'pending':'ready'),
      announce:m=>frames.push(m.bonus),
      wait:(ms,cb,fixed)=>{
        assert.equal(ms,1000)
        assert.equal(fixed,true)
        next=cb
        return ()=>{}
      },
      ready:()=>{}
    })
    const start=diamondState(9),pickup=diamondState(10)
    start.game.bots.clear()
    start.game.auto.clear()
    pickup.game.bots.clear()
    pickup.game.auto.clear()
    delete pickup.game.lastMove.bot
    if (passive) {
      pickup.game.lastMove.bonus='shield'
      pickup.beforePower=pickup.game
      pickup.game={...pickup.game,power:undefined}
    }
    board.update(start)
    board.update(pickup)
    board.update({...pickup})
    assert.deepEqual(frames,['ready','pending',passive?'shield':'clean'])
    assert.equal(board.isReady(pickup),false)
    next()
    assert.equal(frames.at(-1),'ready')
    assert.equal(frames.length,4)
  }
})

test('a bot pickup without legal targets releases the next human after the announcement',()=>{
  const paints=[]
  let tick
  const board=boardPlayback({
    paint:(_,g,animate,pending)=>paints.push(pending),
    announce:move=>assert.ok(move.unavailable),
    wait:(ms,cb)=>{assert.equal(ms,1000);tick=cb;return ()=>{}},
    ready:()=>{}
  })
  const first=diamondState(9)
  board.update(first)
  tick()
  const state=diamondState(10)
  state.game.lastMove={...state.game.lastMove,bonus:'block',unavailable:true}
  delete state.game.power
  state.game.bots.clear()
  state.game.auto.clear()
  board.update(state)
  assert.deepEqual(paints,[false,true])
  tick()
  assert.deepEqual(paints,[false,true,false])
  assert.ok(board.isReady(state))
})

test('public standings show live scores only when visible and carry completed totals to viewers',async t=>{
  for (const hidden of [false,true]) {
    const {users:[a],send,read,code:lobby}=await setup(t,1)
    await send(a,'leave',{code:lobby})
    const code=await send(a,'create',{color:'Blue',size:6,isPublic:true,hidden})
    const doc=()=>read('sparkRooms',code)
    const summary=()=>read('sparkPublic',code)
    await send(a,'start',{code})
    const {game}=replay(await doc())
    const tick={code,round:0,revision:0}
    if (automatic(game)) await send(a,'bot',tick)
    else await send(a,'move',{...tick,...moves(game)[0]})
    const live=await summary()
    assert.equal(live.finished,false)
    assert.equal(live.prior.Blue,0)
    assert.equal(live.log,undefined)
    if (hidden) assert.equal(live.points,undefined)
    else assert.deepEqual(game.seats.map(c=>live.points[c]),scores(replay(await doc()).game))
    const result=finalScores(await finish(doc,send,code,a))
    assert.deepEqual((await summary()).points,result)
    assert.equal((await summary()).finished,true)
    await send(a,'again',{code,round:0})
    const next=await summary()
    assert.equal(next.finished,false)
    assert.deepEqual(replay(await doc()).room.prior,next.prior)
    for (const c of game.seats) assert.equal(next.prior[c],result[c])
  }
})

test('a positive second place repeats the level, a tied win advances',()=>{
  const room={players:[{color:'Violet'}],stage:4}
  const game={seats:['Violet','Mint','Coral'],over:true}
  // V, M, C have 1, 2, and -3 points.
  game.board=[['Mint'],['Mint'],['Mint'],['Coral'],['Coral']]
  assert.deepEqual(scores(game),[1,2,-3])
  assert.equal(nextStage({room,game}),4)
  game.board.pop()
  game.board.shift()
  assert.deepEqual(scores(game),[1,1,-2])
  assert.equal(nextStage({room,game}),5)
  game.cancelled=true
  assert.equal(nextStage({room,game}),4)
})

test('watch other players only lists ongoing public rounds outside my seats',async t=>{
  const {users:[a,b],code:lobby,send,read}=await setup(t,2)
  await send(a,'leave',{code:lobby})
  const code=await send(a,'create',{isPublic:true,color:'Blue'})
  const card=()=>read('sparkPublic',code)
  const visible=(doc,user=b)=>roomCards(new Map(),5,new Map([[code,doc]]),'watch',user).visible.length
  assert.equal(visible(await card()),0)
  await send(a,'start',{code})
  assert.equal(visible(await card()),1)
  assert.equal(visible(await card(),a),0)
  await send(a,'away',{code,round:0})
  assert.equal(visible(await card()),0)
  await send(a,'back',{code})
  assert.equal(visible(await card()),1)
  await finish(()=>read('sparkRooms',code),send,code,a)
  assert.ok((await card()).finished)
  assert.equal(visible(await card()),0)
})
