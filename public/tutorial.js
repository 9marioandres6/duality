import {start,act,moves,scores,scoringNeighbors} from './game.js?v=51'
import {t} from './language.js?v=51'

// The written rules and the interactive lesson share one five-player Add position.
// Stack colors are listed bottom first. Only the top contributes to the score.
export function exampleGame() {
  const seats=['Violet','Mint','Blue','Gold','Coral']
  const game=start(seats,false,()=>0.99,0,'add')
  game.turn=0
  const pieces={g:['Gold'],c:['Coral'],m:['Mint'],v:['Violet'],b:['Blue'],
    B:['Mint','Blue'],V:['Coral','Violet']}
  game.board=Array.from([
    'g..cc...', 'g..c.cc.', 'gg...v..', 'g.....v.',
    '......v.', '...m.m.v', '....mbbv', '...mB.Vb'
  ].join(''),ch=>[...(pieces[ch]??[])])
  return game
}

export function scoringChoices(game) {
  const neighbors=scoringNeighbors(game.seats,0)
  return new Map(moves(game).filter(m=>m.from===null || (m.capture==='add' && neighbors.includes(game.board[m.to][0])))
    .map(m=>[m.to,m]))
}

const steps=[
  ['Coral','Coral is on your right. Each Coral token costs you 1 point.'],
  ['Coral','Coral has 5 tokens. This subtracts 5 points from your score.'],
  ['Mint','Minty is on your left. Each Minty token adds 1 point.'],
  ['Mint','Minty has 4 tokens. This adds 4 points to your score.'],
  ['Violet','Your own tokens are worth 0 to you.'],
  [null,'Cover a highlighted token or tap a dot to place your own. What happens to your score?']
]

export function setupRules({wheel,token,names}) {
  const $=id=>document.getElementById(id)
  const dialog=$('rules'),board=$('lesson-board'),back=$('lesson-back'),next=$('lesson-next')
  const footer=$('rules-play'),lesson=$('lesson'),question=steps.length-1
  let step,game,answer,attempted
  $('score-example').querySelector('.board').innerHTML=exampleGame().board.map(cell=>
    `<span class="cell${cell.length>1?' full':''}">${token(cell.at(-1))}</span>`).join('')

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
    game=exampleGame()
    answer=null
    render()
  }

  function render() {
    const [color,message]=steps[step]
    const quiz=step===question
    const choices=quiz && !answer?scoringChoices(game):new Map()
    const score=scores(game)[0]
    const count=c=>game.board.filter(cell=>cell.at(-1)===c).length
    const display=String(score).replace('-','−')
    const copy=!answer?message:answer.from===null?'Your own token is worth 0. Your score stays at −1.':
      score===0?'You covered Coral. Your score went from −1 to 0!':
      'You covered Minty and lost a point. Try covering Coral instead.'
    lesson.dataset.focus=color??'quiz'
    lesson.dataset.step=step
    $('lesson-step').textContent=`${step+1} / ${steps.length}`
    $('lesson-progress').style.setProperty('--progress',100*(step+1)/steps.length+'%')
    $('lesson-text').textContent=copy
    const ring=$('lesson-wheel'),equation=$('lesson-equation')
    ring.innerHTML=wheel('Violet',[display,'','','',''],[],{...game,turn:-1},1,c=>names[c].name)
    if (color) ring.querySelector('.slice[data-color="'+color+'"]').classList.add('emphasis')
    equation.hidden=!quiz
    if (quiz) equation.innerHTML=`<b>${count('Mint')}</b> − <b>${count('Coral')}</b> = <b>${display}</b>`
    let arrow=step===1 || step===3 || step===4
    board.innerHTML=game.board.map((cell,i)=>{
      const top=cell.at(-1),piece=token(top)
      if (choices.has(i)) return `<button class="cell ${top?'pick':'dot'}" type="button" data-index="${i}" aria-label="${top?names[top].name:t('Choose an empty cell')} ${'ABCDEFGH'[i%8]}${Math.floor(i/8)+1}">${piece}</button>`
      const marked=top===color && step!==0 && step!==2
      const point=marked && arrow
      if (point) arrow=false
      return `<span class="cell${cell.length>1?' full':''}${marked?' marked':''}${point?' pointer':''}${i===answer?.to?' changed':''}" aria-hidden="true">${piece}</span>`
    }).join('')
    next.hidden=quiz && !answer
    next.textContent=answer?'Try again':'Next'
    footer.hidden=!quiz
    $('play-now').disabled=quiz && !attempted
    dialog.scrollTop=lesson.scrollTop=0
    if (choices.size) board.querySelector('button').focus({preventScroll:true})
    else next.focus({preventScroll:true})
  }

  board.onclick=event=>{
    const pick=event.target.closest('button[data-index]')
    if (!pick || answer || step!==question) return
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
