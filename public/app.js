import {commands, replay, RoomError, available, archived, automatic, defaultName, standings, finalScores, readRound} from './spark.js?v=5'
import {moves, scores, colors} from './game.js?v=5'

const $ = id => document.getElementById(id)
// An older cached HTML shell can still request the unversioned script.
if (!$('name-status') && location.search!=='?v=5') location.replace('/?v=5')
const palette = {Violet:'#bc52ff', Coral:'#ff7169', Mint:'#40e1bb', Gold:'#ffcc55', Blue:'#1ec9ff', Pink:'#ff80cf', Lime:'#aff16a'}

const token = color => color ? `<i style="--color:${palette[color]}"></i>` : ''
const pattern = {1:'Mint',4:'Violet',6:'Coral',9:'Mint',11:'Violet',14:'Coral'}
$('tiles').innerHTML = Array.from({length:16},(_,i)=>`<div>${token(pattern[i])}</div>`).join('')
const play = $('play')
let uid, profile, db, fs, sendCommand
let stopProfile, stopRooms, stopPreview, noticeTimer, loadTimer, nameTimer
const rooms=new Map(), archives=new Map()
let savingName=false, receivedRooms=false
let code, room, game, selected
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
  room=state.room
  game=state.game
  selected=null
  if (!game) return lobby(entry.doc)
  draw()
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
      code=profile.room
      if (!code) home()
      else showActive()
    } catch(err) { if(current===session) recover(err) }
  },err=>{ if(current===session) recover(err) })
}

const goal=target=>target?'First to '+target:'Full board'
function cardContents(entry) {
  const {room,game,totals}=entry
  const values=scores(game)
  const hide=game.hidden && !game.over
  const me=room.players.find(p=>p.uid===uid).color
  const seats=[me,...game.seats.filter(c=>c!==me)]
  return `<div class="card-meta">Round ${room.round+1} · ${goal(room.target)}</div>
    <div class="score-row headings"><span>Player</span><span>${game.over?'Final':hide?'Hidden':'Live'}</span><span>Room total</span></div>
    ${seats.map(color=>{
      const p=room.players.find(p=>p.color===color)
      const label=color===me?'You':p?'@'+p.name:color+' bot'
      const points=hide?'—':values[game.seats.indexOf(color)]
      return `<div class="score-row${color===me?' self':''}">
        <span>${token(color)}<span>${label}</span></span><span>${points}</span><b>${totals[color]}</b>
      </div>`
    }).join('')}`
}

function updateCards(changed) {
  const list=$('rooms')
  if (!list) return
  for(const el of [...list.children]) if(!rooms.has(el.dataset.room)) el.remove()
  for(const [id,entry] of rooms) {
    if ((changed && id!==changed) || !entry.game || !entry.totals) continue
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
    const over=entry.game.over
    card.classList.toggle('finished',over)
    card.querySelector('small').textContent=over?'Finished':'In play'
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
  </section>`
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
      ${invite?`<p>${goal(settings.target)} · ${settings.hidden?'Hidden scores':'Live scores'}</p>`:`
        <fieldset><legend>Win condition</legend>
          <div class="counts win">
            <label><input type="radio" name="condition" value="board" checked><span>Full board</span></label>
            <label><input type="radio" name="condition" value="points"><span>Points</span></label>
          </div>
          <label id="target-control" hidden>First to <select name="target" aria-label="Point target">
            ${Array.from({length:11},(_,i)=>`<option ${i===5?'selected':''}>${5+i}</option>`).join('')}
          </select> points</label>
        </fieldset>
        <label class="toggle"><input type="checkbox" name="hide"> Hide scores until the end</label>`}
      <button class="primary">${invite?'Join room':'Create Room'}</button>
    </form></section>`
  $('back').onclick=()=>home()
  const fields=$('config').elements
  if(!invite) $('config').onchange=()=>$('target-control').hidden=fields.condition.value!=='points'
  $('config').onsubmit=e=>{
    e.preventDefault()
    const color=fields.color.value
    if (invite) send('join',{code:invite,color})
    else send('create',{capacity:Number(fields.count.value),hidden:fields.hide.checked,color,target:fields.condition.value==='points'?Number(fields.target.value):0})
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
    <div class="conditions">${goal(room.target)} · ${room.hidden?'Hidden scores':'Live scores'}</div>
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
  const p=room.players.find(p=>p.color===color)
  return p?'@'+p.name+(game.away.has(color)&&!game.over?' · bot':''):color+' bot'
}

// SVG angles increase clockwise. The next seat is left of the bottom seat.
function wheel(me,points) {
  const {seats,turn,over,hidden}=game
  const step=2*Math.PI/seats.length
  const origin=seats.indexOf(me)
  return `<svg class="wheel" viewBox="-217 -115 434 230" aria-label="Turn order">
    ${seats.map((color,i)=>{
      const angle=Math.PI/2+(i-origin)*step
      const active=!over && i===turn
      const x=Math.cos(angle), y=Math.sin(angle)
      const polar=a=>[79*Math.cos(a),79*Math.sin(a)].join(' ')
      const name=color===me?'You':playerName(color)
      const text=name.length>12?name.slice(0,11)+'…':name
      const score=over||!hidden?points[i]:''
      const align=Math.abs(x)<0.1?'middle':x<0?'end':'start'
      return `<g class="slice${active?' active':''}" aria-label="${name} ${score}${active?' to move':''}">
        <title>${playerName(color)}</title>
        <g transform="translate(${active?x*9:0},${active?y*9:0})">
          <path d="M0 0L${polar(angle-step/2)} A79 79 0 0 1 ${polar(angle+step/2)}Z" fill="${palette[color]}"/>
          <text x="${x*51}" y="${y*51}" class="score" ${String(score).length>2?'textLength="37" lengthAdjust="spacingAndGlyphs"':''}>${score}</text>
        </g>
        <text text-anchor="${align}" x="${x*101}" y="${y*100}" fill="#edebff">${text}</text>
      </g>`
    }).join('')}
    ${[-1,1].map(side=>`<g class="sign" transform="translate(${side*84*Math.sin(step/2)},${84*Math.cos(step/2)+(!over && turn===origin?9:0)})">
      <circle r="11"/><text>${side<0?'+':'−'}</text>
    </g>`).join('')}
  </svg>`
}

function draw() {
  const {seats,turn,over,board}=game
  const me=room.players.find(p=>p.uid===uid).color
  const points=scores(game)
  const winners=seats.filter((_,i)=>points[i]===Math.max(...points))
  const legal=seats[turn]===me?moves(game):[]
  const result=game.cancelled?'Game closed':winners.map(playerName).join(' & ')+(winners.length===1?' wins':' win')
  play.innerHTML=`<section class="match">
    ${over?`<h3>${result}</h3>`:''}
    ${room.target?`<div class="conditions">${goal(room.target)}</div>`:''}
    ${wheel(me,points)}
    <div class="board">${board.map((cell,i)=>{
      const target=legal.some(m=>m.from===selected && m.to===i)
      const source=legal.some(m=>m.from===i)
      const state=i===selected?'source selected':target?cell.length?'target':'dot':source?'source':''
      return `<button class="${state}${cell.length===2?' full':''}" aria-label="${'ABCDEFGH'[i%8]}${1+(i>>3)} ${cell[cell.length-1]||'empty'}${cell.length===2?' full':''}${source?' can capture':''}" ${target||source?'':'disabled'}>${token(cell[cell.length-1])}</button>`
    }).join('')}</div>
    ${over?'<button class="primary" id="again">Play again</button>':''}
    <button id="leave">${over?'Leave':'Leave game'}</button>
  </section>`
  play.querySelectorAll('.board button').forEach((btn,i)=>btn.onclick=()=>{
    if (busy) return
    if (legal.some(m=>m.from===selected && m.to===i)) {
      return send('move',{revision:room.revision,from:selected,to:i})
    }
    selected=selected===i?null:i
    draw()
  })
  if (over) $('again').onclick=()=>send('again')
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
