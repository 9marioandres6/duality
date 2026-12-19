import {start, moves, act, scores, randomMove} from './game.js'

const $ = id => document.getElementById(id)
const palette = {Violet:'#9974ff', Coral:'#ff7169', Mint:'#40e1bb', Gold:'#ffcc55', Blue:'#53acff', Pink:'#ff80cf', Lime:'#aff16a'}
const colors = Object.keys(palette)
const token = color => color ? `<i style="--color:${palette[color]}"></i>` : ''
const pattern = {1:'Mint',4:'Violet',6:'Coral',9:'Mint',11:'Violet',14:'Coral'}
$('tiles').innerHTML = Array.from({length:16},(_,i)=>`<div>${token(pattern[i])}</div>`).join('')

let game, selected = null, hidden = false
const defaults = () => ['Human','Random','Random','Random','Random','Off','Off']
let roles = defaults()
let timer
const play = $('play')
function setup() {
  clearTimeout(timer)
  game = null
  selected = null
  const players = colors.filter((_,i)=>roles[i]!=='Off')
  const valid = players.length >= 3 && roles.includes('Human')
  play.innerHTML = `<small>LOCAL GAME</small><h2>New game</h2>
    <p>Play solo or share a device. Random players move automatically.</p>
    <h3>Players · ${players.length} / 7</h3>
    <div class="roster">${colors.map((c,i)=>`
      <label>${token(c)}${c}
        <select aria-label="${c} player">
          ${['Human','Random','Off'].map(role=>`<option ${role===roles[i]?'selected':''}>${role}</option>`).join('')}
        </select>
      </label>`).join('')}</div>
    <p>${valid?'Seats and first turn are drawn at random.':'Choose at least 3 players, including a human.'}</p>
    <label><input type="checkbox" ${hidden?'checked':''}> Hide scores until the end</label>
    <button id="start" ${valid?'':'disabled'}>Start game</button>`
  play.querySelectorAll('select').forEach((select,i)=>select.onchange=()=>{
    roles[i] = select.value
    setup()
    play.querySelectorAll('select')[i].focus()
  })
  play.querySelector('input').onchange = e => hidden = e.target.checked
  $('start').onclick = () => {
    game = start(players,hidden)
    game.bots = new Set(colors.filter((_,i)=>roles[i]==='Random'))
    draw()
  }
}

function scheduleTurn() {
  clearTimeout(timer)
  if (!game || game.over || play.hidden || !game.bots.has(game.seats[game.turn])) return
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
  const legal = bot ? [] : moves(game)
  const captures = legal.some(m=>m.from!==null)
  const placements = legal.some(m=>m.from===null)
  const hint = [placements && 'place on a dot',captures && 'select your token to capture'].filter(Boolean).join(' or ')
  play.innerHTML = `<small>${over?'FINAL SCORES':'CLOCKWISE ORDER'}</small>
    <div class="scores">${seats.map((c,i)=>`<span class="${!over && turn===i?'active':''}">${token(c)}${c}${game.bots.has(c)?" · Bot":""} ${over || !game.hidden ? points[i] : ''}</span>`).join('')}</div>
    <h2 aria-live="polite">${over?winners.join(' & ')+(winners.length===1?' wins':' win'):seats[turn]+'’s turn'}</h2>
    <p>${over?'No legal moves remain.':bot?'Choosing a random move…':selected===null?hint[0].toUpperCase()+hint.slice(1)+'.':'Choose an outlined opponent or tap again to cancel.'}</p>
    <div class="board">${board.map((cell,i)=>{
      const target = legal.some(m=>m.from===selected && m.to===i)
      const source = legal.some(m=>m.from===i)
      const state = i===selected?'selected':target?cell.length?'target':'dot':''
      return `<button class="${state}" aria-label="${'ABCDEFGH'[i%8]}${1+(i>>3)} ${cell.slice().reverse().join(' over ')||'empty'}" ${target||source?'':'disabled'}>${cell.map(token).join('')}</button>`
    }).join('')}</div>
    ${!over && passed.length?`<p>Passed: ${passed.join(', ')}</p>`:''}
    <button id="reset">${over?'New game':'End game'}</button>`
  play.querySelectorAll('.board button').forEach((btn,i)=>btn.onclick=()=>{
    if (act(game,selected,i) || selected===i) selected=null
    else selected=i
    draw()
  })
  scheduleTurn()
  $('reset').onclick = () => { if (over || confirm('Discard this game?')) setup() }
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
  const auth = authSDK.getAuth(sdk.initializeApp(config))
  authSDK.onAuthStateChanged(auth,user=>{
    $('welcome').hidden = !!user
    $('app').hidden = !user
    $('error').textContent = ''
    showRules(false)
    if (user) setup()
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
