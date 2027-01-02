import {chooseBot,observeMove,levelsFor} from './bots.js?v=55'
import {start, diamondVersion, enableMining, miningModes, colors, captureModes, botLevels, trainedLevels, boardSizes, defaultSize, act, randomMove, botMove, leaveSeat, scores, winnerColors, selectTurn, paused, usesAutoFill, finishAlone} from './game.js?v=55'

export const roomDefaults={shape:'square',capacity:3,captureMode:'add',botLevel:'basic',diagonals:true}
export const targets=[6,9,12,15]

export class RoomError extends Error {}
function requireThat(ok, message) {
  if (!ok) throw new RoomError(message)
}

export function inviteCode() {
  return Array.from(crypto.getRandomValues(new Uint8Array(6)), n=>n%10).join('')
}

// Only the old, hexagon-shaped rooms lack the immutable zigzag marker.
export function retiredHexagon(doc) {
  return doc?.shape==='honeycomb' && !('zigzag' in doc) && [4,6,8].includes(doc.size)
}

export function available(doc) {
  requireThat(doc && !retiredHexagon(doc) && !doc.roles && !doc.started, 'Room not found or already started.')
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

export function guestName() {
  return 'anonymous_'+inviteCode()
}

export function cardSeats(seats,totals) {
  return [...seats].sort((a,b)=>totals[b]-totals[a])
}

export function shuffled(items,random=Math.random) {
  const result=items.slice()
  for (let i=result.length-1;i>0;i--) {
    const j=Math.floor(random()*(i+1))
    ;[result[i],result[j]]=[result[j],result[i]]
  }
  return result
}

function opponents(seed,humans) {
  const spare=colors.filter(c=>!humans.includes(c))
  // A separate stream keeps the opponents fixed across restarts and rematches.
  return shuffled(spare,stream(Math.imul(seed,2654435761)))
}

function roomSeed(quick,color,intro) {
  if (!quick) return crypto.getRandomValues(new Uint32Array(1))[0]
  // The first quick game matches the example. Subsequent games vary the trio.
  for (const seed of crypto.getRandomValues(new Uint32Array(1024))) {
    const pair=opponents(seed,[color]).slice(0,2)
    if (intro && (pair[0]!=='Coral' || pair[1]!=='Mint')) continue
    const {seats,turn}=start([color,...pair],false,stream(seed))
    if (seats[turn]===color && (!intro || seats[(turn+1)%3]==='Mint')) return seed
  }
  return 392 // Known tutorial opening if no sampled seed matches.
}

export function archived(fs,db,code,round) {
  return fs.doc(db,'sparkRooms',code,'rounds',String(round))
}

// Deleting a Firestore document does not delete its subcollections. Remove
// the numbered archives first so interrupted cleanup can safely resume.
export async function removeRetiredRoom(fs,db,uid,code) {
  const ref=fs.doc(db,'sparkRooms',code)
  const profile=fs.doc(db,'sparkProfiles',uid)
  let first=0
  do {
    first=await fs.runTransaction(db,async tx=>{
      const doc=(await tx.get(ref)).data()
      if (doc && (!retiredHexagon(doc) || !doc.members.includes(uid))) return null
      // Another member may have already removed the shared room.
      if (first===0 && (await tx.get(profile)).data()?.room===code) {
        tx.update(profile,{room:null,round:0})
      }
      if (!doc) return null
      const count=doc.round??0
      const end=Math.min(first+15,count)
      for(let i=first;i<end;i++) tx.delete(archived(fs,db,code,i))
      if (end<count) return end
      tx.delete(ref)
      return null
    })
  } while(first!==null)
}

// The attempt counter remains monotonic for archives, score totals and
// adaptive bots. Only the separate stage determines tournament settings.
const stages=[
  null,
  {},
  {shape:'honeycomb'},
  {shape:'honeycomb',target:9},
  {captureMode:'move'},
  {captureMode:'choose',mining:'gradual'},
  {shape:'honeycomb',target:12,mining:'gradual'},
  {target:15,mining:'gradual-hidden'},
  {size:6,captureMode:'choose',hidden:true,mining:'gradual-hidden'},
  {size:6,shape:'honeycomb',captureMode:'move',hidden:true}
]
export function stageBoard(doc) {
  if (!doc.stage) return doc
  const board={...doc,shape:'square',target:0,hidden:false,size:8,captureMode:'add',...stages[doc.stage]}
  board.diagonals=board.shape==='square'
  board.expanding=board.target>0
  if (board.expanding) board.size=10
  return board
}

export function nextStage({room,game}) {
  if (!room.stage) return null
  const won=winnerColors(game).includes(room.players[0].color)
  return won?Math.min(room.stage+1,stages.length-1):room.stage
}

export function replay(doc) {
  doc=stageBoard(doc)
  const {roles, hidden, seed, log, capacity, round=0, target=0, captureMode='move',diagonals=true,
    shape='square',size=defaultSize(shape)} = doc
  const humans = roles ? colors.filter((c,i)=>roles[i]==='Human') : doc.players.map(p=>doc.picks[p.uid])
  const players = doc.players.map((p,i)=>({...p,name:doc.names?.[p.uid] ?? p.name,color:humans[i]}))
  const botLevel=players.some(p=>p.level)
    ? botLevels[Math.min(...players.map(p=>p.level??3))-1]
    : doc.botLevel??'basic'
  const expanding=doc.expanding===true && target>0
  const room = {players,...(doc.prior?{prior:doc.prior}:{}),...(doc.stage?{stage:doc.stage}:{}), ...(doc.mining?{mining:doc.mining}:{}), expanding, target, captureMode, botLevel, diagonals, shape, size, capacity:capacity ?? roles.filter(r=>r!=='Off').length, hidden, revision:log.length, round}
  if (roles ? players.length < humans.length : !doc.started) return {room,game:null}

  const random = stream(seed+round)
  const spare = doc.botVersion===1 ? opponents(seed,humans) : colors.filter(c=>!humans.includes(c))
  const bots = new Set(roles ? colors.filter((c,i)=>roles[i]==='Random') :
    spare.slice(0,capacity-humans.length))
  const newBoard=rng=>{
    const board=start([...humans,...bots],hidden,rng,target,captureMode,botLevel,diagonals,shape,size,expanding)
    if (doc.mining) enableMining(board,doc.mining,seed+round,doc.version??6)
    return {...board,bots,away:new Set()}
  }
  let game=newBoard(random),beforePower
  game.legacyMoves=!(doc.version>=6)
  game.legacyEnd=!(doc.version>=5)
  if (round) game.away=new Set(humans)
  room.ready=!round

  // Keep already played moves and their original random stream intact.
  function playBot() {
    const move = game.legacyMoves ? randomMove(game,random) : botMove(game,random)
    act(game,move.from,move.to,{capture:move.capture,autoFinish:false})
  }
  let index=0
  if (!doc.version && round===0) {
    game.oldPlacement=true
    game.legacyStacks=!!roles
    while (true) {
      while (!game.over && bots.has(game.seats[game.turn])) playBot()
      const entry=log[index]
      if (!entry || entry.kind) break
      index++
      const color=players.find(p=>p.uid===entry.uid)?.color
      if (entry.to===null) leaveSeat(game,color)
      else if (game.seats[game.turn]===color) act(game,entry.from,entry.to,{autoFinish:false})
    }
    delete game.oldPlacement
    delete game.legacyStacks
    if (game.over && !game.cancelled && game.board.some(cell=>!cell.length)) game.over=false
  }
  // Old rounds keep their recorded opening, random choices and substitutions.
  // The first new event marks the boundary for a game already in progress.
  function upgrade() {
    if (!game.legacyMoves) return
    game.legacyMoves=false
    game.legacyEnd=false
    if (game.board.every(cell=>cell.length)) game.over=true
    if (!game.over) selectTurn(game)
  }
  // A reconnect or a control event can follow the last physical move.
  let lastAction=log.length-1
  while (lastAction>=index && !['bot','move'].includes(log[lastAction].kind)) lastAction--
  for (;index<log.length;index++) {
    const event=log[index]
    if (event.rules>=6) upgrade()
    const color=players.find(p=>p.uid===event.uid)?.color
    if (!color || game.over) continue
    if (event.kind==='auto' && !game.away.has(color)) {
      if (event.enabled===true) game.auto.add(color)
      if (event.enabled===false) game.auto.delete(color)
    }
    if (event.kind==='back') game.away.delete(color)
    if (!game.away.size) room.ready=true
    if (event.kind==='away') {
      delete game.vote
      game.away.add(color)
    }
    // Each vote is signed by the member who appended it. A proposal's log
    // position identifies it even if several votes arrive concurrently.
    if (event.kind==='restart' && !paused(game)) {
      game.vote={id:index+1,yes:[event.uid]}
    } else if (game.vote && game.vote.id===event.proposal) {
      if (event.kind==='decline') delete game.vote
      if (event.kind==='agree' && !game.vote.yes.includes(event.uid)) game.vote.yes.push(event.uid)
    }
    if (game.vote?.yes.length===players.length) {
      // Same seating, first turn, room and round. No score or archive.
      game={...newBoard(stream(seed+round)),auto:game.auto}
      room.restartAt=index+1
    }
    const turn=game.seats[game.turn]
    const bot=event.kind==='bot' && automatic(game)
    if (bot && !doc.botVersion) playBot()
    else if (bot || (event.kind==='move' && color===turn && !automatic(game))) {
      const before=game.turn
      // A transient frame for the last diamond landing, never written to Firebase.
      const onPassive=index===lastAction ? frame=>{
        if (bot) frame.lastMove.bot=true
        beforePower=frame
      }:undefined
      if (act(game,event.from,event.to,{capture:event.capture,autoFinish:false,onPassive}) && doc.botVersion) {
        if (bot && (game.lastMove.bonus || game.lastMove.used)) game.lastMove.bot=true
        if (event.capture!=='clean' && event.capture!=='shift' && event.capture!=='block') observeMove(game,game.lastMove,before)
        // In older rounds a final fill can pause at a diamond. Reconstruct that same pause
        // before checking the following power action in a saved round.
        if (game.mining && usesAutoFill(game) && game.eliminated.size===game.seats.length-1) {
          delete game.beforeFill
          game.filled=0
          finishAlone(game,true)
        }
      }
    }
  }
  upgrade()
  delete game.legacyEnd
  delete game.legacyMoves
  // Replay recorded moves first so pre-upgrade results never change.
  if (!game.mining) finishAlone(game,true)
  return {room,game,...(beforePower?{beforePower}:{})}
}

// Public summaries never enter the member map, replay, bot scheduling or
// career totals. A member's full card takes precedence over the listing.
export function canWatch(doc,uid) {
  return !!(doc.started && doc.live && doc.watchAt && !doc.finished && !doc.picks?.[uid])
}

export function roomCards(rooms,limit,publicRooms=new Map(),filter='all',uid) {
  const cards=new Map()
  if (filter!=='private') {
    for (const [id,doc] of publicRooms) {
      if (filter==='watch' && (rooms.has(id) || !canWatch(doc,uid))) continue
      if (filter==='open' && (doc.started || doc.seats>=doc.capacity)) continue
      cards.set(id,{listing:true,doc})
    }
  }
  for (const [id,entry] of rooms) {
    if (filter==='open' || filter==='watch' || !entry.game || !entry.totals) continue
    if (filter==='private' && entry.doc.isPublic) continue
    if (filter==='public' && !entry.doc.isPublic) continue
    cards.set(id,entry)
  }
  const entries=[...cards]
  const recent=entry=>entry.doc.playedAt?.toMillis?.()??(Number.isFinite(entry.doc.playedAt)?entry.doc.playedAt:0)
  entries.sort((a,b)=>recent(b[1])-recent(a[1]) || b[0].localeCompare(a[0]))
  return {visible:entries.slice(0,limit),hasMore:entries.length>limit}
}

// Only rooms created with public rosters share seat identities. Never
// publish a game log, seed or a member's private profile.
function scoreFields(doc,playedAt) {
  if (!doc.started || !doc.publicRoster || !doc.prior) return {}
  const {game}=replay(doc)
  const values=scores(game)
  const points=Object.fromEntries(game.seats.map((c,i)=>[c,values[i]]))
  const ongoing=doc.live && !game.over && !paused(game)
  return {...(game.hidden && !game.over?{}:{points}),prior:doc.prior,finished:game.over && !game.cancelled,
    ...(ongoing?{watchAt:playedAt}:{})}
}
function publicSummary(room,playedAt) {
  const {capacity,shape,size,target,captureMode,diagonals,hidden,started}=room
  return {capacity,shape,size,target,captureMode,diagonals,hidden,started,...scoreFields(room,playedAt),
    seats:room.members.length,playedAt,...(room.mining?{diamonds:true}:{}),...(room.stage?{stage:room.stage}:{}),...(room.live?{live:true}:{}),
    ...(room.publicRoster?{picks:room.picks,round:room.round??0,
      bots:started?opponents(room.seed,Object.values(room.picks)).slice(0,capacity-room.members.length):[]}:{}),
    ...(!started && room.members.length<capacity?{openAt:playedAt}:{})}
}

// A public page contains up to five summaries. Sparse timestamps exclude
// ineligible rooms before the five-document limit. Only subscribe
// on Main, and move the next page's cursor if the preceding boundary changes.
export function publicDirectory(fs,db,filter,onPage,onError,initialPages=1) {
  const field=filter==='open'?'openAt':filter==='watch'?'watchAt':'playedAt'
  const ordered=fs.query(fs.collection(db,'sparkPublic'),fs.orderBy(field,'desc'))
  const pages=[]
  let wanted=initialPages,stopped=false
  function trim(from) {
    for (const page of pages.splice(from)) page.stop()
  }
  function refresh() {
    const items=new Map()
    for (const page of pages) for (const item of page.docs) items.set(item.id,item.data())
    const end=pages.at(-1)
    onPage(items,end.docs.length===5,end.loading)
  }
  function watch(i,after) {
    const query=after?fs.query(ordered,fs.startAfter(after),fs.limit(5)):fs.query(ordered,fs.limit(5))
    const page={docs:[],loading:true}
    pages[i]=page
    page.stop=fs.onSnapshot(query,{includeMetadataChanges:true},snap=>{
      if (stopped || pages[i]!==page || snap.metadata?.hasPendingWrites || snap.metadata?.fromCache) return
      const before=page.docs.at(-1),last=snap.docs.at(-1)
      page.docs=snap.docs
      page.loading=false
      if (before?.id!==last?.id || !before?.data()[field]?.isEqual?.(last?.data()[field])) trim(i+1)
      if (snap.size===5 && i+1<wanted && !pages[i+1]) watch(i+1,last)
      refresh()
    },err=>{
      if (stopped || pages[i]!==page) return
      page.loading=false
      refresh()
      onError(err)
    })
  }
  watch(0)
  return {
    more(){
      const end=pages.at(-1)
      if (stopped || end.loading || end.docs.length!==5) return
      wanted=pages.length+1
      watch(pages.length,end.docs.at(-1))
      refresh()
    },
    stop(){stopped=true;trim(0)}
  }
}

// The ring stops before the displayed round, even when a rematch has
// already moved that board into the archive. The cards include every result.
export function roomTotals(rounds,before=Infinity) {
  const totals=Object.fromEntries(colors.map(c=>[c,0]))
  for (const {round,result} of rounds) {
    if (!result || round>=before) continue
    for (const [color,points] of Object.entries(result)) totals[color]+=points
  }
  return totals
}

// Older profiles already include settled pre-v5 games.
export function standings(doc, state, history, profile, code, uid) {
  const rounds=[...history,{round:state.room.round,version:doc.version,result:finalScores(state.game)}]
  const seat=state.room.players.find(p=>p.uid===uid)?.color
  let earned=0
  for (const {round,version,result} of rounds) {
    if (!result) continue
    if(version>=5 || (profile.legacy?.room===code && profile.legacy.round===round))
      earned+=result[seat]??0
  }
  return {totals:roomTotals(rounds),earned}
}

export function finalScores(game) {
  if(!game?.over || game.cancelled) return null
  const values=scores(game)
  return Object.fromEntries(game.seats.map((color,i)=>[color,values[i]]))
}

export function readRound(doc,saved) {
  // Archives written before version 5 only contained a log and round number.
  const legacy=saved.round===0 && (doc.roles || !saved.log[0]?.kind)
  return replay({...doc,...saved,version:saved.version ?? (legacy?0:4)})
}

// Firestore stores the first round as zero.
export function botDelay(round,{mining,forced,power,lastMove,revealed=false}={}) {
  // Active powers are separate moves. Passive powers take effect visually
  // one second after landing, then the following bot waits another second.
  if (power) return revealed?0:1000
  if (lastMove?.bonus && (mining || lastMove.bot)) return revealed?1000:2000
  if (mining || forced || (lastMove?.used && lastMove.bot)) return 1000
  return [1000,800,600][round] ?? 400
}

export function automatic(game) {
  const turn=game.seats[game.turn]
  return !game.over && !paused(game) && (game.bots.has(turn) || game.auto.has(turn) || (!!game.legacyMoves && game.away.has(turn)))
}

// The first human to return creates the new round. Returning from an ordinary
// pause later in that round must not trigger another invitation.
export function rematchRequester(doc,uid) {
  if (!doc.round || doc.log[0]?.kind!=='back' || !doc.members?.includes(uid)) return null
  if (doc.log.some(e=>e.kind==='back' && e.uid===uid)) return null
  return doc.log[0].uid
}

export function googlePhoto(url) {
  return typeof url==='string' && url.length<=2048 && /^https:\/\/lh[0-9]+\.googleusercontent\.com\/\S+$/.test(url)
}

export function validPhoto(photo) {
  return photo===null || googlePhoto(photo) || (typeof photo==='string' && photo.length<=32768 &&
    /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(photo))
}

// Reuse the single avatar lookup per visible player. Only these display
// fields may be copied from a profile. A photo can be removed independently.
function playerCard(tx,fs,db,uid,name,totalScore) {
  tx.set(fs.doc(db,'sparkAvatars',uid),{name,totalScore},{merge:true})
}

export function commands(fs,db,uid,historyFor=()=>[]) {
  const profile = fs.doc(db,'sparkProfiles',uid)
  const handle = name=>fs.doc(db,'sparkHandles','handle-'+name)
  return async data => {
    const quick=data.action==='quick'
    const tutorial=quick && fs.local && data.tutorial===true
    const intro=quick && (!data.repeat || tutorial)
    if (quick) data={level:data.level,action:'create',capacity:tutorial?5:roomDefaults.capacity,color:intro?'Violet':shuffled(colors)[0],botLevel:'basic',size:8}
    const {action,name,capacity=roomDefaults.capacity,hidden=false,target=0,
      captureMode=roomDefaults.captureMode,botLevel=roomDefaults.botLevel,diagonals=roomDefaults.diagonals,
      shape=roomDefaults.shape,size=defaultSize(shape)}=data
    const code = action==='create' ? inviteCode() : data.code
    return fs.runTransaction(db,async tx=>{
      if (action==='details') {
        const {country,about,birthdate}=data
        const changes={}
        if (country!==undefined) {
          requireThat(typeof country==='string' && /^([A-Z]{2})?$/.test(country),'Check your profile details.')
          changes.country=country
        }
        if (about!==undefined) {
          requireThat(typeof about==='string' && about.length<=400,'Check your profile details.')
          changes.about=about.trim()
        }
        const person=(await tx.get(profile)).data()
        if (birthdate!==undefined) {
          requireThat(birthdate==='' || (typeof birthdate==='string' && /^\d{4}-\d{2}-\d{2}$/.test(birthdate) &&
            Number.isFinite(Date.parse(birthdate)) && new Date(birthdate).toISOString().slice(0,10)===birthdate &&
            birthdate>='1900-01-01' && Date.parse(birthdate)<=Date.now()),'Check your birthdate.')
          if (person.birthdate!==birthdate) tx.update(profile,{birthdate})
        }
        if (Object.keys(changes).length) tx.set(fs.doc(db,'sparkAvatars',uid),{...changes,
          name:person.name,totalScore:person.performance.totalScore},{merge:true})
        return
      }
      if (action==='photo') {
        requireThat(validPhoto(data.photo),'Choose a smaller photo or a different image.')
        const avatar=fs.doc(db,'sparkAvatars',uid)
        if (data.initial && (await tx.get(avatar)).data()?.photo!==undefined) return
        tx.set(avatar,{photo:data.photo},{merge:true})
        return
      }
      if (action==='migrate') {
        const user=(await tx.get(profile)).data()
        if(!user || user.legacy!==undefined) return
        const legacy={room:user.room,round:user.round??0}
        let away=false
        if(user.room) {
          const doc=(await tx.get(fs.doc(db,'sparkRooms',user.room))).data()
          if(doc && !retiredHexagon(doc) && (doc.round??0)===legacy.round) {
            const {room,game}=replay(doc)
            away=game?.away.has(room.players.find(p=>p.uid===uid)?.color)
          }
        }
        tx.update(profile,away?{legacy,room:null,round:0}:{legacy})
        return
      }
      if (action==='register' || action==='rename') {
        requireThat(/^[a-z0-9_]{3,18}$/.test(name),'Choose 3–18 letters, digits or underscores.')
        const previous=(await tx.get(profile)).data()
        if (previous && (action==='register' || previous.name===name)) return
        let next=name
        for(let tries=0;(await tx.get(handle(next))).exists();tries++){
          requireThat(data.auto && tries<8,'That name is taken.')
          next=name.startsWith('anonymous_')?guestName():name.slice(0,12)+'_'+inviteCode().slice(0,5)
        }
        const ref=previous?.room && fs.doc(db,'sparkRooms',previous.room)
        const doc=ref && (await tx.get(ref)).data()
        tx.set(handle(next),{reserved:true})
        if (!previous) tx.set(profile,{name:next,room:null,points:0,legacy:null,performance:{totalScore:0,solo:{}}})
        else {
          tx.delete(handle(previous.name))
          tx.update(profile,{name:next})
          if (previous.performance) playerCard(tx,fs,db,uid,next,previous.performance.totalScore)
          if (doc) tx.update(ref,{names:{...doc.names,[uid]:next}})
        }
        return
      }
      requireThat(/^[0-9]{6}$/.test(code) || /^[A-Z2-9]{10}$/.test(code),'Check your invite code.')
      const ref = fs.doc(db,'sparkRooms',code)
      const doc = (await tx.get(ref)).data()
      requireThat(!retiredHexagon(doc),'This board is no longer available.')
      const round=doc?.round ?? 0
      const timestamp=()=>fs.serverTimestamp?.() ?? Date.now()
      // The listing and the room change together, including when a late
      // guest joins just as the host tries to start alone.
      const listing=()=>fs.doc(db,'sparkPublic',code)
      function publish(next) {
        if (next.isPublic) tx.set(listing(),publicSummary(next,timestamp()))
      }
      function edit(update) {
        if (!fs.local && (doc.isPublic || doc.members.length>1) && (update.started || doc.started) && !doc.prior && !update.prior) {
          const history=historyFor(code)
          if (history.length===round) update.prior=roomTotals(history)
        }
        tx.update(ref,update)
        if (doc.isPublic) publish({...doc,...update})
      }
      function removeLobby() {
        tx.delete(ref)
        if (doc.isPublic) tx.delete(listing())
      }
      // Keep the newest rooms discoverable even when other members are offline.
      // No per-move fanout. Only starts and new rounds notify every member.
      const promote=(first=false)=>{
        for (const member of doc.members) tx.set(fs.doc(db,'sparkProfiles',member,'cards',code),
          {playedAt:timestamp(),...(first?{earned:0}:{})},{merge:true})
      }
      const append=event=>edit({
        log:[...doc.log,{uid,rules:7,...event}],playedAt:timestamp()
      })
      // Upgrade old cards once when a member has loaded the archived results.
      // Keep the original ordering timestamp and keep the logs member-only.
      if (action==='scorecard') {
        if (!doc?.started || doc.prior || !doc.members.includes(uid) || round!==data.round) return
        const history=historyFor(code)
        if (history.length!==round) return
        const prior=roomTotals(history)
        tx.update(ref,{prior})
        if (doc.isPublic) tx.set(listing(),publicSummary({...doc,prior},doc.playedAt))
        return
      }
      if (action==='start') {
        requireThat(doc && !doc.started && doc.members[0]===uid,'Only the host can start.')
        // Recheck membership inside this transaction. A concurrent join causes
        // a retry and starts an ordinary shared game instead of dropping a guest.
        if (!doc.isPublic && data.localIfAlone && doc.members.length===1 && doc.players.length===1) {
          const user=(await tx.get(profile)).data()
          requireThat(user?.room===code,'Room changed.')
          removeLobby()
          tx.update(profile,{room:null,round:0})
          return {solo:doc}
        }
        edit({started:true,...(doc.tournament && doc.members.length===1?{stage:1}:{}),version:doc.mining?diamondVersion:6,playedAt:timestamp(),...(doc.isPublic?{live:true}:{})})
        promote(true)
        return
      }
      if (['restart','agree','decline'].includes(action)) {
        requireThat(doc?.members.includes(uid) && round===data.round,'Round changed.')
        const {game,room}=replay(doc)
        requireThat(game && !game.over && !game.away.size,'Restart is unavailable.')
        if (action==='restart') {
          requireThat(!game.vote && room.revision===data.revision,'Board changed. Try again.')
          append({kind:'restart'})
        } else {
          requireThat(game.vote && game.vote.id===data.proposal,'This vote is closed.')
          requireThat(action==='decline' || !game.vote.yes.includes(uid),'Already voted.')
          append({kind:action,proposal:data.proposal})
        }
        return
      }
      // An exit requested during the last move can arrive after a rematch.
      // Never append an away event to the next round.
      const leavingPrevious=action==='away' && round>data.round
      if (!leavingPrevious && ['move','bot','auto','away'].includes(action)) {
        requireThat(doc?.members.includes(uid) && round===data.round,'Round changed.')
        const {room,game}=replay(doc)
        const color=room.players.find(p=>p.uid===uid).color
        if (action==='auto') {
          requireThat(game && !game.over && !game.away.has(color) && typeof data.enabled==='boolean','Automatic play is unavailable.')
          if (game.auto.has(color)!==data.enabled) append({kind:'auto',enabled:data.enabled})
          return
        }
        if (action==='bot') {
          if (room.revision!==data.revision || !automatic(game)) return
          // Store the selected action once. Historical logs without coordinates
          // still use the original seeded bot implementation during replay.
          if (doc.botVersion===1 && game.bots.has(game.seats[game.turn])) {
            const history=historyFor(code)
            requireThat(history.length===round,'Waiting for previous scores.')
            const levels=levelsFor(game,history,round)
            game.botLevel=botLevels[levels[game.seats[game.turn]]-1]
          }
          const selected=doc.botVersion===1
            ? chooseBot(game,stream(doc.seed^Math.imul(round+1,22695477)^Math.imul(room.revision,2654435761)))
            : {}
          append({kind:'bot',...selected})
          return
        }
        if (action==='away') {
          const user=(await tx.get(profile)).data()
          requireThat(user.room===code && (user.round??0)===round,'Room changed.')
          if (!game.over && !game.away.has(color)) append({kind:'away'})
          tx.update(profile,{room:null,round:0})
          return
        }
        requireThat(!game.vote,'Waiting for the restart vote.')
        requireThat(!paused(game),'Waiting for everyone to return.')
        const {from,to,capture}=data
        requireThat(room.revision===data.revision && !automatic(game) &&
          game.seats[game.turn]===color && act(game,from,to,{capture}),'Turn changed. Try again.')
        append({kind:'move',from,to,...(from===null && !capture ? {} : {capture:capture??'move'})})
        return
      }
      const user=(await tx.get(profile)).data()
      requireThat(user,'Missing profile.')
      const player={uid,name:user.name}
      if (action==='create' || action==='join') {
        if (data.level!=null) {
          requireThat(Number.isInteger(data.level) && data.level>=1 && data.level<=3,'Invalid starting level.')
          player.level=data.level
        }
        requireThat(!user.room,'Already in a room.')
        requireThat(colors.includes(data.color),'Choose your color.')
        if (action==='create') {
          requireThat(!doc,'Code collision. Try again.')
          // Reproduce the lesson wheel on an empty board with Violet moving first.
          const seed=tutorial?2594:roomSeed(quick,data.color,intro)
          requireThat(Number.isInteger(capacity) && capacity>=3 && capacity<=7 && typeof hidden==='boolean' && typeof diagonals==='boolean','Invalid game settings.')
          requireThat(typeof shape==='string' && Object.hasOwn(boardSizes,shape) && boardSizes[shape].includes(size),'Invalid board shape or size.')
          requireThat(target===0 || targets.includes(target),'Choose a target of 6, 9, 12 or 15.')
          requireThat(captureModes.includes(captureMode),'Choose Move, Add or Choose for captures.')
          requireThat(trainedLevels.includes(botLevel),'Choose a bot intelligence level.')
          const board=shape==='honeycomb'?{shape,size,zigzag:true,diagonals:false}:{shape,size,diagonals}
          if (data.mining!==undefined) {
            requireThat(miningModes.includes(data.mining) && data.mining.startsWith('gradual'),'Invalid diamond settings.')
            board.mining=data.mining
          }
          if (target>0) Object.assign(board,{size:10,expanding:true})
          // A quick match starts in the same write, so nobody can join its bot seats.
          const status=quick?{started:true,version:6,playedAt:timestamp()}:{started:false}
          const next={capacity,hidden,target,captureMode,botLevel,botVersion:1,...board,seed,players:[player],members:[uid],log:[],...status,picks:{[uid]:data.color}}
          if ((data.tournament || (quick && fs.local)) && !hidden && !target && shape==='square' &&
              size===8 && diagonals && captureMode==='add' && !board.mining) {
            next.tournament=true
            if (fs.local) next.stage=1
          }
          if (data.isPublic===true && !quick && !fs.local) Object.assign(next,{isPublic:true,publicRoster:true})
          tx.set(ref,next)
          publish(next)
        } else {
          if (data.publicOnly) requireThat(doc?.isPublic===true,'This room is no longer open to join.')
          requireThat(available(doc).includes(data.color),'That color was just taken. Choose another.')
          edit({players:[...doc.players,player],members:[...doc.members,uid],picks:{...doc.picks,[uid]:data.color}})
        }
        if (!quick && !fs.local && user.performance) playerCard(tx,fs,db,uid,user.name,user.performance.totalScore)
        tx.update(profile,{room:code,round:0})
        return code
      }
      requireThat(doc?.members.includes(uid),'Room changed.')
      const current=replay(doc)
      if (action==='leave' && !current.game) {
        requireThat(user.room===code,'Room changed.')
        tx.update(profile,{room:null,round:0})
        const members=doc.members.filter(id=>id!==uid)
        if (!members.length) removeLobby()
        else {
          const update={members,players:doc.players.filter(p=>p.uid!==uid)}
          if(doc.picks) {
            update.picks={...doc.picks}
            delete update.picks[uid]
          }
          edit(update)
        }
        return
      }
      if (action==='leave' || leavingPrevious || action==='again') {
        const viewed=user.round??0
        requireThat(user.room===code && viewed===data.round,'Round changed.')
        requireThat(viewed<round || current.game?.over,'This game is still in progress.')
        if (action==='leave' || leavingPrevious) {
          tx.update(profile,{room:null,round:0})
          return
        }
      } else {
        requireThat(['open','rejoin','back','view'].includes(action) && !user.room && current.game,'Room unavailable.')
        // A room card opens the board it displays. Only an explicit round
        // request or invitation acceptance should advance a finished game.
        const pending=rematchRequester(doc,uid)
        if(action==='view' || (action==='open' && pending) ||
            (current.game.over && (action==='back' || action==='open'))) {
          requireThat(current.game.over || pending,'Round changed.')
          tx.update(profile,{room:code,round:pending?round-1:round})
          return
        }
      }
      const returning=current.room.players.find(p=>p.uid===uid)
      const names=returning.name===user.name ? {} : {names:{...doc.names,[uid]:user.name}}
      const back={uid,kind:'back',rules:7}
      if (current.game.over) {
        if (!fs.local) promote()
        const stage=nextStage(current)
        tx.set(archived(fs,db,code,round),{round,log:doc.log,version:doc.version??0,...(stage?{stage:doc.stage}:{})})
        const prior={...(doc.prior??roomTotals(historyFor(code),round))}
        for (const [color,points] of Object.entries(finalScores(current.game)??{})) prior[color]+=points
        edit({...names,...(!fs.local?{prior}:{}),playedAt:timestamp(),version:doc.mining || stage>=5 && stage<=8?diamondVersion:6,
          ...(stage?{stage}:{}),round:round+1,log:[back]})
        tx.update(profile,{room:code,round:round+1})
      } else {
        edit({...names,playedAt:timestamp(),log:[...doc.log,back]})
        tx.update(profile,{room:code,round})
      }
    })
  }
}

// Only profiles from before the career counter need this baseline. If every
// room already has a card, Firestore sums the index once without sending logs.
export async function initializePerformance(fs,db,uid,user) {
  if (user.performance) return user.performance
  const ref=fs.doc(db,'sparkProfiles',uid)
  const cards=fs.collection(ref,'cards')
  const mine=fs.query(fs.collection(db,'sparkRooms'),fs.where('members','array-contains',uid))
  const [all,indexed]=await Promise.all([fs.getCountFromServer(mine),fs.getCountFromServer(cards)])
  let missing=all.data().count-indexed.data().count
  let after=[]
  while (missing>0) {
    // Pre-index games only. Fill missing summaries in bounded pages, outside
    // the room list, so career points never depend on tapping Load more.
    const page=await fs.getDocs(fs.query(mine,...after,fs.limit(5)))
    await Promise.all(page.docs.map(async item=>{
      const id=item.id,doc=item.data()
      if (retiredHexagon(doc)) {
        await removeRetiredRoom(fs,db,uid,id)
        missing--
        return
      }
      const card=fs.doc(cards,id)
      if (indexed.data().count && (await fs.getDoc(card)).exists()) return
      missing--
      const current=replay(doc)
      if (!current.game) return
      const history=[]
      for (let round=0;round<current.room.round;round++) {
        const saved=(await fs.getDoc(archived(fs,db,id,round))).data()
        history.push({round,version:saved.version,result:finalScores(readRound(doc,saved).game)})
      }
      const {earned}=standings(doc,current,history,user,id,uid)
      await fs.runTransaction(db,async tx=>{
        if (!(await tx.get(card)).exists()) tx.set(card,{playedAt:doc.playedAt??null,earned})
      })
    }))
    if (page.size<5) break
    after=[fs.startAfter(page.docs.at(-1))]
  }
  const sum=(await fs.getAggregateFromServer(cards,{points:fs.sum('earned')})).data().points??0
  return fs.runTransaction(db,async tx=>{
    const latest=(await tx.get(ref)).data()
    if (latest.performance) return latest.performance
    const performance={totalScore:latest.points+sum,solo:{}}
    tx.update(ref,{performance})
    return performance
  })
}

// A browser publishes a cumulative checkpoint, never its solo rooms or moves.
// Comparing the round counter inside the transaction makes retries harmless.
export async function settleSolo(fs,db,uid,{id,rounds,score},shared=false) {
  const ref=fs.doc(db,'sparkProfiles',uid)
  return fs.runTransaction(db,async tx=>{
    const {performance,name}=(await tx.get(ref)).data()
    const old=performance.solo[id]
    if ((old?.rounds??0)>=rounds) return
    const totalScore=performance.totalScore+score-(old?.score??0)
    if (shared && totalScore!==performance.totalScore) playerCard(tx,fs,db,uid,name,totalScore)
    tx.update(ref,{performance:{...performance,source:id,totalScore,
      solo:{...performance.solo,[id]:{rounds,score}}}})
  })
}

export function careerScore(performance,local) {
  const reported=local && performance.solo[local.id]
  const pending=local && local.rounds>(reported?.rounds??0) ? local.score-(reported?.score??0) : 0
  return performance.totalScore+pending
}

// The private card and profile settle together. Use the transaction's old
// contribution, never an in-memory estimate from a different tab or device.
export async function settleRoom(fs,db,uid,id,next) {
  const ref=fs.doc(db,'sparkProfiles',uid)
  const card=fs.doc(ref,'cards',id)
  return fs.runTransaction(db,async tx=>{
    const previous=(await tx.get(card)).data()
    if (previous?.settled>next.settled || previous?.playedAt?.toMillis?.()>next.playedAt?.toMillis?.()) return
    const delta=next.earned-(previous?.earned??0)
    if (delta) {
      const {performance,name}=(await tx.get(ref)).data()
      const totalScore=performance.totalScore+delta
      tx.update(ref,{performance:{...performance,source:id,totalScore}})
      playerCard(tx,fs,db,uid,name,totalScore)
    }
    tx.set(card,next)
  })
}

// Firestore can order each player's subcollection by activity with its default
// index. Only the first five summaries stay live. Later pages use a snapshot
// cursor (including the document ID, so tied timestamps are safe).
export function roomDirectory(fs,db,uid,{onRoom,onPage,onError}) {
  const cards=fs.collection(db,'sparkProfiles',uid,'cards')
  const ordered=fs.query(cards,fs.orderBy('playedAt','desc'))
  const summaries=new Map(),subscriptions=new Map(),checked=new Set()
  let stopped=false,first=true,cursor,finishInitial
  const initialized=new Promise(resolve=>{finishInitial=resolve})
  const saving=new Set()
  let pending=Promise.resolve()
  const fail=err=>{if (!stopped) onError(err)}
  function watch(id) {
    if (stopped || subscriptions.has(id)) return
    const ref=fs.doc(db,'sparkRooms',id)
    const stop=fs.onSnapshot(ref,{includeMetadataChanges:true},snap=>{
      if (stopped || !subscriptions.has(id) || snap.metadata?.hasPendingWrites) return
      // The color picker cached a pre-join lobby. It is not evidence of
      // departure. Wait for the server before dropping a subscription.
      if (!snap.exists() || !snap.data().members.includes(uid)) {
        if (snap.metadata?.fromCache) return
        subscriptions.get(id)?.()
        subscriptions.delete(id)
      }
      Promise.resolve(onRoom(snap)).catch(fail)
    },err=>{
      subscriptions.delete(id)
      fail(err)
    })
    subscriptions.set(id,stop)
  }
  const sameTime=(a,b)=>a===b || a?.isEqual?.(b)
  function remember(snapshot) {
    for (const item of snapshot.docs) {
      summaries.set(item.id,item.data())
      watch(item.id)
    }
  }
  async function loadMore() {
    const batch=await fs.getDocs(fs.query(ordered,fs.startAfter(cursor),fs.limit(5)))
    if (stopped) return
    remember(batch)
    if (batch.size) cursor=batch.docs.at(-1)
    const more=batch.size===5 && (await fs.getCountFromServer(cards)).data().count>summaries.size
    if (!stopped) onPage(more)
  }
  const stopHead=fs.onSnapshot(fs.query(ordered,fs.limit(5)),{includeMetadataChanges:true},snap=>{
    if (stopped || snap.metadata?.fromCache || snap.metadata?.hasPendingWrites) return
    if (!cursor) cursor=snap.docs.at(-1)
    remember(snap)
    if (!first) return
    first=false
    pending=pending.then(async()=>{
      const more=snap.size===5 && (await fs.getCountFromServer(cards)).data().count>5
      if (!stopped) onPage(more)
    }).catch(fail).finally(finishInitial)
  },err=>{finishInitial();fail(err)})
  return {
    watch,
    // A public result may be one of my older rooms, beyond the current
    // personal page. Verify my own card before subscribing to its game.
    async watchIfMember(id) {
      if (stopped || subscriptions.has(id) || checked.has(id)) return
      checked.add(id)
      try {
        const card=await fs.getDoc(fs.doc(cards,id))
        if (!stopped && card.exists()) watch(id)
      } catch (err) {
        checked.delete(id)
        fail(err)
      }
    },
    hasHistory:()=>summaries.size>0,
    stop(){
      stopped=true
      finishInitial()
      stopHead()
      for (const stop of subscriptions.values()) stop()
    },
    more(){return pending=pending.then(loadMore).catch(fail)},
    async ready(){await initialized;await pending;await Promise.all(saving)},
    save(id,doc,earned,finished=false) {
      const task=save(id,doc,earned,finished)
      saving.add(task)
      return task.finally(()=>saving.delete(task))
    }
  }
  async function save(id,doc,earned,finished) {
    if (stopped) return
    const old=summaries.get(id)
    const playedAt=doc.playedAt??null
    const same=sameTime(old?.playedAt,playedAt)
    if (old?.earned===earned && (same || (!finished && !['away','back'].includes(doc.log.at(-1)?.kind)))) return
    const next={playedAt,earned,settled:(doc.round??0)+(finished?1:0)}
    summaries.set(id,next)
    try {
      await settleRoom(fs,db,uid,id,next)
    } catch(err) {
      if (summaries.get(id)===next) summaries.delete(id)
      fail(err)
    }
  }
}
