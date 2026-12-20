import test from 'node:test'
import assert from 'node:assert/strict'
import {commands,replay,automatic,defaultName} from './public/spark.js'
import {scores} from './public/game.js'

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

test('bots cover absent seats, rematches preserve results, points settle once',async t=>{
  const {users:[a,b],send,code,read,room}=await setup(t,2)
  await send(b,'join',{code,color:'Mint'})
  await send(a,'start',{code})
  for(const uid of [a,b]) await send(uid,'away',{code,round:0})
  for(let i=0;i<190;i++){
    const {room:r,game}=replay(await room())
    if(game.over)break
    assert.ok(automatic(game))
    const tick={code,round:0,revision:r.revision}
    await send(a,'bot',tick)
    await send(b,'bot',tick)
    assert.equal((await room()).log.length,r.revision+1)
  }
  const result=replay(await room()).game
  assert.ok(result.over && result.board.every(cell=>cell.length))
  await send(a,'again',{code,round:0})
  const next=replay(await room()).game
  assert.ok(next.board.every(cell=>!cell.length))
  assert.ok(next.away.has('Mint'))
  const archived=await read('sparkRooms',code+'/rounds/0')
  assert.deepEqual(replay({...await room(),...archived}).game,result)
  await assert.rejects(send(a,'again',{code,round:0}),/changed/)
  await send(b,'leave',{code,round:0})
  const points=scores(result)[result.seats.indexOf('Mint')]
  assert.equal((await read('sparkProfiles',b)).points,points)
  await send(b,'rename',{name:'new_'+b})
  await send(b,'rejoin',{code})
  assert.equal(replay(await room()).room.players[1].name,'new_'+b)
  assert.equal(replay(await room()).game.away.size,0)
  assert.equal((await read('sparkProfiles',b)).points,points)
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
