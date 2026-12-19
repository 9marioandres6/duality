import {commands, replay, RoomError} from './spark.js'
import {start, moves, act, scores, randomMove, colors, leaveSeat} from './game.js'

const $ = id => document.getElementById(id)
const palette = {Violet:'#bc52ff', Coral:'#ff7169', Mint:'#40e1bb', Gold:'#ffcc55', Blue:'#1ec9ff', Pink:'#ff80cf', Lime:'#aff16a'}

const token = color => color ? `<i style="--color:${palette[color]}"></i>` : ''
const pattern = {1:'Mint',4:'Violet',6:'Coral',9:'Mint',11:'Violet',14:'Coral'}
$('tiles').innerHTML = Array.from({length:16},(_,i)=>`<div>${token(pattern[i])}</div>`).join('')

let game, selected = null, hidden = false
const defaults = () => ['Human','Random','Random','Random','Random','Off','Off']
let roles = defaults()
let timer
const play = $('play')
let uid, firebaseApp, online=false, profile, room, code, call
let stopProfile, stopRoom, busy=false, generation=0

function disconnect() {
  generation++
  stopRoom?.()
  stopProfile?.()
  stopRoom = stopProfile = profile = room = code = call = null
  online = busy = false
  clearTimeout(timer)
  game = null
  $('identity').textContent = ''
  $('notice').textContent = ''
}

function failure(err) {
  $('notice').textContent = err instanceof RoomError ? err.message :
    'Online rooms unavailable. Check the connection and Firebase deployment. Local play is available.'
}

async function send(action,params={}) {
  if (busy) return
  const session=generation
  busy=true
  $('notice').textContent=''
  try {
    await call({action,code,...params})
  } catch (err) {
    if (session===generation) {
      if (action==='join' && err.code==='permission-denied') $('notice').textContent='Check the code. That room may have started.'
      else failure(err)
    }
  } finally {
    if (session===generation) busy=false
  }
}

function backToLocal() {
  disconnect()
  roles=defaults()
  setup()
}

async function rooms() {
  disconnect()
  online=true
  const session=generation
  roles=['Human','Human','Human','Random','Random','Off','Off']
  play.innerHTML='<p>Connecting…</p><button id="local">Local play</button>'
  $('local').onclick=backToLocal
  try {
    const fs=await import('https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js')
    if (session!==generation) return
    const db=fs.getFirestore(firebaseApp)
    call=commands(fs,db,uid)
    stopProfile=fs.onSnapshot(fs.doc(db,'sparkProfiles',uid),snap=>{
      if (session!==generation) return
      profile=snap.data()
      if (!profile) {
        play.innerHTML=`<small>ONLINE PROFILE</small><h2>Choose your name</h2>
          <p>Use 3–18 letters, digits or underscores. Your name is permanent.</p>
          <form id="register">@<input aria-label="Username" required pattern="[a-zA-Z0-9_]{3,18}" maxlength="18" placeholder="your_name">
          <button class="primary">Save profile</button></form><button id="local">Local play</button>`
        $('local').onclick=backToLocal
        $('register').onsubmit=e=>{
          e.preventDefault()
          send('register',{name:e.target.querySelector('input').value.toLowerCase()})
        }
        return
      }
      $('identity').textContent='@'+profile.name+' · '+profile.points+' career points'
      if (code && profile.room===code) return
      stopRoom?.()
      room=game=null
      code=profile.room
      if (!code) return setup()
      play.innerHTML='<p>Opening room…</p><button id="local">Local play</button>'
      $('local').onclick=backToLocal
      const watching=code
      stopRoom=fs.onSnapshot(fs.doc(db,'sparkRooms',code),snapshot=>{
        if (session!==generation || watching!==code || !snapshot.exists()) return
        $('notice').textContent=''
        const current=replay(snapshot.data())
        room=current.room
        selected=null
        game=current.game
        if (!game) return lobby()
        draw()
      },err=>{ if(session===generation && code===watching) failure(err) })
    },failure)
  } catch(err) {
    if (session===generation) failure(err)
  }
}

function lobby() {
  play.innerHTML=`<small>INVITE CODE</small><h2 class="code">${code}</h2>
    <button id="copy">Copy code</button>
    <p>Share this code with friends. Play starts when every human seat is filled.</p>
    <div class="roster">${colors.map((c,i)=>{
      const role=room.roles[i]
      if (role==='Off') return ''
      const p=room.players.find(player=>player.color===c)
      return `<label>${token(c)}${c}<b>${role==='Random'?'Bot':p?'@'+p.name:'Open'}</b></label>`
    }).join('')}</div>
    <p>Settings locked · Scores ${room.hidden?'hidden':'visible'}</p>
    <button id="reset">Leave room</button>`
  $('copy').onclick=async()=>{
    try { await navigator.clipboard.writeText(code); $('copy').textContent='Copied' }
    catch { prompt('Copy invite code',code) }
  }
  $('reset').onclick=()=>send('leave')
}

function leave() {
  if (online) {
    if (game.over || confirm('Leave this game? You cannot rejoin.')) send('leave')
    return
  }
  if (game.over) return setup()
  const humans=game.seats.filter(c=>!game.bots.has(c))
  const color=game.bots.has(game.seats[game.turn]) ? humans[0] : game.seats[game.turn]
  if (!color || !confirm('Leave as '+color+'?')) return
  leaveSeat(game,color)
  selected=null
  if (humans.length===1) return setup()
  draw()
}

function setup() {
  clearTimeout(timer)
  game = null
  selected = null
  const players = colors.filter((_,i)=>roles[i]!=='Off')
  const valid = players.length >= 3 && roles.includes('Human')
  play.innerHTML = `<div class="modes"><button id="local" aria-pressed="${!online}">Local play</button><button id="online" aria-pressed="${online}">Online rooms</button></div>
    ${online?`<form id="join"><input required aria-label="Invite code" placeholder="Invite code" maxlength="10" minlength="10"><button>Join room</button></form>`:''}
    <h2>${online?'Create room':'New game'}</h2>
    <p>${online?'You take the first human seat. Friends join in order. Settings lock when you create the room.':'Play solo or share a device. Random players move automatically.'}</p>
    <h3>Players · ${players.length} / 7</h3>
    <div class="roster">${colors.map((c,i)=>`
      <label>${token(c)}${c}
        <select aria-label="${c} player">
          ${['Human','Random','Off'].map(role=>`<option ${role===roles[i]?'selected':''}>${role}</option>`).join('')}
        </select>
      </label>`).join('')}</div>
    <p>${valid?'Seats and first turn are drawn at random.':'Choose at least 3 players, including a human.'}</p>
    <label><input type="checkbox" ${hidden?'checked':''}> Hide scores until the end</label>
    <button id="start" ${valid?'':'disabled'}>${online?'Create room':'Start game'}</button>`
  $('local').onclick=backToLocal
  $('online').onclick=()=>{if (!online) rooms()}
  if (online) $('join').onsubmit=e=>{
    e.preventDefault()
    send('join',{code:e.target.querySelector('input').value.trim().toUpperCase()})
  }
  play.querySelectorAll('select').forEach((select,i)=>select.onchange=()=>{
    roles[i] = select.value
    setup()
    play.querySelectorAll('select')[i].focus()
  })
  play.querySelector('input').onchange = e => hidden = e.target.checked
  $('start').onclick = () => {
    if (online) return send('create',{roles,hidden})
    game = start(players,hidden)
    game.bots = new Set(colors.filter((_,i)=>roles[i]==='Random'))
    draw()
  }
}

function scheduleTurn() {
  clearTimeout(timer)
  if (online || !game || game.over || play.hidden || !game.bots.has(game.seats[game.turn])) return
  timer = setTimeout(()=>{
    const move = randomMove(game)
    if (move && act(game, move.from, move.to)) draw()
  }, 650)
}

function draw() {
  const {seats,turn,over,board,passed} = game
  const points = scores(game)
  const winners = seats.filter((_,i)=>points[i]===Math.max(...points))
  const bot = !over && game.bots.has(seats[turn])
  const me = room?.players.find(p=>p.uid===uid)?.color
  const waiting = online && seats[turn]!==me
  const label = c => {
    const player=room?.players.find(p=>p.color===c)
    return player?'@'+player.name+(c===me?' (you)':''):c+(game.bots.has(c)?' · Bot':'')
  }
  const legal = bot || waiting ? [] : moves(game)
  const captures = legal.some(m=>m.from!==null)
  const placements = legal.some(m=>m.from===null)
  const hint = [placements && 'place on a dot',captures && 'select your token to capture'].filter(Boolean).join(' or ')
  play.innerHTML = `<small>${over?'FINAL SCORES':'CLOCKWISE ORDER'}</small>
    <div class="scores">${seats.map((c,i)=>`<span class="${!over && turn===i?'active':''}">${token(c)}${label(c)} ${over || !game.hidden ? points[i] : ''}</span>`).join('')}</div>
    <h2 aria-live="polite">${game.cancelled?'Game closed':over?winners.map(label).join(' & ')+(winners.length===1?' wins':' win'):online&&!waiting?'Your turn':label(seats[turn])+'’s turn'}</h2>
    <p>${game.cancelled?'Fewer than three players remain. No points awarded.':over?'No legal moves remain.':waiting?'Waiting for the next move.':bot?'Choosing a random move…':selected===null?hint[0].toUpperCase()+hint.slice(1)+'.':'Choose an outlined opponent or tap again to cancel.'}</p>
    <div class="board">${board.map((cell,i)=>{
      const target = legal.some(m=>m.from===selected && m.to===i)
      const source = legal.some(m=>m.from===i)
      const state = i===selected?'selected':target?cell.length?'target':'dot':''
      return `<button class="${state}${cell.length===2?' full':''}" aria-label="${'ABCDEFGH'[i%8]}${1+(i>>3)} ${cell.at(-1)||'empty'}${cell.length===2?' full':''}" ${target||source?'':'disabled'}>${token(cell.at(-1))}</button>`
    }).join('')}</div>
    ${!over && passed.length?`<p>Passed: ${passed.join(', ')}</p>`:''}
    <button id="reset">${over?online?'Close results':'New game':'Leave game'}</button>`
  play.querySelectorAll('.board button').forEach((btn,i)=>btn.onclick=()=>{
    if (busy) return
    if (legal.some(m=>m.from===selected && m.to===i)) {
      if (online) return send('move',{revision:room.revision,from:selected,to:i})
      act(game,selected,i)
      selected=null
    } else if (selected===i) selected=null
    else selected=i
    draw()
  })
  scheduleTurn()
  $('reset').onclick = leave
}

const tabs = document.querySelectorAll('nav button')
function showRules(value) {
  play.hidden = value
  scheduleTurn()
  $('rules').hidden = !value
  tabs.forEach((btn,i)=>btn.setAttribute('aria-pressed',String(Boolean(i)===value)))
}
tabs.forEach((btn,i)=>btn.onclick=()=>showRules(Boolean(i)))

async function connect() {
  const [config, sdk, authSDK] = await Promise.all([
    fetch('/__/firebase/init.json').then(r=>r.json()),
    import('https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js'),
    import('https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js')
  ])
  firebaseApp=sdk.initializeApp(config)
  const auth = authSDK.getAuth(firebaseApp)
  authSDK.onAuthStateChanged(auth,user=>{
    $('welcome').hidden = !!user
    $('app').hidden = !user
    $('error').textContent = ''
    showRules(false)
    disconnect()
    if (user) { uid=user.uid; setup() }
    else {
      game = null
      play.replaceChildren()
      clearTimeout(timer)
      roles = defaults()
      hidden = false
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
