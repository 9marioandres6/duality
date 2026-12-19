import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {getFirestore} from 'firebase-admin/firestore'
import {command} from './index.js'
import {moves,scores} from './game.js'

if (!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST ?? '')) {
  throw Error('Set FIRESTORE_EMULATOR_HOST to your local emulator before running room tests')
}
const db=getFirestore()
const prefix=randomBytes(5).toString('hex')
const users=['a','b','c','d','e'].map(c=>prefix+c)
const [a,b,c,d,e]=users
const send=(uid,action,data={})=>command(db,uid,{action,...data})
const get=async code=>(await db.doc('dualityRooms/'+code).get()).data()
const profile=async uid=>(await db.doc('dualityProfiles/'+uid).get()).data()

test('private room lifecycle, locked settings, turn ownership and departures',async()=>{
  for (const uid of users) await send(uid,'register',{name:uid})
  await assert.rejects(send(prefix+'x','register',{name:a}),/taken/)
  const roles=['Human','Human','Human','Human','Off','Off','Off']
  const {code}=await send(a,'create',{roles,hidden:true})
  await assert.rejects(send(a,'join',{code}),/unavailable/)
  await send(b,'join',{code,hidden:false})
  await send(c,'join',{code})
  assert.equal(JSON.parse((await get(code)).state),null)
  await send(d,'join',{code})
  await assert.rejects(send(e,'join',{code}),/unavailable/)
  const room=await get(code)
  assert.equal(room.hidden,true)
  assert.deepEqual(room.roles,roles)
  const game=JSON.parse(room.state)
  const uid=room.players.find(p=>p.color===game.seats[game.turn]).uid
  const move={code,from:null,to:1,revision:room.revision}
  await assert.rejects(send(uid===a?b:a,'move',move),/Invalid/)
  await send(uid,'move',move)
  await assert.rejects(send(uid,'move',move),/Invalid/)
  await send(a,'leave',{code})
  assert.equal(JSON.parse((await get(code)).state).over,false)
  assert.equal((await profile(a)).room,null)
  await send(b,'leave',{code})
  assert.equal(JSON.parse((await get(code)).state).cancelled,true)
  for(const id of [c,d]) await send(id,'leave',{code})
  assert.equal(await get(code),undefined)
})

test('completed online bot game credits a score once',async()=>{
  const name=prefix+'solo'
  await send(name,'register',{name})
  const roles=['Human','Random','Random','Off','Off','Off','Off']
  const {code}=await send(name,'create',{roles,hidden:false})
  for(let i=0;i<=190;i++){
    const room=await get(code)
    const game=JSON.parse(room.state)
    if(game.over){
      const points=scores(game)[game.seats.indexOf('Violet')]
      assert.equal((await profile(name)).points,points)
      await send(name,'leave',{code})
      assert.equal((await profile(name)).points,points)
      return
    }
    assert.equal(game.seats[game.turn],'Violet')
    await send(name,'move',{code,revision:room.revision,...moves(game)[0]})
  }
  assert.fail('Match did not finish')
})
