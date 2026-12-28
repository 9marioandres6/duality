import test from 'node:test'
import assert from 'node:assert/strict'
import {observeRound,setupAnalytics} from './public/analytics.js'
import {replay} from './public/spark.js'

const doc={started:true,version:6,capacity:3,players:[{uid:'secret',name:'private'}],
  picks:{secret:'Violet'},seed:1,hidden:false,log:[],shape:'square',size:6}
function recorder() {
  let previous,now=0
  const events=[]
  return {events,update(data,initialized=true) {
    const entry=replay(data)
    observeRound(previous,entry,initialized,(event,params)=>events.push([event,params]),now+=1000)
    previous=entry
    return entry.game
  }}
}
test('one player-round per quick start, including autoplay and completed games restored from storage',()=>{
  const {events,update}=recorder()
  const game={...doc,log:[{kind:'auto',uid:'secret',enabled:true,rules:7}]}
  update(doc)
  let state=update(game)
  while(!state.over && game.log.length<150) {
    game.log.push({kind:'bot',uid:'secret',rules:7})
    state=update(game)
  }
  assert.ok(state.over)
  update(game)
  assert.deepEqual(events.map(e=>e[0]),['game_started','game_completed'])
  assert.equal(events[1][1].duration_seconds,game.log.length)
  assert.equal(events[1][1].turn_count,game.log.length-1+(state.filled??0))
  assert.deepEqual(events[0][1],{board_shape:'square',board_size:6,player_count:3,human_count:1,
    bot_count:2,bot_level:'basic',capture_mode:'move',win_condition:'full_board',score_visibility:'visible'})
  const reload=recorder()
  reload.update(game,false)
  reload.update(game)
  assert.deepEqual(reload.events,[])
})
test('lobby, accepted vs rejected restart votes, rematch and ordinary return',()=>{
  const {events,update}=recorder()
  const room={...doc,players:[...doc.players,{uid:'two'}],picks:{...doc.picks,two:'Mint'},log:[]}
  const add=(kind,uid='secret',proposal)=>{
    room.log.push({kind,uid,proposal,rules:7})
    update(room)
  }
  update({...room,started:false},false)
  update(room)
  add('restart')
  add('decline','two',1)
  add('restart')
  add('agree','two',3)
  room.log=[]
  room.round=1
  add('back')
  assert.deepEqual(events.map(e=>e[0]),['game_started','game_restarted'])
  add('back','two')
  add('away')
  add('back')
  assert.deepEqual(events.map(e=>e[0]),['game_started','game_restarted','game_started','rematch_started'])
})
test('no start on reload, no duration invented, no cancelled result',()=>{
  const entry=replay(doc),events=[]
  const track=(event,params)=>events.push([event,params])
  observeRound(undefined,entry,false,track)
  const end=replay(doc)
  end.game.over=true
  end.game.cancelled=true
  observeRound(entry,end,true,track)
  assert.deepEqual(events,[])
  end.game.cancelled=false
  observeRound(entry,end,true,track)
  assert.equal(events[0][0],'game_completed')
  assert.ok(!('duration_seconds' in events[0][1]))
})
test('analytics starts once after the notice, omits room links and respects refusal across plays',async t=>{
  const app={options:{projectId:'dualidad-1cd03'}}
  let loads=0,config,saved=null,onStorage
  const events=[],privacy={},notice={},joiner={},status={}
  const sdk={isSupported:async()=>true,setConsent(){},setAnalyticsCollectionEnabled(){},
    initializeAnalytics:(_,options)=>{config=options.config;return {}},
    logEvent:(_,event,params)=>events.push([event,params])}
  const load=async()=>{loads++;return sdk}
  const tick=()=>new Promise(r=>setImmediate(r))
  Object.assign(globalThis,{location:new URL('https://localhost/?analytics_debug=1#/play/123456'),
    window:{addEventListener:(name,fn)=>{if (name==='storage') onStorage=fn}},
    document:{getElementById:id=>id==='privacy-analytics'?privacy:status,
      querySelectorAll:selector=>selector==='.policy-joiner'?[joiner]:[notice]},
    localStorage:{getItem:()=>saved,setItem:(key,value)=>{saved=value}}})
  t.after(()=>{for (const k of ['window','document','location','localStorage']) delete globalThis[k]})
  const local=setupAnalytics(app,load)
  local.acceptNotice()
  local.track('rules_opened')
  await tick()
  assert.equal(loads,0)
  saved=null
  location.hostname='dualidad-1cd03.web.app'
  const {track,acceptNotice}=setupAnalytics(app,load)
  track('rules_opened')
  assert.equal(saved,null)
  assert.equal(joiner.textContent,',')
  assert.equal(notice.textContent,' and Google Analytics cookies.')
  assert.equal(loads,0)
  acceptNotice()
  acceptNotice()
  assert.equal(saved,'yes')
  track('game_started')
  await tick()
  assert.equal(loads,1)
  assert.equal(config.debug_mode,true)
  assert.equal(config.allow_google_signals,false)
  assert.equal(config.send_page_view,false)
  assert.equal(config.page_location,location.origin+'/')
  assert.ok(!JSON.stringify(events).includes('123456'))
  privacy.onclick()
  acceptNotice()
  assert.equal(saved,'no')
  assert.equal(joiner.textContent,' and')
  assert.equal(notice.textContent,'. Google Analytics is off.')
  track('game_completed')
  await tick()
  assert.deepEqual(events.map(e=>e[0]),['page_view','game_started'])
  const returning=setupAnalytics(app,load)
  returning.acceptNotice()
  assert.equal(loads,1)
  assert.equal(saved,'no')
  saved=null
  const fresh=setupAnalytics(app,load)
  privacy.onclick()
  fresh.acceptNotice()
  assert.equal(loads,1)
  assert.equal(saved,'no')
  const blocked=setupAnalytics(app,async()=>{throw Error('blocked')})
  onStorage({key:'duality.analytics.v1',newValue:'yes'})
  assert.match(privacy.textContent,/Turn off/)
  assert.equal(joiner.textContent,',')
  blocked.track('game_started')
  await tick()
})
