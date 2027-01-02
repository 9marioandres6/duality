import test from 'node:test'
import assert from 'node:assert/strict'
import {enableMining,onlyMove, simulate, copyPosition, finishStep, finishAlone, start, geometry, boardSizes, moves, boardActions, act, scoringNeighbors, scores, winnerColors, randomMove, botMove, leaveSeat, selectTurn} from './public/game.js'

function fixture() {
  return {...start(['A','B','C'],false),seats:['A','B','C'],turn:0}
}

test('review follows both sides of the scoring ring and only the tops of stacks count',()=>{
  const seats=['A','B','C','D','E']
  const board=[['A'],['B','C'],['E'],['D','B'],['E','B'],['E'],['E'],[]]
  assert.deepEqual(scoringNeighbors(seats,0),['B','E'])
  assert.deepEqual(scoringNeighbors(seats,4),['A','D'])
  const points=scores({seats,board})
  assert.equal(points[0],-1)
  for (const [i,color] of seats.entries()) {
    const pair=scoringNeighbors(seats,i)
    assert.ok(!pair.includes(color))
    const shown=board.filter(cell=>pair.includes(cell.at(-1)))
    assert.equal(scores({seats,board:shown})[i],points[i])
  }
})

test('openings avoid every occupied neighbor including diagonals',()=>{
  const game=fixture()
  assert.equal(moves(game).length,64)
  assert.ok(act(game,null,9))
  assert.equal(moves(game).length,55)
  for(const i of [0,1,2,8,9,10,16,17,18]) assert.equal(act(game,null,i),false)
  assert.ok(act(game,null,11))
  assert.equal(act(game,null,20),false)
  assert.ok(act(game,null,63))
  assert.equal(act(game,null,60),false)
  assert.ok(act(game,null,10))
  assert.deepEqual(game.lastMove,{color:'A',from:null,to:10})
})

test('a diagonal capture locks both tokens and skipped colors never reopen',()=>{
  const game=fixture()
  game.board[0]=['A']
  game.board[9]=['B']
  game.board[63]=['C']
  assert.ok(act(game,0,9))
  assert.deepEqual(game.board[9],['B','A'])
  assert.deepEqual(game.lastMove,{color:'A',from:0,to:9})
  assert.deepEqual(scores(game),[-1,0,1])
  assert.ok(game.eliminated.has('B'))
  assert.equal(game.turn,2)
  assert.ok(act(game,null,62))
  assert.ok(game.eliminated.has('A'))
  assert.equal(game.turn,2)
  assert.ok(game.over)
  assert.equal(game.filled,61)
  assert.ok(game.board.every(cell=>cell.length))
  assert.deepEqual(game.seats,['A','B','C'])
})

test('direct taps place or Add, with one action even when two tokens enable the capture',()=>{
  for (const captureMode of ['move','add','choose']) {
    const game={...fixture(),captureMode}
    game.board[0]=['A']
    game.board[1]=['A']
    game.board[9]=['B']
    game.board[8]=['C','B']
    game.board[63]=['C']
    const {sources,destinations}=boardActions(moves(game))
    assert.deepEqual([...sources],captureMode==='add'?[]:[0,1])
    assert.deepEqual(destinations.get(2),{from:null,to:2})
    assert.equal(destinations.has(8),false)
    if(captureMode==='move') {
      assert.equal(destinations.has(9),false)
      continue
    }
    const add=destinations.get(9)
    assert.equal(add.capture,'add')
    assert.ok(act(game,add.from,add.to,add))
    assert.deepEqual(game.board[9],['B','A'])
    assert.deepEqual(game.board.slice(0,2),[['A'],['A']])
  }
})

test('selecting a token offers only its Move targets until the selection is cleared',()=>{
  for (const captureMode of ['move','choose']) {
    const game={...fixture(),captureMode}
    game.board[0]=['A']
    game.board[1]=['A']
    game.board[2]=['B']
    game.board[9]=['C']
    const legal=moves(game)
    const selected=boardActions(legal,0)
    assert.deepEqual([...selected.destinations.values()],[{from:0,to:9,capture:'move'}])
    assert.ok(selected.sources.has(1))
    const switched=boardActions(legal,1)
    assert.deepEqual(switched.destinations.get(9),{from:1,to:9,capture:'move'})
    assert.ok(switched.destinations.has(2))
    const cleared=boardActions(legal,null)
    assert.ok(cleared.destinations.has(8))
    assert.equal(cleared.destinations.has(9),captureMode==='choose')
  }
})

test('Add locks the target, keeps the original token playable and counts the new top color',()=>{
  const game={...fixture(),captureMode:'add'}
  game.board[0]=['A']
  game.board[9]=['B']
  game.board[63]=['C']
  assert.equal(act(game,0,9,{capture:'move'}),false)
  assert.ok(act(game,0,9,{capture:'add'}))
  assert.deepEqual(game.board[0],['A'])
  assert.deepEqual(game.board[9],['B','A'])
  assert.deepEqual(scores(game),[-1,-1,2])
  assert.ok(game.eliminated.has('B'))
  assert.ok(act(game,null,62))
  assert.equal(game.turn,0)
  assert.deepEqual(moves(game),[{from:null,to:1},{from:null,to:8}])
  assert.ok(act(game,null,1))
})

test('Choose requires a legal method for each capture and respects locked squares',()=>{
  const game={...fixture(),captureMode:'choose'}
  game.board[0]=['A']
  game.board[9]=['B']
  game.board[8]=['B','C']
  game.board[10]=['C','A']
  game.board[63]=['C']
  const before=structuredClone(game)
  assert.deepEqual(moves(game).filter(m=>m.from!==null),[
    {from:0,to:9,capture:'move'},{from:0,to:9,capture:'add'}
  ])
  assert.equal(act(game,0,9),false)
  assert.equal(act(game,0,9,{capture:'choose'}),false)
  assert.equal(act(game,null,1,{capture:'add'}),false)
  for (const capture of ['move','add']) {
    assert.equal(act(game,0,8,{capture}),false)
    assert.equal(act(game,10,9,{capture}),false)
    assert.equal(act(game,0,63,{capture}),false)
    const copy=structuredClone(game)
    assert.ok(act(copy,0,9,{capture}))
    assert.deepEqual(copy.board[0],capture==='move'?[]:['A'])
    assert.deepEqual(copy.board[9],['B','A'])
  }
  assert.deepEqual(game,before)
  game.captureMode='move'
  assert.equal(act(game,0,9,{capture:'add'}),false)
})

test('an added token can immediately win the round for a neighbor',()=>{
  const game={...fixture(),captureMode:'add',target:6}
  for (let i=0;i<5;i++) game.board[i]=['A']
  game.board[5]=['B']
  assert.ok(act(game,4,5,{capture:'add'}))
  assert.equal(scores(game)[2],6)
  assert.ok(game.over)
})

test('automatic placements stop on a point target even when another player wins',()=>{
  const game=fixture()
  game.target=6
  game.board[0]=['A']
  game.board[1]=['B']
  game.board[63]=['C']
  assert.ok(act(game,0,1))
  assert.ok(act(game,null,62))
  assert.equal(game.filled,5)
  assert.equal(game.over,true)
  assert.deepEqual(scores(game),[-7,6,1])
  assert.ok(game.board.some(cell=>!cell.length))
})

test('automatic finish respects unreachable spaces and locked stacks',()=>{
  const game=fixture()
  game.board[0]=['A']
  game.board[1]=['B']
  game.board[63]=['C']
  for(const i of [47,46,45,53,61]) game.board[i]=['A','B']
  assert.ok(act(game,0,1))
  assert.ok(act(game,null,62))
  assert.ok(game.over)
  assert.equal(game.filled,2)
  assert.deepEqual(game.board[61],['A','B'])
  assert.deepEqual(game.board[10],[])
})

test('elimination is permanent even if a later capture frees a square',()=>{
  const game=fixture()
  game.board[0]=['A']
  for(const i of [1,8,9]) game.board[i]=['A','B']
  game.board[62]=['C']
  selectTurn(game)
  assert.equal(game.turn,2)
  game.board[1]=[]
  assert.ok(act(game,null,61))
  assert.equal(game.turn,2)
  assert.ok(game.eliminated.has('A'))
})

test('a stalemate finishes the game with empty squares and retains all scores',()=>{
  const game=fixture()
  game.board[0]=['A']
  game.board[1]=['B']
  game.board[63]=['B','C']
  assert.ok(act(game,0,1))
  assert.ok(game.over && game.board.some(cell=>!cell.length))
  assert.equal(game.eliminated.size,3)
  assert.deepEqual(scores(game),[-1,0,1])
  assert.deepEqual(moves(game),[])
})

test('bots favor right captures, avoid left captures and keep variety',()=>{
  const game=fixture()
  game.board[0]=['A']
  game.board[1]=['B']
  game.board[8]=['C']
  assert.deepEqual(botMove(game,()=>0.7),{from:0,to:8,capture:'move'})
  game.board[8]=[]
  assert.equal(botMove(game,()=>0.1).from,null)
  const values=[0.95,0]
  assert.deepEqual(botMove(game,()=>values.shift()),{from:0,to:1,capture:'move'})
})

test('Medium preserves its last playable token and looks for open space',()=>{
  const game={...fixture(),botLevel:'medium'}
  assert.equal(botMove(game,()=>0).to,9)
  game.board[0]=['A']
  game.board[1]=['C']
  game.board[63]=['B']
  assert.equal(botMove(game,()=>0).from,null)
  game.captureMode='choose'
  assert.deepEqual(botMove(game,()=>0),{from:0,to:1,capture:'add'})
})

test('Advanced avoids offering a capture to the left player',()=>{
  const game={...fixture(),botLevel:'medium'}
  game.board[0]=['A']
  game.board[2]=['B']
  game.board[63]=['C']
  assert.equal(botMove(game,()=>0).to,9)
  game.botLevel='advanced'
  assert.equal(botMove(game,()=>0).to,8)
})

test('Advanced avoids boosting a rival by adding when moving scores just as much',()=>{
  const game={...fixture(),captureMode:'choose',botLevel:'advanced'}
  game.board[0]=['A']
  game.board[1]=['C']
  game.board[60]=['A']
  game.board[63]=['B']
  assert.deepEqual(botMove(game,()=>0.99),{from:0,to:1,capture:'move'})
})

test('both stronger levels take an immediate win even with their last token',()=>{
  for(const botLevel of ['medium','advanced']) {
    const game={...fixture(),target:6,botLevel}
    game.board[0]=['A']
    game.board[1]=['C']
    for(let i=20;i<26;i++) game.board[i]=['B']
    const before=structuredClone(game)
    const move=botMove(game,()=>0.9)
    assert.deepEqual(game,before)
    assert.deepEqual(move,{from:0,to:1,capture:'move'})
    assert.ok(act(game,move.from,move.to,move))
    assert.equal(scores(game)[0],6)
    assert.ok(game.over)
  }
})

test('bots use only available methods and can use both in Choose',()=>{
  const game=fixture()
  game.board[0]=['A']
  game.board[8]=['C']
  for(const mode of ['move','add','choose']) {
    game.captureMode=mode
    assert.equal(botMove(game,()=>0).capture,mode==='choose'?'move':mode)
    assert.equal(botMove(game,()=>0.7).capture,mode==='choose'?'add':mode)
  }
})

for (let n=3;n<=7;n++) test('complete game with '+n+' players',()=>{
  const game=start([...'ABCDEFG'].slice(0,n),true)
  let count=0
  while(!game.over){
    const options=moves(game)
    const {from,to}=options.find(m=>m.from!==null)??options[0]
    assert.ok(act(game,from,to))
    assert.ok(++count<=190)
    assert.equal(scores(game).reduce((a,b)=>a+b),0)
  }
})

test('random choices cover every placement and capture without changing the board',()=>{
  const game = fixture()
  game.board[0] = ['A']
  game.board[9] = ['B']
  const before = structuredClone(game)
  const options = moves(game)
  assert.equal(options.length,3)
  options.forEach((move,i)=>{
    assert.deepEqual(randomMove(game,()=> (i+0.5)/options.length),move)
  })
  assert.deepEqual(game,before)
  game.over = true
  assert.equal(randomMove(game),null)
})

test('random opponents can finish a full match',()=>{
  const game = fixture()
  let count = 0
  while (!game.over) {
    const {from,to} = randomMove(game)
    assert.ok(act(game,from,to))
    assert.ok(++count<=190)
  }
})

test('legacy replay only: leaving closes the circle and preserves permanent stacks',()=>{
  const game={...fixture(),seats:['A','B','C','D'],turn:2}
  game.board[0]=['B']
  game.board[1]=['A','B']
  game.board[2]=['A']
  leaveSeat(game,'B')
  assert.deepEqual(game.seats,['A','C','D'])
  assert.equal(game.seats[game.turn],'C')
  assert.deepEqual(game.board[0],[])
  assert.equal(game.board[1].length,2)
  assert.deepEqual(scores(game),[0,-1,1])
  leaveSeat(game,'C')
  assert.ok(game.over && game.cancelled)
})

test('a full tile scores but cannot anchor a placement',()=>{
  const game=fixture()
  game.board[27]=['C','A']
  assert.deepEqual(scores(game),[0,-1,1])
  assert.deepEqual(moves(game),[])
  game.board[29]=['A']
  assert.equal(act(game,null,26),false)
  assert.equal(act(game,null,28),true)
})

test('the last empty square ends play even with adjacent enemies',()=>{
  const game=fixture()
  game.board=game.board.map(()=>['C','B'])
  game.board[0]=['A']
  game.board[1]=['B']
  game.board[8]=[]
  assert.ok(act(game,null,8))
  assert.ok(game.over)
  assert.equal(act(game,1,0),false)
})

test('a target checks every score after each move, including a neighbor winning',()=>{
  for (const target of [5,10,15]) {
    const game=fixture()
    game.target=target
    for (let i=0;i<target-1;i++) game.board[i]=['A']
    assert.ok(act(game,null,target-1))
    assert.equal(scores(game)[2],target)
    assert.ok(game.over)
    assert.deepEqual(moves(game),[])
  }
})

test('side-only play ignores diagonal influence for openings, growth and both captures',()=>{
  const game={...fixture(),diagonals:false,captureMode:'choose'}
  assert.ok(act(game,null,0))
  assert.equal(act(game,null,8),false)
  assert.ok(act(game,null,9))
  assert.ok(act(game,null,63))
  assert.deepEqual(moves(game),[{from:null,to:1},{from:null,to:8}])
  for(const capture of ['move','add']) assert.equal(act(game,0,9,{capture}),false)
  game.board[1]=['C']
  assert.deepEqual(moves(game).filter(m=>m.capture).map(m=>m.capture),['move','add'])
  game.board[9]=[]
  assert.equal(act(game,null,9),false)
  game.board[7]=['A']
  game.board[8]=['B']
  assert.equal(act(game,7,8,{capture:'add'}),false)
})

test('side-only bots cannot grow or capture through locked corners',()=>{
  const game={...fixture(),diagonals:false,captureMode:'choose'}
  game.board[0]=['A']
  game.board[1]=game.board[8]=['B','C']
  game.board[9]=['C']
  for(const botLevel of ['basic','medium','advanced']) {
    game.botLevel=botLevel
    assert.equal(botMove(game),null)
  }
  selectTurn(game)
  assert.ok(game.eliminated.has('A'))
})

test('square and zigzag boards have symmetric, bounded neighbors at all sizes',()=>{
  assert.deepEqual(boardSizes,{square:[6,8,10],honeycomb:[6,8,10]})
  for(const [shape,sizes] of Object.entries(boardSizes)) for(const size of sizes) {
    for(const diagonals of [false,true]) {
      const game=start(['A','B','C'],false,()=>0,0,'add','advanced',diagonals,shape,size)
      const {neighbors,cells}=geometry(game)
      assert.equal(game.board.length,size*size)
      assert.equal(moves(game).length,size*size)
      assert.equal(new Set(cells.map(c=>c.label)).size,size*size)
      assert.equal(game.diagonals,shape==='square' && diagonals)
      const directions=shape==='square'?(diagonals?8:4):6
      assert.equal(Math.max(...neighbors.map(n=>n.length)),directions)
      neighbors.forEach((list,i)=>{
        assert.equal(new Set(list).size,list.length)
        assert.ok(!list.includes(i))
        for(const j of list) assert.ok(neighbors[j].includes(i))
        if(shape==='honeycomb') {
          const {x,y}=cells[i]
          assert.equal(y,Math.floor(i/size)+(i%2?0.5:1))
          // The centers of two regular hexagons are one cell height apart
          // exactly when the two hexagons share an edge.
          cells.forEach((c,j)=>assert.equal(list.includes(j),Math.abs(Math.hypot(c.x-x,c.y-y)-1)<1e-8))
        }
      })
      assert.ok(!neighbors[size-1].includes(size))
    }
  }
})

test('honeycomb openings, placements and both captures use only touching cells',()=>{
  const game={...start(['A','B','C'],false,()=>0,0,'choose','advanced',true,'honeycomb',6),turn:0,seats:['A','B','C']}
  const {neighbors}=geometry({shape:'honeycomb',size:6,diagonals:true})
  assert.deepEqual(neighbors[0],[1,6,7])
  assert.deepEqual(neighbors[1],[0,2,7])
  assert.deepEqual(neighbors[14],[8,13,15,19,20,21])
  assert.deepEqual(neighbors[15],[8,9,10,14,16,21])
  assert.ok(act(game,null,14))
  assert.equal(moves(game).length,29)
  assert.ok(moves(game).some(m=>m.to===9))
  game.turn=0
  assert.deepEqual(moves(game).map(m=>m.to),neighbors[14])
  for(const i of [...neighbors[14],9]) game.board[i]=['B']
  for(const method of ['move','add']) {
    assert.equal(act(game,14,9,{capture:method}),false)
    const copy=structuredClone(game)
    assert.ok(act(copy,14,21,{capture:method}))
    assert.deepEqual(copy.board[21],['B','A'])
  }
})

test('existing large square games can still replay',()=>{
  const game=start(['A','B','C'],false,()=>0,0,'choose','advanced',true,'square',12)
  assert.equal(game.board.length,144)
  assert.ok(act(game,null,143))
})

test('all board sizes finish bot games within the placement and capture limit',()=>{
  for(const [shape,sizes] of Object.entries(boardSizes)) for(const size of sizes) {
    const game=start([...'ABCDE'],false,()=>0.3,0,'choose','advanced',true,shape,size)
    for(let i=0;!game.over;i++){
      // Each capture locks a new cell and may vacate one extra space.
      assert.ok(i<3*game.board.length)
      const move=botMove(game,()=>0.3)
      assert.ok(act(game,move.from,move.to,move))
    }
    assert.ok(game.board.every(c=>c.length<=2))
    assert.equal(scores(game).reduce((sum,n)=>sum+n),0)
  }
})

test('winner needles include all tied leaders even if eliminated, only at the end',()=>{
  const game=fixture()
  game.board[0]=['A']
  assert.deepEqual(winnerColors(game),[])
  game.over=true
  assert.deepEqual(winnerColors(game),['C'])
  game.board[1]=['B']
  game.board[2]=['C']
  game.eliminated.add('B')
  assert.deepEqual(winnerColors(game),['A','B','C'])
  game.cancelled=true
  assert.deepEqual(winnerColors(game),[])
})

function infinite(shape='square',diagonals=true) {
  return start(['A','B','C'],false,()=>0.2,15,'add','basic',diagonals,shape,6)
}

for (const shape of ['square','honeycomb']) {
  test(shape+' limits each opening to the interior and preserves world coordinates on all four edges',()=>{
    for (const [from,to,x0,y0,cols,rows] of [
      [11,10,-1,0,11,10],[18,19,0,0,11,10],[11,1,0,-1,10,11],[88,98,0,0,10,11]
    ]) {
      const g=infinite(shape)
      assert.equal(g.size,10)
      assert.equal(moves(g).length,64)
      const before=geometry(g)
      for (const i of [from,44,66]) {
        assert.ok(moves(g).every(m=>!before.cells[m.to].border))
        assert.ok(act(g,null,i))
      }
      const original=structuredClone(g)
      const child=simulate(g,{from:null,to})
      assert.deepEqual(g,original)
      assert.ok(act(g,null,to))
      assert.deepEqual(g,child)
      assert.deepEqual(g.bounds,{x0,y0,cols,rows})
      const after=geometry(g)
      const index=i=>after.cells.findIndex(c=>c.label===before.cells[i].label)
      assert.equal(g.lastMove.to,index(to))
      for (let i=0;i<100;i++) {
        const j=index(i),cell=after.cells[j]
        if (i!==to) assert.deepEqual(g.board[j],original.board[i])
        assert.equal(cell.q,before.cells[i].q)
        assert.equal(cell.r,before.cells[i].r)
        assert.ok(Math.abs(cell.x+x0*after.stride-before.cells[i].x)<1e-8)
        assert.equal(cell.y+y0,before.cells[i].y)
        for (const neighbor of before.neighbors[i]) assert.ok(after.neighbors[j].includes(index(neighbor)))
      }
    }
  })
}

test('corners grow both axes, obey movement rules and keep large boards playable',()=>{
  const sides=infinite('square',false)
  for (const i of [11,44,66]) assert.ok(act(sides,null,i))
  assert.equal(act(sides,null,0),false)
  const g=infinite()
  for (const i of [11,44,66]) assert.ok(act(g,null,i))
  for (let i=1;i<=9;i++) {
    assert.ok(act(g,null,0))
    assert.deepEqual(g.bounds,{x0:-i,y0:-i,cols:10+i,rows:10+i})
    for (const col of [4,6]) {
      const to=geometry(g).cells.findIndex(c=>c.q===col && c.r===col-i)
      assert.ok(act(g,null,to))
    }
  }
  assert.equal(g.board.length,361)
  assert.equal(g.board.filter(c=>c.length).length,30)
  assert.deepEqual(scores(g),[0,0,0])
})

test('only one distinct outcome is forced, including Add from two different neighbors',()=>{
  const g=fixture()
  g.board=g.board.map(()=>['C','C'])
  g.board[1]=g.board[8]=['A']
  g.board[0]=['B']
  assert.equal(onlyMove(g),null)
  g.captureMode='choose'
  assert.equal(onlyMove(g),null)
  g.captureMode='add'
  assert.deepEqual(onlyMove(g),{from:1,to:0,capture:'add'})
  g.board[0]=[]
  assert.deepEqual(onlyMove(g),{from:null,to:0})
  g.away=new Set(['B'])
  assert.equal(onlyMove(g),null)
})

test('one step at a time reproduces the settled result, including a Points finish during growth',()=>{
  for (const g of [fixture(),infinite('honeycomb')]) {
    g.eliminated=new Set(g.seats.filter(c=>c!==g.seats[g.turn]))
    g.board[11]=[g.seats[g.turn]]
    const initial=structuredClone(g)
    finishAlone(g,true)
    assert.ok(g.over && g.filled>1)
    assert.deepEqual(g.beforeFill,initial)
    const visible=copyPosition(g.beforeFill)
    for (let i=1;i<=g.filled;i++) {
      assert.ok(finishStep(visible))
      assert.equal(visible.filled,i)
      assert.equal(visible.over,i===g.filled)
    }
    assert.equal(finishStep(visible),false)
    assert.deepEqual(visible.board,g.board)
    assert.deepEqual(visible.lastMove,g.lastMove)
    assert.deepEqual(scores(visible),scores(g))
    if (g.target) assert.equal(Math.max(...scores(g)),15)
  }
})

test('legacy replay: a full opening circle drops eight distinct diamonds, and gradual drops wait 3–6 plays',()=>{
  for (const mode of ['batch','batch-hidden','gradual','gradual-hidden']) {
    const g=enableMining(fixture(),mode,241,6)
    const seed=g.gemSeed
    const next=g.nextDrop
    assert.ok(next>=3 && next<=6)
    for (const i of [0,7,63,1,6,62].slice(0,next)) {
      assert.equal(g.diamonds.size,0)
      assert.ok(act(g,null,i))
    }
    assert.notEqual(g.gemSeed,seed)
    assert.equal(g.diamonds.size,mode.startsWith('batch')?8:1)
    for (const i of g.diamonds.keys()) assert.equal(g.board[i].length,0)
    if (mode.startsWith('gradual')) assert.ok(g.nextDrop-next>=3 && g.nextDrop-next<=6)
  }
})

test('legacy replay: powers are single use, a stack can be cleaned but never moved, relocation preserves color',()=>{
  for (const power of ['again','clean','shift']) {
    const g=enableMining(fixture(),'batch',123,6)
    g.board[0]=['A']
    g.board[10]=['C','B']
    g.board[48]=['B']
    g.board[30]=['C']
    g.diamonds.set(1,power)
    const copy=simulate(g,{from:null,to:1})
    assert.equal(g.diamonds.size,1)
    assert.equal(copy.diamonds.size,0)
    assert.equal(copy.power,power)
    assert.ok(act(g,null,1))
    assert.equal(g.turn,0)
    if (power==='clean') {
      assert.equal(act(g,null,15,{capture:'clean'}),false)
      assert.ok(act(g,null,10,{capture:'clean'}))
      assert.deepEqual(g.board[10],[])
    } else if (power==='shift') {
      assert.equal(act(g,10,63,{capture:'shift'}),false)
      assert.equal(act(g,30,0,{capture:'shift'}),false)
      assert.ok(act(g,30,63,{capture:'shift'}))
      assert.deepEqual(g.board[63],['C'])
      assert.deepEqual(g.board[30],[])
    } else assert.ok(act(g,null,2))
    assert.equal(g.turn,1)
    assert.equal(g.power,undefined)
    assert.equal(act(g,null,0,{capture:'clean'}),false)
  }
})

test('legacy replay: diamonds stay at the same coordinates when the board grows and relocated tokens can collect them',()=>{
  for (const shape of ['square','honeycomb']) {
    const g=enableMining({...start(['A','B','C'],false,()=>0,9,'add','basic',true,shape),seats:['A','B','C'],turn:0},'batch',123,6)
    g.board[11]=['A']
    g.board[22]=['B']
    g.diamonds.set(1,'shift')
    g.diamonds.set(44,'clean')
    const label=geometry(g).cells[44].label
    assert.ok(act(g,null,1))
    assert.equal(g.bounds.y0,-1)
    const to=geometry(g).cells.findIndex(c=>c.label===label)
    assert.equal(g.diamonds.get(to),'clean')
    assert.ok(act(g,g.board.findIndex(c=>c[0]==='B'),to,{capture:'shift'}))
    assert.equal(g.power,'clean')
    assert.equal(g.diamonds.size,0)
  }
})

test('new rounds drop just one diamond every 5–10 normal moves',()=>{
  const intervals=new Set(),powers=new Set()
  for (let i=0;i<80;i++) {
    const g=enableMining(fixture(),i%2?'gradual':'gradual-hidden',7919*i)
    for (let turn=1;turn<=20;turn++) {
      const before=g.diamonds.size,due=g.nextDrop
      const move=moves(g).find(m=>m.from===null && !g.diamonds.has(m.to))
      assert.ok(act(g,null,move.to))
      assert.equal(g.diamonds.size,before+Number(turn===due))
      if (turn===due) {
        intervals.add(g.nextDrop-turn)
        for (const [cell,power] of g.diamonds) {
          powers.add(power)
          assert.deepEqual(g.board[cell],[])
        }
      }
    }
  }
  assert.deepEqual(intervals,new Set([5,6,7,8,9,10]))
  assert.deepEqual(powers,new Set(['again','clean','shift','shield','skip','grow','block']))
})

test('the last active player keeps choosing moves, collecting powers and getting new drops',()=>{
  for (const mode of ['gradual','gradual-hidden']) {
    for (const g of [fixture(),infinite(),infinite('honeycomb')]) {
      enableMining(g,mode,210)
      const active=g.seats[g.turn]
      g.eliminated=new Set(g.seats.filter(c=>c!==active))
      g.placed=new Set(g.seats)
      g.board[44]=[active]
      const first=moves(g)[0]
      g.diamonds.set(first.to,'again')
      g.diamonds.set(21,'shield')
      g.nextDrop=1
      const before=copyPosition(g)
      finishAlone(g,true)
      assert.equal(finishStep(g),false)
      assert.deepEqual(g,before)
      const predicted=simulate(g,first)
      assert.ok(act(g,first.from,first.to))
      assert.deepEqual(g,predicted)
      assert.equal(g.power,'again')
      assert.equal(g.diamonds.size,2)
      assert.equal(g.diamonds.get(21),'shield')
      assert.ok(Number.isFinite(g.nextDrop))
      const bonus=moves(g).find(m=>m.to===24 || m.to===25)
      assert.ok(act(g,bonus.from,bonus.to,{capture:bonus.capture}))
      assert.equal(g.seats[g.turn],active)
      assert.equal(g.placements,2)
      assert.equal(g.diamonds.get(21),'shield')
      assert.ok(!g.over && !g.filled && !g.beforeFill && moves(g).length>1)
    }
  }
})

test('legacy automatic end filling clears diamonds before the first frame and stops new drops',()=>{
  for (const mode of ['gradual','gradual-hidden']) {
    for (const g of [fixture(),infinite('honeycomb')]) {
      enableMining(g,mode,210,14)
      g.eliminated=new Set(g.seats.filter(c=>c!==g.seats[g.turn]))
      g.board[11]=[g.seats[g.turn]]
      g.diamonds.set(moves(g)[0].to,'clean')
      g.diamonds.set(21,'grow')
      g.nextDrop=1
      const old=copyPosition(g)
      old.diamondVersion=9
      finishAlone(old,true)
      assert.equal(old.power,'clean')
      assert.equal(old.beforeFill.diamonds.size,2)
      finishAlone(g,true)
      assert.ok(g.over && g.filled>1)
      assert.equal(g.diamonds.size,0)
      const visible=copyPosition(g.beforeFill)
      assert.equal(visible.diamonds.size,0)
      while (finishStep(visible)) {
        assert.equal(visible.diamonds.size,0)
        assert.ok(!visible.lastMove.bonus)
      }
      assert.deepEqual(visible.board,g.board)
      assert.deepEqual(scores(visible),scores(g))
    }
  }
})

test('legacy rules allow at most two Mint diamonds per round, even when left uncollected',()=>{
  // In the original seven-power stream seed 210 would drop a third Mint at 36.
  for (const version of [8,9,10,11]) for (const shape of ['square','honeycomb']) {
    for (const target of [0,15]) for (const mode of ['gradual','gradual-hidden']) {
      const g=enableMining(start(['A','B','C'],false,()=>.33,target,'move','basic',true,shape,8),mode,210,version)
      const drops=[]
      for (let turn=1;turn<=36;turn++) {
        const move=moves(g).find(m=>m.from===null && !g.diamonds.has(m.to))
        assert.ok(act(g,null,move.to))
        if ([...g.diamonds.values()].filter(p=>p==='grow').length>drops.length) drops.push(turn)
      }
      assert.deepEqual(drops,target && version>=11?[]:version===8?[14,26,36]:[14,26])
      assert.equal(g.diamonds.size,5)
      if (version>=9) assert.equal(copyPosition(g).growthDrops,target && version>=11?0:2)
    }
  }
})

test('v7 replay: Shield protects every single token until the next successful move by that player',()=>{
  for (const mode of ['move','add','choose']) {
    const g=enableMining(fixture(),'gradual',101,7)
    g.captureMode=mode
    g.board[0]=['A']
    g.board[9]=['B']
    g.board[63]=['C']
    g.diamonds.set(1,'shield')
    assert.ok(act(g,null,1))
    assert.equal(g.lastMove.bonus,'shield')
    assert.equal(g.power,undefined)
    assert.equal(g.turn,1)
    assert.ok(g.shields.has('A'))
    for (const target of [0,1]) {
      assert.ok(!moves(g).some(m=>m.to===target))
      assert.ok(!moves({...g,power:'shift'}).some(m=>m.to===target))
      assert.ok(moves({...g,power:'clean'}).some(m=>m.to===target))
    }
    assert.ok(act(g,null,10))
    assert.ok(act(g,null,62))
    assert.equal(g.turn,0)
    assert.ok(!act(g,null,63))
    assert.ok(g.shields.has('A'))
    assert.ok(!simulate(g,{from:null,to:2}).shields.has('A'))
    assert.ok(g.shields.has('A'))
    assert.ok(act(g,null,2))
    assert.ok(!g.shields.has('A'))
    assert.ok(moves(g).some(m=>m.to===0))
  }
})

test('shielded targets only temporarily skip a blocked player',()=>{
  const g=enableMining(fixture(),'gradual',1)
  g.board[0]=['A']
  g.board[1]=['B']
  g.board[8]=g.board[9]=['C','B']
  g.board[62]=['C']
  g.shields.add('B')
  selectTurn(g)
  assert.equal(g.turn,1)
  assert.ok(!g.eliminated.has('A'))
  assert.ok(act(g,null,2))
  assert.ok(act(g,null,63))
  assert.equal(g.turn,0)
  assert.deepEqual(onlyMove(g),{from:0,to:1,capture:'move'})
})

test('Move token uses the source color and board adjacency, even in Add rooms',()=>{
  for (const [shape,diagonals] of [['square',true],['square',false],['honeycomb',false]]) {
    const g=enableMining({...fixture(),shape,diagonals,captureMode:'add'},'gradual-hidden',8)
    g.board[0]=['A']
    g.board[27]=['B']
    g.board[28]=g.board[36]=g.board[63]=['C']
    g.board[26]=['B']
    g.board[19]=['B','C']
    g.diamonds.set(1,'shift')
    assert.ok(act(g,null,1))
    const legal=moves(g)
    const {destinations,sources}=boardActions(legal,27)
    assert.ok(sources.has(28) && destinations.has(28))
    assert.equal(destinations.has(36),geometry(g).neighbors[27].includes(36))
    assert.ok(destinations.has(35))
    for (const to of [19,26,63]) assert.ok(!act(g,27,to,{capture:'shift'}))
    assert.ok(!act(g,19,27,{capture:'shift'}))
    assert.ok(act(g,27,28,{capture:'shift'}))
    assert.equal(g.lastMove.used,'shift')
    assert.deepEqual(g.board[28],['C','B'])
    assert.deepEqual(g.board[27],[])
    assert.equal(g.placements,1)
    assert.equal(g.turn,1)
  }
})

test('v7 replay: an unusable Move token reports no targets and hands off the turn',()=>{
  const g=enableMining(fixture(),'gradual',11,7)
  g.board[0]=['A']
  g.diamonds.set(1,'shift')
  assert.ok(act(g,null,1))
  assert.equal(g.turn,1)
  assert.equal(g.power,undefined)
  assert.equal(g.lastMove.bonus,'shift')
  assert.ok(g.lastMove.unavailable)
})

function seven() {
  const g=enableMining(fixture(),'gradual',31,12)
  g.board[0]=['A']
  g.board[7]=['B']
  g.board[63]=['C']
  g.nextDrop=Infinity
  return g
}

test('Coral skips exactly one normal turn and a copy cannot consume the original skip',()=>{
  const g=seven()
  g.diamonds.set(1,'skip')
  assert.ok(act(g,null,1))
  assert.ok(g.skips.has('A'))
  assert.ok(act(g,null,6))
  assert.equal(simulate(g,{from:null,to:62}).turn,1)
  assert.ok(g.skips.has('A'))
  assert.ok(act(g,null,62))
  assert.equal(g.turn,1)
  assert.equal(g.skips.size,0)
  assert.ok(!g.eliminated.has('A'))
  assert.ok(act(g,null,5))
  assert.ok(act(g,null,61))
  assert.equal(g.turn,0)
})

test('Gold covers two cycles and extra actions do not advance its timer',()=>{
  const g=seven()
  g.board[9]=['B']
  g.diamonds.set(1,'shield')
  g.diamonds.set(2,'again')
  assert.ok(act(g,null,1))
  for (let n=2;n>0;n--) {
    assert.equal(g.shieldTurns.get('A'),n)
    assert.ok(!moves(g).some(m=>m.to===1))
    assert.ok(!moves({...g,power:'shift'}).some(m=>m.to===1))
    assert.ok(act(g,null,4+n))
    assert.ok(act(g,null,60+n))
    if (n===2) {
      assert.ok(act(g,null,2))
      assert.equal(g.turn,0)
      assert.equal(g.shieldTurns.get('A'),2)
    }
    assert.ok(act(g,null,5-n))
  }
  assert.ok(!g.shields.has('A'))
  assert.ok(moves(g).some(m=>m.to===1))
})

test('Violet disables one opposing single as a source for exactly two turns',()=>{
  const g=seven()
  g.board[40]=['B']
  g.board[15]=['C','B']
  g.board[14]=['C']
  g.diamonds.set(1,'block')
  assert.ok(act(g,null,1))
  assert.equal(g.power,'block')
  for (const index of [0,1,15,16]) assert.ok(!act(g,null,index,{capture:'block'}))
  assert.ok(act(g,null,7,{capture:'block'}))
  assert.equal(g.placements,1)
  assert.equal(g.lastMove.used,'block')
  for (let n=2;n>0;n--) {
    assert.equal(g.blocks.get(7),n)
    assert.ok(!moves(g).some(m=>m.from===7 || m.to===6))
    assert.ok(!moves({...g,power:'shift'}).some(m=>m.from===7))
    assert.ok(act(g,null,43-n))
    assert.ok(act(g,null,60+n))
    assert.ok(act(g,null,4-n))
  }
  assert.equal(g.blocks.size,0)
  assert.ok(moves(g).some(m=>m.to===6))
  assert.ok(moves(g).some(m=>m.from===7))
})

test('temporary blocks never permanently eliminate a player, even with every seat blocked',()=>{
  const g=seven()
  for (const i of [0,7,63]) g.blocks.set(i,2)
  selectTurn(g)
  assert.ok(!g.over)
  assert.equal(g.eliminated.size,0)
  assert.equal(g.blocks.size,0)
  assert.ok(moves(g).length)
})

test('Blue moves any unblocked single to an adjacent empty cell and can collect another diamond',()=>{
  const g=seven()
  g.diamonds.set(1,'shift')
  g.diamonds.set(6,'shield')
  assert.ok(act(g,null,1))
  assert.ok(!act(g,7,5,{capture:'shift'}))
  assert.ok(act(g,7,6,{capture:'shift'}))
  assert.deepEqual(g.board[7],[])
  assert.deepEqual(g.board[6],['B'])
  assert.ok(g.shields.has('A'))
  assert.equal(g.placements,1)
  assert.equal(g.turn,1)
})

test('Mint expands every side, keeps world coordinates and does not switch Full Board to Points',()=>{
  for (const shape of ['square','honeycomb']) {
    const g=seven()
    g.shape=shape
    g.diamonds.set(1,'grow')
    g.diamonds.set(5,'block')
    g.blocks.set(7,2)
    const before=geometry(g)
    assert.ok(act(g,null,1))
    assert.equal(g.board.length,100)
    assert.deepEqual(g.bounds,{cols:10,rows:10,x0:-1,y0:-1})
    assert.equal(g.lastMove.to,12)
    assert.deepEqual(g.board[12],['A'])
    assert.equal(g.diamonds.get(16),'block')
    assert.equal(g.blocks.get(18),1)
    for (const [i,c] of before.cells.entries()) {
      const index=(Math.floor(i/8)+1)*10+i%8+1
      assert.equal(geometry(g).cells[index].label,c.label)
      assert.deepEqual([geometry(g).cells[index].q,geometry(g).cells[index].r],[c.q,c.r])
    }
    const edge=moves(g).find(m=>geometry(g).cells[m.to].border)
    assert.ok(act(g,null,edge.to))
    assert.equal(g.board.length,100)
    const next=moves(g).find(m=>m.from===null)
    g.diamonds.set(next.to,'grow')
    assert.ok(act(g,null,next.to))
    assert.equal(g.board.length,100)
    assert.equal(g.target,0)
  }
})

test('Mint on the last open space grows the board before checking the win condition',()=>{
  const g=seven()
  for (let i=2;i<63;i++) if (i!==7) g.board[i]=['B','C']
  g.diamonds.set(1,'grow')
  assert.ok(act(g,null,1))
  assert.ok(!g.over)
  assert.equal(g.board.length,100)
})

test('legacy v10: Mint at a Points edge adds a single complete ring and later edges still grow normally',()=>{
  const g=enableMining(start(['A','B','C'],false,()=>0,12),'gradual',5,10)
  g.board[11]=[g.seats[g.turn]]
  g.diamonds.set(1,'grow')
  assert.ok(act(g,null,1))
  assert.deepEqual(g.bounds,{x0:-1,y0:-1,cols:12,rows:12})
  const index=g.lastMove.to
  assert.equal(index,14)
  g.board[index]=[g.seats[g.turn]]
  assert.ok(act(g,null,2))
  assert.deepEqual(g.bounds,{x0:-1,y0:-2,cols:12,rows:13})
})

test('legacy v11: a ten-wide Full Board reserves its last ring for just one Mint diamond',()=>{
  for (const shape of ['square','honeycomb']) {
    const g=enableMining(start(['A','B','C'],false,()=>.33,0,'move','basic',true,shape,10),'gradual',210,11)
    for (let turn=1;turn<=36;turn++) {
      const move=moves(g).find(m=>m.from===null && !g.diamonds.has(m.to))
      assert.ok(act(g,null,move.to))
    }
    assert.equal(g.growthDrops,1)
    assert.equal([...g.diamonds.values()].filter(p=>p==='grow').length,1)
  }
})

test('passive bot powers can show the landing without revealing the effect early',()=>{
  for (const power of ['grow','shield','skip']) {
    const g=seven()
    g.diamonds.set(1,power)
    let landing
    assert.ok(act(g,null,1,{onPassive:frame=>{landing=frame}}))
    assert.deepEqual(landing.board[1],['A'])
    assert.equal(landing.lastMove.to,1)
    assert.equal(landing.board.length,64)
    assert.equal(landing.shields.size+landing.skips.size+landing.diamonds.size,0)
    if (power==='grow') assert.equal(g.board.length,100)
    if (power==='shield') assert.ok(g.shields.has('A'))
    if (power==='skip') assert.ok(g.skips.has('A'))
  }
})

test('cleaning a stack wakes every seat that can use the opening, before automatic filling',()=>{
  for (const version of [11,12]) {
    const g=enableMining(fixture(),'gradual-hidden',4,version)
    g.board[63]=['A']
    g.board[0]=['B']
    g.board[2]=['C']
    g.placed=new Set(g.seats)
    for(const i of [1,3,8,9,10,11]) g.board[i]=['A','B']
    g.turn=1
    selectTurn(g)
    assert.deepEqual([...g.eliminated],['B','C'])
    g.power='clean'
    const trial=simulate(g,{from:null,to:1,capture:'clean'})
    assert.equal(g.eliminated.size,2)
    assert.ok(act(g,null,1,{capture:'clean'}))
    assert.deepEqual(g.eliminated,trial.eliminated)
    if(version===11) {
      assert.ok(g.over)
      continue
    }
    assert.equal(g.over,false)
    assert.equal(g.eliminated.size,0)
    assert.equal(g.turn,1)
    assert.ok(moves(g).some(m=>m.to===1))
    assert.ok(act(g,null,1))
    assert.equal(g.turn,2)
    assert.ok(moves(g).some(m=>m.to===1 && m.from===2))
  }
})

test('Blue can move a trapped token out or open a cell next to it without waking unrelated seats',()=>{
  for (const shift of [[0,1],[1,2]]) {
    const g=seven()
    g.board[0]=['B']
    g.board[7]=['A']
    g.board[63]=['A','C']
    g.placed=new Set(g.seats)
    g.board[8]=g.board[9]=['A','B']
    g.board[1]=['B']
    for (const i of [2,10]) g.board[i]=['A','C']
    g.eliminated=new Set(['B','C'])
    g.power='shift'
    const [from,to]=shift
    if (from===0) g.board[1]=[]
    else g.board[2]=[]
    assert.ok(act(g,from,to,{capture:'shift'}))
    assert.equal(g.turn,1)
    assert.deepEqual([...g.eliminated],['C'])
    assert.ok(moves(g).some(m=>m.to===from))
  }
})

test('Mint wakes a trapped edge seat on square and honeycomb boards',()=>{
  for (const shape of ['square','honeycomb']) {
    const g=seven()
    g.shape=shape
    g.placed=new Set(g.seats)
    for(const i of geometry(g).neighbors[7]) g.board[i]=['A','C']
    g.turn=1
    selectTurn(g)
    assert.ok(g.eliminated.has('B'))
    g.diamonds.set(62,'grow')
    assert.ok(act(g,null,62))
    assert.ok(!g.eliminated.has('B'))
    assert.equal(g.turn,0)
    assert.ok(moves({...g,turn:1}).length)
  }
})

test('Mint reserves at most two rings from 6×6, one from 8×8 and none from 10×10 or Points',()=>{
  for(const shape of ['square','honeycomb']) for(const [size,target,max] of [[6,0,2],[8,0,1],[10,0,0],[10,9,0]]) {
    const g=enableMining(start(['A','B','C'],false,()=>.33,target,'move','basic',true,shape,size),'gradual',210,12)
    for(let n=0;n<26;n++){
      const m=moves(g).find(m=>m.from===null && !g.diamonds.has(m.to))
      assert.ok(act(g,m.from,m.to))
    }
    assert.equal(g.growthDrops,max)
    assert.equal([...g.diamonds.values()].filter(p=>p==='grow').length,max)
  }
})

function modern(power,seed=17,version) {
  const g=enableMining(fixture(),'gradual',seed,version)
  g.board[0]=['A']
  g.board[7]=['B']
  g.board[63]=['C']
  g.nextDrop=Infinity
  g.diamonds.set(1,power)
  return g
}

test('Coral skips three turns, including when all seats have skip timers',()=>{
  const g=modern('skip')
  assert.ok(act(g,null,1))
  for (let n=3;n>0;n--) {
    assert.equal(g.turn,1)
    assert.equal(g.skips.get('A'),n)
    assert.ok(act(g,null,3+n))
    assert.ok(act(g,null,59+n))
  }
  assert.equal(g.skips.size,0)
  assert.equal(g.turn,1)
  assert.ok(act(g,null,3) && act(g,null,59))
  assert.equal(g.turn,0)
  for (const c of g.seats) g.skips.set(c,3)
  selectTurn(g)
  assert.equal(g.skips.size,0)
  assert.ok(!g.over && !g.eliminated.size)
})

test('Gold protects for three owner turns, including a turn with two Pink selections',()=>{
  const g=modern('shield')
  g.board[9]=['B']
  g.board[40]=g.board[41]=['B','C']
  g.diamonds.set(2,'clean')
  assert.ok(act(g,null,1))
  for (let n=3;n>0;n--) {
    assert.equal(g.shieldTurns.get('A'),n)
    assert.ok(!moves(g).some(m=>m.to===1))
    assert.ok(act(g,null,3+n) && act(g,null,59+n))
    assert.ok(act(g,null,n===1?11:5-n))
    if (n===3) {
      assert.equal(g.powerLeft,2)
      assert.ok(act(g,null,40,{capture:'clean'}))
      assert.equal(g.powerLeft,1)
      assert.ok(!act(g,null,40,{capture:'clean'}))
      assert.equal(g.shieldTurns.get('A'),3)
      assert.ok(act(g,null,41,{capture:'clean'}))
      assert.ok(!g.board[40].length && !g.board[41].length)
      assert.equal(g.power,undefined)
    }
  }
  assert.ok(!g.shields.has('A') && moves(g).some(m=>m.to===1))
})

test('Violet selects up to two different opposing singles and lasts three turns per owner',()=>{
  const g=modern('block')
  g.board[40]=['B']
  g.board[31]=['C']
  g.board[17]=['B','C']
  assert.ok(act(g,null,1))
  for (const i of [0,1,2,17]) assert.ok(!act(g,null,i,{capture:'block'}))
  assert.ok(act(g,null,7,{capture:'block'}))
  assert.equal(g.turn,0)
  assert.ok(!act(g,null,7,{capture:'block'}))
  assert.ok(act(g,null,63,{capture:'block'}))
  for (let n=3;n>0;n--) {
    assert.equal(g.blocks.get(7),n)
    assert.equal(g.blocks.get(63),n)
    assert.ok(act(g,null,44-n))
    assert.ok(act(g,null,27+n))
    assert.ok(act(g,null,5-n))
  }
  assert.equal(g.blocks.size,0)
  const single=modern('block')
  single.board[63]=['C','B']
  assert.ok(act(single,null,1,{autoFinish:false}))
  assert.ok(act(single,null,7,{capture:'block',autoFinish:false}))
  assert.ok(!single.power && !single.powerLeft)
})

test('Blue transports both halves of a stack only into an adjacent empty space',()=>{
  for (const shape of ['square','honeycomb']) {
    const g=modern('shift')
    g.shape=shape
    g.board[27]=['C','A']
    g.board[28]=['B']
    assert.ok(act(g,null,1))
    for (const to of [28,5,63]) assert.ok(!act(g,27,to,{capture:'shift'}))
    assert.ok(act(g,27,26,{capture:'shift'}))
    assert.deepEqual(g.board[26],['C','A'])
    assert.deepEqual(g.board[27],[])
  }
})

test('Lime offers every empty cell and no captures, including a distant chained pickup',()=>{
  const g=modern('again')
  g.diamonds.set(61,'shield')
  g.board[2]=['B']
  assert.ok(act(g,null,1))
  assert.equal(moves(g).length,59)
  assert.ok(moves(g).every(m=>!m.capture && !g.board[m.to].length))
  assert.ok(act(g,null,61))
  assert.ok(g.shields.has('A'))
  assert.deepEqual(g.board[61],['A'])
})

for (const [version,cap] of [[13,12],[14,10]]) test('Mint grows in four directions and caps both layouts at '+cap,()=>{
  for (const shape of ['square','honeycomb']) {
    const directions=new Set()
    for (let seed=0;seed<36;seed++) {
      const g=modern('grow',seed*997,version)
      g.shape=shape
      for(let i=0;i<5;i++){
        const m=i?moves(g).find(m=>!m.capture):{from:null,to:1}
        g.diamonds.set(m.to,'grow')
        const label=geometry(g).cells[m.to].label
        assert.ok(act(g,null,m.to))
        const size=Math.min(cap,9+i)
        assert.equal(g.board.length,size*size)
        assert.equal(geometry(g).cells[g.lastMove.to].label,label)
        if (!i) directions.add([g.bounds.x0,g.bounds.y0].join())
      }
    }
    assert.equal(directions.size,4)
  }
})

test('early and late diamond draws stay random and reverse their bias in both modes',()=>{
  for (const target of [0,9]) {
    const totals=[]
    for (const late of [false,true]) {
      const samples={}
      for (let i=0;i<500;i++) {
        const g=modern('again',i*7919)
        g.diamonds.clear()
        g.target=target
        g.placements=3
        g.nextDrop=4
        if (late) {
          if (target) for(let j=10;j<17;j++) g.board[j]=['B']
          else for (let j=10;j<60;j++) g.board[j]=['C','A']
        }
        assert.ok(act(g,null,1,{autoFinish:false}))
        const [power]=g.diamonds.values()
        samples[power]=(samples[power]??0)+1
      }
      assert.equal(Object.keys(samples).length,target?6:7)
      if (target) assert.equal(samples.grow,undefined)
      totals.push(samples)
    }
    assert.ok(totals[0].block>totals[1].block && totals[1].again>totals[0].again)
    if (!target) assert.ok(totals[1].grow>totals[0].grow)
  }
})

test('repeat discounts include uncollected drops and reset with each new round',()=>{
  function sample(prior,lastDrop,placements=4) {
    const counts={}
    for (let i=0;i<600;i++) {
      const g=modern('again',i*7919)
      g.diamonds.clear()
      g.placements=placements-1
      g.nextDrop=placements
      if (prior) g.dropCounts.block=prior
      g.lastDrop=lastDrop
      const next=simulate(g,{from:null,to:1})
      const [power]=next.diamonds.values()
      assert.equal(next.lastDrop,power)
      assert.equal(next.dropCounts[power],(g.dropCounts[power]??0)+1)
      assert.equal(g.dropCounts.block,prior||undefined)
      counts[power]=(counts[power]??0)+1
    }
    return counts
  }
  const fresh=sample(0)
  const seen=sample(1,'shield')
  const consecutive=sample(1,'block')
  assert.ok(fresh.block>seen.block && seen.block>consecutive.block)
  assert.ok(consecutive.block>0)
  assert.ok(fresh.clean>0)
  for (const n of [1,2,3]) assert.equal(sample(0,undefined,n).clean,undefined)
  const g=modern('again')
  g.placements=3
  g.nextDrop=4
  assert.ok(act(g,null,1))
  assert.equal(Object.keys(g.dropCounts).length,1)
  enableMining(g,'gradual',580)
  assert.deepEqual(g.dropCounts,{})
  assert.equal(g.lastDrop,undefined)
})

test('new rounds reserve room for every unclaimed Mint within ten cells per side',()=>{
  for (const shape of ['square','honeycomb']) for (const size of [6,8,10]) {
    const g=enableMining(start(['A','B','C'],false,()=>.33,0,'add','basic',true,shape,size),'gradual',19)
    g.dropCounts={block:100,shield:100,skip:100,clean:100,shift:100,again:100}
    for (let i=0;i<10;i++) {
      g.nextDrop=g.placements+1
      const m=moves(g).find(m=>m.from===null && !g.diamonds.has(m.to))
      assert.ok(act(g,null,m.to))
    }
    assert.equal(g.growthDrops,10-size)
    assert.equal([...g.diamonds.values()].filter(p=>p==='grow').length,10-size)
  }
})
