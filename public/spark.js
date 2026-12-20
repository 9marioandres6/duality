import {start, colors, act, randomMove, leaveSeat, scores} from './game.js?v=4'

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

export function defaultName(email='') {
  const local=(email||'').split('@')[0].toLowerCase().replace(/[^a-z0-9_]/g,'_')
  return (local || 'player').slice(0,18).padEnd(3,'_')
}

export function archived(fs,db,code,round) {
  return fs.doc(db,'sparkRooms',code,'rounds',String(round))
}

export function replay(doc) {
  const {roles, hidden, seed, log, capacity, round=0} = doc
  const humans = roles ? colors.filter((c,i)=>roles[i]==='Human') : doc.players.map(p=>doc.picks[p.uid])
  const players = doc.players.map((p,i)=>({...p,name:doc.names?.[p.uid] ?? p.name,color:humans[i]}))
  const room = {players, capacity:capacity ?? roles.filter(r=>r!=='Off').length, hidden, revision:log.length, round}
  if (roles ? players.length < humans.length : !doc.started) return {room,game:null}

  const random = stream(seed+round)
  const spare = colors.filter(c=>!humans.includes(c))
  const bots = new Set(roles ? colors.filter((c,i)=>roles[i]==='Random') :
    spare.slice(0,capacity-humans.length))
  const game = start([...humans,...bots],hidden,random)
  game.bots = bots
  game.away = new Set(round ? humans : [])

  // Keep already played moves and their original random stream intact.
  function botMove() {
    const move = randomMove(game,random)
    act(game,move.from,move.to)
  }
  let index=0
  if (doc.version!==4 && round===0) {
    game.oldPlacement=true
    game.legacyStacks=!!roles
    while (true) {
      while (!game.over && bots.has(game.seats[game.turn])) botMove()
      const entry=log[index]
      if (!entry || entry.kind) break
      index++
      const color=players.find(p=>p.uid===entry.uid)?.color
      if (entry.to===null) leaveSeat(game,color)
      else if (game.seats[game.turn]===color) act(game,entry.from,entry.to)
    }
    delete game.oldPlacement
    delete game.legacyStacks
    if (game.over && !game.cancelled && game.board.some(cell=>!cell.length)) game.over=false
  }
  for (const event of log.slice(index)) {
    const color=players.find(p=>p.uid===event.uid)?.color
    if (event.kind==='back') game.away.delete(color)
    if (game.over) continue
    if (event.kind==='away') game.away.add(color)
    const turn=game.seats[game.turn]
    if (event.kind==='bot' && automatic(game)) botMove()
    if (event.kind==='move' && color===turn && !automatic(game)) act(game,event.from,event.to)
  }
  return {room,game}
}

export function automatic(game) {
  const turn=game.seats[game.turn]
  return !game.over && (game.bots.has(turn) || game.away.has(turn))
}

export function commands(fs,db,uid) {
  const profile = fs.doc(db,'sparkProfiles',uid)
  const handle = name=>fs.doc(db,'sparkHandles','handle-'+name)
  return async data => {
    const {action,name,capacity,hidden} = data
    const code = action==='create' ? inviteCode() : data.code
    return fs.runTransaction(db,async tx=>{
      if (action==='register' || action==='rename') {
        requireThat(/^[a-z0-9_]{3,18}$/.test(name),'Choose 3–18 letters, digits or underscores.')
        const previous=(await tx.get(profile)).data()
        if (previous && (action==='register' || previous.name===name)) return
        let next=name
        for(let tries=0;(await tx.get(handle(next))).exists();tries++){
          requireThat(action==='register' && data.auto && tries<8,'That name is taken.')
          next=name.slice(0,12)+'_'+inviteCode().slice(0,5)
        }
        const ref=previous?.room && fs.doc(db,'sparkRooms',previous.room)
        const doc=ref && (await tx.get(ref)).data()
        tx.set(handle(next),{reserved:true})
        if (!previous) tx.set(profile,{name:next,room:null,points:0})
        else {
          tx.delete(handle(previous.name))
          tx.update(profile,{name:next})
          if (doc) tx.update(ref,{names:{...doc.names,[uid]:next}})
        }
        return
      }
      requireThat(/^[0-9]{6}$/.test(code) || /^[A-Z2-9]{10}$/.test(code),'Check your invite code.')
      const ref = fs.doc(db,'sparkRooms',code)
      const doc = (await tx.get(ref)).data()
      const round=doc?.round ?? 0
      const append=event=>tx.update(ref,{log:[...doc.log,{uid,...event}]})
      if (action==='start') {
        requireThat(doc && !doc.started && doc.members[0]===uid,'Only the host can start.')
        tx.update(ref,{started:true,version:4})
        return
      }
      if (['move','bot','away','back'].includes(action)) {
        requireThat(doc?.members.includes(uid) && round===data.round,'Round changed.')
        const {room,game}=replay(doc)
        const color=room.players.find(p=>p.uid===uid).color
        if (action==='bot') {
          if (room.revision===data.revision && automatic(game)) append({kind:'bot'})
          return
        }
        if (action==='away' || action==='back') {
          if (game.away.has(color)!==(action==='away') && (!game.over || action==='back')) append({kind:action})
          return
        }
        const {from,to}=data
        requireThat(room.revision===data.revision && !automatic(game) &&
          game.seats[game.turn]===color && act(game,from,to),'Turn changed. Try again.')
        append({kind:'move',from,to})
        return
      }
      const user=(await tx.get(profile)).data()
      requireThat(user,'Missing profile.')
      const player={uid,name:user.name}
      if (action==='create' || action==='join') {
        requireThat(!user.room,'Already in a room.')
        requireThat(colors.includes(data.color),'Choose your color.')
        if (action==='create') {
          requireThat(!doc,'Code collision. Try again.')
          const seed=crypto.getRandomValues(new Uint32Array(1))[0]
          requireThat(Number.isInteger(capacity) && capacity>=3 && capacity<=7 && typeof hidden==='boolean','Invalid game settings.')
          tx.set(ref,{capacity,hidden,seed,players:[player],members:[uid],log:[],started:false,picks:{[uid]:data.color}})
        } else {
          requireThat(available(doc).includes(data.color),'That color was just taken. Choose another.')
          tx.update(ref,{players:[...doc.players,player],members:[...doc.members,uid],picks:{...doc.picks,[uid]:data.color}})
        }
        tx.update(profile,{room:code,round:0})
        return code
      }
      requireThat(doc?.members.includes(uid),'Room changed.')
      const current=replay(doc)
      if (action==='leave' && !current.game) {
        requireThat(user.room===code,'Room changed.')
        tx.update(profile,{room:null,round:0})
        const members=doc.members.filter(id=>id!==uid)
        if (!members.length) tx.delete(ref)
        else {
          const update={members,players:doc.players.filter(p=>p.uid!==uid)}
          if(doc.picks) {
            update.picks={...doc.picks}
            delete update.picks[uid]
          }
          tx.update(ref,update)
        }
        return
      }
      // Each player settles their own results once, even if others already restarted.
      let points=user.points
      if (action==='rejoin') {
        requireThat(!user.room && current.game,'Room unavailable.')
      } else {
        const viewed=user.round ?? 0
        requireThat(['again','leave'].includes(action) && user.room===code && viewed===data.round,'Round changed.')
        const result=viewed===round ? current :
          replay({...doc,...(await tx.get(archived(fs,db,code,viewed))).data()})
        requireThat(result.game?.over,'This game is still in progress.')
        const color=result.room.players.find(p=>p.uid===uid).color
        if (!result.game.cancelled) points+=scores(result.game)[result.game.seats.indexOf(color)]
        if (action==='leave') {
          tx.update(profile,{room:null,round:0,points})
          return
        }
      }
      // A player may have renamed their profile after leaving the results screen.
      const returning=current.room.players.find(p=>p.uid===uid)
      const names=returning.name===user.name ? {} : {names:{...doc.names,[uid]:user.name}}
      const back={uid,kind:'back'}
      if (current.game.over) {
        tx.set(archived(fs,db,code,round),{round,log:doc.log})
        tx.update(ref,{...names,round:round+1,log:[back]})
        tx.update(profile,{room:code,round:round+1,points})
      } else {
        tx.update(ref,{...names,log:[...doc.log,back]})
        tx.update(profile,{room:code,round,points})
      }
    })
  }
}
