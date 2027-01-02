import {start,act,moves,scores,geometry,boardActions} from './game.js?v=55'
import {t} from './language.js?v=55'

// The three violet pieces can reach both scoring neighbors and empty cells.
// Return to this position after the second scoring question.
const practice=['gg..bb','g.cc.b','gc..cb','..vv.m','..v.mm','...mm.']
const secondBoard=['.cc.gg','c..mg.','cc.m.g','..v.m.','.vv.bb','.v.bb.']
const seats=['Violet','Mint','Blue','Gold','Coral']
const pieces={g:['Gold'],c:['Coral'],m:['Mint'],v:['Violet'],b:['Blue']}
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
  {focus:'demo',message:'The wheel above represents the circle around the board. Players take turns placing one token at a time.'},
  {focus:'capture',message:'If an opponent’s token is next to yours, you can eat it.',
    after:'Eating a token forms a stack. A stack cannot move or be used to make another move.'},
  {focus:'quiz',message:'Your strategy here is to *neutralize* Coral’s tokens and *protect* Minty’s tokens. Where would you place your next token?'}
]

// Three laps end with Coral directly above Violet. Use the same position even
// when the player skips ahead before the last placement.
export const captureTarget=13
const placements=[
  19,29,5,0,8,
  25,28,11,1,7,
  26,22,10,2,captureTarget
]
export function demonstration(count=placements.length) {
  const game=exampleGame(Array(6).fill('......'))
  for (const to of placements.slice(0,count)) act(game,null,to)
  return game
}

const signed=n=>String(n).replace('-','−')

export function setupRules({wheel,token,names,palette,avatar,personIcon}) {
  const $=id=>document.getElementById(id)
  const dialog=$('rules'),board=$('lesson-board'),back=$('lesson-back'),next=$('lesson-next')
  const footer=$('rules-play'),lesson=$('lesson')
  const numbers=$('lesson-numbers')
  let step,game,answer,attempted,timer
  const guesses=new Map()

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

  function show(index) {
    clearTimeout(timer)
    step=index
    const {focus,rows}=steps[step]
    game=focus==='capture'?demonstration():exampleGame(rows)
    answer=null
    if (focus==='demo') {
      let count=0
      function place() {
        if (!dialog.open || steps[step].focus!=='demo') return
        game=demonstration(++count)
        render(count>1)
        if (count<placements.length) timer=setTimeout(place,1000)
      }
      place()
    } else render()
  }

  function render(tick=false) {
    const {focus,message,options,signs,after}=steps[step]
    const revealed=guesses.has(step)
    const quiz=focus==='quiz',intro=focus==='table',capture=focus==='capture'
    const choices=(quiz || capture) && !answer?scoringChoices(game):new Map()
    const count=c=>game.board.filter(cell=>cell.at(-1)===c).length
    const mint=count('Mint'),coral=count('Coral')
    const score=scores(game)[0],right=guesses.get(step)===score
    let copy=message
    if (revealed) copy=right?'Congratulations!':'Maybe next time…'
    if (capture && answer) copy=after
    const success=quiz && answer?.target==='Coral'
    if (quiz && answer) copy=!answer.target?'Try again. You can make a better move.':
      success?'Congratulations! Your total score is now 2.':
      'Not sure that was a good choice. Your total score is now 0.'
    lesson.dataset.focus=focus
    $('lesson-step').textContent=`${step+1} / ${steps.length}`
    $('lesson-progress').style.setProperty('--progress',100*(step+1)/steps.length+'%')
    if (quiz && !answer) {
      // Translate the whole question first so emphasis follows local word order.
      $('lesson-text').replaceChildren(...t(copy).split('*').map((part,i)=>{
        if (i%2===0) return part
        const emphasis=document.createElement('em')
        emphasis.textContent=part
        return emphasis
      }))
    } else if (!tick) $('lesson-text').textContent=copy
    $('lesson-signs').hidden=!signs
    lesson.classList.toggle('show-signs',!!signs)
    const face=$('lesson-face')
    face.hidden=!quiz || !answer?.capture
    face.textContent=face.hidden?'':success?'😊':'😞'
    const ring=$('lesson-wheel'),equation=$('lesson-equation')
    players.hidden=!intro
    ring.hidden=intro
    if (!intro) {
      ring.innerHTML=wheel('Violet',[signed(score),'','','',''],[],{...game,turn:-1},1,c=>names[c].name)
      if (focus==='demo') ring.querySelector(`.slice[data-color="${game.lastMove.color}"]`).classList.add('emphasis')
    }
    numbers.hidden=!options || revealed
    numbers.innerHTML=numbers.hidden?'':options.map(n=>
      `<button type="button" data-score="${n}">${signed(n)}</button>`).join('')
    $('lesson-result').hidden=equation.hidden=!(quiz || revealed)
    const reaction=$('lesson-reaction')
    reaction.hidden=!revealed
    if (revealed) {
      reaction.textContent=right?'😊':'😞'
      reaction.setAttribute('aria-label',t(right?'Correct!':'Incorrect'))
    }
    equation.textContent=''
    if (quiz || revealed) equation.innerHTML=`<b>${mint}</b> − <b>${coral}</b> = <b>${signed(score)}</b>`
    const {cells}=geometry(game)
    const changed=focus==='demo'?game.lastMove.to:answer?.to
    board.innerHTML=game.board.map((cell,i)=>{
      const top=cell.at(-1),piece=token(top)
      if (capture && !answer && i===captureTarget) return `<button class="cell guided" type="button" data-index="${i}" aria-label="${names[top].name} ${cells[i].label}">${piece}</button>`
      if (quiz && choices.has(i)) return `<button class="cell dot" type="button" data-index="${i}" aria-label="${top?names[top].name:t('Choose an empty cell')} ${cells[i].label}">${piece}</button>`
      const highlight=revealed && (top==='Mint' || top==='Coral')
      return `<span class="cell${cell.length>1?' full':''}${highlight?' marked':''}${i===changed?' changed':''}" aria-hidden="true">${piece}</span>`
    }).join('')
    if (tick) return
    back.hidden=step===0
    next.hidden=quiz && (!answer || success)
    next.disabled=(!!options && !revealed) || (capture && !answer)
    next.textContent=quiz && answer?'Try again':'Next'
    footer.hidden=!quiz
    $('play-now').disabled=quiz && !attempted
    if (!revealed) dialog.scrollTop=lesson.scrollTop=0
    const control=board.querySelector('button') || numbers.firstElementChild || (success?$('play-now'):next)
    control.focus({preventScroll:true})
    if (revealed) next.scrollIntoView({block:'nearest'})
    if (success) lesson.querySelector('.lesson-prompt').scrollIntoView({block:'start'})
  }

  numbers.onclick=event=>{
    const button=event.target.closest('button[data-score]')
    if (!button || guesses.has(step)) return
    guesses.set(step,Number(button.dataset.score))
    render()
  }
  board.onclick=event=>{
    const pick=event.target.closest('button[data-index]')
    const {focus}=steps[step]
    if (!pick || answer) return
    const index=Number(pick.dataset.index)
    if (focus!=='quiz' && !(focus==='capture' && index===captureTarget)) return
    const move=scoringChoices(game).get(index)
    if (!move) return
    const target=game.board[index].at(-1)
    if (!act(game,move.from,move.to,move)) return
    if (focus==='quiz') attempted=true
    answer={...move,target}
    render()
  }
  back.onclick=()=>{ if (step>0) show(step-1) }
  next.onclick=()=>show(steps[step].focus==='quiz'?step:step+1)
  dialog.addEventListener('close',()=>clearTimeout(timer))
  return ()=>{
    attempted=false
    guesses.clear()
    show(0)
  }
}
