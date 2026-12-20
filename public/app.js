import {commands, replay, RoomError, available, archived, automatic, defaultName} from './spark.js?v=4'
import {moves, scores, colors} from './game.js?v=4'

const $ = id => document.getElementById(id)
// An older cached HTML shell can still request the unversioned script.
if (!$('rename') && location.search!=='?v=4') location.replace('/?v=4')
const palette = {Violet:'#bc52ff', Coral:'#ff7169', Mint:'#40e1bb', Gold:'#ffcc55', Blue:'#1ec9ff', Pink:'#ff80cf', Lime:'#aff16a'}

const token = color => color ? `<i style="--color:${palette[color]}"></i>` : ''
const pattern = {1:'Mint',4:'Violet',6:'Coral',9:'Mint',11:'Violet',14:'Coral'}
$('tiles').innerHTML = Array.from({length:16},(_,i)=>`<div>${token(pattern[i])}</div>`).join('')
const play = $('play')
let uid, profile, db, fs, sendCommand
let stopProfile, stopRoom, stopPreview, botTimer, noticeTimer, loadTimer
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
  $('points').textContent=profile.points+' career points'
  $('name-error').textContent=''
  $('profile').showModal()
}
$('rename')?.addEventListener('submit',async e=>{
  e.preventDefault()
  const save=$('rename').querySelector('button')
  save.disabled=true
  try {
    await sendCommand({action:'rename',name:$('username').value.toLowerCase().trim()})
    $('profile').close()
  } catch(err) {
    $('name-error').textContent=err instanceof RoomError?err.message:'Could not save. Try again.'
  } finally {
    save.disabled=false
  }
})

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
function clearRoom() {
  clearTimeout(botTimer)
  stopRoom?.()
  stopPreview?.()
  stopRoom=stopPreview=game=room=code=selected=null
}
function disconnect() {
  clearTimeout(loadTimer)
  session++
  clearRoom()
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
function scheduleBot(lastEvent) {
  clearTimeout(botTimer)
  if (!game || !automatic(game)) return
  const current=session, revision=room.revision, round=room.round
  const watching=code
  // Give one device the first attempt. Other players cover a sleeping tab.
  const priority=p=>(game.away.has(p.color)?2:0)+(lastEvent?.uid===p.uid?0:1)
  const rank=[...room.players].sort((a,b)=>priority(a)-priority(b)).findIndex(p=>p.uid===uid)
  const unchanged=()=>current===session && watching===code && room?.round===round && room.revision===revision
  botTimer=setTimeout(async()=>{
    if (!unchanged()) return
    try {
      await sendCommand({action:'bot',code,round,revision})
    } catch(err) {
      if (unchanged()) failure(err)
    }
    // An interrupted request or temporarily disconnected listener can retry safely.
    if (unchanged()) scheduleBot(lastEvent)
  },1000+rank*400)
}

function watchRoom(current,watching,viewed) {
  const active=()=>current===session && watching===code && viewed===(profile?.round??0)
  stopRoom=fs.onSnapshot(fs.doc(db,'sparkRooms',watching),async snapshot=>{
    if(!active()) return
    try {
      let doc=snapshot.data()
      if (!doc?.members.includes(uid)) return recover()
      if ((doc.round??0)<viewed) return
      if ((doc.round??0)>viewed) {
        // This round is immutable. The profile listener follows the player into the next one.
        stopRoom()
        stopRoom=null
        const saved=await fs.getDoc(archived(fs,db,watching,viewed))
        if(!active()) return
        if(!saved.exists()) return recover()
        doc={...doc,...saved.data()}
      }
      const state=replay(doc)
      room=state.room
      game=state.game
      selected=null
      if (!game) return lobby(doc)
      scheduleBot(doc.log[doc.log.length-1])
      const me=room.players.find(p=>p.uid===uid).color
      if (game.away.has(me) && !(game.over && $('again'))) return home(me)
      draw()
    } catch(err) { if (active()) recover(err) }
  },err=>{ if(active()) recover(err) })
}

function signIn(user) {
  uid=user.uid
  sendCommand=commands(fs,db,uid)
  const current=session
  loading()
  stopProfile=fs.onSnapshot(fs.doc(db,'sparkProfiles',uid),async snap=>{
    if (current!==session) return
    try {
      const previous=profile
      profile=snap.data()
      if (!profile) {
        await sendCommand({action:'register',name:defaultName(user.email),auto:true})
        return
      }
      const viewed=profile.round??0
      if (code && code===profile.room && viewed===(previous?.round??0)) {
        if ($('greeting')) $('greeting').textContent='@'+profile.name
        return
      }
      if (previous && !code && !profile.room && previous.name!==profile.name) {
        if ($('greeting')) $('greeting').textContent='@'+profile.name
        return
      }
      clearRoom()
      if (!profile.room) return home()
      loading()
      code=profile.room
      watchRoom(current,code,viewed)
    } catch(err) { if(current===session) recover(err) }
  },err=>{ if(current===session) recover(err) })
}

function home(me) {
  stopPreview?.()
  stopPreview=null
  const card=me && game
  if (card && $('resume')) {
    $('return-label').textContent=game.over?'View results':'Return to game'
    return
  }
  play.innerHTML=`<section class="home">
    <h2>Hello, <span id="greeting">@${profile.name}</span></h2>
    ${card?`<button id="resume">
      ${token(me)}
      <span><small>Room ${code} · Round ${room.round+1}</small>
      <b id="return-label">${game.over?'View results':'Return to game'}</b></span>
      <span aria-hidden="true">→</span>
    </button>`:`
    <form class="field" id="join">
      <input aria-label="Room code" required inputmode="numeric" pattern="[0-9]{6}" maxlength="6" placeholder="Enter room code" autocomplete="off">
      <button aria-label="Join room" title="Join room">→</button>
    </form>
    <button id="new" class="primary"><span aria-hidden="true">＋</span> Create Room</button>`}
    </section>`
  if (card) {
    $('resume').onclick=()=>{
      if(game.over) draw()
      else send('back')
    }
    return
  }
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
      pick=configure(invite,options,pick?.value)
    } catch { invalid() }
  },invalid)
}
function configure(invite,options=colors,previous) {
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
      ${invite?'':'<label class="toggle"><input type="checkbox" name="hide"> Hide scores until the end</label>'}
      <button class="primary">${invite?'Join room':'Create Room'}</button>
    </form></section>`
  $('back').onclick=()=>home()
  const fields=$('config').elements
  $('config').onsubmit=e=>{
    e.preventDefault()
    const color=fields.color.value
    if (invite) send('join',{code:invite,color})
    else send('create',{capacity:Number(fields.count.value),hidden:fields.hide.checked,color})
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
          <text x="${x*52}" y="${y*52}" class="score">${score}</text>
        </g>
        <text text-anchor="${align}" x="${x*101}" y="${y*100}" fill="${active?palette[color]:'#edebff'}">${text}</text>
      </g>`
    }).join('')}</svg>`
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
    ${wheel(me,points)}
    <div class="board">${board.map((cell,i)=>{
      const target=legal.some(m=>m.from===selected && m.to===i)
      const source=legal.some(m=>m.from===i)
      const state=i===selected?'selected':target?cell.length?'target':'dot':source?'source':''
      return `<button class="${state}${cell.length===2?' full':''}" aria-label="${'ABCDEFGH'[i%8]}${1+(i>>3)} ${cell[cell.length-1]||'empty'}${cell.length===2?' full':''}" ${target||source?'':'disabled'}>${token(cell[cell.length-1])}</button>`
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
