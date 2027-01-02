import {start,act,moves,scores,scoringNeighbors} from './game.js?v=49'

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
  return new Map(moves(game).filter(m=>m.capture==='add' && neighbors.includes(game.board[m.to][0]))
    .map(m=>[m.to,m]))
}

const steps=[
  ['Coral','Coral is on your right. Each Coral token costs you 1 point.'],
  ['Coral','Find the 5 Coral tokens. Together they cost you 5 points.'],
  ['Mint','Minty is on your left. Each Minty token adds 1 point.'],
  ['Mint','Minty has 4 tokens. Your score is 4 − 5 = −1.'],
  ['Violet','Your tokens are worth 0 to you. You’re on Minty’s right, so each one costs Minty 1 point.'],
  [null,'Tap a highlighted token to cover it. Which color will improve your score?']
]

export function setupRules({wheel,token,names}) {
  const $=id=>document.getElementById(id)
  const dialog=$('rules'),board=$('lesson-board'),back=$('lesson-back'),next=$('lesson-next')
  const footer=$('rules-play'),lesson=$('lesson'),question=steps.length-1
  let step,game,answer
  $('score-example').querySelector('.board').innerHTML=exampleGame().board.map(cell=>
    `<span class="cell${cell.length>1?' full':''}">${token(cell.at(-1))}</span>`).join('')

  function view(mode) {
    dialog.dataset.view=mode
    $('rules-options').hidden=mode!=='menu'
    $('instructions').hidden=mode!=='read'
    $('rules-menu').hidden=mode==='menu'
    footer.hidden=mode!=='read'
    lesson.hidden=mode!=='lesson'
    $('rules-title').textContent=mode==='menu'?'Rules':mode==='read'?'Learn to play in 5 steps':'Your score'
    dialog.scrollTop=$('instructions').scrollTop=0
    if (mode==='lesson') show(0)
    else if (mode==='read') $('instructions').focus()
    else if (dialog.open) $('read-rules').focus()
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
    const score=scores(game)[0],success=quiz && score===0
    const count=c=>game.board.filter(cell=>cell.at(-1)===c).length
    const display=String(score).replace('-','−')
    const copy=answer?(success?'You covered Coral. Your score went from −1 to 0!':
      'You covered Minty and lost a point. Try covering Coral instead.'):message
    lesson.dataset.focus=color??'quiz'
    lesson.dataset.step=step
    $('lesson-step').textContent=`${step+1} / ${steps.length}`
    $('lesson-progress').style.setProperty('--progress',100*(step+1)/steps.length+'%')
    $('lesson-text').textContent=copy
    $('lesson-wheel').innerHTML=wheel('Violet',[display,'','','',''],[],{...game,turn:-1},1,c=>names[c].name)
    $('lesson-wheel').querySelector('.slice[data-color="'+color+'"]')?.classList.add('emphasis')
    $('lesson-equation').innerHTML=`<b>${count('Mint')}</b> − <b>${count('Coral')}</b> = <b>${display}</b>`
    let arrow=step===1 || step===3 || step===4
    board.innerHTML=game.board.map((cell,i)=>{
      const top=cell.at(-1),piece=token(top)
      if (choices.has(i)) return `<button class="cell pick" type="button" data-index="${i}" aria-label="${names[top].name} ${'ABCDEFGH'[i%8]}${Math.floor(i/8)+1}">${piece}</button>`
      const marked=top===color && step!==0 && step!==2
      const point=marked && arrow
      if (point) arrow=false
      return `<span class="cell${cell.length>1?' full':''}${marked?' marked':''}${point?' pointer':''}${i===answer?.to?' changed':''}" aria-hidden="true">${piece}</span>`
    }).join('')
    next.hidden=quiz && (!answer || success)
    next.textContent=answer?'Try again':'Next'
    lesson.classList.toggle('complete',success)
    footer.hidden=!success
    lesson.scrollTop=0
    if (success) $('play-now').focus({preventScroll:true})
    else if (choices.size) board.querySelector('button').focus({preventScroll:true})
    else next.focus({preventScroll:true})
  }

  board.onclick=event=>{
    const pick=event.target.closest('button.pick')
    if (!pick || answer || step!==question) return
    const move=scoringChoices(game).get(Number(pick.dataset.index))
    if (!move || !act(game,move.from,move.to,move)) return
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
