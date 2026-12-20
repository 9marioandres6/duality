import test from 'node:test'
import assert from 'node:assert/strict'
import {commands,replay} from './public/spark.js'
import {moves,scores} from './public/game.js'

// Minimal transactional adapter for offline tests. The same cases can run
// against the Firestore Web SDK with a local emulator.
function memory(){
  const data=new Map()
  const fs={
    doc:(_,collection,id)=>collection+'/'+id,
    runTransaction:async (_,work)=>{
      const copy=structuredClone(data)
      const result=await work({
        get:key=>({data:()=>copy.get(key),exists:()=>copy.has(key)}),
        set:(key,value)=>copy.set(key,value),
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

async function setup(t,count){
  const {fs,db,read,close}=await backend()
  if(close) t.after(close)
  const users=Array.from({length:count},()=>crypto.randomUUID().slice(0,8))
  const send=(uid,action,params={})=>commands(fs,db,uid)({action,...params})
  for(const uid of users) await send(uid,'register',{name:uid})
  await assert.rejects(send('another','register',{name:users[0]}),/taken/)
  const code=await send(users[0],'create',{capacity:4,color:'Violet',hidden:true})
  return {users,code,send,read,room:()=>read('sparkRooms',code)}
}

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
  const params={code,revision:0,from:null,to:0}
  await assert.rejects(send(actor===b?c:b,'move',params),/Invalid/)
  await send(actor,'move',params)
  await assert.rejects(send(actor,'move',params),/changed/)
  await send(b,'leave',{code})
  assert.equal(replay(await room()).game.seats.length,3)
  await send(c,'leave',{code})
  assert.ok(replay(await room()).game.cancelled)
  await send(d,'leave',{code})
  assert.equal((await read('sparkProfiles',d)).points,0)
  await send(e,'leave',{code})
  assert.equal(await room(),undefined)
})

test('bots replay identically and a completed score is credited once',async t=>{
  const {users,send,code,read}=await setup(t,1)
  const [uid]=users
  await send(uid,'leave',{code})
  const match=await send(uid,'create',{capacity:3,color:'Violet',hidden:false})
  await send(uid,'start',{code:match})
  for(let i=0;i<191;i++){
    const doc=await read('sparkRooms',match)
    const {room,game}=replay(doc)
    assert.deepEqual(game,replay(structuredClone(doc)).game)
    if(game.over){
      const expected=scores(game)[game.seats.indexOf('Violet')]
      await send(uid,'leave',{code:match})
      await assert.rejects(send(uid,'leave',{code:match}))
      assert.equal((await read('sparkProfiles',uid)).points,expected)
      return
    }
    await send(uid,'move',{code:match,revision:room.revision,...moves(game)[0]})
  }
  assert.fail('game did not finish')
})

test('a solo host can start every room size, with one frame per automated turn',()=>{
  for (let capacity=3;capacity<=7;capacity++){
    const doc={capacity,seed:12345,players:[{uid:'a',name:'abc'}],members:['a'],
      picks:{a:'Lime'},started:true,hidden:true,log:[]}
    const {game,frames}=replay(doc,true)
    assert.equal(game.seats.length,capacity)
    assert.equal(game.bots.size,capacity-1)
    assert.equal(game.seats[game.turn],'Lime')
    assert.equal(game.hidden,true)
    for (const [i,frame] of frames.entries()) {
      assert.equal(frame.board.flat().length,i)
      assert.ok(frame.bots.has(frame.seats[frame.turn]))
    }
    assert.equal(frames.length,game.board.flat().length)
    assert.deepEqual(game,replay(doc).game)
  }
})

test('ten-character games preserve the earlier assignment and rules',()=>{
  const doc={roles:['Human','Random','Random','Off','Off','Off','Off'],
    players:[{name:'abc',uid:'a'}],hidden:false,log:[],seed:42}
  const {game,room}=replay(doc)
  assert.ok(game.legacyStacks)
  assert.equal(room.players[0].color,'Violet')
  assert.equal(game.seats.length,3)
})
