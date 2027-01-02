// Only this project's production hosts report data. Local tests use a fake SDK.
const hosts=['dualitygame.app','dualidad-1cd03.web.app','dualidad-1cd03.firebaseapp.com']
const preference='duality.analytics.v1'
export function setupAnalytics(app,load=()=>import('https://www.gstatic.com/firebasejs/11.10.0/firebase-analytics.js')) {
  const silent=()=>{}
  const production=hosts.includes(location.hostname) && app.options.projectId==='dualidad-1cd03'
  const control=document.getElementById('privacy-analytics')
  const status=document.getElementById('analytics-status')
  if (!control || !status) return {track:silent,acceptNotice:silent}
  let choice,ready,active,generation=0
  try { choice=localStorage.getItem(preference) } catch {}
  const debug=new URLSearchParams(location.search).get('analytics_debug')==='1'
  // Never supply a player's hash route, query string or referring URL to GA.
  const page={page_location:location.origin+'/',page_referrer:'',page_title:'Duality'}
  async function start(version) {
    try {
      const sdk=await load()
      if (!await sdk.isSupported() || version!==generation || choice!=='yes') return
      sdk.setConsent({ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied',analytics_storage:'granted'})
      const analytics=active?.analytics??sdk.initializeAnalytics(app,{config:{
        ...page,send_page_view:false,allow_google_signals:false,allow_ad_personalization_signals:false,
        ...(debug?{debug_mode:true}:{})
      }})
      active={sdk,analytics}
      sdk.setAnalyticsCollectionEnabled(analytics,true)
      sdk.logEvent(analytics,'page_view',page)
      return active
    } catch { console.warn('Optional analytics unavailable.') }
  }
  function update(value) {
    choice=value
    for (const joiner of document.querySelectorAll('.policy-joiner')) {
      joiner.textContent=choice==='no'?' and':','
    }
    for (const notice of document.querySelectorAll('.analytics-notice')) {
      notice.textContent=choice==='no'?'. Google Analytics is off.':' and Google Analytics cookies.'
    }
    status.textContent=choice==='yes'?'Google Analytics cookies are enabled for visits and gameplay on this browser.':
      choice==='no'?'Google Analytics is off on this browser. Playing again will keep it off.':
      'Google Analytics cookies will measure visits and gameplay when you select Play now, Create Room or Join room. You can keep them off here.'
    control.textContent=choice==='yes'?'Turn off analytics':choice==='no'?'Allow analytics':'Keep analytics off'
    if (!production) return
    if (choice==='yes') {
      ready??=start(++generation)
    } else {
      if (active) {
        active.sdk.setAnalyticsCollectionEnabled(active.analytics,false)
        active.sdk.setConsent({analytics_storage:'denied'})
      }
      generation++
      ready=null
    }
  }
  function save(value) {
    try { localStorage.setItem(preference,value) } catch {}
    update(value)
  }
  // A previous refusal or withdrawal always survives later play actions.
  function acceptNotice() {
    if (choice==null) save('yes')
  }
  control.disabled=false
  control.onclick=()=>save(choice==='no'?'yes':'no')
  window.addEventListener('storage',e=>{
    if (e.key===preference || e.key===null) update(e.newValue)
  })
  update(choice)
  function track(event,params={}) {
    if (!production || choice!=='yes') return
    ready?.then(client=>{
      if (client && choice==='yes') client.sdk.logEvent(client.analytics,event,{...page,...params})
    }).catch(silent)
  }
  return {track,acceptNotice}
}

// Keep parameters low-cardinality. Never pass through profile or document fields.
export function settings(room) {
  const humans=room.players.length
  return {
    board_shape:room.shape,board_size:room.size,player_count:room.capacity,
    human_count:humans,bot_count:room.capacity-humans,bot_level:room.botLevel,
    capture_mode:room.captureMode,win_condition:room.target?'points_'+room.target:'full_board',
    score_visibility:room.hidden?'hidden':'visible'
  }
}

// Count observed player-round transitions, not renders, history or bot ticks.
// Times live only on the in-memory entry and are lost on refresh.
export function observeRound(previous,entry,initialized,track,now=Date.now()) {
  const {room,game}=entry
  if (!game || !initialized || game.cancelled || !room.ready) return
  const same=previous?.game && previous.room.round===room.round
  const started=!same || !previous.room.ready
  const restarted=!started && previous.room.restartAt!==room.restartAt
  if (started && game.over) return
  if (started || restarted) {
    entry.startedAt=now
    track(restarted?'game_restarted':'game_started',settings(room))
    if (started && room.round>0) track('rematch_started',settings(room))
  } else entry.startedAt=previous.startedAt
  if (game.over && !previous?.game?.over) {
    const params={...settings(room),turn_count:game.turns??0}
    if (entry.startedAt!=null) params.duration_seconds=Math.max(0,Math.round((now-entry.startedAt)/1000))
    track('game_completed',params)
  }
}
