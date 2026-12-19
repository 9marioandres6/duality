import {randomInt} from 'node:crypto'
import {initializeApp} from 'firebase-admin/app'
import {getFirestore,FieldValue} from 'firebase-admin/firestore'
import {onCall,HttpsError} from 'firebase-functions/v2/https'
import {colors,start,act,leaveSeat,randomMove,scores} from './game.js'

initializeApp()
function check(ok,message) {
  if (!ok) throw new HttpsError('failed-precondition',message)
}

function createRoom({roles,hidden}) {
  check(Array.isArray(roles) && roles.length===colors.length &&
    roles.every(r=>['Human','Random','Off'].includes(r)) &&
    roles.includes('Human') && roles.filter(r=>r!=='Off').length>=3 &&
    typeof hidden==='boolean','Choose 3–7 seats and at least one human.')
  return {roles,hidden,members:[],players:[],revision:0,state:null}
}

export async function command(db,uid,data) {
  const {action,name} = data
  const profile = id=>db.collection('dualityProfiles').doc(id)
  const ref = profile(uid)
  return db.runTransaction(async tx=>{
    const user = (await tx.get(ref)).data()
    if (action==='register') {
      check(!user && typeof name==='string' && /^[a-z0-9_]{3,18}$/.test(name),'Choose 3–18 letters, digits or underscores.')
      const handle = db.collection('dualityHandles').doc('handle-'+name)
      check(!(await tx.get(handle)).exists,'That name is taken.')
      tx.create(handle,{uid})
      tx.create(ref,{name,points:0,room:null})
      return {}
    }
    check(user,'Create a profile first.')
    const creating = action==='create'
    const code = creating ? Array.from({length:10},()=> 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[randomInt(32)]).join('') : data.code
    check(typeof code==='string' && /^[A-Z2-9]{10}$/.test(code),'Check your room code.')
    const roomRef = db.collection('dualityRooms').doc(code)
    const snapshot = await tx.get(roomRef)
    check(!creating || !snapshot.exists,'Please retry creating the room.')
    const room = creating ? createRoom(data) : snapshot.data()
    check(room,'Room not found.')
    const human = room.players.find(p=>p.uid===uid)
    const bots = colors.filter((c,i)=>room.roles[i]==='Random')
    let game = JSON.parse(room.state)
    const finished = game?.over
    if (creating || action==='join') {
      check(!user.room && !human && !game,'Room unavailable or already in a game.')
      const color = colors.find((c,i)=>room.roles[i]==='Human' && !room.players.some(p=>p.color===c))
      check(color,'No open seats.')
      room.members.push(uid)
      room.players.push({uid,name:user.name,color})
      tx.update(ref,{room:code})
      if (room.players.length===room.roles.filter(r=>r==='Human').length) {
        game = start([...bots,...room.players.map(p=>p.color)],room.hidden)
      }
    } else {
      check(user.room===code && human,'You are not in this room.')
      if (action==='leave') {
        tx.update(ref,{room:null})
        room.members = room.members.filter(id=>id!==uid)
        if (!room.members.length) {
          tx.delete(roomRef)
          return {}
        }
        if (!finished) {
          room.players = room.players.filter(p=>p.uid!==uid)
          if (game) leaveSeat(game,human.color)
        }
      } else {
        check(action==='move' && game && game.seats[game.turn]===human.color &&
          data.revision===room.revision && act(game,data.from,data.to),'Invalid move or turn changed.')
      }
    }
    // Commit consecutive bot turns together so no client needs to drive them.
    while (game && !game.over && bots.includes(game.seats[game.turn])) {
      const move = randomMove(game)
      act(game,move.from,move.to)
    }
    if (!finished && game?.over && !game.cancelled) {
      const points = scores(game)
      for (const p of room.players) {
        tx.update(profile(p.uid),{points:FieldValue.increment(points[game.seats.indexOf(p.color)])})
      }
    }
    room.revision++
    // Firestore doesn't support arrays nested inside arrays.
    room.state = JSON.stringify(game)
    tx.set(roomRef,room)
    return {code}
  })
}

export const duality = onCall({region:'us-central1'},request=>{
  if (!request.auth) throw new HttpsError('unauthenticated','Sign in first.')
  return command(getFirestore(),request.auth.uid,request.data ?? {})
})
