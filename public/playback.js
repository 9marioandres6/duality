import {onlyMove} from './game.js?v=49'
import {automatic,botDelay,replay} from './spark.js?v=49'

// A single clock for the open board. The model may already be several
// revisions ahead (Firestore or a second tab). Keep only the newest log,
// reconstructing the next move on demand instead of caching every board.
export function boardPlayback({paint,announce,wait,ready}) {
  let current,latest,cancel
  function reset() {
    cancel?.()
    cancel=current=latest=null
  }

  function hold(ms,then) {
    cancel=wait(ms,()=>{
      cancel=null
      then()
    },!!current.game.mining)
  }

  function advance() {
    if (current.room.revision<latest.room.revision) present()
    else ready(latest)
  }

  function present() {
    const previous=current
    current=nextFrame(previous,latest)
    const {room,game,beforePower}=current
    const animate=!!previous && (game.turns??0)>(previous.game.turns??0)
    const move=(game.beforeFill??game).lastMove
    const pickup=!!(animate && move?.bonus)
    // Keep passive effects off the board and manual targets disabled
    // until the same one-second pickup interval has elapsed for every seat.
    const landing=pickup && (beforePower??game.beforeFill)
    paint(current,landing||game,animate,pickup)

    function nextBot() {
      if (automatic(game)) {
        const delay=botDelay(room.round,{mining:game.mining,forced:onlyMove(game),power:game.power,lastMove:game.lastMove,revealed:!!pickup})
        if (delay) return hold(delay,advance)
      }
      advance()
    }

    if (pickup) {
      // Mint remaps the destination when the new ring appears. Anchor
      // the smoke at the original cell before that remapping.
      announce(landing?.lastMove??move)
      hold(1000,()=>{
        if (landing || !move.bot || !game.power) paint(current,game,false,false)
        nextBot()
      })
    } else nextBot()
  }

  function update(state) {
    const {room}=state
    if (latest && (room.round!==latest.room.round || room.restartAt!==latest.room.restartAt)) reset()
    if (latest && room.revision<latest.room.revision) return
    const duplicate=latest && room.revision===latest.room.revision
    latest=state
    if (duplicate || cancel) return
    present()
  }

  return {update,reset,isReady:entry=>entry===latest && !cancel && current.room.revision===entry.room.revision}
}

// Include control events up to, but not including, the following move.
// Joining a board for the first time shows its current position immediately.
export function nextFrame(previous,latest) {
  const log=latest.doc?.log
  if (!previous || !log) return latest
  let moved=false
  for (let i=previous.room.revision;i<log.length;i++) {
    const kind=log[i].kind
    if (kind!=='move' && kind!=='bot') continue
    if (moved) return replay({...latest.doc,log:log.slice(0,i)})
    moved=true
  }
  return latest
}
