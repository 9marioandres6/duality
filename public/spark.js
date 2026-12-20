import {start, colors, act, randomMove, leaveSeat, scores} from './game.js'

export class RoomError extends Error {}
function requireThat(ok, message) {
  if (!ok) throw new RoomError(message)
}

export function inviteCode() {
  return Array.from(crypto.getRandomValues(new Uint8Array(6)), n=>n%10).join('')
}

export function available(doc) {
  requireThat(doc && !doc.roles && !doc.started, 'Room not found or already started.')
  requireThat(doc.players.length < doc.capacity,'This room is full.')
  return colors.filter(c=>!Object.values(doc.picks).includes(c))
}

// Replay uses the same random stream for seating and bot turns on every device.
function stream(seed) {
  let state = seed
  return () => {
    state = (Math.imul(state,1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
}

// Old ten-character rooms retain their original color assignment and placement rule.
export function replay(doc, animate=false) {
  const {roles, hidden, seed, log, capacity} = doc
  const humans = roles ? colors.filter((c,i)=>roles[i]==='Human') : doc.players.map(p=>doc.picks[p.uid])
  const players = doc.players.map((p,i)=>({...p,color:humans[i]}))
  const room = {players, capacity:capacity ?? roles.filter(r=>r!=='Off').length, hidden, revision:log.length}
  const frames = []
  if (roles ? players.length < humans.length : !doc.started) return {room,game:null,frames}

  const random = stream(seed)
  const spare = colors.filter(c=>!humans.includes(c))
  const bots = new Set(roles ? colors.filter((c,i)=>roles[i]==='Random') :
    spare.slice(0,capacity-humans.length))
  const game = start([...humans,...bots],hidden,random)
  game.bots = bots
  if (roles) game.legacyStacks=true

  // Only the latest sequence is animated. Historical moves replay immediately.
  function advance(show) {
    while (!game.over && bots.has(game.seats[game.turn])) {
      if (show) frames.push(structuredClone(game))
      const move = randomMove(game,random)
      act(game,move.from,move.to)
    }
  }
  advance(animate && !log.length)
  for (const [i,entry] of log.entries()) {
    if (game.over) break
    const color = players.find(p=>p.uid===entry.uid)?.color
    if (entry.to===null) leaveSeat(game,color)
    else if (game.seats[game.turn]===color) act(game,entry.from,entry.to)
    advance(animate && i===log.length-1)
  }
  return {room,game,frames}
}

export function commands(fs,db,uid) {
  const profile = fs.doc(db,'sparkProfiles',uid)
  return async data => {
    const {action,name,capacity,hidden} = data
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
      requireThat(/^[0-9]{6}$/.test(code) || (['move','leave'].includes(action) && /^[A-Z2-9]{10}$/.test(code)),'Check your invite code.')
      const ref = fs.doc(db,'sparkRooms',code)
      const doc = (await tx.get(ref)).data()
      if (action==='start') {
        requireThat(doc && !doc.started && doc.members[0]===uid,'Only the host can start.')
        tx.update(ref,{started:true})
        return
      }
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
        requireThat(colors.includes(data.color),'Choose your color.')
        if (action==='create') {
          requireThat(!doc,'Code collision. Try again.')
          const seed = crypto.getRandomValues(new Uint32Array(1))[0]
          requireThat(Number.isInteger(capacity) && capacity>=3 && capacity<=7 && typeof hidden==='boolean','Invalid game settings.')
          tx.set(ref,{capacity,hidden,seed,players:[player],members:[uid],log:[],started:false,picks:{[uid]:data.color}})
        } else {
          requireThat(available(doc).includes(data.color),'That color was just taken. Choose another.')
          tx.update(ref,{players:[...doc.players,player],members:[...doc.members,uid],picks:{...doc.picks,[uid]:data.color}})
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
      else if (!game) {
        const update = {members,players:doc.players.filter(p=>p.uid!==uid)}
        if (doc.picks) {
          update.picks={...doc.picks}
          delete update.picks[uid]
        }
        tx.update(ref,update)
      }
      else tx.update(ref,{members,log:[...doc.log,{uid,from:null,to:null}]})
    })
  }
}
