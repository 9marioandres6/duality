import {start, colors, act, randomMove, leaveSeat, scores} from './game.js'

export class RoomError extends Error {}
function requireThat(ok, message) {
  if (!ok) throw new RoomError(message)
}

function inviteCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  return Array.from(crypto.getRandomValues(new Uint8Array(10)), n=>alphabet[n%32]).join('')
}

// Replay uses the same random stream for seating and bot turns on every device.
function stream(seed) {
  let state = seed
  return () => {
    state = (Math.imul(state,1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
}

export function replay(doc) {
  const {roles, hidden, seed, log} = doc
  const humans = colors.filter((c,i)=>roles[i]==='Human')
  const bots = new Set(colors.filter((c,i)=>roles[i]==='Random'))
  const players = doc.players.map((p,i)=>({...p,color:humans[i]}))
  const room = {players, roles, hidden, revision:log.length}
  if (players.length < humans.length) return {room,game:null}
  const random = stream(seed)
  const game = start([...humans,...bots],hidden,random)
  game.bots = bots
  function advance() {
    while (!game.over && bots.has(game.seats[game.turn])) {
      const move = randomMove(game,random)
      act(game,move.from,move.to)
    }
  }
  advance()
  for (const entry of log) {
    if (game.over) break
    const color = players.find(p=>p.uid===entry.uid)?.color
    if (entry.to===null) leaveSeat(game,color)
    else if (game.seats[game.turn]===color) act(game,entry.from,entry.to)
    advance()
  }
  return {room,game}
}

export function commands(fs,db,uid) {
  const profile = fs.doc(db,'sparkProfiles',uid)
  return async data => {
    const {action,name,roles,hidden} = data
    const code = action==='create' ? inviteCode() : data.code
    return fs.runTransaction(db,async tx=>{
      if (action==='register') {
        requireThat(/^[a-z0-9_]{3,18}$/.test(name),'Choose 3–18 letters, digits or underscores.')
        const handle = fs.doc(db,'sparkHandles','handle-'+name)
        requireThat(!(await tx.get(handle)).exists(),'That name is taken.')
        tx.set(handle,{reserved:true})
        tx.set(profile,{name,room:null,points:0})
        return
      }
      requireThat(/^[A-Z2-9]{10}$/.test(code),'Check your invite code.')
      const ref = fs.doc(db,'sparkRooms',code)
      const doc = (await tx.get(ref)).data()
      if (action==='move') {
        requireThat(doc && doc.log.length===data.revision,'Turn changed. Try again.')
        const {room,game} = replay(doc)
        const color = room.players.find(p=>p.uid===uid)?.color
        const {from,to} = data
        requireThat(game && game.seats[game.turn]===color && act(game,from,to),'Invalid move or turn.')
        tx.update(ref,{log:[...doc.log,{uid,from,to}]})
        return
      }
      const user = (await tx.get(profile)).data()
      requireThat(user,'Create a profile first.')
      const player = {uid,name:user.name}
      if (action==='create' || action==='join') {
        requireThat(!user.room,'Already in a room.')
        if (action==='create') {
          requireThat(!doc,'Code collision. Try again.')
          const seed = crypto.getRandomValues(new Uint32Array(1))[0]
          tx.set(ref,{roles,hidden,seed,players:[player],members:[uid],log:[]})
        } else {
          requireThat(doc && !replay(doc).game,'Room missing or already started.')
          tx.update(ref,{players:[...doc.players,player],members:[...doc.members,uid]})
        }
        tx.update(profile,{room:code})
        return code
      }
      requireThat(action==='leave' && user.room===code && doc?.members.includes(uid),'Room changed.')
      const {room,game} = replay(doc)
      const color = room.players.find(p=>p.uid===uid).color
      const award = game?.over && !game.cancelled ? scores(game)[game.seats.indexOf(color)] : 0
      tx.update(profile,{room:null,points:user.points+award})
      const members = doc.members.filter(id=>id!==uid)
      if (!members.length) tx.delete(ref)
      else if (!game) tx.update(ref,{members,players:doc.players.filter(p=>p.uid!==uid)})
      else tx.update(ref,{members,log:[...doc.log,{uid,from:null,to:null}]})
    })
  }
}
