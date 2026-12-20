import {commands, replay, RoomError, available} from './spark.js'
import {moves, scores, colors} from './game.js'

const $ = id => document.getElementById(id)
const palette = {Violet:'#bc52ff', Coral:'#ff7169', Mint:'#40e1bb', Gold:'#ffcc55', Blue:'#1ec9ff', Pink:'#ff80cf', Lime:'#aff16a'}

const token = color => color ? `<i style="--color:${palette[color]}"></i>` : ''
const pattern = {1:'Mint',4:'Violet',6:'Coral',9:'Mint',11:'Violet',14:'Coral'}
$('tiles').innerHTML = Array.from({length:16},(_,i)=>`<div>${token(pattern[i])}</div>`).join('')
const play = $('play')
let uid, profile, db, fs, sendCommand
let stopProfile, stopRoom, stopPreview, botTimer, noticeTimer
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
  $('username').textContent=profile?'@'+profile.name:'Choose your name'
  $('points').textContent=profile?profile.points+' career points':''
  $('profile').showModal()
}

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
  session++
  clearRoom()
  stopProfile?.()
  stopProfile=profile=null
  busy=false
  play.replaceChildren()
  menu(false)
  document.querySelectorAll('dialog[open]').forEach(dialog=>dialog.close())
  notice('')
}
async function send(action,params={}) {
  if (busy) return
  const current=session
  busy=true
  try {
    await sendCommand({action,code,...params})
  } catch(err) {
    if (current===session) failure(err)
  } finally {
    if (current===session) busy=false
  }
}
function signIn(user) {
  uid=user.uid
  sendCommand=commands(fs,db,uid)
  const current=session
  play.innerHTML='<div class="loader" role="status" aria-label="Loading"></div>'
  stopProfile=fs.onSnapshot(fs.doc(db,'sparkProfiles',uid),snap=>{
    if (current!==session) return
    profile=snap.data()
    if (!profile) return register()
    if (profile.room && code===profile.room) return
    clearRoom()
    if (!profile.room) return home()
    code=profile.room
    const watching=code
    stopRoom=fs.onSnapshot(fs.doc(db,'sparkRooms',code),snapshot=>{
      if (current!==session || watching!==code || !snapshot.exists()) return
      const doc=snapshot.data()
      if (!doc.members.includes(uid)) return
      clearTimeout(botTimer)
      const state=replay(doc,true)
      room=state.room
      selected=null
      if (!state.game) return lobby(doc)
      function advance() {
        game=state.frames.shift() ?? state.game
        draw()
        if (game!==state.game) botTimer=setTimeout(advance,2000)
      }
      advance()
    },err=>{
      if (current===session && code===watching) failure(err)
    })
  },err=>{
    if (current!==session) return
    failure(err)
    play.innerHTML='<button class="primary">Retry</button>'
    play.firstChild.onclick=()=>signIn(user)
  })
}
function register() {
  play.innerHTML=`<section class="panel">
    <h2>Choose your name</h2>
    <form id="register">
      <label class="field">@<input aria-label="Username" required pattern="[a-zA-Z0-9_]{3,18}" maxlength="18"
        title="3–18 letters, digits or underscores" placeholder="your_name" autocomplete="username"></label>
      <button class="primary">Save profile</button>
    </form></section>`
  $('register').onsubmit=e=>{
    e.preventDefault()
    send('register',{name:e.target.querySelector('input').value.toLowerCase()})
  }
}
function home() {
  stopPreview?.()
  stopPreview=null
  play.innerHTML=`<section class="home">
    <h2>Hello, <span>@${profile.name}</span></h2>
    <form class="field" id="join">
      <input aria-label="Room code" required inputmode="numeric" pattern="[0-9]{6}" maxlength="6" placeholder="Enter room code" autocomplete="off">
      <button aria-label="Join room" title="Join room">→</button>
    </form>
    <button id="new" class="primary"><span aria-hidden="true">＋</span> New game</button>
    </section>`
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
    if (doc?.members.includes(uid)) return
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
    <h2>${invite?'Room '+invite:'New game'}</h2>
    <form id="config">
      ${invite?'':`<fieldset><legend>Players</legend><div class="counts">
        ${[3,4,5,6,7].map(n=>`<label><input type="radio" name="count" value="${n}" ${n===5?'checked':''}><span>${n}</span></label>`).join('')}
      </div></fieldset>`}
      <fieldset><legend>Your color</legend><div class="colors">
        ${options.map(c=>`<label title="${c}"><input type="radio" aria-label="${c}" name="color" value="${c}" ${chosen===c?'checked':''}>${token(c)}</label>`).join('')}
      </div></fieldset>
      ${invite?'':'<label class="toggle"><input type="checkbox" name="hide"> Hide scores until the end</label>'}
      <button class="primary">${invite?'Join room':'Create room'}</button>
    </form></section>`
  $('back').onclick=home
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
  return p?'@'+p.name:color+' bot'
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
      return `<button class="${state}${cell.length===2?' full':''}" aria-label="${'ABCDEFGH'[i%8]}${1+(i>>3)} ${cell.at(-1)||'empty'}${cell.length===2?' full':''}" ${target||source?'':'disabled'}>${token(cell.at(-1))}</button>`
    }).join('')}</div>
    <button id="leave">${over?'Close results':'Leave game'}</button>
  </section>`
  play.querySelectorAll('.board button').forEach((btn,i)=>btn.onclick=()=>{
    if (busy) return
    if (legal.some(m=>m.from===selected && m.to===i)) {
      return send('move',{revision:room.revision,from:selected,to:i})
    }
    selected=selected===i?null:i
    draw()
  })
  $('leave').onclick=()=>{
    if (over || confirm('Leave this game? You cannot rejoin.')) send('leave')
  }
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
    if (user) signIn(user)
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
