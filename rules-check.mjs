// Run via Firebase emulators:exec with the demo project only.
import {initializeTestEnvironment, assertFails} from '@firebase/rules-unit-testing'
import * as fs from 'firebase/firestore'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {postChat,submitComment} from './public/community.js'
import {moves,paused,act,scoringNeighbors} from './public/game.js'
import {initializePerformance,settleRoom,settleSolo,roomDirectory,publicDirectory,commands,replay,automatic,removeRetiredRoom} from './public/spark.js'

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
  const guest=env.authenticatedContext('guest',{firebase:{sign_in_provider:'anonymous'}}).firestore()
  const guestCommand=commands(fs,guest,'guest')
  await guestCommand({action:'register',name:'anonymous_123456'})
  const alone=await guestCommand({action:'create',capacity:7,color:'Blue',shape:'honeycomb'})
  const handoff=await guestCommand({action:'start',code:alone,localIfAlone:true})
  assert.equal(handoff.solo.picks.guest,'Blue')
  assert.equal(handoff.solo.capacity,7)
  assert.equal(handoff.solo.shape,'honeycomb')
  assert.equal((await fs.getDoc(fs.doc(guest,'sparkRooms',alone))).exists(),false)
  assert.equal((await fs.getDoc(fs.doc(guest,'sparkProfiles','guest'))).data().room,null)
  const quick=await guestCommand({action:'quick'})
  const quickRef=fs.doc(guest,'sparkRooms',quick)
  const quickData=(await fs.getDoc(quickRef)).data()
  assert.equal(replay(quickData).game.bots.size,2)
  assert.equal(quickData.botVersion,1)
  await assertFails(fs.updateDoc(quickRef,{botVersion:2}))
  for(const invalid of [{},{from:null,to:64},{from:3,to:4,capture:'move'}]) {
    await assertFails(fs.updateDoc(quickRef,{playedAt:fs.serverTimestamp(),
      log:[{kind:'bot',rules:7,uid:'guest',...invalid}]}))
  }
  await assertFails(fs.getDoc(fs.doc(db.bob,'sparkRooms',quick)))
  await assertFails(fs.updateDoc(quickRef,{botLevel:'advanced'}))
  await guestCommand({action:'move',code:quick,revision:0,round:0,from:null,to:27})
  await guestCommand({action:'bot',code:quick,round:0,revision:1})
  const recorded=(await fs.getDoc(quickRef)).data().log.at(-1)
  assert.equal(recorded.kind,'bot')
  assert.ok(Number.isInteger(recorded.to))
  await guestCommand({action:'rename',name:'guest_registered'})
  await guestCommand({action:'away',code:quick,round:0})
  const invalid=fs.writeBatch(guest)
  invalid.update(fs.doc(guest,'sparkProfiles','guest'),{room:'999999',round:0})
  invalid.set(fs.doc(guest,'sparkRooms','999999'),{
    ...quickData,players:[{uid:'guest',name:'guest_registered'}],
    size:10,log:[],playedAt:fs.serverTimestamp()
  })
  await assertFails(invalid.commit())
  const avatar=uid=>fs.doc(db[uid],'sparkAvatars','alice')
  await send('alice','photo',{photo:'https://lh3.googleusercontent.com/a/photo=s96-c',initial:true})
  await send('alice','photo',{photo:'data:image/jpeg;base64,'+'a'.repeat(16000)})
  assert.ok((await fs.getDoc(avatar('bob'))).data().photo.startsWith('data:image/jpeg'))
  await assertFails(fs.setDoc(avatar('bob'),{photo:null}))
  await assertFails(fs.getDocs(fs.collection(db.bob,'sparkAvatars')))
  await assertFails(fs.getDoc(fs.doc(env.unauthenticatedContext().firestore(),'sparkAvatars','alice')))
  await assertFails(fs.setDoc(avatar('alice'),{photo:'https://example.com/photo'}))
  await assertFails(fs.setDoc(avatar('alice'),{photo:'data:image/jpeg;base64,'+'a'.repeat(32768)}))
  await send('alice','photo',{photo:null})
  const code=await send('alice','create',{capacity:4,color:'Violet',hidden:true,captureMode:'choose',botLevel:'medium',level:3})
  const ref=uid=>fs.doc(db[uid],'sparkRooms',code)
  await assertFails(fs.getDocs(fs.collection(db.eve,'sparkRooms')))
  await assertFails(fs.getDoc(fs.doc(db.eve,'sparkProfiles','alice')))
  await assertFails(fs.updateDoc(fs.doc(db.alice,'sparkProfiles','alice'),{points:50}))
  await assertFails(fs.updateDoc(ref('alice'),{hidden:false}))
  await assertFails(fs.updateDoc(ref('alice'),{diagonals:false}))
  await assertFails(fs.updateDoc(ref('alice'),{captureMode:'move'}))
  await assertFails(fs.updateDoc(ref('alice'),{botLevel:'basic'}))
  await send('bob','join',{code,color:'Blue'})
  await send('bob','rename',{name:'bobby'})
  await assertFails(fs.deleteDoc(fs.doc(db.eve,'sparkHandles','handle-bobby')))
  await send('bob','leave',{code})
  for (const [i,uid] of ids.slice(1,4).entries()) await send(uid,'join',{code,level:[3,2,3][i],color:['Blue','Gold','Pink'][i]})
  await assertFails(fs.updateDoc(ref('bob'),{started:true}))
  await assertFails(fs.updateDoc(ref('alice'),{capacity:5}))
  await assertFails(fs.updateDoc(ref('alice'),{'picks.bob':'Mint'}))
  await send('alice','start',{code,localIfAlone:true})
  await assertFails(fs.updateDoc(ref('alice'),{captureMode:'add'}))
  await assertFails(fs.updateDoc(ref('bob'),{botLevel:'advanced'}))
  await assertFails(fs.updateDoc(ref('alice'),{started:false}))
  await assertFails(fs.getDoc(ref('eve')))
  const {room,game}=replay((await fs.getDoc(ref('alice'))).data())
  assert.equal(game.botLevel,'novice')
  const cards=(who,owner=who)=>fs.collection(db[who],'sparkProfiles',owner,'cards')
  const card=(who,owner=who)=>fs.doc(cards(who,owner),code)
  const page=fs.query(cards('alice'),fs.orderBy('playedAt','desc'),fs.limit(5))
  assert.equal((await fs.getDocs(page)).docs[0].id,code)
  assert.equal((await fs.getDoc(card('bob'))).data().earned,0)
  await assertFails(fs.getDocs(cards('alice','bob')))
  await assertFails(fs.updateDoc(card('alice','bob'),{earned:100}))
  await assertFails(fs.setDoc(card('eve'),{earned:0,playedAt:fs.serverTimestamp()}))
  await assertFails(fs.updateDoc(card('alice'),{unrelated:true}))
  const aliceProfile=fs.doc(db.alice,'sparkProfiles','alice')
  const stats=async()=> (await fs.getDoc(aliceProfile)).data().performance
  assert.deepEqual(await stats(),{totalScore:0,solo:{}})
  await assertFails(fs.updateDoc(card('alice'),{earned:7}))
  await assertFails(fs.updateDoc(aliceProfile,{'performance.totalScore':7}))
  await assertFails(fs.updateDoc(aliceProfile,{'performance.source':code,'performance.totalScore':7}))
  const initialCard=(await fs.getDoc(card('alice'))).data()
  const update={...initialCard,earned:7,settled:1}
  await settleRoom(fs,db.alice,'alice',code,update)
  await settleRoom(fs,db.alice,'alice',code,update)
  assert.equal((await stats()).totalScore,7)
  assert.deepEqual((await fs.getDoc(avatar('bob'))).data(),{name:'alice',photo:null,totalScore:7})
  await assertFails(fs.updateDoc(avatar('alice'),{totalScore:999}))
  await assertFails(fs.updateDoc(avatar('alice'),{name:'bob'}))
  await assertFails(fs.updateDoc(avatar('alice'),{solo:{}}))
  await assertFails(fs.updateDoc(avatar('bob'),{totalScore:7}))
  const device={id:crypto.randomUUID(),rounds:1,score:-2}
  await settleSolo(fs,db.alice,'alice',device,true)
  await settleSolo(fs,db.alice,'alice',device,true)
  assert.equal((await stats()).totalScore,5)
  assert.equal((await fs.getDoc(avatar('bob'))).data().totalScore,5)
  await settleSolo(fs,db.alice,'alice',{...device,rounds:3,score:0})
  await settleSolo(fs,db.alice,'alice',device,true)
  assert.equal((await stats()).totalScore,7)
  await assertFails(settleSolo(fs,db.alice,'alice',{...device,rounds:4,score:900}))
  await assertFails(settleSolo(fs,db.bob,'alice',device))
  const sums=await fs.getAggregateFromServer(cards('alice'),{earned:fs.sum('earned'),total:fs.count()})
  assert.deepEqual(sums.data(),{earned:7,total:1})
  const actor=room.players.find(p=>p.color===game.seats[game.turn]).uid
  const tryMove=(reference,uid,move)=>fs.updateDoc(reference,{playedAt:fs.serverTimestamp(),
    log:[{uid,rules:7,kind:'move',...move}]})
  await assertFails(tryMove(ref(actor),actor,{from:null,to:0,capture:'add'}))
  await assertFails(tryMove(ref(actor),actor,{from:1,to:0}))
  await assertFails(tryMove(ref(actor),actor,{from:1,to:0,capture:'choose'}))
  await assertFails(fs.updateDoc(ref('bob'),{log:[{uid:'alice',from:null,to:0}]}))
  await send(actor,'move',{code,round:0,revision:0,from:null,to:0})
  await assertFails(fs.updateDoc(ref(actor),{log:[]}))
  await assertFails(fs.updateDoc(ref('alice'),{round:1,log:[{uid:'alice',kind:'back'}]}))
  const tick={code,round:0,revision:1}
  await send('alice','restart',tick)
  const proposed=(await fs.getDoc(ref('bob'))).data()
  await assertFails(fs.updateDoc(ref('bob'),{playedAt:fs.serverTimestamp(),
    log:[...proposed.log,{kind:'agree',uid:'cara',rules:7,proposal:2}]}))
  await send('bob','agree',{...tick,proposal:2})
  await send('dave','decline',{...tick,proposal:2})
  assert.equal(replay((await fs.getDoc(ref('bob'))).data()).game.board[0].length,1)
  await send('cara','restart',{...tick,revision:4})
  for (const uid of ['alice','bob','dave']) await send(uid,'agree',{...tick,proposal:5})
  assert.deepEqual(replay((await fs.getDoc(ref('bob'))).data()).game,game)
  for (const [from,to,capture] of [[null,0],[null,2],[null,4],[null,6],[null,1],[2,1,'add'],[null,5],[6,5,'move']]) {
    const {room:r,game:g}=replay((await fs.getDoc(ref('alice'))).data())
    const uid=r.players.find(p=>p.color===g.seats[g.turn]).uid
    await send(uid,'move',{code,round:0,revision:r.revision,from,to,capture})
  }
  const captured=replay((await fs.getDoc(ref('bob'))).data()).game
  assert.equal(captured.board[2].length,1)
  assert.equal(captured.board[6].length,0)
  for(const uid of ids.slice(0,4)) await send(uid,'away',{code,round:0})
  const mine=uid=>fs.query(fs.collection(db[uid],'sparkRooms'),fs.where('members','array-contains',uid))
  const other=await send('alice','create',{capacity:3,color:'Blue',hidden:false,target:6,captureMode:'add',botLevel:'advanced',diagonals:false})
  const second=fs.doc(db.alice,'sparkRooms',other)
  await assertFails(fs.updateDoc(second,{target:9}))
  const created=(await fs.getDoc(second)).data()
  assert.equal(created.expanding,true)
  assert.equal(created.size,10)
  await assertFails(fs.updateDoc(second,{expanding:false}))
  // Keep the expanding game reproducible as the bots choose their moves.
  await env.withSecurityRulesDisabled(ctx=>fs.updateDoc(fs.doc(ctx.firestore(),'sparkRooms',other),{seed:1}))
  await send('alice','start',{code:other})
  for (const to of [0,5,10,59,95,100]) await assertFails(tryMove(second,'alice',{from:null,to}))
  await assertFails(tryMove(second,'alice',{from:1,to:0,capture:'move'}))
  await assertFails(tryMove(second,'alice',{from:1,to:0}))
  assert.equal((await fs.getDocs(mine('alice'))).size,2)
  assert.equal((await fs.getDocs(mine('eve'))).size,0)
  await assertFails(fs.getDocs(fs.query(fs.collection(db.eve,'sparkRooms'),fs.where('members','array-contains','alice'))))
  await assertFails(fs.updateDoc(second,{target:7}))
  await send('bob','back',{code,round:0})
  const waiting=(await fs.getDoc(ref('bob'))).data()
  assert.ok(paused(replay(waiting).game))
  await send('bob','bot',{code,round:0,revision:waiting.log.length})
  assert.equal((await fs.getDoc(ref('bob'))).data().log.length,waiting.log.length)
  await assertFails(fs.updateDoc(ref('bob'),{log:[...waiting.log,{kind:'bot',uid:'bob'}]}))
  async function finish(reference,id) {
    for(let i=0;i<=338;i++){
      const {room:r,game:g}=replay((await fs.getDoc(reference)).data())
      if(g.over) return
      const tick={code:id,round:0,revision:r.revision}
      if(automatic(g)) await send('alice','bot',tick)
      else {
        const actor=r.players.find(p=>p.color===g.seats[g.turn]).uid
        await send(actor,'move',{...tick,...moves(g)[0]})
      }
    }
    assert.fail('game did not finish')
  }
  await finish(second,other)
  assert.ok(replay((await fs.getDoc(second)).data()).game.board.length>100)
  await send('alice','leave',{code:other,round:0})
  await send('alice','rejoin',{code:other})
  const restarted=(await fs.getDoc(second)).data()
  assert.equal(restarted.round,1)
  assert.equal(restarted.target,6)
  assert.equal(restarted.diagonals,false)
  await assertFails(fs.updateDoc(second,{diagonals:true}))
  assert.equal(restarted.captureMode,'add')
  assert.equal(restarted.botLevel,'advanced')
  await assertFails(fs.updateDoc(second,{botLevel:'basic'}))
  await send('alice','away',{code:other,round:1})
  for (const uid of ['alice','cara','dave']) await send(uid,'back',{code})
  await finish(ref('alice'),code)
  await send('alice','again',{code,round:0})
  assert.equal((await fs.getDoc(card('alice'))).data().earned,7)
  await send('bob','leave',{code,round:0})
  await send('bob','view',{code})
  assert.equal((await fs.getDoc(fs.doc(db.bob,'sparkProfiles','bob'))).data().round,0)
  await send('bob','again',{code,round:0})
  await send('cara','leave',{code,round:0})
  await send('cara','rename',{name:'caramel'})
  await send('cara','rejoin',{code})
  assert.equal((await fs.getDoc(ref('bob'))).data().names.cara,'caramel')
  await assertFails(fs.updateDoc(ref('bob'),{'names.cara':'changed'}))
  assert.equal((await fs.getDoc(ref('bob'))).data().round,1)
  await assertFails(fs.getDoc(fs.doc(db.eve,'sparkRooms',code,'rounds','0')))
  const settings={capacity:3,color:'Mint',hidden:false,captureMode:'move',shape:'honeycomb',size:10}
  const original=await send('eve','create',settings)
  const fixed=fs.doc(db.eve,'sparkRooms',original)
  const valid=(await fs.getDoc(fixed)).data()
  assert.equal(valid.diagonals,false)
  assert.equal(valid.zigzag,true)
  await send('eve','leave',{code:original})
  for (const invalid of [{players:[{...valid.players[0],level:4}]},{players:[{...valid.players[0],level:5}]},
    {mining:'unknown'},{mining:'batch'},{mining:'batch-hidden'},{expanding:true},{expanding:true,size:6,target:6},{botVersion:2},{captureMode:'other'},{botLevel:'expert'},{diagonals:'no'},{shape:'disk'},
    {size:4},{size:12},{diagonals:true},{zigzag:false},{shape:'square',size:4}]) {
    const batch=fs.writeBatch(db.eve)
    batch.set(fixed,{...valid,...invalid})
    batch.update(fs.doc(db.eve,'sparkProfiles','eve'),{room:original,round:0})
    await assertFails(batch.commit())
  }
  const standard=await send('eve','create',settings)
  const large=fs.doc(db.eve,'sparkRooms',standard)
  await assertFails(fs.updateDoc(large,{shape:'square'}))
  await assertFails(fs.updateDoc(large,{size:6}))
  await assertFails(fs.updateDoc(large,{zigzag:fs.deleteField()}))
  await send('eve','start',{code:standard})
  await assertFails(fs.deleteDoc(large))
  await assertFails(fs.deleteDoc(fs.doc(db.alice,'sparkRooms',code,'rounds','0')))
  await assertFails(tryMove(fs.doc(db.eve,'sparkRooms',standard),'eve',{from:1,to:0,capture:'add'}))
  await assertFails(tryMove(large,'eve',{from:null,to:100}))
  await assertFails(tryMove(large,'eve',{kind:'auto',enabled:1}))
  await assertFails(tryMove(large,'alice',{kind:'auto',enabled:true}))
  await tryMove(large,'eve',{from:null,to:99})
  const opts={code:standard,round:0}
  await send('eve','auto',{...opts,enabled:true})
  await send('eve','away',opts)
  const delegated=(await fs.getDoc(large)).data()
  assert.ok(automatic(replay(delegated).game))
  await send('eve','bot',{...opts,revision:delegated.log.length})
  assert.equal((await fs.getDoc(large)).data().log.length,delegated.log.length+1)
  await send('eve','back',{code:standard})
  await send('eve','auto',{...opts,enabled:false})
  await env.withSecurityRulesDisabled(async context=>{
    await fs.setDoc(fs.doc(context.firestore(),'sparkProfiles','legacy'),{room:null,points:12,name:'legacy'})
  })
  const retired=original
  const legacyRoom=db=>fs.doc(db,'sparkRooms',retired)
  const legacyRound=(db,i)=>fs.doc(db,'sparkRooms',retired,'rounds',String(i))
  const members=['first','second']
  await env.withSecurityRulesDisabled(async context=>{
    const admin=context.firestore()
    await fs.setDoc(legacyRoom(admin),{shape:'honeycomb',size:6,round:16,started:true,members})
    for(const uid of members) await fs.setDoc(fs.doc(admin,'sparkProfiles',uid),{room:retired,round:16,legacy:null,name:uid,points:8})
    for(let i=0;i<16;i++) await fs.setDoc(legacyRound(admin,i),{round:i,log:[]})
  })
  await assertFails(fs.deleteDoc(legacyRoom(db.eve)))
  await assertFails(fs.deleteDoc(legacyRound(db.eve,0)))
  for (const uid of members) {
    const client=env.authenticatedContext(uid).firestore()
    await removeRetiredRoom(fs,client,uid,retired)
    const user=(await fs.getDoc(fs.doc(client,'sparkProfiles',uid))).data()
    assert.equal(user.room,null)
    assert.equal(user.points,8)
  }
  await env.withSecurityRulesDisabled(async context=>{
    const admin=context.firestore()
    assert.equal((await fs.getDoc(legacyRoom(admin))).exists(),false)
    assert.equal((await fs.getDocs(fs.collection(legacyRoom(admin),'rounds'))).size,0)
  })
  const oldDb=env.authenticatedContext('legacy').firestore()
  await commands(fs,oldDb,'legacy')({action:'migrate'})
  assert.equal((await fs.getDoc(fs.doc(oldDb,'sparkProfiles','legacy'))).data().points,12)
  // Exercise the real SDK's snapshot cursors with tied timestamps and a
  // private aggregate. Only a user action may open the next five documents.
  const paged=env.authenticatedContext('reader').firestore()
  await env.withSecurityRulesDisabled(async context=>{
    const admin=context.firestore(),batch=fs.writeBatch(admin)
    batch.set(fs.doc(admin,'sparkProfiles','reader'),{name:'reader',points:4,legacy:null,room:null})
    for (let i=0;i<103;i++) {
      const id=String(100000+i)
      const playedAt=fs.Timestamp.fromMillis(100000+Math.floor(i/2))
      batch.set(fs.doc(admin,'sparkRooms',id),{...quickData,members:['reader'],playedAt})
      batch.set(fs.doc(admin,'sparkProfiles','reader','cards',id),{earned:1,playedAt})
    }
    await batch.commit()
  })
  const seen=new Set(),errors=[]
  const readerProfile=fs.doc(paged,'sparkProfiles','reader')
  const performance=await initializePerformance(fs,paged,'reader',(await fs.getDoc(readerProfile)).data())
  assert.equal(performance.totalScore,107)
  assert.equal((await fs.getDoc(readerProfile)).data().performance.totalScore,107)
  let more
  const directory=roomDirectory(fs,paged,'reader',{
    onRoom:snap=>seen.add(snap.id),onPage:hasMore=>{more=hasMore},
    onError:err=>errors.push(err)
  })
  async function expectPage(count) {
    for(let i=0;i<100 && seen.size<count && !errors.length;i++) await new Promise(done=>setTimeout(done,30))
    if(errors.length) throw errors[0]
    assert.equal(seen.size,count)
    assert.equal(more,true)
  }
  try {
    await directory.ready()
    await expectPage(5)
    assert.ok(seen.has('100102'))
    await directory.more()
    await expectPage(10)
    await directory.more()
    await expectPage(15)
  } finally {directory.stop()}
  const imported=env.authenticatedContext('returning').firestore()
  const prior={name:'returning',points:11,room:null,legacy:null}
  await env.withSecurityRulesDisabled(async context=>{
    const admin=context.firestore(),batch=fs.writeBatch(admin)
    batch.set(fs.doc(admin,'sparkProfiles','returning'),prior)
    for (let i=0;i<8;i++) {
      const sample={...quickData,members:['returning'],picks:{returning:'Violet'},
        players:[{uid:'returning',name:'returning'}]}
      batch.set(fs.doc(admin,'sparkRooms',String(200000+i)),sample)
    }
    await batch.commit()
  })
  const baseline=await initializePerformance(fs,imported,'returning',prior)
  assert.equal(baseline.totalScore,11)
  assert.equal((await fs.getDocs(fs.collection(imported,'sparkProfiles','returning','cards'))).size,8)
  assert.equal((await initializePerformance(fs,imported,'returning',{performance:baseline})).totalScore,11)
  // A guest can discover a public lobby without being able to list rooms,
  // publish fake activity or read the participants' game after it starts.
  const lobbyUsers=['hostx','secondx','thirdx','visitorx']
  for(const uid of lobbyUsers) {
    db[uid]=env.authenticatedContext(uid).firestore()
    await send(uid,'register',{name:uid})
  }
  const [host,secondPlayer,third,visitor]=lobbyUsers
  const summary=id=>fs.doc(db[visitor],'sparkPublic',id)
  const published=async id=>(await fs.getDoc(summary(id))).data()
  const local=await send(host,'create',{color:'Blue'})
  await send(host,'start',{code:local,localIfAlone:true})
  assert.equal(await published(local),undefined)
  const publicCode=await send(host,'create',{color:'Mint',capacity:3,isPublic:true,target:9})
  const publicRef=fs.doc(db[host],'sparkPublic',publicCode)
  const publicRoom=fs.doc(db[visitor],'sparkRooms',publicCode)
  const publicList=fs.collection(guest,'sparkPublic')
  const listingQuery=fs.query(publicList,fs.orderBy('playedAt','desc'),fs.limit(5))
  const publicCards=await fs.getDocs(listingQuery)
  assert.deepEqual(publicCards.docs.map(d=>d.id),[publicCode])
  const firstCard=publicCards.docs[0].data()
  assert.deepEqual(Object.keys(firstCard).sort(),['bots','capacity','captureMode','diagonals','hidden','openAt','picks','playedAt','round','seats','shape','size','started','target'])
  assert.deepEqual(firstCard.picks,{[host]:'Mint'})
  assert.deepEqual(firstCard.bots,[])
  assert.equal(firstCard.size,10)
  const openQuery=fs.query(publicList,fs.orderBy('openAt','desc'),fs.limit(5))
  assert.equal((await fs.getDocs(openQuery)).size,1)
  await assertFails(fs.getDocs(publicList))
  await assertFails(fs.getDocs(fs.query(publicList,fs.limit(6))))
  await assertFails(fs.updateDoc(summary(publicCode),{seats:2,playedAt:fs.serverTimestamp()}))
  await assertFails(fs.updateDoc(publicRef,{playedAt:fs.serverTimestamp()}))
  await assertFails(fs.updateDoc(publicRef,{log:[],playedAt:fs.serverTimestamp()}))
  await assertFails(fs.deleteDoc(publicRef))
  await send(secondPlayer,'join',{code:publicCode,color:'Gold'})
  assert.equal((await published(publicCode)).seats,2)
  await send(host,'leave',{code:publicCode})
  assert.equal((await published(publicCode)).seats,1)
  await send(host,'join',{code:publicCode,color:'Mint'})
  await send(third,'join',{code:publicCode,color:'Pink'})
  assert.equal((await fs.getDocs(openQuery)).size,0)
  await assert.rejects(send(visitor,'join',{code:publicCode,color:'Blue'}),/full/)
  await send(third,'leave',{code:publicCode})
  await send(secondPlayer,'start',{code:publicCode,localIfAlone:true})
  assert.equal((await published(publicCode)).started,true)
  assert.deepEqual((await published(publicCode)).picks,{[host]:'Mint',[secondPlayer]:'Gold'})
  assert.equal((await published(publicCode)).bots.length,1)
  assert.equal((await fs.getDocs(openQuery)).size,0)
  await assertFails(fs.getDoc(publicRoom))
  await assertFails(send(visitor,'join',{code:publicCode,color:'Blue'}))
  const publicGame=(await fs.getDoc(fs.doc(db[host],'sparkRooms',publicCode))).data()
  const state=replay(publicGame)
  const active=state.room.players.find(p=>p.color===state.game.seats[state.game.turn])
  if (active) await send(active.uid,'move',{code:publicCode,round:0,revision:0,...moves(state.game)[0]})
  else await send(host,'bot',{code:publicCode,round:0,revision:0})
  assert.equal((await published(publicCode)).seats,2)
  assert.ok((await published(publicCode)).playedAt.toMillis()>=firstCard.playedAt.toMillis())
  const viewers=(user,id=publicCode)=>fs.collection(db[user],'sparkRooms',id,'viewers')
  const presence=(user,id=publicCode)=>fs.doc(viewers(user,id),user)
  const arrive=(user,id)=>fs.setDoc(presence(user,id),{seen:fs.serverTimestamp()})
  const channel=(user,group,id=publicCode)=>fs.doc(db[user],'sparkRooms',id,'channels',group)
  const chat=(user,group,text,peer=null)=>postChat(fs,channel(user,group),user,user,text,peer)
  assert.equal((await published(publicCode)).live,true)
  await assertFails(arrive(host))
  await assertFails(arrive(visitor,quick))
  // Only a nonmember with a live presence can observe a private multiplayer
  // game. The code grants no seat, archive, listing or player chat access.
  const privateUsers=['codehost','codeplayer']
  for (const id of privateUsers) {
    db[id]=env.authenticatedContext(id).firestore()
    await send(id,'register',{name:id})
  }
  const secret=await send('codehost','create',{color:'Mint',mining:'gradual'})
  await send('codeplayer','join',{code:secret,color:'Gold'})
  await assertFails(arrive(visitor,secret))
  await send('codehost','start',{code:secret})
  const privateBoard=fs.doc(db[visitor],'sparkRooms',secret)
  assert.equal(await published(secret),undefined)
  await assertFails(fs.getDoc(privateBoard))
  await assertFails(arrive('codeplayer',secret))
  await arrive(visitor,secret)
  const observed=(await fs.getDoc(privateBoard)).data()
  assert.deepEqual(observed.members,privateUsers)
  assert.equal(observed.prior.Mint,0)
  await assertFails(fs.updateDoc(privateBoard,{log:[],playedAt:fs.serverTimestamp()}))
  await assertFails(fs.getDoc(channel(visitor,'players',secret)))
  await assertFails(fs.getDoc(fs.doc(privateBoard,'rounds','0')))
  await fs.deleteDoc(presence(visitor,secret))
  await assertFails(fs.getDoc(privateBoard))
  const updated=await published(publicCode)
  assert.equal(Object.keys(updated.points).length,3)
  assert.equal(updated.prior.Gold,0)
  assert.equal(updated.finished,false)
  const activeQuery=fs.query(publicList,fs.orderBy('watchAt','desc'),fs.limit(5))
  assert.deepEqual((await fs.getDocs(activeQuery)).docs.map(d=>d.id),[publicCode])
  assert.ok(updated.watchAt.isEqual(updated.playedAt))
  // Simulate a pre-upgrade listing and ensure a member can backfill it without
  // changing the last activity time.
  await env.withSecurityRulesDisabled(async ctx=>{
    const admin=ctx.firestore()
    await fs.updateDoc(fs.doc(admin,'sparkRooms',publicCode),{prior:fs.deleteField()})
    await fs.updateDoc(fs.doc(admin,'sparkPublic',publicCode),{points:fs.deleteField(),prior:fs.deleteField(),finished:fs.deleteField()})
  })
  await send(host,'scorecard',{code:publicCode,round:0})
  assert.deepEqual(await published(publicCode),updated)
  await send(secondPlayer,'away',{code:publicCode,round:0})
  assert.equal((await fs.getDocs(activeQuery)).size,0)
  await send(secondPlayer,'back',{code:publicCode})
  assert.equal((await fs.getDocs(activeQuery)).size,1)
  await assertFails(fs.setDoc(presence(visitor),{seen:fs.Timestamp.now(),name:'extra'}))
  await arrive(visitor)
  assert.deepEqual((await fs.getDoc(publicRoom)).data().log.slice(1).map(e=>e.kind),['away','back'])
  assert.equal((await fs.getDocs(fs.query(viewers(host),fs.where('seen','>',new Date(0))))).size,1)
  await assertFails(fs.updateDoc(publicRoom,{log:[],playedAt:fs.serverTimestamp()}))
  await assertFails(fs.getDoc(fs.doc(publicRoom,'rounds','0')))
  await assertFails(fs.getDoc(channel(visitor,'players')))
  await assertFails(fs.getDoc(channel(host,'viewers')))
  await assertFails(fs.getDoc(channel(visitor,'other')))
  await assertFails(fs.setDoc(channel(visitor,'players'),{messages:[]}))
  await assertFails(fs.setDoc(channel(host,'viewers'),{messages:[]}))
  await assert.rejects(chat(visitor,'viewers','Alone',third))
  await arrive(third)
  await chat(visitor,'viewers','Nice move',third)
  assert.equal((await fs.getDoc(channel(third,'viewers'))).data().messages[0].text,'Nice move')
  await chat(host,'players','Your turn')
  await chat(secondPlayer,'players','Thanks')
  const messages=(await fs.getDoc(channel(host,'players'))).data().messages
  assert.deepEqual(messages.map(m=>m.text),['Your turn','Thanks'])
  const forged={messages:[...messages,{uid:secondPlayer,name:secondPlayer,text:'spoof'}],at:fs.serverTimestamp(),peer:null}
  await assertFails(fs.setDoc(channel(host,'players'),forged))
  await assertFails(fs.deleteDoc(channel(host,'players')))
  await assert.rejects(chat(host,'players','x'.repeat(241)))
  // Test the exact truncation boundary with a real, rules-checked append.
  await env.withSecurityRulesDisabled(async context=>{
    const full=Array.from({length:30},(_,i)=>({uid:host,name:host,text:String(i)}))
    await fs.setDoc(fs.doc(context.firestore(),'sparkRooms',publicCode,'channels','players'),
      {messages:full,at:fs.serverTimestamp(),peer:null})
  })
  await chat(secondPlayer,'players','30')
  const recent=(await fs.getDoc(channel(host,'players'))).data().messages
  assert.deepEqual(recent.map(m=>m.text),Array.from({length:30},(_,i)=>String(i+1)))
  await fs.deleteDoc(presence(visitor))
  await assertFails(fs.getDoc(publicRoom))
  await assertFails(fs.getDoc(channel(visitor,'viewers')))
  await fs.deleteDoc(presence(third))
  const ephemeral=await send(visitor,'create',{color:'Pink',isPublic:true})
  await send(visitor,'leave',{code:ephemeral})
  assert.equal(await published(ephemeral),undefined)
  // Load two pages of lobbies, then move an older room to the front.
  // The refreshed cursor must neither duplicate the room nor skip a seat.
  const seats=Array.from({length:11},(_,i)=>String(840000+i))
  await env.withSecurityRulesDisabled(async context=>{
    const admin=context.firestore(),batch=fs.writeBatch(admin)
    for (const [i,id] of seats.entries()) {
      const time=fs.Timestamp.fromMillis(1000-i)
      batch.set(fs.doc(admin,'sparkPublic',id),{...firstCard,playedAt:time,openAt:time})
    }
    await batch.commit()
  })
  let pageIds=[],hasNext
  const feed=publicDirectory(fs,guest,'open',(items,next,loading)=>{
    if (!loading) {pageIds=[...items.keys()];hasNext=next}
  },err=>errors.push(err))
  async function expectListings(ids,next) {
    for(let i=0;i<150 && pageIds.join()!==ids.join() && !errors.length;i++)
      await new Promise(done=>setTimeout(done,30))
    if (errors.length) throw errors[0]
    assert.deepEqual(pageIds,ids)
    assert.equal(hasNext,next)
  }
  try {
    await expectListings(seats.slice(0,5),true)
    feed.more()
    await expectListings(seats.slice(0,10),true)
    const latest=seats.pop()
    await env.withSecurityRulesDisabled(async context=>{
      const admin=context.firestore(),time=fs.Timestamp.fromMillis(2000)
      await fs.updateDoc(fs.doc(admin,'sparkPublic',latest),{playedAt:time,openAt:time})
    })
    seats.unshift(latest)
    await expectListings(seats.slice(0,10),true)
    feed.more()
    await expectListings(seats,false)
  } finally {feed.stop()}
  const publicSolo=await send(visitor,'create',{color:'Pink',isPublic:true,mining:'gradual-hidden'})
  await send(visitor,'start',{code:publicSolo,localIfAlone:true})
  assert.equal((await published(publicSolo)).live,true)
  assert.equal((await published(publicSolo)).diamonds,true)
  await assertFails(fs.getDoc(channel(visitor,'players',publicSolo)))
  await arrive(third,publicSolo)
  const withBots=(await fs.getDoc(fs.doc(db[third],'sparkRooms',publicSolo))).data()
  assert.equal(replay(withBots).game.bots.size,2)
  assert.equal(withBots.version,14)
  assert.equal(withBots.mining,'gradual-hidden')
  const miningRef=fs.doc(db[visitor],'sparkRooms',publicSolo)
  await assertFails(fs.updateDoc(miningRef,{mining:'gradual'}))
  // The rules check the log format and membership. Replay also verifies
  // that the power was earned, and that its source/target are legal.
  for (const event of [{from:null,to:4,capture:'block'},{from:null,to:4,capture:'clean'},{from:4,to:5,capture:'shift'}]) {
    const log=(await fs.getDoc(miningRef)).data().log
    const batch=fs.writeBatch(db[visitor])
    batch.update(miningRef,{playedAt:fs.serverTimestamp(),log:[...log,{uid:visitor,rules:7,kind:'move',...event}]})
    batch.update(summary(publicSolo),{playedAt:fs.serverTimestamp(),watchAt:fs.serverTimestamp()})
    await batch.commit()
    assert.equal(replay((await fs.getDoc(miningRef)).data()).game.turns,undefined)
  }
  // New finite diamond games cannot address an eleventh row.
  const limited=await fs.getDoc(miningRef)
  const tooFar=fs.writeBatch(db[visitor])
  tooFar.update(miningRef,{playedAt:fs.serverTimestamp(),log:[...limited.data().log,
    {uid:visitor,rules:7,kind:'move',from:null,to:100}]})
  tooFar.update(summary(publicSolo),{playedAt:fs.serverTimestamp(),watchAt:fs.serverTimestamp()})
  await assertFails(tooFar.commit())
  // Private data cannot be copied to the signed-in directory.
  const tour='tourplayer'
  db[tour]=env.authenticatedContext(tour).firestore()
  await send(tour,'register',{name:tour})
  await send(tour,'details',{country:'AR',about:'Hello',birthdate:'1992-02-29'})
  const face=fs.doc(db[tour],'sparkAvatars',tour)
  assert.equal((await fs.getDoc(face)).data().country,'AR')
  assert.ok(!('birthdate' in (await fs.getDoc(face)).data()))
  await assertFails(fs.getDoc(fs.doc(db.bob,'sparkProfiles',tour)))
  await assertFails(fs.updateDoc(face,{birthdate:'1992-02-29'}))
  await assertFails(fs.updateDoc(face,{about:'x'.repeat(401)}))
  await assertFails(fs.updateDoc(face,{country:'Argentina'}))
  await send(tour,'details',{about:'Updated'})
  await send(tour,'details',{birthdate:'1993-02-28'})
  const profileCard=(await fs.getDoc(fs.doc(db[tour],'sparkAvatars',tour))).data()
  assert.equal(profileCard.country,'AR')
  assert.equal(profileCard.about,'Updated')
  assert.equal(profileCard.birthdate,undefined)
  await send(tour,'details',{country:'',about:'',birthdate:''})
  const challenge=await send(tour,'create',{color:'Violet',tournament:true,isPublic:true})
  await send(tour,'start',{code:challenge})
  assert.equal((await published(challenge)).stage,1)
  const tourRef=fs.doc(db[tour],'sparkRooms',challenge)
  await assertFails(fs.updateDoc(tourRef,{stage:2}))
  // Build a completed attempt with the same replay code, then test the
  // real archive, stage transition, summary and first move as the owner.
  const tourStart=(await fs.getDoc(tourRef)).data()
  for(const stage of [1,2,3,4,5,6,7,8,9]) {
    const seed=[0,1,1,25,2,1,10,12,1,4][stage]
    const sample={...tourStart,seed,round:stage-1,stage,version:stage>=5 && stage<=8?11:6,
      log:[{uid:tour,rules:7,kind:'back'},{uid:tour,rules:7,kind:'auto',enabled:true}]}
    const g=replay(sample).game
    const [,right]=scoringNeighbors(g.seats,g.seats.indexOf('Violet'))
    while(!g.over && sample.log.length<220) {
      const legal=moves(g)
      const move=stage===3 ? legal[((sample.log.length-1)*13+seed*7)%legal.length]
        : legal.find(m=>g.board[m.to][0]===right)
          ??legal.find(m=>g.board[m.to][0]==='Violet' && g.seats[g.turn]===right)
          ??legal.find(m=>!g.board[m.to].length && !g.diamonds?.has(m.to))??legal[0]
      sample.log.push({uid:tour,rules:7,kind:'bot',...move})
      assert.ok(act(g,move.from,move.to,{capture:move.capture}))
    }
    assert.ok(g.over)
    await env.withSecurityRulesDisabled(ctx=>fs.setDoc(fs.doc(ctx.firestore(),'sparkRooms',challenge),sample))
    await send(tour,'again',{code:challenge,round:stage-1})
    const next=(await fs.getDoc(tourRef)).data()
    assert.equal(next.stage,(await published(challenge)).stage)
    assert.equal(next.stage,Math.min(9,stage+1))
    const action={code:challenge,round:stage,revision:1}
    const board=replay(next).game
    if (automatic(board)) await commands(fs,db[tour],tour,()=>Array.from({length:stage},()=>({result:{}})))({...action,action:'bot'})
    else await send(tour,'move',{...action,...moves(board)[0]})
  }
  const ownerEmail='mario.chalita@mi.unc.edu.ar'
  const inbox=(email,verified)=>env.authenticatedContext('moderator',{email,email_verified:verified}).firestore()
  const owner=inbox(ownerEmail,true)
  const commentsPage=client=>fs.query(fs.collection(client,'sparkComments'),fs.orderBy('at','desc'),fs.limit(10))
  const unread=()=>fs.getDocs(fs.query(fs.collection(owner,'sparkComments'),fs.where('unread','==',true),fs.limit(1)))
  await submitComment(fs,guest,'guest','guest_registered','  Hello!  ')
  await assertFails(submitComment(fs,guest,'guest','guest_registered','Duplicate'))
  const first=(await fs.getDocs(commentsPage(owner))).docs[0]
  assert.equal(first.data().text,'Hello!')
  const commentRef=client=>fs.doc(client,'sparkComments',first.id)
  for (const client of [guest,db.bob,inbox(ownerEmail,false),inbox('other@example.org',true),env.unauthenticatedContext().firestore()]) {
    await assertFails(fs.getDoc(commentRef(client)))
    await assertFails(fs.getDocs(commentsPage(client)))
    await assertFails(fs.updateDoc(commentRef(client),{unread:false}))
    await assertFails(fs.deleteDoc(commentRef(client)))
  }
  await assertFails(fs.getDocs(fs.collection(owner,'sparkComments')))
  await assertFails(fs.updateDoc(first.ref,{text:'Rewritten'}))

  assert.equal((await unread()).size,1)
  await fs.updateDoc(first.ref,{unread:false})
  assert.equal((await unread()).size,0)
  await fs.deleteDoc(first.ref)
  assert.equal((await fs.getDoc(first.ref)).exists(),false)
  await assertFails(submitComment(fs,db.alice,'alice','alice','   '))
  await assertFails(submitComment(fs,db.alice,'alice','alice','x'.repeat(1001)))
  await assertFails(submitComment(fs,db.alice,'alice','fake','Hello'))
  await submitComment(fs,db.alice,'alice','alice','Another\ncomment')
  assert.equal((await unread()).size,1)
  console.log('Spark rules checks passed')
} finally {
  await env.cleanup()
}
