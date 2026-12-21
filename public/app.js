import {commands, replay, RoomError, available, archived, automatic, defaultName, standings, finalScores, readRound, targets} from './spark.js?v=8'
import {moves, scores, colors, captureModes, paused} from './game.js?v=8'

const $ = id => document.getElementById(id)
// An older cached HTML shell can still request the unversioned script.
if (!$('capture-rules') && location.search!=='?v=8') location.replace('/?v=8')
const palette = {Violet:'#bc52ff', Coral:'#ff7169', Mint:'#40e1bb', Gold:'#ffcc55', Blue:'#1ec9ff', Pink:'#ff80cf', Lime:'#aff16a'}

const token = color => color ? `<i style="--color:${palette[color]}"></i>` : ''
const pattern = {1:'Mint',4:'Violet',6:'Coral',9:'Mint',11:'Violet',14:'Coral'}
$('tiles').innerHTML = Array.from({length:16},(_,i)=>`<div>${token(pattern[i])}</div>`).join('')
const play = $('play')
let uid, profile, db, fs, sendCommand
let stopProfile, stopRooms, stopPreview, noticeTimer, loadTimer, nameTimer
const rooms=new Map(), archives=new Map()
let savingName=false, receivedRooms=false
let code, room, game, selected, pastLimit
let session=0, busy=false

function menu(open) {
  $('menu').hidden=!open
  $('more').setAttribute('aria-expanded',String(open))
}
$('more').onclick=()=>menu($('menu').hidden)
document.addEventListener('click',e=>{
  if (!e.target.closest('#more')) menu(false)
})
document.addEventListener('keydown',e=>{
  if (e.key==='Escape' && !$('rules').open && !$('profile').open && $('result')?.open) $('result').close()
  if (e.key==='Escape' && !$('menu').hidden) {
    menu(false)
    $('more').focus()
  }
})
$('how').onclick=()=>$('rules').showModal()
$('account').onclick=()=>{
  if (!profile) return
  $('username').value=profile.name
  updatePoints()
  $('name-error').textContent=$('name-status').textContent=''
  $('profile').showModal()
}
async function saveName() {
  clearTimeout(nameTimer)
  if (!profile || savingName) return
  const current=session
  const name=$('username').value.trim().toLowerCase()
  if(name===profile.name) return
  savingName=true
  $('name-status').textContent='Saving…'
  try {
    await sendCommand({action:'rename',name})
    if(current===session) {
      $('name-error').textContent=''
      $('name-status').textContent='Saved'
    }
  } catch(err) {
    if(current!==session) return
    $('name-status').textContent=''
    const message=err instanceof RoomError?err.message:'Could not save. Try again.'
    $('name-error').textContent=message
    if (!$('profile').open) notice(message)
  } finally {
    if(current===session) {
      savingName=false
      if(name!==$('username').value.trim().toLowerCase()) saveName()
    }
  }
}
$('username').oninput=()=>{
  clearTimeout(nameTimer)
  $('name-error').textContent=$('name-status').textContent=''
  nameTimer=setTimeout(saveName,750)
}
$('username').onblur=saveName
$('rename')?.addEventListener('submit',e=>{e.preventDefault(); saveName()})

function notice(message) {
  clearTimeout(noticeTimer)
  $('notice').textContent=message
  noticeTimer=setTimeout(()=>$('notice').textContent='',4500)
}
function failure(err) {
  if (err instanceof RoomError) return notice(err.message)
  console.error(err)
  notice(err.code==='permission-denied'?'Access denied. Check the room or sign in again.':'Could not connect. Please try again.')
}
function disconnect() {
  clearTimeout(loadTimer)
  clearTimeout(nameTimer)
  savingName=false
  session++
  for(const entry of rooms.values()) clearTimeout(entry.timer)
  receivedRooms=false
  rooms.clear()
  archives.clear()
  stopRooms?.()
  stopPreview?.()
  stopRooms=stopPreview=game=room=code=selected=null
  stopProfile?.()
  stopProfile=profile=null
  busy=false
  $('room-number').textContent=''
  play.textContent=''
  menu(false)
  document.querySelectorAll('dialog[open]').forEach(dialog=>dialog.close())
  notice('')
}
async function send(action,params={}) {
  if (busy) return
  const current=session
  busy=true
  try {
    await sendCommand({action,code,round:room?.round??0,...params})
  } catch(err) {
    if (current===session) failure(err)
  } finally {
    if (current===session) busy=false
  }
}
function loading() {
  clearTimeout(loadTimer)
  play.innerHTML='<div class="loader" role="status" aria-label="Loading"></div>'
  loadTimer=setTimeout(()=>{
    if (play.querySelector('.loader')) recover()
  },12000)
}
function recover(err) {
  if(err) console.error(err)
  play.innerHTML='<section class="panel"><p>Could not load the game.</p><button class="primary">Retry</button></section>'
  play.querySelector('button').onclick=()=>location.reload()
}
function scheduleBot(id,entry) {
  const {room,game,doc}=entry
  clearTimeout(entry.timer)
  if (!game || !automatic(game)) return
  const last=doc.log[doc.log.length-1]
  const priority=p=>(game.away.has(p.color)?2:0)+(last?.uid===p.uid?0:1)
  const rank=[...room.players].sort((a,b)=>priority(a)-priority(b)).findIndex(p=>p.uid===uid)
  entry.timer=setTimeout(async()=>{
    if (rooms.get(id)!==entry) return
    try {
      await sendCommand({action:'bot',code:id,round:room.round,revision:room.revision})
    } catch(err) {
      if (rooms.get(id)===entry) failure(err)
    }
    if (rooms.get(id)===entry) scheduleBot(id,entry)
  },1000+rank*400)
}

function showActive() {
  const entry=rooms.get(code)
  const viewed=profile.round??0
  if (!entry || entry.room.round<viewed || (entry.room.round>viewed && !entry.history[viewed])) return loading()
  const state=entry.history[viewed]?.state ?? entry
  if (game===state.game && game) return
  const animate=!!game && state.game?.lastMove && (game.lastMove?.to!==state.game.lastMove.to ||
    game.lastMove.color!==state.game.lastMove.color)
  const dismissed=game?.over && !$('result')?.open
  room=state.room
  game=state.game
  selected=null
  if (!game) return lobby(entry.doc)
  draw(animate)
  if(dismissed) $('result')?.close()
}

function updatePoints() {
  const entries=[...rooms.values()]
  const ready=receivedRooms && entries.every(entry=>entry.totals)
  const total=ready?entries.reduce((sum,r)=>sum+r.earned,profile.points):'…'
  $('points').textContent=total+' career points'
  if ($('career')) $('career').textContent=total+' career points'
}

// Each archived log is fetched and replayed once per session, never per bot move.
async function loadHistory(id,doc,round) {
  const saved=(await fs.getDoc(archived(fs,db,id,round))).data()
  const state=readRound(doc,saved)
  return {round,version:saved.version,result:finalScores(state.game),state}
}

function watchRooms(current) {
  const mine=fs.query(fs.collection(db,'sparkRooms'),fs.where('members','array-contains',uid))
  stopRooms=fs.onSnapshot(mine,snap=>{
    if (current!==session) return
    for (const change of snap.docChanges()) {
      const id=change.doc.id
      const previous=rooms.get(id)
      clearTimeout(previous?.timer)
      if (change.type==='removed') {
        rooms.delete(id)
        updateCards()
        updatePoints()
        continue
      }
      const doc=change.doc.data()
      const entry={...replay(doc),doc,history:previous?.history??[],earned:previous?.earned??0}
      rooms.set(id,entry)
      scheduleBot(id,entry)
      const render=history=>{
        if (rooms.get(id)!==entry) return
        entry.history=history
        Object.assign(entry,standings(doc,entry,history,profile,id,uid))
        updatePoints()
        if (code===id) showActive()
        else updateCards(id)
      }
      if(entry.history.length===entry.room.round) render(entry.history)
      else {
        const requests=Array.from({length:entry.room.round},(_,i)=>{
          const key=id+'/'+i
          if(!archives.has(key)) archives.set(key,loadHistory(id,doc,i))
          return archives.get(key)
        })
        Promise.all(requests).then(render).catch(err=>{
          if(rooms.get(id)===entry) recover(err)
        })
      }
    }
    receivedRooms=true
    updatePoints()
  },err=>{ if(current===session) recover(err) })
}

function signIn(user) {
  uid=user.uid
  sendCommand=commands(fs,db,uid)
  const current=session
  loading()
  stopProfile=fs.onSnapshot(fs.doc(db,'sparkProfiles',uid),async snap=>{
    if(current!==session) return
    try {
      const next=snap.data()
      if (!next) return await sendCommand({action:'register',name:defaultName(user.email),auto:true})
      if (next.legacy===undefined) return await sendCommand({action:'migrate'})
      const previous=profile
      profile=next
      if(!stopRooms) watchRooms(current)
      if(previous && previous.room===profile.room && previous.round===profile.round) {
        if ($('greeting')) $('greeting').textContent='@'+profile.name
        updateCards()
        return
      }
      stopPreview?.()
      stopPreview=null
      room=game=selected=null
      $('room-number').textContent=''
      code=profile.room
      if (!code) home()
      else showActive()
    } catch(err) { if(current===session) recover(err) }
  },err=>{ if(current===session) recover(err) })
}

const goal=target=>target?'First to '+target:'Full board'
const captureInfo={
  move:{label:'Move',summary:'Move to capture',hint:'Move your token onto theirs.'},
  add:{label:'Add',summary:'Add to capture',hint:'Add a new token and keep yours.'},
  choose:{label:'Choose',summary:'Move or Add',hint:'Pick Move or Add for each capture.'}
}
const captureRule=(mode='move')=>captureInfo[mode].summary
const roomSettings=room=>`${goal(room.target)} · ${captureRule(room.captureMode)} · ${room.hidden?'Hidden scores':'Live scores'}`

function cardContents(entry) {
  const {room,game,totals}=entry
  const values=scores(game)
  const hide=game.hidden && !game.over
  const me=room.players.find(p=>p.uid===uid).color
  const seats=[me,...game.seats.filter(c=>c!==me)]
  return `<div class="card-meta">Round ${room.round+1} · ${goal(room.target)} · ${captureRule(room.captureMode)}</div>
    <div class="score-row headings"><span>Player</span><span>${game.over?'Final':hide?'Hidden':'Live'}</span><span>Room total</span></div>
    ${seats.map(color=>{
      const p=room.players.find(p=>p.color===color)
      const label=(color===me?'You':p?'@'+p.name:color+' bot')+
        (!game.over && game.eliminated.has(color)?' · out':'')
      const points=hide?'—':values[game.seats.indexOf(color)]
      return `<div class="score-row${color===me?' self':''}">
        <span>${token(color)}<span>${label}</span></span><span>${points}</span><b>${totals[color]}</b>
      </div>`
    }).join('')}`
}

function updateCards(changed) {
  const list=$('rooms')
  if (!list) return
  const entries=[...rooms].filter(([,entry])=>entry.game && entry.totals)
  // Limit finished rooms only, keeping both lists in one chronological order.
  const recent=entry=>entry.doc.playedAt?.toMillis?.()??0
  entries.sort((a,b)=>recent(b[1])-recent(a[1]))
  let finished=0
  const visible=entries.filter(([,entry])=>{
    if (!entry.game.over) return true
    finished++
    return finished<=pastLimit
  })
  $('load-more').hidden=finished<=pastLimit
  const ids=new Set(visible.map(([id])=>id))
  for(const el of [...list.children]) if(!ids.has(el.dataset.room)) el.remove()
  for(const [index,[id,entry]] of visible.entries()) {
    let card=$('card-'+id)
    if(!card) {
      card=document.createElement('article')
      card.id='card-'+id
      card.className='room-card'
      card.dataset.room=id
      card.innerHTML=`<header><h3>Room ${id}</h3><small></small></header>
        <div class="stats"></div><div class="room-actions">
        <button class="results">Results</button><button class="resume"></button></div>`
      card.querySelector('.resume').onclick=()=>send(rooms.get(id)?.game.over?'rejoin':'back',{code:id})
      card.querySelector('.results').onclick=()=>send('view',{code:id})
      list.append(card)
    }
    if(list.children[index]!==card) list.insertBefore(card,list.children[index]??null)
    if(changed && id!==changed && card.querySelector('.stats').children.length) continue
    const over=entry.game.over
    card.classList.toggle('finished',over)
    card.querySelector('small').textContent=over?'Finished':paused(entry.game)?'Paused':'In play'
    card.querySelector('.stats').innerHTML=cardContents(entry)
    card.querySelector('.results').hidden=!over
    card.querySelector('.resume').textContent=over?'Play again →':'Return to game →'
  }
}

function home() {
  stopPreview?.()
  stopPreview=null
  play.innerHTML=`<section class="home">
    <h2>Hello, <span id="greeting">@${profile.name}</span></h2>
    <p id="career"></p>
    <form class="field" id="join">
      <input aria-label="Room code" required inputmode="numeric" pattern="[0-9]{6}" maxlength="6" placeholder="Enter room code" autocomplete="off">
      <button aria-label="Join room" title="Join room">→</button>
    </form>
    <button id="new" class="primary"><span aria-hidden="true">＋</span> Create Room</button>
    <div id="rooms" aria-label="My rooms"></div>
    <button hidden id="load-more" aria-controls="rooms">Load 5 more</button>
  </section>`
  pastLimit=5
  $('load-more').onclick=()=>{
    pastLimit+=5
    updateCards()
  }
  updateCards()
  updatePoints()
  $('new').onclick=()=>configure()
  const input=$('join').querySelector('input')
  input.oninput=()=>input.value=input.value.replace(/\D/g,'')
  $('join').onsubmit=e=>{
    e.preventDefault()
    preview(input.value)
  }
}
function preview(invite) {
  stopPreview?.()
  let pick
  const invalid=()=>{
    if (code || !profile) return
    home()
    notice('Room unavailable. Check the code or ask the host.')
  }
  stopPreview=fs.onSnapshot(fs.doc(db,'sparkRooms',invite),snap=>{
    if (code || !profile) return
    const doc=snap.data()
    if (doc?.members.includes(uid)) {
      if (doc.started) {
        stopPreview?.()
        send('rejoin',{code:invite})
      }
      return
    }
    try {
      const options=available(doc)
      pick=configure(invite,options,pick?.value,doc)
    } catch { invalid() }
  },invalid)
}
function configure(invite,options=colors,previous,settings) {
  const chosen=options.includes(previous)?previous:options[0]
  play.innerHTML=`<section class="panel">
    <button id="back" aria-label="Back">←</button>
    <h2>${invite?'Room '+invite:'Create Room'}</h2>
    <form id="config">
      ${invite?'':`<fieldset><legend>Players</legend><div class="counts">
        ${[3,4,5,6,7].map(n=>`<label><input type="radio" name="count" value="${n}" ${n===5?'checked':''}><span>${n}</span></label>`).join('')}
      </div></fieldset>`}
      <fieldset><legend>Your color</legend><div class="colors">
        ${options.map(c=>`<label title="${c}"><input type="radio" aria-label="${c}" name="color" value="${c}" ${chosen===c?'checked':''}>${token(c)}</label>`).join('')}
      </div></fieldset>
      ${invite?`<p class="conditions">${roomSettings(settings)}</p>`:`
        <fieldset aria-describedby="capture-hint"><legend>Capture rule</legend>
          <div class="counts capture-modes">
            ${captureModes.map(mode=>`<label><input type="radio" name="captureMode" value="${mode}" ${mode==='move'?'checked':''}><span>${captureInfo[mode].label}</span></label>`).join('')}
          </div>
          <p id="capture-hint" aria-live="polite">${captureInfo.move.hint}</p>
        </fieldset>
        <fieldset><legend>Win condition</legend>
          <div class="counts win">
            <label><input type="radio" name="condition" value="board" checked><span>Full board</span></label>
            <label><input type="radio" name="condition" value="points"><span>Points</span></label>
          </div>
        </fieldset>
        <fieldset id="target-control" hidden>
          <legend>First to</legend>
          <div class="counts">
            ${targets.map(n=>`<label><input type="radio" name="target" value="${n}" ${n===9?'checked':''}><span>${n}</span></label>`).join('')}
          </div>
        </fieldset>
        <label class="toggle"><input type="checkbox" name="hide"> Hide scores until the end</label>`}
      <button class="primary">${invite?'Join room':'Create Room'}</button>
    </form></section>`
  $('back').onclick=()=>home()
  const fields=$('config').elements
  if(!invite) $('config').onchange=event=>{
    $('target-control').hidden=fields.condition.value!=='points'
    if(event.target.name==='captureMode') $('capture-hint').textContent=captureInfo[fields.captureMode.value].hint
  }
  $('config').onsubmit=e=>{
    e.preventDefault()
    const color=fields.color.value
    if (invite) send('join',{code:invite,color})
    else send('create',{capacity:Number(fields.count.value),hidden:fields.hide.checked,color,
      captureMode:fields.captureMode.value,target:fields.condition.value==='points'?Number(fields.target.value):0})
  }
  return fields.color
}

function lobby(doc) {
  const host=doc.members[0]===uid
  play.innerHTML=`<section class="panel lobby">
    <small>Room code</small>
    <button id="copy" title="Copy code"><span>${code}</span>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 5V3H3v13h2"/></svg>
    </button>
    <div class="conditions">${roomSettings(room)}</div>
    <div class="roster">${Array.from({length:room.capacity},(_,i)=>{
      const p=room.players[i]
      return p?`<div>${token(p.color)}@${p.name} ${i===0?'<small>Host</small>':''}</div>`:'<div class="open"><i></i>Open seat</div>'
    }).join('')}</div>
    ${doc.roles?'':host?'<button class="primary" id="start">Start game</button>':'<p>Waiting for @'+room.players[0].name+'</p>'}
    <button id="leave">Leave room</button>
  </section>`
  $('copy').onclick=async()=>{
    try { await navigator.clipboard.writeText(code); notice('Code copied') }
    catch { prompt('Copy room code',code) }
  }
  if ($('start')) $('start').onclick=()=>send('start')
  $('leave').onclick=()=>send('leave')
}

function playerName(color) {
  const player=room.players.find(p=>p.color===color)
  return player?'@'+player.name:color+' bot'
}

// SVG angles increase clockwise. The next seat is left of the bottom seat.
function wheel(me,points) {
  const {seats,turn,over,hidden,eliminated}=game
  const step=2*Math.PI/seats.length
  const origin=seats.indexOf(me)
  const playing=!over && !paused(game)
  return `<svg class="wheel" viewBox="-217 -115 434 230" aria-label="Turn order">
    ${seats.map((color,i)=>{
      const angle=Math.PI/2+(i-origin)*step
      const active=playing && i===turn
      const x=Math.cos(angle), y=Math.sin(angle)
      const polar=(r,a)=>[r*Math.cos(a),r*Math.sin(a)].join(' ')
      const a=angle-step/2,b=angle+step/2
      const out=!over && eliminated.has(color)
      const name=(color===me?'You':playerName(color))+(out?' · out':'')
      const score=over||!hidden?points[i]:''
      const center=Math.abs(x)<0.1
      const edge=Math.max(64,Math.abs(x)*96)
      const width=center?206:215-edge
      const left=center?-width/2:x>0?edge:-215
      const top=(center?y*102:y*99)-20
      return `<g class="slice${active?' active':''}${out?' out':''}" aria-label="${name} ${score}${active?' to move':''}">
        <title>${playerName(color)}${out?' · out':''}</title>
        <g transform="translate(${active?x*9:0},${active?y*9:0})">
          <path d="M${polar(75,a)} A75 75 0 0 1 ${polar(75,b)} L${polar(30,b)} A30 30 0 0 0 ${polar(30,a)}Z" fill="${palette[color]}"/>
          <text x="${x*53}" y="${y*53}" class="score" ${String(score).length>2?'textLength="35" lengthAdjust="spacingAndGlyphs"':''}>${score}</text>
        </g>
        <foreignObject x="${left}" y="${top}" width="${width}" height="40">
          <div class="seat-name" style="text-align:${center?'center':x<0?'right':'left'}"><span>${name}</span></div>
        </foreignObject>
      </g>`
    }).join('')}
    ${[-1,1].map(side=>`<g class="sign" transform="translate(${side*80*Math.sin(step/2)},${80*Math.cos(step/2)+(playing && turn===origin?9:0)})">
      <circle r="11"/><text>${side<0?'+':'−'}</text>
    </g>`).join('')}
  </svg>`
}

function resultPopup(points) {
  const high=Math.max(...points)
  const winners=game.seats.filter((_,i)=>points[i]===high)
  const title=game.cancelled?'Game closed':winners.map(playerName).join(' & ')+(winners.length===1?' wins!':' win!')
  return `<dialog id="result" open aria-labelledby="result-title" style="--winner:${palette[winners[0]]}">
    <form method="dialog"><button aria-label="Close results">×</button></form>
    <svg class="trophy" aria-hidden="true" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round">
      <path d="M17 11H47V23Q47 42 32 42Q17 42 17 23Z" fill="currentColor" fill-opacity=".17"/>
      <path d="M17 16H7Q7 33 20 33M47 16H57Q57 33 44 33M32 42V53M21 55H43"/>
      <path d="M32 17L34 22L40 22L35 26L37 32L32 28L27 32L29 26L24 22L30 22Z" fill="currentColor" stroke="none"/>
    </svg>
    <small>Round ${room.round+1} complete</small>
    <h3 id="result-title" role="status">${title}</h3>
    ${game.cancelled?'':`<b>${high} ${high===1?'point':'points'}</b>`}
    ${game.filled?`<div class="finish-note">${game.filled} automatic ${game.filled===1?'move':'moves'}</div>`:''}
  </dialog>`
}

function restartVote(vote) {
  const proposer=room.players.find(p=>p.uid===vote.yes[0])
  const agreed=vote.yes.includes(uid)
  const message=agreed?'Waiting for other players':`<span>@${proposer.name}</span> wants to restart`
  return `<div id="vote" class="waiting" role="dialog" aria-labelledby="vote-title">
    <small aria-live="polite">${vote.yes.length} of ${room.players.length} agreed</small>
    <h3 id="vote-title">${message}</h3>
    <p>Restarting clears this board. No points are awarded.</p>
    <div class="vote-actions">
      <button id="decline">${agreed?'Cancel request':'Decline'}</button>
      ${agreed?'':'<button id="agree" class="primary">Agree</button>'}
    </div>
  </div>`
}

function chooseCapture(color,choices,playMove) {
  const picker=document.createElement('dialog')
  picker.id='capture-picker'
  picker.setAttribute('aria-labelledby','capture-title')
  picker.innerHTML=`
    <form method="dialog"><button aria-label="Cancel capture">×</button></form>
    <h3 id="capture-title">Choose a capture</h3>
    ${choices.map(({capture})=>`
      <button class="capture-option" value="${capture}">
        <span class="example" aria-hidden="true"><span>
          ${capture==='add'?token(color):'<i class="empty"></i>'}<i class="locked" style="--color:${palette[color]}"></i>
        </span></span>
        <span><b>${captureInfo[capture].label}</b>${capture==='add'?'Keep your original token.':'Leave your square empty.'}</span>
      </button>`).join('')}`
  play.append(picker)
  picker.onclose=()=>picker.remove()
  picker.querySelectorAll('.capture-option').forEach((btn,i)=>btn.onclick=()=>{
    picker.close()
    playMove(choices[i])
  })
  picker.showModal()
}

function draw(animate=false) {
  const {seats,turn,over,board,lastMove}=game
  const me=room.players.find(p=>p.uid===uid).color
  const points=scores(game)
  const legal=seats[turn]===me?moves(game):[]
  const waiting=paused(game)
  $('room-number').textContent='/ '+code
  play.innerHTML=`<section class="match">
    ${wheel(me,points)}
    <div class="table">
      <div class="conditions"><span>${goal(room.target)}</span><span>${captureRule(room.captureMode)}</span></div>
      <div class="board-area">
        <div class="board">${board.map((cell,i)=>{
          const target=legal.some(m=>m.from===selected && m.to===i)
          const source=legal.some(m=>m.from===i)
          const state=i===selected?'source selected':target?cell.length?'target':'dot':source?'source':''
          const last=lastMove?.to===i
          return `<button class="${state}${cell.length===2?' full':''}${last?' last':''}${last&&animate?' pulse':''}" aria-label="${'ABCDEFGH'[i%8]}${1+(i>>3)} ${cell[cell.length-1]||'empty'}${cell.length===2?' full':''}${source?' can capture':''}${last?' last move':''}" ${target||source?'':'disabled'}>${token(cell[cell.length-1])}</button>`
        }).join('')}</div>
        ${game.vote?restartVote(game.vote):waiting?`<div class="waiting" role="status"><small>Paused</small>Waiting for ${[...game.away].map(playerName).join(', ')}</div>`:''}
        ${over?resultPopup(points):''}
      </div>
      <div class="match-actions">
        <button id="leave">Leave</button>
        ${over?'<button class="primary" id="again">Play again</button>':`
          <button id="restart" ${waiting?'disabled':''}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M3 4v6h6M3 10a9 9 0 1 1 2 8"/>
            </svg>Restart
          </button>`}
      </div>
    </div>
  </section>`
  play.querySelectorAll('.board button').forEach((btn,i)=>btn.onclick=()=>{
    if (busy) return
    const choices=legal.filter(m=>m.from===selected && m.to===i)
    const playMove=move=>send('move',{revision:room.revision,...move})
    if (choices.length===1) return playMove(choices[0])
    if (choices.length>1) return chooseCapture(me,choices,playMove)
    selected=selected===i?null:i
    draw()
  })
  if (over) $('again').onclick=()=>send('again')
  else $('restart').onclick=()=>send('restart',{revision:room.revision})
  if (game.vote) {
    const proposal=game.vote.id
    $('decline').onclick=()=>send('decline',{proposal})
    if ($('agree')) $('agree').onclick=()=>send('agree',{proposal})
  }
  $('leave').onclick=()=>send(over?'leave':'away')
}

async function connect() {
  const [config, sdk, authSDK, firestore] = await Promise.all([
    fetch('/__/firebase/init.json').then(r=>r.json()),
    import('https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js'),
    import('https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js'),
    import('https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js')
  ])
  const firebaseApp=sdk.initializeApp(config)
  fs=firestore
  db=fs.getFirestore(firebaseApp)
  const auth = authSDK.getAuth(firebaseApp)
  authSDK.onAuthStateChanged(auth,user=>{
    $('welcome').hidden = !!user
    $('app').hidden = !user
    $('error').textContent = ''
    disconnect()
    if (user) {
      try { signIn(user) } catch(err) { recover(err) }
    }
  })
  $('logout').onclick = () => authSDK.signOut(auth).catch(()=>alert('Sign-out failed. Please try again.'))
  return () => authSDK.signInWithPopup(auth,new authSDK.GoogleAuthProvider())
}

let ready = connect().catch(()=>null)
$('login').onclick = async () => {
  $('login').disabled = true
  $('error').textContent = ''
  try {
    const signIn = await ready
    if (!signIn) {
      ready = connect().catch(()=>null)
      $('error').textContent = 'Sign-in unavailable. Check your connection and retry on Firebase Hosting.'
      return
    }
    await signIn()
  } catch (e) {
    $('error').textContent = e.code==='auth/popup-blocked'?'Allow pop-ups and try again.':'Sign-in interrupted. Please try again. '+(e.code||'')
  } finally {
    $('login').disabled = false
  }
}
