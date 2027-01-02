import {start,act,moves,scores,geometry,boardActions} from './game.js?v=53'
import {t} from './language.js?v=53'

// The written rules keep their own 8×8 example. Stacks are bottom first.
const written=[
  'g..cc...', 'g..c.cc.', 'gg...v..', 'g.....v.',
  '......v.', '...m.m.v', '....mbbv', '...mB.Vb'
]
// The three violet pieces can reach both scoring neighbors and empty cells.
// Return to this position after the second scoring question.
const practice=['gg..bb','g.cc.b','gc..cb','..vv.m','..v.mm','...mm.']
const secondBoard=['.cc.gg','c..mg.','cc.m.g','..v.m.','.vv.bb','.v.bb.']
const seats=['Violet','Mint','Blue','Gold','Coral']
const pieces={g:['Gold'],c:['Coral'],m:['Mint'],v:['Violet'],b:['Blue'],
  B:['Mint','Blue'],V:['Coral','Violet']}
function position(rows) {
  return Array.from(rows.join(''),ch=>[...(pieces[ch]??[])])
}

export function exampleGame(rows=practice) {
  const game=start(seats,false,()=>0.99,0,'add','basic',true,'square',rows.length)
  game.turn=0
  game.board=position(rows)
  return game
}

export function scoringChoices(game) {
  return boardActions(moves(game)).destinations
}

export const steps=[
  {focus:'table',message:'This is a tabletop game. The image shows five players around the board. You’re at the bottom.'},
  {focus:'table',signs:true,message:'Note the + on your left and the − on your right.'},
  {focus:'table',options:[-1,0,1,9],message:'Looking at this board, how many points do you think you have?'},
  {focus:'table',options:[-2,0,2,8],rows:secondBoard,message:'Let’s try again. How many points do you think you have?'},
  {focus:'Mint',message:'Minty is on your left. Each Minty token on the board adds 1 point.'},
  {focus:'Coral',message:'Coral is on your right. Each Coral token on the board costs you 1 point.'},
  {focus:'quiz',message:'Where would you place your next token to get the highest possible score?'}
]

const signed=n=>String(n).replace('-','−')

export function setupRules({wheel,token,names,palette,avatar,personIcon}) {
  const $=id=>document.getElementById(id)
  const dialog=$('rules'),board=$('lesson-board'),back=$('lesson-back'),next=$('lesson-next')
  const footer=$('rules-play'),lesson=$('lesson')
  const numbers=$('lesson-numbers'),retry=$('lesson-retry')
  let step,game,answer,attempted,guess
  $('score-example').querySelector('.board').innerHTML=position(written).map(cell=>
    `<span class="cell${cell.length>1?' full':''}">${token(cell.at(-1))}</span>`).join('')

  // The arcs follow the same order as the live wheel, starting at the bottom.
  const players=$('lesson-seats')
  players.style.background=`conic-gradient(from 144deg,${seats.map((c,i)=>
    `${palette[c]} ${72*i}deg ${72*(i+1)}deg`).join(',')})`
  players.innerHTML=seats.map(c=>`
    <div class="lesson-seat" data-color="${c}" style="--player:${palette[c]}">
      <div aria-hidden="true">${c==='Violet'?personIcon:avatar(c,palette[c])}</div>
      <span>${c==='Violet'?'You':names[c].name}</span>
    </div>`).join('')+'<b class="plus">+</b><b class="minus">−</b>'
  board.style.setProperty('--width',practice.length)
  board.style.setProperty('--height',practice.length)

  function view(mode) {
    dialog.dataset.view=mode
    attempted=false
    $('play-now').disabled=false
    $('rules-options').hidden=mode!=='menu'
    $('instructions').hidden=mode!=='read'
    $('rules-menu').hidden=mode==='menu'
    // The written rules scroll through the shared play controls, too.
    const controlsParent=mode==='read'?$('instructions'):dialog
    if (footer.parentElement!==controlsParent) controlsParent.append(footer)
    footer.hidden=mode!=='read'
    lesson.hidden=mode!=='lesson'
    $('rules-title').textContent=mode==='menu'?'Choose how to learn':mode==='read'?'Learn to play in 5 steps':'Your score'
    dialog.scrollTop=$('instructions').scrollTop=0
    if (mode==='lesson') show(0)
    else if (mode==='read') $('instructions').focus()
    else if (dialog.open) $('watch-tutorial').focus()
  }

  function show(index) {
    step=index
    game=exampleGame(steps[step].rows)
    guess=null
    answer=null
    render()
  }

  function render() {
    const {focus,message,options,signs}=steps[step]
    const revealed=guess!==null
    const quiz=focus==='quiz',intro=focus==='table'
    const choices=quiz && !answer?scoringChoices(game):new Map()
    const count=c=>game.board.filter(cell=>cell.at(-1)===c).length
    const mint=count('Mint'),coral=count('Coral')
    const score=scores(game)[0]
    const display=signed(focus==='Mint'?mint:focus==='Coral'?-coral:score)
    const copy=!answer?message:answer.from===null?'Try again. You can make a better move.':
      score===2?'Congratulations! Your total score is now 2.':
      'Not sure that was a good choice. Your total score is now 0.'
    lesson.dataset.focus=focus
    $('lesson-step').textContent=`${step+1} / ${steps.length}`
    $('lesson-progress').style.setProperty('--progress',100*(step+1)/steps.length+'%')
    $('lesson-text').textContent=copy
    $('lesson-signs').hidden=!signs
    lesson.classList.toggle('show-signs',!!signs)
    const face=$('lesson-face')
    face.hidden=!answer?.capture
    face.textContent=face.hidden?'':score===2?'😊':'😞'
    const ring=$('lesson-wheel'),equation=$('lesson-equation')
    players.hidden=!intro
    ring.hidden=intro
    if (!intro) {
      ring.innerHTML=wheel('Violet',[display,'','','',''],[],{...game,turn:-1},1,c=>names[c].name)
      ring.querySelector(`.slice[data-color="${focus}"]`)?.classList.add('emphasis')
    }
    numbers.hidden=!options || revealed
    numbers.innerHTML=numbers.hidden?'':options.map(n=>
      `<button type="button" data-score="${n}">${signed(n)}</button>`).join('')
    $('lesson-result').hidden=equation.hidden=!(quiz || revealed)
    retry.hidden=!revealed
    const reaction=$('lesson-reaction')
    reaction.hidden=!revealed
    if (revealed) {
      const right=guess===score
      reaction.textContent=right?'😊':'😞'
      reaction.setAttribute('aria-label',t(right?'Correct!':'Incorrect'))
    }
    equation.textContent=''
    if (quiz || revealed) equation.innerHTML=`<b>${mint}</b> − <b>${coral}</b> = <b>${signed(score)}</b>`
    const {cells}=geometry(game)
    board.innerHTML=game.board.map((cell,i)=>{
      const top=cell.at(-1),piece=token(top)
      if (choices.has(i)) return `<button class="cell dot" type="button" data-index="${i}" aria-label="${top?names[top].name:t('Choose an empty cell')} ${cells[i].label}">${piece}</button>`
      const highlight=top===focus || (revealed && (top==='Mint' || top==='Coral'))
      return `<span class="cell${cell.length>1?' full':''}${highlight?' marked':''}${i===answer?.to?' changed':''}" aria-hidden="true">${piece}</span>`
    }).join('')
    next.hidden=quiz && !answer
    next.disabled=!!options && !revealed
    next.textContent=answer?'Try again':'Next'
    footer.hidden=!quiz
    $('play-now').disabled=quiz && !attempted
    if (!revealed) dialog.scrollTop=lesson.scrollTop=0
    const control=choices.size?board.querySelector('button'):next.disabled?numbers.firstElementChild:next
    control.focus({preventScroll:true})
    if (revealed) next.scrollIntoView({block:'nearest'})
  }

  numbers.onclick=event=>{
    const button=event.target.closest('button[data-score]')
    if (!button || guess!==null) return
    guess=Number(button.dataset.score)
    render()
  }
  retry.onclick=()=>show(step)
  board.onclick=event=>{
    const pick=event.target.closest('button[data-index]')
    if (!pick || answer || steps[step].focus!=='quiz') return
    const move=scoringChoices(game).get(Number(pick.dataset.index))
    if (!move || !act(game,move.from,move.to,move)) return
    attempted=true
    answer=move
    render()
  }
  back.onclick=()=>step?show(step-1):view('menu')
  next.onclick=()=>show(answer?step:step+1)
  $('rules-menu').onclick=()=>view('menu')
  $('read-rules').onclick=()=>view('read')
  $('watch-tutorial').onclick=()=>view('lesson')
  return ()=>view('menu')
}
