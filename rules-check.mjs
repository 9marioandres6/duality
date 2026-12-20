// Run via Firebase emulators:exec with the demo project only.
import {initializeTestEnvironment, assertFails} from '@firebase/rules-unit-testing'
import * as fs from 'firebase/firestore'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {commands,replay} from './public/spark.js'

assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? '',/^(127\.0\.0\.1|localhost):\d+$/)
const env = await initializeTestEnvironment({
  projectId:'demo-spark',
  firestore:{rules:readFileSync('firestore.rules','utf8')}
})
try {
  await env.clearFirestore()
  const ids=['alice','bob','cara','dave','eve']
  const db=Object.fromEntries(ids.map(uid=>[uid,env.authenticatedContext(uid).firestore()]))
  const send=(uid,action,args={})=>commands(fs,db[uid],uid)({action,...args})
  for (const name of ids) await send(name,'register',{name})
  const code=await send('alice','create',{capacity:4,color:'Violet',hidden:true})
  const ref=uid=>fs.doc(db[uid],'sparkRooms',code)
  await assertFails(fs.getDocs(fs.collection(db.eve,'sparkRooms')))
  await assertFails(fs.getDoc(fs.doc(db.eve,'sparkProfiles','alice')))
  await assertFails(fs.updateDoc(fs.doc(db.alice,'sparkProfiles','alice'),{points:50}))
  await assertFails(fs.updateDoc(ref('alice'),{hidden:false}))
  await send('bob','join',{code,color:'Blue'})
  await send('bob','leave',{code})
  for (const [i,uid] of ids.slice(1,4).entries()) await send(uid,'join',{code,color:['Blue','Gold','Pink'][i]})
  await assertFails(fs.updateDoc(ref('bob'),{started:true}))
  await assertFails(fs.updateDoc(ref('alice'),{capacity:5}))
  await assertFails(fs.updateDoc(ref('alice'),{'picks.bob':'Mint'}))
  await send('alice','start',{code})
  await assertFails(fs.updateDoc(ref('alice'),{started:false}))
  await assertFails(fs.getDoc(ref('eve')))
  const {room,game}=replay((await fs.getDoc(ref('alice'))).data())
  const actor=room.players.find(p=>p.color===game.seats[game.turn]).uid
  await assertFails(fs.updateDoc(ref('bob'),{log:[{uid:'alice',from:null,to:0}]}))
  await send(actor,'move',{code,revision:0,from:null,to:0})
  await assertFails(fs.updateDoc(ref(actor),{log:[]}))
  for (const uid of ids.slice(0,4)) await send(uid,'leave',{code})
  console.log('Spark rules checks passed')
} finally {
  await env.cleanup()
}
