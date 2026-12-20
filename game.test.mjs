import test from 'node:test'
import assert from 'node:assert/strict'
import {start, moves, act, scores, randomMove, leaveSeat} from './public/game.js'

function fixture() {
  return {...start(['A','B','C'],false),seats:['A','B','C'],turn:0}
}

test('diagonal capture locks a stack and permits free re-entry',()=>{
  const game=fixture()
  game.board[0]=['A']
  game.board[9]=['B']
  assert.equal(act(game,null,9),false)
  assert.equal(act(game,null,63),false)
  assert.ok(act(game,0,9))
  assert.deepEqual(game.board[9],['B','A'])
  assert.deepEqual(scores(game),[0,-1,1])
  assert.ok(act(game,null,63))
  assert.ok(act(game,null,10))
  assert.equal(game.turn,0)
  assert.equal(moves(game).length,61)
  game.board[63]=['A']
  assert.equal(act(game,9,10),false)
  assert.equal(act(game,null,18),false)
  assert.ok(act(game,null,62))
})

test('a blocked player restarts even on the last empty square',()=>{
  const game=fixture()
  game.board=game.board.map(()=>['A','B'])
  game.board[1]=['B','B']
  game.board[8]=['B','A']
  game.board[9]=['B','A']
  game.board[0]=[]
  game.board[2]=[]
  game.board[3]=['A']
  assert.ok(act(game,null,2))
  assert.deepEqual(game.passed,[])
  assert.ok(act(game,null,0))
  assert.ok(game.over)
  assert.deepEqual(moves(game),[])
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

test('leaving closes the circle and preserves permanent stacks',()=>{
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
  assert.equal(moves(game).length,63)
  game.board[29]=['A']
  assert.equal(act(game,null,26),false)
  assert.equal(act(game,null,28),true)
})

test('a packed board stays playable until all captures are exhausted',()=>{
  const g=fixture()
  g.board=g.board.map(()=>['C','B'])
  g.board[0]=['A']
  g.board[1]=['B']
  g.board[2]=[]
  assert.deepEqual(moves(g),[{from:0,to:1}])
  g.board[2]=['A','C']
  assert.ok(act(g,0,1))
  assert.equal(g.over,false)
  assert.ok(act(g,null,0))
  assert.equal(g.over,true)
})
