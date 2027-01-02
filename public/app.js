import {setupRules} from './tutorial.js?v=52'
import {t,setupLanguage,countries,countryName,flag,deviceCountry} from './language.js?v=52'
import {followAudience,postChat,chatBadge,isCommentOwner,submitComment} from './community.js?v=52'
import {canWatch,stageBoard,nextStage,initializePerformance,settleSolo,careerScore,roomDirectory,publicDirectory,shuffled,commands, replay, RoomError, available, retiredHexagon, removeRetiredRoom, archived, automatic, botDelay, defaultName, guestName, cardSeats, roomCards, roomTotals, standings, finalScores, readRound, targets, roomDefaults, rematchRequester, googlePhoto, validPhoto} from './spark.js?v=52'
import {progression,diamondColors, moves, onlyMove, finishStep, copyPosition, boardActions, scoringNeighbors, scores, winnerColors, colors, captureModes, paused, waitingFor, geometry, boardSizes, defaultSize} from './game.js?v=52'
import {setupAnalytics,observeRound,settings} from './analytics.js?v=52'
import {personalities,levelsFor,startingLevel} from './bots.js?v=52'
import {avatar} from './portraits.js?v=52'
import {isSolo,openSoloStore} from './solo.js?v=52'
import {boardPlayback} from './playback.js?v=52'

let track=()=>{}, acceptNotice=()=>{}
const $ = id => document.getElementById(id)
// An older cached HTML shell can still request the unversioned script.
if (!$('brand') && location.search!=='?v=52') location.replace('/?v=52')
const palette = {Violet:'#bc52ff', Coral:'#ff7169', Mint:'#40e1bb', Gold:'#ffcc55', Blue:'#3478fa', Pink:'#ffaddf', Lime:'#aff16a'}

const token = color => color ? `<i style="--color:${palette[color]}"></i>` : ''
const play = $('play')
// Preserve the English template for new room forms after a language switch.
const playNotice=$('play-notice').innerHTML
let uid, profile, db, fs, cloudCommand, anonymous
let soloStore,localStart,offlineMode=false
const lastPlayer='duality.lastPlayer'
const offline=()=>offlineMode || !navigator.onLine
let stopProfile, directory, stopPreview, noticeTimer, loadTimer, nameTimer
const rooms=new Map(), archives=new Map()
let savingName=false, receivedRooms=false, moreRooms=false, syncingSolo=null
let code, room, game, selected, reviewed, roomLimit
let session=0, busy=null, leaving=null, quickStart=null

// Profile pictures live separately so private profiles never need to be shared.
const portraits=new Map()
let googlePicture=null
const personIcon=`<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
  <circle cx="12" cy="8" r="4"/><path d="M4 21a8 7 0 0 1 16 0Z"/>
</svg>`
const resetRules=setupRules({wheel,token,names:personalities,palette,avatar,personIcon})
setupLanguage()
const botIcon=`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
  <path d="M12 3v4M2 12v4m20-4v4"/><circle cx="12" cy="3" r="1" fill="currentColor"/>
  <rect x="4.5" y="7" width="15" height="13" rx="4"/>
  <path d="M9 12v1m6-1v1m-5 4h4"/>
</svg>`
function portrait(id,color) {
  if (!id && color) return `<span class="portrait robot">${avatar(color,palette[color])}</span>`
  const user=id?`data-user="${encodeURIComponent(id)}"`:''
  return `<span class="portrait${id?'':' robot'}" ${user} aria-hidden="true">
    ${id?personIcon:botIcon}${color?token(color):''}
  </span>`
}

function showPhoto(el,photo) {
  const old=el.querySelector('img')
  if (old && old.getAttribute('src')===photo) return
  old?.remove()
  if (!photo || !validPhoto(photo)) return
  const img=new Image()
  img.alt=''
  img.referrerPolicy='no-referrer'
  img.onerror=()=>img.remove()
  img.src=photo
  el.append(img)
}

function updatePhotoButtons() {
  const photo=portraits.get(uid)?.photo
  $('remove-photo').hidden=!photo
  $('google-photo').hidden=!googlePicture || googlePicture===photo
}

function displayPlayer(el,id,entry) {
  showPhoto(el,entry.photo)
  const label=el.nextElementSibling
  if (!label?.classList.contains('player-label')) return
  const country=label.querySelector('.player-country')
  if (country) {
    country.textContent=flag(entry.country)
    country.title=countryName(entry.country)
  }
  const score=label.querySelector('.career-score')
  if (score) score.textContent=Number.isSafeInteger(entry.totalScore)?String(entry.totalScore):'—'
  if (id!==uid && entry.name) label.querySelector('.card-name').textContent='@'+entry.name
}

// Older players only have a private score. Backfill their own display
// data once when they return, without reading anyone else's profile.
function syncOwnCard() {
  const entry=portraits.get(uid)
  if (!entry?.loaded || entry.checked || !profile || !receivedRooms || offline()) return
  if (!directory?.hasHistory() && !profile.room && !entry.name) return
  entry.checked=true
  const {name,performance:{totalScore}}=profile
  if (entry.name===name && entry.totalScore===totalScore) return
  fs.setDoc(fs.doc(db,'sparkAvatars',uid),{name,totalScore},{merge:true}).catch(err=>{
    entry.checked=false
    console.warn('Player card sync pending',err.code)
  })
}

function watchPhoto(id) {
  const current=session
  const entry={photo:null}
  portraits.set(id,entry)
  entry.stop=fs.onSnapshot(fs.doc(db,'sparkAvatars',id),{includeMetadataChanges:id===uid},snap=>{
    if(current!==session) return
    const data=snap.data()
    entry.photo=data?.photo??null
    entry.totalScore=data?.totalScore
    entry.name=data?.name
    entry.country=data?.country
    entry.about=data?.about
    if ($('public-profile').open && $('public-profile').dataset.player===id) renderPublicProfile(id)
    entry.loaded=!snap.metadata?.fromCache
    if (id===uid && $('profile').open && $('details').dataset.waiting && entry.loaded) fillDetails()
    if(id===uid) syncOwnCard()
    if(id===uid && data?.photo===undefined && googlePicture && !entry.initializing) {
      entry.initializing=true
      sendCommand({action:'photo',initial:true,photo:googlePicture}).catch(err=>console.warn('Google photo unavailable',err.code))
    }
    for(const el of document.querySelectorAll('.portrait[data-user]')) {
      if(el.dataset.user===encodeURIComponent(id)) displayPlayer(el,id,entry)
    }
    if(id===uid) updatePhotoButtons()
  },err=>console.warn('Profile image unavailable',err.code))
  return entry
}

function displayPortraits() {
  const visible=new Set([uid])
  for (const el of document.querySelectorAll('.portrait[data-user]')) {
    const id=decodeURIComponent(el.dataset.user)
    visible.add(id)
    displayPlayer(el,id,portraits.get(id)??watchPhoto(id))
  }
  for (const [id,entry] of portraits) {
    if (!visible.has(id)) {
      entry.stop()
      portraits.delete(id)
    }
  }
}

async function thumbnail(file) {
  if (!['image/png','image/jpeg','image/webp','image/gif'].includes(file.type) || file.size>10*1024*1024)
    throw new RoomError('Choose a PNG, JPEG, WebP or GIF up to 10 MB.')
  const img=new Image()
  const url=URL.createObjectURL(file)
  try {
    img.src=url
    await img.decode()
    const side=Math.min(img.naturalWidth,img.naturalHeight)
    const canvas=document.createElement('canvas')
    canvas.width=canvas.height=128
    const ctx=canvas.getContext('2d')
    ctx.fillStyle='#312c51'
    ctx.fillRect(0,0,128,128)
    ctx.drawImage(img,(img.naturalWidth-side)/2,(img.naturalHeight-side)/2,side,side,0,0,128,128)
    const photo=canvas.toDataURL('image/jpeg',0.84)
    return validPhoto(photo)?photo:canvas.toDataURL('image/jpeg',0.65)
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function savePhoto(value) {
  const current=session
  const buttons=document.querySelectorAll('.photo-actions button')
  buttons.forEach(b=>b.disabled=true)
  $('photo-status').textContent='Saving…'
  try {
    const photo=value instanceof File?await thumbnail(value):value
    if (current!==session) return
    await sendCommand({action:'photo',photo})
    if (current===session) $('photo-status').textContent=photo?'Photo saved':'Photo removed'
  } catch(err) {
    if (current!==session) return
    const message=err instanceof RoomError?err.message:'Could not save the photo. Try another image.'
    $('photo-status').textContent=message
    if (!$('profile').open) notice(message)
  } finally {
    if (current===session) buttons.forEach(b=>b.disabled=false)
  }
}
$('pick-photo').onclick=()=>$('photo-file').click()
$('photo-file').onchange=e=>{
  const file=e.target.files[0]
  e.target.value=''
  if (file) savePhoto(file)
}
$('remove-photo').onclick=()=>savePhoto(null)
$('google-photo').onclick=()=>savePhoto(googlePicture)

function badge(button,active,label) {
  if (!button) return
  button.classList.toggle('has-unread',active)
  button.setAttribute('aria-label',label)
}

let owner=false,stopUnread,inbox,posting=false
function commentBadge(active) {
  badge($('more'),active,active?'Menu, unread comments':'Menu')
  badge($('feedback'),active,active?'Read comments, new feedback':$('feedback').textContent)
}

function commentAccount(user) {
  stopUnread?.()
  stopUnread=null
  stopInbox()
  $('comments').close()
  $('comment-text').value=''
  $('comment-text').readOnly=false
  $('comment-status').textContent=''
  posting=false
  owner=isCommentOwner(user)
  $('feedback').textContent=owner?'Read comments':'Leave a comment'
  commentBadge(false)
  if (!owner) return
  const current=session
  const query=fs.query(fs.collection(db,'sparkComments'),fs.where('unread','==',true),fs.limit(1))
  stopUnread=fs.onSnapshot(query,{includeMetadataChanges:true},snap=>{
    if (current===session && owner && !snap.metadata.fromCache) commentBadge(snap.size>0)
  },err=>console.warn('Comment notifications unavailable',err.code))
}

function stopInbox() {
  inbox?.stop()
  inbox?.observer.disconnect()
  inbox=null
  $('comment-list').replaceChildren()
  $('older-comments').hidden=true
}

function readComments() {
  stopInbox()
  const list=$('comment-list'),more=$('older-comments'),status=$('comment-status')
  const query=fs.query(fs.collection(db,'sparkComments'),fs.orderBy('at','desc'))
  const current=inbox={stop:()=>{},items:new Set(),visible:new Set()}
  let cursor
  function markRead() {
    if (inbox!==current || document.hidden || !$('comments').open) return
    for (const item of current.visible) {
      current.observer.unobserve(item)
      current.visible.delete(item)
      fs.updateDoc(item.commentRef,{unread:false}).catch(()=>{
        if (inbox===current) status.textContent='Could not mark a comment as read. Reopen to retry.'
      })
    }
  }
  current.markRead=markRead
  current.observer=new IntersectionObserver(entries=>{
    for (const entry of entries) {
      if (entry.isIntersecting && entry.intersectionRatio>0) current.visible.add(entry.target)
      else current.visible.delete(entry.target)
    }
    markRead()
  },{root:list,threshold:[0,0.01]})

  function showPage(snap,older=false) {
    if (inbox!==current) return
    // Keep older pages in place as new comments arrive at the top.
    const nodes=[]
    for (const doc of snap.docs) {
      if (current.items.has(doc.id)) continue
      const {name,text,at,unread}=doc.data()
      const row=document.createElement('article')
      const head=document.createElement('div')
      const author=document.createElement('b')
      const time=document.createElement('time')
      const body=document.createElement('p')
      const date=new Date(at.toMillis())
      author.textContent='@'+name
      time.dateTime=date.toISOString()
      time.textContent=date.toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'})
      body.textContent=text
      const remove=document.createElement('button')
      remove.className='delete-comment'
      remove.type='button'
      remove.setAttribute('aria-label','Delete comment')
      remove.title='Delete comment'
      remove.textContent='×'
      remove.onclick=async()=>{
        if (!owner || inbox!==current || !confirm(t('Delete this comment permanently?'))) return
        remove.disabled=true
        try {
          await fs.deleteDoc(doc.ref)
          if (inbox!==current) return
          current.observer.unobserve(row)
          current.visible.delete(row)
          current.items.delete(doc.id)
          row.remove()
          if (!current.items.size) status.textContent='No comments yet.'
        } catch {
          if (inbox===current) status.textContent='Could not delete the comment. Try again.'
          remove.disabled=false
        }
      }
      head.append(author,time,remove)
      row.append(head,body)
      nodes.push(row)
      current.items.add(doc.id)
      if (unread) {
        row.commentRef=doc.ref
        current.observer.observe(row)
      }
    }
    if (older) list.append(...nodes)
    else if (nodes.length) list.prepend(...nodes)
    if (!cursor || older) {
      cursor=snap.docs.at(-1)
      more.hidden=snap.size<10
    }
    status.textContent=current.items.size?'':'No comments yet.'
  }
  status.textContent='Loading comments…'
  more.disabled=false
  current.stop=fs.onSnapshot(fs.query(query,fs.limit(10)),{includeMetadataChanges:true},snap=>{
    if (!snap.metadata.fromCache && !snap.metadata.hasPendingWrites) showPage(snap)
  },()=>{
    if (inbox!==current) return
    stopInbox()
    status.textContent='Unable to load comments. Check your account and connection.'
  })
  more.onclick=async()=>{
    more.disabled=true
    try {
      showPage(await fs.getDocsFromServer(fs.query(query,fs.startAfter(cursor),fs.limit(10))),true)
    } catch {
      if (inbox===current) status.textContent='Could not load older comments. Try again.'
    } finally {
      if (inbox===current) more.disabled=false
    }
  }
}

function updateCommentForm() {
  const text=$('comment-text').value
  $('comment-length').textContent=text.length+' / 1000'
  $('comment-send').disabled=posting || !text.trim() || offline()
}
function openComments() {
  $('comments-title').textContent=owner?'Read comments':'Leave a comment'
  $('comment-form').hidden=owner
  $('inbox').hidden=!owner
  $('comment-status').textContent=offline()?'Connect to the internet to use comments.':''
  pageDialog('comments')
  if (owner && !offline()) readComments()
  else updateCommentForm()
}
$('feedback').onclick=openComments
$('comments').addEventListener('close',()=>{if (!$('comments').open) stopInbox()})
document.addEventListener('visibilitychange',()=>inbox?.markRead())
$('comment-text').oninput=updateCommentForm
$('comment-form').onsubmit=async event=>{
  event.preventDefault()
  const input=$('comment-text'),status=$('comment-status')
  const text=input.value.trim(),current=session
  if (owner || posting || !profile || !text || text.length>1000) return
  if (offline()) {status.textContent='Connect to send your comment.';return}
  posting=true
  input.readOnly=true
  updateCommentForm()
  status.textContent='Sending…'
  try {
    await submitComment(fs,db,uid,profile.name,text)
    if (current!==session) return
    input.value=''
    $('comments').close()
    notice('Comment sent. Thank you!')
  } catch {
    if (current===session) status.textContent='Could not send. Wait 10 seconds and try again.'
  } finally {
    if (current===session) {
      posting=false
      input.readOnly=false
      updateCommentForm()
    }
  }
}

function menu(open) {
  $('my-rooms').hidden=!profile || !!code || !!$('rooms')
  $('menu').hidden=!open
  $('more').setAttribute('aria-expanded',String(open))
}
$('donate').onclick=()=>$('support').showModal()
$('more').onclick=()=>menu($('menu').hidden)
document.addEventListener('click',e=>{
  if (!e.target.closest('#more,.language-picker')) menu(false)
  if (!e.target.closest('.room-filter') && $('filters') && !$('filters').hidden) $('room-filter').click()
})
document.addEventListener('keydown',e=>{
  if (e.key==='Escape' && !$('menu').hidden) {
    menu(false)
    $('more').focus()
  }
})
// Hash URLs keep the offline shell and existing Main and Play links working.
// The URL can select a screen, never a seat or a permission.
const pageDialogs=['rules','profile','terms','privacy','comments']
function pageDialog(id) {
  const dialog=$(id)
  if (!dialog.open) dialog.showModal()
  if (location.hash!=='#/'+id) {
    const state=history.state??{}
    history.pushState({...state,layers:[...(state.layers??[]),id]},'','#/'+id)
  }
}
for (const id of pageDialogs) $(id).addEventListener('close',()=>{
  if (!$(id).open && history.state?.layers?.at(-1)===id && location.hash==='#/'+id) history.back()
})
function openPage(id) {
  if (id==='rules') showRules()
  else if (id==='profile') $('account').click()
  else if (id==='comments') openComments()
  else pageDialog(id)
}

function playRoute() {
  const hash='#/'+(watching?'watch':game?'play':'lobby')+'/'+code
  if (history.state?.dualityRoom) {
    if (history.state.dualityRoom===code && history.state.layers?.length) return
    if (location.hash!==hash) history.replaceState({dualityRoom:code},'',hash)
    return
  }
  history.replaceState(null,'','#/main')
  history.pushState({dualityRoom:code},'',hash)
}

function setupRoute(invite) {
  const hash=invite?'#/join/'+invite:'#/create'
  if (location.hash!==hash) history.pushState({setup:true},'',hash)
}

async function routeFromMain(hash) {
  const page=hash.slice(2)
  if (pageDialogs.includes(page)) return openPage(page)
  if (page==='create') return configure()
  const match=/^#\/(join|lobby|play|watch)\/(\d{6}|solo-\d{6}|[A-Z2-9]{10})$/.exec(hash)
  if (!match) return home()
  const [,kind,id]=match
  if (!isSolo(id) && offline()) {
    home()
    return notice('Connect to open an online room.')
  }
  if (kind==='play' && (rooms.get(id)?.game || isSolo(id))) {
    if (rooms.get(id)?.game && await send('open',{code:id})) return
    home()
    return notice('This game is unavailable.')
  }
  if (isSolo(id)) return home()
  if (kind==='watch') return watchGame(id)
  if (kind==='play') {
    const current=session,requested=location.hash
    try {
      const card=await fs.getDoc(fs.doc(db,'sparkProfiles',uid,'cards',id))
      if (current!==session || code || requested!==location.hash) return
      if (!card.exists()) return watchGame(id)
      if (await send('open',{code:id})) return
    } catch {}
    if (current===session && !code) {home();notice('Could not open that game.')}
    return
  }
  preview(id)
}

async function goMain() {
  if (!profile || quickStart || leaving) return
  if (!code) return home()
  if ((!watching && !room) || !await leaveRoom()) {
    if (code) playRoute()
  }
}
$('brand').onclick=event=>{
  event.preventDefault()
  goMain()
}
$('my-rooms').onclick=goMain
window.addEventListener('popstate',async event=>{
  if (!profile) return
  const layers=event.state?.layers??[]
  for (const id of pageDialogs) if (!layers.includes(id)) $(id).close()
  if (layers.length) {
    for (const id of layers) if (!$(id).open) openPage(id)
    return
  }
  if (code) {
    if (event.state?.dualityRoom===code) return playRoute()
    for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close()
    return goMain()
  }
  if (location.hash==='#/main' && $('rooms')) return
  if (event.state?.setup && $('config')) return
  if (!location.hash) return home(true)
  routeFromMain(location.hash)
})

function finishQuickStart() {
  if (!quickStart) return
  quickStart=null
  $('rules').close()
  $('rules-close').disabled=$('rules-menu').disabled=$('lesson-back').disabled=false
  $('play-now').disabled=false
  $('play-now').removeAttribute('aria-busy')
  $('play-now').textContent='Play now'
}
$('rules').oncancel=event=>{ if (quickStart) event.preventDefault() }

// Opening a policy keeps the rules dialog, scroll position and game intact.
document.addEventListener('click',event=>{
  const link=event.target.closest('.text-link[aria-controls]')
  if (!link) return
  const dialog=$(link.getAttribute('aria-controls'))
  pageDialog(dialog.id)
  dialog.querySelector('.legal-body').scrollTop=0
})

// Store the notice version per player, separately from browser-wide Analytics preferences.
const agreementKey=()=> 'duality.terms.v1/'+uid
let agreed=false
function renderAgreement() {
  for (const note of document.querySelectorAll('.agreement')) {
    note.hidden=agreed
    const button=note.previousElementSibling
    if (agreed) button.removeAttribute('aria-describedby')
    else button.setAttribute('aria-describedby',note.id)
  }
}
function rememberAgreement() {
  agreed=true
  try { localStorage.setItem(agreementKey(),'yes') } catch {}
  renderAgreement()
}
window.addEventListener('storage',event=>{
  if (uid && (event.key===agreementKey() || event.key===null)) {
    agreed=event.newValue==='yes'
    renderAgreement()
  }
})

function showRules() {
  $('switch-room').hidden=!code
  $('switch-room').textContent=code?'Starting a new game leaves room '+code+'.':''
  resetRules()
  pageDialog('rules')
  $('watch-tutorial').focus()
  $('rules').scrollTop=0
  track('rules_opened')
  $('instructions').scrollTop=0
}
$('how').onclick=showRules
$('play-now').onclick=async()=>{
  if (busy || leaving || quickStart || !profile) return
  if ($('rules-play').hidden || $('play-now').disabled) return
  const tutorial=!$('lesson').hidden
  const request=quickStart={from:code}
  $('rules-close').disabled=$('rules-menu').disabled=$('lesson-back').disabled=true
  $('play-now').disabled=true
  $('play-now').setAttribute('aria-busy','true')
  $('play-now').textContent='Starting…'
  if (code && !await leaveRoom()) return finishQuickStart()
  if (request!==quickStart) return
  if (!await send('quick',{tutorial}) && request===quickStart) {
    finishQuickStart()
    if (!code && !$('learn') && !$('rooms')) home()
  }
}
$('account').onclick=()=>{
  if (!profile) return
  $('profile-photo').innerHTML=portrait(uid)
  $('photo-status').textContent=''
  displayPortraits()
  updatePhotoButtons()
  $('username').value=profile.name
  fillDetails()
  updatePoints()
  $('name-error').textContent=$('name-status').textContent=''
  pageDialog('profile')
}
// Only save fields the player edits. In particular, a private birthdate
// change must never publish a country inferred from browser settings.
let pendingDetails={},savingDetails,detailsTimer
function fillDetails() {
  const data=portraits.get(uid)
  const draft={...savingDetails,...pendingDetails}
  const region=draft.country??data?.country??deviceCountry(navigator.languages??[navigator.language])
  const names=new Map(countries.map(code=>[code,countryName(code)]))
  const sorted=[...countries].sort((a,b)=>names.get(a).localeCompare(names.get(b),document.documentElement.lang))
  $('country').replaceChildren(new Option('—',''),...sorted.map(id=>new Option(names.get(id)+' '+flag(id),id)))
  $('country').value=region
  $('birthdate').max=new Date().toISOString().slice(0,10)
  $('birthdate').value=draft.birthdate??profile.birthdate??''
  $('about').value=draft.about??data?.about??''
  $('details-status').textContent=''
  $('details').dataset.waiting=data?.loaded?'':'yes'
  for (const field of $('details').elements) field.disabled=!data?.loaded || offline()
}
async function saveDetails() {
  clearTimeout(detailsTimer)
  if (savingDetails || !Object.keys(pendingDetails).length) return
  const current=session
  const patch=savingDetails=pendingDetails
  pendingDetails={}
  $('details-status').textContent=t('Saving…')
  let failed=false
  try {
    await sendCommand({action:'details',...patch})
    if (current===session) $('details-status').textContent=t('Saved')
  } catch(err) {
    if (current!==session) return
    failed=true
    pendingDetails={...patch,...pendingDetails}
    const message=err instanceof RoomError?err.message:'Could not save. Try again.'
    $('details-status').textContent=message
    if (!$('profile').open) notice(message)
  } finally {
    if (current===session) {
      savingDetails=null
      if (!failed) saveDetails()
    }
  }
}
$('details').oninput=({target})=>{
  if (!target.validity.valid) {
    delete pendingDetails[target.id]
    $('details-status').textContent=target.validationMessage
    return
  }
  pendingDetails[target.id]=target.value
  clearTimeout(detailsTimer)
  $('details-status').textContent=''
  detailsTimer=setTimeout(saveDetails,650)
}
$('details').addEventListener('focusout',saveDetails)
$('details').onsubmit=event=>{event.preventDefault();saveDetails()}
$('profile').addEventListener('close',saveDetails)
document.addEventListener('visibilitychange',()=>{if(document.hidden) saveDetails()})

function renderPublicProfile(id) {
  const entry=portraits.get(id)
  $('public-photo').innerHTML=portrait(id)
  showPhoto($('public-photo').firstElementChild,entry?.photo)
  $('public-name').textContent=entry?.name?'@'+entry.name:t('Player')
  $('public-country').textContent=[countryName(entry?.country),flag(entry?.country)].join(' ').trim()
  $('public-about').textContent=entry?.about??''
}
$('public-profile').onclose=()=>{
  $('public-photo').replaceChildren()
  displayPortraits()
}
async function saveName() {
  clearTimeout(nameTimer)
  if (!profile || savingName) return
  const current=session
  const name=$('username').value.trim().toLowerCase()
  if(name===profile.name) return
  savingName=true
  $('name-status').textContent='Saving…'
  try {
    await sendCommand({action:'rename',name})
    if(current===session) {
      $('name-error').textContent=''
      $('name-status').textContent='Saved'
    }
  } catch(err) {
    if(current!==session) return
    $('name-status').textContent=''
    const message=err instanceof RoomError?err.message:'Could not save. Try again.'
    $('name-error').textContent=message
    if (!$('profile').open) notice(message)
  } finally {
    if(current===session) {
      savingName=false
      if(name!==$('username').value.trim().toLowerCase()) saveName()
    }
  }
}
$('username').oninput=()=>{
  clearTimeout(nameTimer)
  $('name-error').textContent=$('name-status').textContent=''
  nameTimer=setTimeout(saveName,750)
}
$('username').onblur=saveName
$('rename')?.addEventListener('submit',e=>{e.preventDefault(); saveName()})

function notice(message) {
  clearTimeout(noticeTimer)
  $('notice').textContent=message
  noticeTimer=setTimeout(()=>$('notice').textContent='',4500)
}
function failure(err) {
  if (err instanceof RoomError) return notice(err.message)
  console.error(err)
  notice(err.code==='permission-denied'?'Access denied. Check the room or sign in again.':'Could not connect. Please try again.')
}
function disconnect() {
  commentAccount(null)
  stopSocial()
  stopPublic()
  roomFilter='all'
  cancelFill()
  finishQuickStart()
  soloStore?.close()
  localStart=soloStore=cloudCommand=null
  clearTimeout(loadTimer)
  clearTimeout(nameTimer)
  savingName=false
  clearTimeout(detailsTimer)
  pendingDetails={}
  savingDetails=null
  session++
  for (const entry of portraits.values()) entry.stop()
  portraits.clear()
  googlePicture=null
  $('profile-photo').replaceChildren()
  document.querySelectorAll('.photo-actions button').forEach(b=>b.disabled=false)
  for(const entry of rooms.values()) clearTimeout(entry.timer)
  receivedRooms=false
  rooms.clear()
  archives.clear()
  directory?.stop()
  moreRooms=false
  syncingSolo=null
  stopPreview?.()
  directory=stopPreview=game=room=code=selected=uid=null
  stopProfile?.()
  stopProfile=profile=null
  busy=leaving=null
  play.inert=false
  $('room-number').textContent=''
  play.textContent=''
  roomHeader(false)
  stopReminders()
  document.querySelectorAll('dialog[open]').forEach(dialog=>dialog.close())
  notice('')
}
// Only a changed cumulative contribution leaves the device. The local game
// and checkpoint survive interrupted writes, offline sessions and reloads.
function syncSolo() {
  if (offline() || !profile || !soloStore || syncingSolo) return
  const local=soloStore.checkpoint
  if ((profile.performance.solo[local.id]?.rounds??0)>=local.rounds) return
  const current=session
  syncingSolo=settleSolo(fs,db,uid,local,!!(directory?.hasHistory() || portraits.get(uid)?.name)).catch(err=>{
    if (current===session) console.warn('Career score sync pending',err.code)
  }).finally(()=>{
    if (current!==session) return
    syncingSolo=null
    if (soloStore?.checkpoint.rounds>local.rounds) syncSolo()
  })
}

// Unfinished turns cannot change the amount earned from completed rounds.
function setStandings(id,entry,previous) {
  if (previous?.totals && previous.room.round===entry.room.round &&
      previous.game?.over===entry.game?.over) {
    entry.totals=previous.totals
    entry.earned=previous.earned
  } else Object.assign(entry,standings(entry.doc,entry,entry.history,profile,id,uid))
}

function receiveSolo(saved,observe=false) {
  const {id,doc,history,revision}=saved
  if (!isSolo(id) || doc.members.length!==1 || doc.members[0]!==uid) return
  const previous=rooms.get(id)
  if (previous?.revision>=revision) return
  const entry={...replay(doc),doc,history,revision}
  entry.room.players[0].name=profile.name
  setStandings(id,entry,previous)
  if (observe) observeRound(previous,entry,true,track)
  clearTimeout(previous?.timer)
  rooms.set(id,entry)
  if (id===code) showActive()
  else updateCards(id)
  scheduleTurn(id,entry)
  if (entry.game.over) syncSolo()
  if (receivedRooms && (!previous || entry.game.over)) updatePoints()
}
async function loadSolo(current) {
  try {
    const store=await openSoloStore(uid,saved=>{
      if (current===session) receiveSolo(saved)
    })
    if (current!==session) return store.close()
    soloStore=store
    const records=await store.list()
    if (current!==session) return
    for (const saved of records) {
      try { receiveSolo(saved) }
      catch { notice('A saved solo game could not be restored.') }
    }
  } catch {
    if (current===session) notice('Enable browser storage to play solo games.')
  }
}

// Request while the entry tap still has browser activation, before
// waiting for an online lobby or a local save. The manual toggle remains
// available if the browser declines the request.
function phoneFullscreen() {
  const phone=navigator.userAgentData?.mobile || /iPhone|iPod|Android.*Mobile|Windows Phone/i.test(navigator.userAgent)
  if (!phone || !document.fullscreenEnabled || document.fullscreenElement ||
      navigator.userActivation?.isActive===false || matchMedia('(display-mode: standalone)').matches) return
  document.documentElement.requestFullscreen({navigationUI:'hide'}).catch(()=>{})
}
function roomHeader(inRoom) {
  playback.reset()
  menu(false)
  $('more').hidden=inRoom
  $('fullscreen').hidden=!inRoom || !document.fullscreenEnabled
  if (!inRoom && document.fullscreenElement) document.exitFullscreen().catch(()=>{})
}
$('fullscreen').onclick=async()=>{
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen({navigationUI:'hide'})
  } catch {notice('Fullscreen is unavailable on this device.')}
}
document.addEventListener('fullscreenchange',()=>{
  $('fullscreen').setAttribute('aria-pressed',String(!!document.fullscreenElement))
})

function switchRoom(id,landing=false) {
  roomHeader(!!id)
  stopReminders()
  stopSocial()
  stopPublic()
  cancelFill()
  stopPreview?.()
  stopPreview=null
  $('rematch').close()
  $('totals').close()
  $('capture-help').close()
  $('win-help').close()
  $('diamond-help').close()
  $('public-profile').close()
  notice('')
  room=game=selected=reviewed=null
  $('room-number').textContent=''
  code=id
  if (id) {
    if (!isSolo(id)) directory?.watch(id)
    const entry=rooms.get(id)
    if (entry?.totals) scheduleTurn(id,entry)
  }
  window.scrollTo(0,0)
  if (code) showActive()
  else if (quickStart) loading()
  else home(landing && location.hash!=='#/main')
}

async function sendCommand(data) {
  const current=session
  if (['quick','create','join','start'].includes(data.action)) {
    if (!offline()) await directory?.ready()
    if (current!==session) return
    // Only share the opening level. A solo handoff reuses this value locally.
    data={...data,level:startingLevel(careerPoints())}
    if (data.action==='quick') data.repeat=hasPlayed()
  }
  const creating=data.action==='quick' || (data.action==='create' && data.solo)
  if (!creating && !isSolo(data.code)) {
    if (!cloudCommand || !navigator.onLine) throw new RoomError('Connect to the internet to use online rooms and profiles.')
    if (data.localIfAlone && !soloStore && room?.players.length===1) {
      throw new RoomError('Enable browser storage before starting a solo game.')
    }
    const result=await cloudCommand(data)
    if (!result?.solo || current!==session) return result
    // The server closed a lobby with just its host. A late join would have
    // resulted in a shared start instead. Reuse the host's exact settings.
    const doc=result.solo
    data={...doc,action:'create',color:doc.picks[uid],solo:true,level:data.level}
    if (data.mining) data.mining=data.mining.replace('batch','gradual')
  }
  if (!soloStore) throw new RoomError('Enable browser storage to play solo games.')
  const saved=await soloStore.send(profile.name,data)
  if (current!==session) return
  receiveSolo(saved,true)
  if (data.action==='quick' || data.action==='create' || data.action==='open') {
    switchRoom(saved.id)
  } else if (data.action==='away' || data.action==='leave') {
    switchRoom(profile.room)
  }
  return saved.id
}

async function send(action,params={}) {
  if (busy || leaving) return
  const current=session
  const from=code
  const entering=!code && ['quick','create','join','open','rejoin','view','back'].includes(action)
  if (entering) phoneFullscreen()
  const firstEntry=!agreed && ['quick','create','join'].includes(action)
  if (firstEntry) acceptNotice()
  try {
    if (action==='start' && params.localIfAlone) localStart=code
    busy=sendCommand({action,code,round:room?.round??0,...params})
    await busy
    if (current===session) {
      if (firstEntry) rememberAgreement()
      if (action==='quick' || action==='create') track('room_created',{entry_mode:action})
      if (action==='join') track('room_joined')
      if (action==='auto' && params.enabled) track('autoplay_enabled')
    }
    return true
  } catch(err) {
    if (current===session && from===code) {
      if (entering) roomHeader(false)
      if (action==='join' && params.publicOnly && (err instanceof RoomError || err.code==='permission-denied')) {
        home()
        notice(err instanceof RoomError?err.message:'This room is no longer open to join.')
      } else failure(err)
    }
  } finally {
    if (current===session) {
      if (localStart && localStart===code && !profile.room) switchRoom(null)
      localStart=busy=null
    }
  }
}

// Keep a requested departure even if a move or a room transition is in flight.
// Bind it to this session and round so a late response cannot exit a new game.
async function leaveRoom() {
  if (watching) {switchRoom(null);return true}
  if (leaving || !room) return
  const exit=leaving={code,round:room.round}
  const button=$('leave')
  button.setAttribute('aria-busy','true')
  button.setAttribute('aria-label','Leaving room')
  play.inert=true
  clearTimeout(rooms.get(code)?.timer)
  try {
    if (busy) await busy.catch(()=>{}) // send reports errors from the preceding action
    if (leaving!==exit || code!==exit.code || room?.round!==exit.round) return
    const ongoing=game && !game.over && !filling
    const active=ongoing && room.ready ? settings(room) : null
    await sendCommand({...exit,action:ongoing?'away':'leave'})
    if (active && leaving===exit) track('game_left',active)
    return true
  } catch(err) {
    if (leaving===exit) failure(err)
  } finally {
    if (leaving===exit) {
      leaving=null
      play.inert=false
      button.removeAttribute('aria-busy')
      button.setAttribute('aria-label','Leave')
      const entry=rooms.get(exit.code)
      if (entry) scheduleTurn(exit.code,entry)
    }
  }
}
function loading() {
  clearTimeout(loadTimer)
  play.innerHTML='<div class="loader" role="status" aria-label="Loading"></div>'
  loadTimer=setTimeout(()=>{
    if (play.querySelector('.loader')) recover()
  },12000)
}
function recover(err) {
  if (watching) {
    switchRoom(null)
    notice('Could not connect to this game.')
    return
  }
  finishQuickStart()
  if(err) console.error(err)
  play.innerHTML=`<section class="panel">
    <p>${code && !isSolo(code)?'Could not connect to this room.':'Could not load the game.'}</p>
    <button class="primary">Retry</button>
    <button id="fallback">Open offline solo games</button>
  </section>`
  $('fallback').onclick=()=>location.replace('/?offline=1')
  play.querySelector('button').onclick=()=>location.reload()
}
function scheduleTurn(id,entry) {
  const {room,game,doc}=entry
  clearTimeout(entry.timer)
  if (leaving?.code===id || !game || game.over || paused(game)) return
  // An open board owns all visible bot timing. Background rooms retain
  // their normal scheduling without depending on a mounted board.
  const live=id===code && !watching && (isSolo(id) || room.round===(profile.round??0))
  if (live && !playback.isReady(entry)) return
  const me=room.players.find(p=>p.uid===uid)
  const forced=onlyMove(game)
  if (!automatic(game)) {
    // Only the player whose turn it is can submit a manual seat's move.
    if (!forced || code!==id || game.seats[game.turn]!==me?.color ||
        (!isSolo(id) && room.round!==(profile.round??0))) return
    entry.timer=setTimeout(()=>{
      if (rooms.get(id)!==entry || code!==id || leaving || (!isSolo(id) && offline())) return
      if (busy) return scheduleTurn(id,entry)
      send('move',{revision:room.revision,...forced})
    },1000)
    return
  }
  if (!isSolo(id) && id!==profile.room && !game.auto.has(me?.color)) return
  const last=doc.log[doc.log.length-1]
  const priority=p=>(game.away.has(p.color)?2:0)+(last?.uid===p.uid?0:1)
  const rank=[...room.players].sort((a,b)=>priority(a)-priority(b)).findIndex(p=>p.uid===uid)
  entry.timer=setTimeout(async()=>{
    if (rooms.get(id)!==entry || (!isSolo(id) && offline())) return
    try {
      await sendCommand({action:'bot',code:id,round:room.round,revision:room.revision})
    } catch(err) {
      if (rooms.get(id)===entry && code===id && !leaving && !(err instanceof RoomError && err.message==='Round changed.')) failure(err)
      if (isSolo(id) || id!==code || err instanceof RoomError) return
    }
    if (rooms.get(id)===entry) scheduleTurn(id,entry)
  },(live?0:botDelay(room.round,{mining:game.mining,forced,power:game.power,lastMove:game.lastMove}))+rank*400)
}

const bell=`<svg class="bell" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M13 4a6.5 6.5 0 0 0-7.5 6.5c0 4.5-2.5 5.5-2.5 7h18c0-1.5-2.5-2.5-2.5-6M10 21q2 2 4 0"/>
  <circle cx="18.5" cy="5" r="3.5" stroke="none" fill="#ff756f"/>
</svg>`
$('rematch-icon').innerHTML=bell
const shownInvites=new Set()
let invitation=null
function updateInvitation() {
  const dialog=$('rematch')
  const active=code && !watching && game?.over && !leaving
  // A rematch can arrive while another player is reviewing the last round.
  // Keep the original board on screen, even when the invitation is closed.
  if (dialog.open) {
    if (active && code===invitation?.id && rooms.get(code)?.requester) return
    dialog.close()
  }
  if (!active || document.querySelector('dialog[open]')) return
  const id=code
  const entry=rooms.get(id)
  if (!entry?.requester || !entry.totals) return
  const key=`rematch/${uid}/${id}/${entry.room.round}`
  if (shownInvites.has(key)) return
  try { if (sessionStorage.getItem(key)) return } catch {}
  shownInvites.add(key)
  try { sessionStorage.setItem(key,'seen') } catch {}
  invitation={id,round:entry.room.round}
  $('result')?.remove()
  $('rematch-room').textContent='Room '+id
  $('rematch-message').textContent='@'+entry.requester.name+' wants to play again.'
  dialog.showModal()
}
$('close-rematch').onclick=()=>$('rematch').close()
$('accept-rematch').onclick=()=>{
  const {id,round}=invitation
  const entry=rooms.get(id)
  if (busy || leaving || !entry?.requester || entry.room.round!==round) return
  $('rematch').close()
  if (code===id) send('again',{round:round-1})
}
for (const dialog of document.querySelectorAll('dialog:not(#rematch)')) dialog.addEventListener('close',updateInvitation)

function nextRoundLabel(button,requester) {
  const stage=nextStage({room,game})
  const label=stage?(stage===room.stage?'Play again':'Level '+stage):'Round '+(room.round+2)
  button.innerHTML=(requester?bell:'')+label
  if (requester) {
    button.title='@'+requester.name+' wants to play again'
    button.setAttribute('aria-label',label+', requested by @'+requester.name)
  } else {
    button.removeAttribute('title')
    button.removeAttribute('aria-label')
  }
}

let filling=null
function cancelFill() {
  filling?.cancel?.()
  clearTimeout(filling?.timer)
  filling=null
}

// The saved result is already final. Only reveal each step for players
// watching the end live. Reopening a finished room shows its result at once.
function showFill(final) {
  game=copyPosition(final.beforeFill)
  filling={round:room.round}
  function next() {
    if (finishStep(game) && !game.over) {
      draw(true)
      filling.timer=setTimeout(next,200)
      return
    }
    filling=null
    game=final
    draw(true,true)
    displayPortraits()
    updateInvitation()
  }
  const powered=game.lastMove?.used || game.lastMove?.bonus
  filling.cancel=afterMotion(powered?1000:200,next,!!powered)
}

// Wait for the actual token motion, including a Move capture's second
// half. The glass glint, smoke and last-move marker may continue in parallel.
// Paint before starting the delay, even on a device with a busy main thread.
function afterMotion(ms,done,fixed=false) {
  // On diamond boards count from the visible action. Motion and the
  // one-second interval run together, and both must finish before advancing.
  const deadline=fixed?performance.now()+ms:null
  let frame,timer,cancelled=false
  function start() {
    if (cancelled) return
    frame=requestAnimationFrame(()=>{
      const remaining=fixed?Math.max(0,deadline-performance.now()):ms
      timer=setTimeout(()=>{frame=requestAnimationFrame(done)},remaining)
    })
  }
  frame=requestAnimationFrame(()=>{
    const board=play.querySelector('.board-area')
    const motion=board?.getAnimations?.({subtree:true}).filter(a=>
      ['token-in','token-out','clear-token'].includes(a.animationName))??[]
    Promise.allSettled(motion.map(a=>a.finished)).then(start)
  })
  return ()=>{
    cancelled=true
    cancelAnimationFrame(frame)
    clearTimeout(timer)
  }
}

const playback=boardPlayback({
  wait:afterMotion,
  paint(state,position,animate,landing) {
    const finished=game?.over===false && position.over && room.round===state.room.round
    if (!game?.over || room.round!==state.room.round) reviewed=null
    cancelFill()
    room=state.room
    game=position
    selected=null
    if (!watching) playRoute()
    if (!landing && finished && game.beforeFill && game.filled) showFill(game)
    draw(animate,finished && !filling,landing)
    displayPortraits()
    if (!watching) {
      if (rooms.get(code)?.requester) $('result')?.remove()
      updateInvitation()
    }
  },
  announce(move) {showPower(move.bonus,move,true)},
  ready(entry) {
    if (!watching && rooms.get(code)===entry) scheduleTurn(code,entry)
  }
})

function showActive() {
  const entry=rooms.get(code)
  const viewed=isSolo(code)?entry?.room.round:(profile.round??0)
  if (!entry || entry.room.round<viewed || entry.history.length<viewed ||
      (entry.room.round>viewed && !entry.history[viewed])) return loading()
  const state=entry.history[viewed]?.state ?? entry
  if (!state.game) {
    playback.reset()
    room=state.room
    game=null
    playRoute()
    return lobby(entry.doc)
  }
  playback.update(state)
  if (quickStart && code!==quickStart.from) finishQuickStart()
  if (entry.requester) $('result')?.remove()
  updateInvitation()
}

function hasPlayed() {
  return !!(profile.previousPlay || profile.performance.totalScore || soloStore?.checkpoint.rounds || Object.keys(profile.performance.solo).length ||
    directory?.hasHistory() || [...rooms.values()].some(entry=>entry.game))
}

function careerPoints() {
  return careerScore(profile.performance,soloStore?.checkpoint)
}

function updatePoints() {
  const total=receivedRooms?careerPoints():'…'
  const label=total+' career points'
  if (receivedRooms && !offlineMode) {
    // Store the portion from elsewhere so new offline results can be
    // added to the last known career score without counting this device twice.
    const base=total-(soloStore?.checkpoint.score??0)
    try { localStorage.setItem('duality.career/'+uid,JSON.stringify({base,played:hasPlayed()})) } catch {}
  }
  $('points').textContent=label
  if ($('career')) $('career').textContent=label
}

// Each archived log is fetched and replayed once per session, never per bot move.
async function loadHistory(id,doc,round) {
  const saved=(await fs.getDoc(archived(fs,db,id,round))).data()
  const state=readRound(doc,saved)
  return {round,version:saved.version,result:finalScores(state.game),state}
}

function watchRooms(current) {
  const cleaning=new Set()
  function cleanup(id) {
    if(cleaning.has(id)) return
    cleaning.add(id)
    removeRetiredRoom(fs,db,uid,id).catch(err=>{
      if (current!==session) return
      if (code===id) recover(err)
      else failure(err)
    }).finally(()=>cleaning.delete(id))
  }
  directory=roomDirectory(fs,db,uid,{
    onPage(more) {
      receivedRooms=true
      moreRooms=more
      syncOwnCard()
      syncSolo()
      updateCards()
      updatePoints()
    },
    onError(err) {
      if (current!==session) return
      syncSolo()
      console.warn('Room history unavailable',err)
      if (!code && $('rooms')) notice('Could not refresh room history. Please try again.')
    },
    async onRoom(snap) {
      if (current!==session) return
      const id=snap.id,doc=snap.data()
      const previous=rooms.get(id)
      clearTimeout(previous?.timer)
      if (!doc || !doc.members.includes(uid) || retiredHexagon(doc)) {
        rooms.delete(id)
        if (retiredHexagon(doc) || (!doc && !previous && profile.room===id)) cleanup(id)
        updateCards()
        return
      }
      const entry={...replay(doc),doc,history:previous?.history??[],earned:previous?.earned??0}
      const requester=rematchRequester(doc,uid)
      entry.requester=entry.room.players.find(p=>p.uid===requester)
      if (!snap.metadata?.fromCache) observeRound(previous,entry,!!previous,track)
      rooms.set(id,entry)
      if (entry.history.length!==entry.room.round) {
        const requests=Array.from({length:entry.room.round},(_,i)=>{
          const key=id+'/'+i
          if(!archives.has(key)) archives.set(key,loadHistory(id,doc,i))
          return archives.get(key)
        })
        entry.history=await Promise.all(requests)
        if (rooms.get(id)!==entry) return
      }
      setStandings(id,entry,previous)
      if (doc.started && !doc.prior && (doc.publicRoster || doc.members.length>1) &&
          !snap.metadata?.fromCache && !snap.metadata?.hasPendingWrites) {
        cloudCommand({action:'scorecard',code:id,round:entry.room.round}).catch(err=>console.warn('Score update pending',err.code))
      }
      if (code===id) showActive()
      else updateCards(id)
      scheduleTurn(id,entry)
      if (entry.game && !snap.metadata?.fromCache) await directory.save(id,doc,entry.earned,entry.game.over)
    }
  })
}

function accountState(user) {
  commentAccount(user)
  anonymous=!!user.isAnonymous
  $('register').hidden=!anonymous
  $('logout').hidden=anonymous
  const google=user.providerData?.find(p=>p.providerId==='google.com')?.photoURL??user.photoURL
  googlePicture=googlePhoto(google)?google:null
}

function showIdentity() {
  const area=$('identity')
  if (!area) return
  if (offlineMode) {
    area.innerHTML='<h2>Solo games</h2>'
    return
  }
  if (!anonymous || !/^anonymous_\d{6}$/.test(profile.name)) {
    area.innerHTML='<h2>Hello, <span id="greeting"></span></h2>'
    $('greeting').textContent='@'+profile.name
    return
  }
  if ($('guest-name')) return
  area.innerHTML=`<form id="guest-name" class="field">
    <label for="handle">@</label>
    <input id="handle" aria-label="Your name" autocomplete="username" autocapitalize="none" spellcheck="false"
      maxlength="18" placeholder="Enter your name" aria-describedby="guest-error">
    <button aria-label="Save name" title="Save name" type="submit">
      <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 12 5 5L20 6"/></svg>
    </button>
  </form><div role="alert" id="guest-error"></div>`
  const input=$('handle'),error=$('guest-error')
  async function save() {
    const name=input.value.trim().toLowerCase()
    if (!name || input.readOnly || name===profile.name) return
    input.readOnly=true
    try {
      await sendCommand({action:'rename',name})
    } catch(err) {
      if (input.isConnected) error.textContent=err instanceof RoomError?err.message:'Could not save your name. Try again.'
    } finally {
      input.readOnly=false
    }
  }
  input.oninput=()=>error.textContent=''
  input.onblur=save
  $('guest-name').onsubmit=event=>{event.preventDefault();save()}
}

function selectPlayer(user) {
  uid=user.uid
  agreed=false
  try { agreed=localStorage.getItem(agreementKey())==='yes' } catch {}
  renderAgreement()
}

function firstScreen(fromGuest) {
  const saved=history.state?.dualityRoom
  const resume=isSolo(saved) && rooms.has(saved)
  let landing=!fromGuest && !offlineMode
  try {
    const seen='entered/'+uid
    if (sessionStorage.getItem(seen)) landing=false
    sessionStorage.setItem(seen,'yes')
  } catch {}
  const hash=location.hash
  const overlay=pageDialogs.includes(hash.slice(2))?hash.slice(2):null
  if (resume || profile.room) {
    if (overlay) history.replaceState({dualityRoom:resume?saved:profile.room},'','#/play/'+(resume?saved:profile.room))
    switchRoom(resume?saved:profile.room)
    if (overlay) openPage(overlay)
    return
  }
  if (hash && hash!=='#/main') {
    history.replaceState(null,'','#/main')
    if (hash.startsWith('#/watch/') || hash.startsWith('#/play/')) return routeFromMain(hash)
    switchRoom(null)
    return routeFromMain(hash)
  }
  switchRoom(null,landing)
}

function signIn(user,fromGuest) {
  selectPlayer(user)
  cloudCommand=commands(fs,db,uid,id=>rooms.get(id)?.history??[])
  accountState(user)
  watchPhoto(uid)
  const current=session
  let migrating
  loading()
  stopProfile=fs.onSnapshot(fs.doc(db,'sparkProfiles',uid),async snap=>{
    if(current!==session) return
    try {
      const next=snap.data()
      if (!next) return await sendCommand({action:'register',name:anonymous?guestName():defaultName(user.email),auto:true})
      if (next.legacy===undefined) return await sendCommand({action:'migrate'})
      if (!next.performance) {
        clearTimeout(loadTimer)
        play.innerHTML='<p role="status">Updating your career score…</p>'
        migrating??=initializePerformance(fs,db,uid,next)
        return await migrating
      }
      const previous=profile
      profile=next
      if (!previous) {
        try { localStorage.setItem(lastPlayer,uid) } catch {}
        await loadSolo(current)
        if (current!==session) return
        watchRooms(current)
        firstScreen(fromGuest)
      } else if (previous.room===profile.room && previous.round===profile.round && previous.name===profile.name) {
        updatePoints()
      } else if (localStart && code===localStart && !profile.room) {
        // The start transaction just closed this one-person invite lobby.
        return
      } else if (isSolo(code) || (previous.room===profile.room && previous.round===profile.round)) {
        showIdentity()
        updateCards()
      } else switchRoom(profile.room)
    } catch(err) { if(current===session) recover(err) }
  },err=>{ if(current===session) recover(err) })
}

const goal=target=>target?'First to '+target:'Full board'
const captureInfo={
  move:{label:'Move',summary:'Move to capture',hint:'Move your token onto theirs.'},
  add:{label:'Add',summary:'Add to capture',hint:'Add a new token and keep yours.'},
  choose:{label:'Choose',summary:'Move or Add',hint:'Pick Move or Add for each capture.'}
}
const captureRule=(mode='move')=>captureInfo[mode].summary
const directionRule=room=>room.shape!=='honeycomb' && room.diagonals===false?' · Sides only':''
const boardLabel=({shape='square',size=defaultSize(shape),expanding})=>expanding?
  (shape==='square'?'Infinite square':'Infinite honeycomb'):shape==='square'?`${size} × ${size}`:`Honeycomb ${size} × ${size}`
const roomSettings=room=>`${boardLabel(room)} · ${goal(room.target)} · ${captureRule(room.captureMode)} · ${room.hidden?'Hidden scores':'Live scores'}${room.capacity>room.players.length?' · Adaptive bots':''}${directionRule(room)}${room.mining?' · Diamonds':''}`

function cardRow({id,color,name,publicCard=false,anonymousSeat=false,career=false,auto=false,open=false,points='—',total='—'}) {
  const self=id===uid
  const label=self?'You':name?'@'+name:(id || anonymousSeat)?'Player':
    color?personalities[color].name:open?'Open seat':'Bot'
  const face=open?'<span class="portrait empty-seat"></span>':
    anonymousSeat?`<span class="portrait">${personIcon}</span>`:portrait(id,color)
  return `<span class="score-row${self?' self':''}${open?' open':''}">
    <span>${face}<span class="player-label">
      <span class="name-line"><span class="card-name">${label}</span>${publicCard && id?'<span class="player-country" translate="no"></span>':''}${auto?' · auto':''}</span>
      ${career && id?`<span class="career-score" title="Career points">—</span>`:''}
    </span></span>${career || open?'':`<span>${points}</span><b>${total}</b>`}
  </span>`
}

function cardContents(entry) {
  const {game,totals,listing}=entry
  const room=listing?stageBoard(entry.doc):entry.room
  const hex=room.shape==='honeycomb'
  const shapeIcon=hex?'<path d="M6 3h12l5 9-5 9H6l-5-9Z"/>':'<rect x="3" y="3" width="18" height="18" rx="2"/>'
  const joinable=listing && !room.started && room.seats<room.capacity
  let rows
  if (listing) {
    const players=Object.entries(room.picks??{})
    function results(color) {
      if (!room.started || !color) return {}
      const points=room.points?.[color]
      const prior=room.prior?.[color]
      return {points:Number.isInteger(points)?points:'—',
        total:Number.isInteger(prior)?prior+(room.finished && Number.isInteger(points)?points:0):'—'}
    }
    rows=Array.from({length:room.capacity},(_,index)=>{
      if (index<room.seats) {
        const [id,color]=players[index]??[]
        return cardRow({id,color,publicCard:true,anonymousSeat:!id,career:joinable,...results(color)})
      }
      const color=room.bots?.[index-room.seats]
      return cardRow({open:!room.started,color,...results(color)})
    })
  } else {
    const values=scores(game)
    const hide=game.hidden && !game.over
    rows=cardSeats(game.seats,totals).map(color=>{
      const p=room.players.find(p=>p.color===color)
      return cardRow({id:p?.uid,color,publicCard:!!entry.doc?.isPublic,name:p?.name,auto:!game.over && game.auto.has(color),
        points:hide?'—':values[game.seats.indexOf(color)],total:totals[color]})
    })
  }
  const round=room.stage?'Level '+room.stage:room.started && room.round==null?'Round':'Round '+((room.round??0)+1)
  return `<span class="card-table${joinable?' unstarted':''}">
    <span class="score-row headings"><span>Player</span>${joinable?'':`<span>${round}</span><span>Total</span>`}</span>
    ${rows.join('')}
  </span>
  <span class="room-settings">
    <span class="card-size">
      <svg viewBox="0 0 24 24" role="img" aria-label="${hex?'Honeycomb':'Square'}" fill="none" stroke="currentColor" stroke-width="1.9">${shapeIcon}</svg>
      ${(listing?room.target>0:room.expanding)?'Infinite':`${room.size}×${room.size}`}
    </span>
    <span>${room.target?goal(room.target):'Full Board'}</span>
    <span>${room.captureMode==='choose'?'Move or Add':captureInfo[room.captureMode].label}</span>
    ${room.mining || room.diamonds?'<span>Diamonds</span>':''}
  </span>`
}

const roomFilters={all:'Playing Rooms',private:'Private Rooms',public:'Public Rooms',open:'Open to join',watch:'Watch other players'}
let roomFilter='all',publicFeed,publicRooms=new Map(),publicMore=false,publicLoading=false
let publicError=false
function stopPublic() {
  publicFeed?.stop()
  publicFeed=null
  publicRooms.clear()
  publicMore=publicLoading=publicError=false
}
function refreshPublic() {
  stopPublic()
  if (!$('rooms')) return
  if (roomFilter!=='private' && !offline() && !document.hidden) {
    publicLoading=true
    publicFeed=publicDirectory(fs,db,roomFilter,(items,more,loading)=>{
      publicRooms=items
      publicMore=more
      publicLoading=loading
      updateCards()
    },err=>{
      console.warn('Public rooms unavailable',err.code)
      publicError=true
      updateCards()
    },Math.ceil(roomLimit/5))
  }
  updateCards()
}
document.addEventListener('visibilitychange',()=>{
  if (!$('rooms')) return
  if (document.hidden) stopPublic()
  else refreshPublic()
})

function updateCards(changed) {
  const list=$('rooms')
  if (!list) return
  const {visible,hasMore}=roomCards(rooms,roomLimit,publicRooms,roomFilter,uid)
  const mine=roomFilter==='private' || roomFilter==='all'
  const more=hasMore || publicMore || (mine && moreRooms)
  $('load-more').hidden=!more
  const message=$('room-message')
  message.textContent=publicError?'Could not load public rooms.':visible.length?''
    :offline() && !mine?'Connect to see public rooms.'
    :publicLoading || !receivedRooms?'Loading rooms…'
    :roomFilter==='open'?'No open seats right now.'
    :roomFilter==='watch'?'No games to watch right now.'
    :roomFilter==='private' && moreRooms?'Load older rooms to look for private games.'
    :roomFilter==='private'?'No private rooms to show.'
    :roomFilter==='public'?'No public rooms yet.':'No rooms yet.'
  message.hidden=!message.textContent
  const ids=new Set(visible.map(([id])=>id))
  for(const el of [...list.children]) if(!ids.has(el.dataset.room)) el.remove()
  for(const [index,[id,entry]] of visible.entries()) {
    const {doc,listing}=entry
    if (listing && doc.started && (!doc.picks || doc.picks[uid]) && moreRooms && !rooms.has(id)) directory?.watchIfMember(id)
    const joinable=listing && !doc.started && doc.seats<doc.capacity
    const watchable=listing && canWatch(doc,uid)
    const kind=listing?(joinable?'join':watchable?'watch':'summary'):'member'
    let card=$('card-'+id)
    if (card && card.dataset.kind!==kind) {
      card.remove()
      card=null
    }
    if(!card) {
      card=document.createElement('article')
      card.id='card-'+id
      card.className='room-card'
      card.dataset.room=id
      card.dataset.kind=kind
      const heading=document.createElement(kind==='summary'?'span':'button')
      heading.className='card-header'
      heading.innerHTML=`<b>${isSolo(id)?'Solo · '+id.slice(5):'Room '+id}</b>
        ${joinable || watchable?`<span class="join-seat">${joinable?'Join':'Watch'}</span>`:'<small></small>'}`
      card.append(heading)
      card.insertAdjacentHTML('beforeend','<span class="stats"></span>')
      if (isSolo(id)) card.title='Saved on this device'
      if (kind!=='summary') {
        heading.classList.add('card-open')
        heading.setAttribute('aria-label',t(joinable?'Join':watchable?'Watch':'Room')+' '+id)
        heading.onclick=()=>joinable?preview(id,true):watchable?watchGame(id):send('open',{code:id})
      }
      card.addEventListener('click',event=>{
        if (kind!=='summary' && !heading.contains(event.target)) heading.click()
      })
      list.append(card)
    }
    if(list.children[index]!==card) list.insertBefore(card,list.children[index]??null)
    if (listing) {
      if (card.listing===doc) continue
      card.listing=doc
      card.classList.toggle('finished',!!doc.finished)
      if (!joinable && !watchable) card.querySelector('small').textContent=!doc.started?'Full':
        doc.finished?'Finished':doc.watchAt?'In play':doc.live && doc.picks?'Paused':'Started'
      card.querySelector('.stats').innerHTML=cardContents(entry)
      continue
    }
    if(changed && id!==changed && card.querySelector('.stats').children.length) continue
    const over=entry.game.over
    card.classList.toggle('finished',over)
    card.querySelector('small').textContent=over?'Finished':paused(entry.game)?'Paused':'In play'
    const pending=entry.requester
    const last=pending && entry.history[entry.room.round-1]?.state
    if (pending) card.querySelector('small').innerHTML=bell+'Rematch'
    card.querySelector('.stats').innerHTML=cardContents(last?{...last,doc:entry.doc,totals:entry.totals}:entry)
  }
  displayPortraits()
  updateInvitation()
}

function networkControls() {
  if ($('comments').open) updateCommentForm()
  if ($('join')) $('join').hidden=offline()
  if ($('connection')) $('connection').hidden=!offline()
  if ($('make-public')) {
    $('make-public').disabled=offline()
    if (offline()) $('make-public').checked=false
    $('public-hint').hidden=!offline()
  }
  refreshPublic()
}
window.addEventListener('offline',networkControls)
window.addEventListener('online',()=>{
  if ($('profile').open && profile) fillDetails()
  saveDetails()
  if ($('comments').open && !inbox && !posting) openComments()
  networkControls()
  syncOwnCard()
  syncSolo()
  for (const [id,entry] of rooms) if (!isSolo(id)) scheduleTurn(id,entry)
})

const filterChoices={
  all:['All','M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z'],
  private:['Private','M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3'],
  public:['Public','M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M3 12h18 M12 3c-5 4-5 14 0 18 5-4 5-14 0-18'],
  open:['Open to join','M13 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M2 20a7 6 0 0 1 14 0 M19 8v6m-3-3h6'],
  watch:['Watch other players','M2 12Q12 -3 22 12Q12 27 2 12Z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0']
}
function setupRoomFilter() {
  const toggle=$('room-filter'),panel=$('filters'),group=toggle.parentElement
  const choices=Array.from(panel.children)
  const close=()=>{
    panel.hidden=true
    toggle.setAttribute('aria-expanded','false')
  }
  toggle.onclick=()=>{
    if (!panel.hidden) return close()
    panel.classList.remove('up')
    panel.hidden=false
    toggle.setAttribute('aria-expanded','true')
    panel.classList.toggle('up',panel.getBoundingClientRect().bottom>innerHeight-12 &&
      toggle.getBoundingClientRect().top>panel.offsetHeight+12)
    panel.querySelector('[aria-pressed=true]').focus({preventScroll:true})
  }
  group.onfocusout=event=>{if (event.relatedTarget && !group.contains(event.relatedTarget)) close()}
  group.onkeydown=event=>{
    if (panel.hidden) return
    if (event.key==='Escape') {close();toggle.focus()}
    if (event.key==='ArrowDown' || event.key==='ArrowUp') {
      event.preventDefault()
      const step=event.key==='ArrowDown'?1:-1
      choices[(choices.indexOf(document.activeElement)+step+choices.length)%choices.length].focus()
    }
  }
  for (const button of choices) button.onclick=()=>{
    close()
    toggle.focus({preventScroll:true})
    if (roomFilter===button.dataset.filter) return
    roomFilter=button.dataset.filter
    roomLimit=5
    $('room-title').textContent=roomFilters[roomFilter]
    for (const choice of choices) choice.setAttribute('aria-pressed',String(choice===button))
    refreshPublic()
  }
}

function home(landing=false) {
  stopPublic()
  if (history.state?.dualityRoom && !landing) history.back()
  else history.replaceState(null,'',landing?location.pathname+location.search:'#/main')
  stopPreview?.()
  stopPreview=null
  window.scrollTo(0,0)
  play.innerHTML=`<section class="${landing?'landing':'home'}">
    ${landing?'':'<div id="identity"></div><p id="career"></p>'}
    ${landing || offlineMode?`<button id="learn" class="primary">
      <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round">
        <path d="M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14"/>
      </svg> How to play</button>`
      :''}
    ${landing?'':'<button id="new" class="primary"><span aria-hidden="true">＋</span> Create Room</button>'}
    <div id="connection" hidden>Offline · Solo games only${offlineMode?'<button id="reconnect">Reconnect</button>':''}</div>
    <form class="field" id="join">
      <input aria-label="Room code" required inputmode="numeric" pattern="[0-9]{6}" maxlength="6" placeholder="Enter room code" autocomplete="off">
      <button aria-label="Join room" title="Join room">→</button>
    </form>
    ${landing?`<a id="browse" href="#/main">Playing Rooms</a>`:`<div class="rooms-heading">
      <h2 id="room-title">${roomFilters[roomFilter]}</h2>
      <div class="room-filter">
        <button id="room-filter" aria-label="Filter rooms" aria-expanded="false" aria-controls="filters">
          <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
            <path d="M3 7h4m4 0h10M3 17h10m4 0h4"/><circle cx="9" cy="7" r="2"/><circle cx="15" cy="17" r="2"/>
          </svg>
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="m2 4 4 4 4-4"/></svg>
        </button>
        <div id="filters" hidden role="group" aria-label="Filter rooms">
          ${Object.entries(filterChoices).map(([key,[label,icon]])=>
            `<button data-filter="${key}" aria-pressed="${roomFilter===key}">
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="${icon}"/></svg>
              <span>${label}</span>
            </button>`).join('')}
        </div>
      </div>
    </div>
    <div id="rooms" aria-labelledby="room-title"></div>
    <p id="room-message" role="status" hidden></p>
      <button hidden id="load-more" aria-controls="rooms">Load 5 more</button>`}
  </section>`
  if ($('learn')) $('learn').onclick=showRules
  if ($('browse')) $('browse').onclick=event=>{
    event.preventDefault()
    history.pushState(null,'','#/main')
    home()
  }
  if (!landing) {
    showIdentity()
    roomLimit=5
    setupRoomFilter()
    $('load-more').onclick=async event=>{
      const button=event.currentTarget
      button.disabled=true
      const filter=roomFilter
      if (publicLoading) {button.disabled=false;return}
      if (publicMore) publicFeed.more()
      if (moreRooms && ['private','all'].includes(filter)) await directory.more()
      button.disabled=false
      if (!button.isConnected || filter!==roomFilter) return
      roomLimit+=5
      updateCards()
    }
    updateCards()
    updatePoints()
  }
  networkControls()
  if ($('reconnect')) $('reconnect').onclick=()=>location.reload()
  if ($('new')) $('new').onclick=()=>configure()
  const input=$('join').querySelector('input')
  input.oninput=()=>input.value=input.value.replace(/\D/g,'')
  $('join').onsubmit=e=>{
    e.preventDefault()
    preview(input.value)
  }
}
function preview(invite,fromPublic=false) {
  stopPreview?.()
  let pick
  const order=shuffled(colors)
  const current=session
  const valid=()=>current===session && !code && profile && stopPreview===cancel
  const invalid=()=>{
    if (!valid() || busy) return
    home()
    notice(fromPublic?'This room is no longer open to join.':'Room unavailable. Check the code or ask the host.')
  }
  const cancel=stopPreview=fs.onSnapshot(fs.doc(db,'sparkRooms',invite),snap=>{
    if (!valid() || busy || (!snap.exists() && snap.metadata?.fromCache)) return
    const doc=snap.data()
    if (fromPublic && !doc?.isPublic) return invalid()
    if (doc?.members.includes(uid)) {
      if (doc.started) {
        stopPreview?.()
        stopPreview=null
        send('rejoin',{code:invite})
      }
      return
    }
    if (doc?.started) return watchGame(invite)
    try {
      const options=available(doc)
      pick=configure(invite,order.filter(c=>options.includes(c)),pick?.value,doc)
    } catch { invalid() }
  },err=>{
    // Started rooms deny direct reads to outsiders. A viewer must first
    // establish their own expiring presence, then subscribe read-only.
    if (valid() && !busy && err.code==='permission-denied') watchGame(invite)
    else invalid()
  })
}
// The preview and live buttons use the very same cell centers and move graph.
function boardView(settings,render) {
  const {width,height,cells}=geometry(settings)
  return `<div class="board ${settings.shape}" style="--width:${width};--height:${height}">
    ${cells.map(({x,y,label},i)=>{
      const position=settings.shape==='square'?'':`style="left:${100*x/width}%;top:${100*y/height}%"`
      return render(i,position,label)
    }).join('')}
  </div>`
}

function setupBoard(fields) {
  function previewBoard() {
    const settings={shape:fields.shape.value,size:Number(fields.size.value),diagonals:fields.diagonals.checked}
    const {cells,neighbors}=geometry(settings)
    const center=(settings.size/2-1)*(settings.size+1)
    $('cell-count').textContent=`${cells.length} total`
    $('board-preview').innerHTML=boardView(settings,(i,position)=>{
      const dot=neighbors[center].includes(i)
      return `<span class="cell${dot?' dot':''}" ${position}>${i===center?token(fields.color.value):''}</span>`
    })
  }
  let squareDiagonals=fields.diagonals.checked
  const fixedSizes={}
  function updateOptions() {
    const shape=fields.shape.value
    const hex=shape==='honeycomb'
    const points=Number(fields.target.value)>0
    $('size-control').disabled=points
    fields.diagonals.disabled=hex
    fields.diagonals.checked=!hex && squareDiagonals
    const size=points?10:(fixedSizes[shape]??defaultSize(shape))
    $('sizes').innerHTML=boardSizes[shape].map(n=>`<label>
      <input type="radio" name="size" value="${n}" ${n===size?'checked':''}><span>${n}</span>
    </label>`).join('')
    previewBoard()
  }
  updateOptions()
  $('config').addEventListener('change',({target})=>{
    if (target.name==='mining') $('diamond-options').hidden=!target.checked
    if (target.name==='diagonals') squareDiagonals=target.checked
    if (target.name==='size') fixedSizes[fields.shape.value]=Number(target.value)
    if (target.name==='shape' || target.name==='target') updateOptions()
    if (['size','color','diagonals'].includes(target.name)) previewBoard()
    if (target.name==='captureMode') $('capture-hint').textContent=captureInfo[fields.captureMode.value].hint
  })
}

let lastDefault
function configure(invite,options,previous,settings) {
  setupRoute(invite)
  stopPublic()
  if (!invite) {
    stopPreview?.()
    stopPreview=null
    options=shuffled(colors)
    if (lastDefault===options[0]) {
      const swap=1+Math.floor(Math.random()*(options.length-1))
      ;[options[0],options[swap]]=[options[swap],options[0]]
    }
    lastDefault=options[0]
  }
  if (!$('config')) window.scrollTo(0,0)
  const chosen=options.includes(previous)?previous:options[0]
  play.innerHTML=`<section class="panel">
    <button id="back" aria-label="Back">←</button>
    <h2>${invite?'Room '+invite:'Create Room'}</h2>
    <form id="config">
      ${invite?'':`<fieldset><legend>Players</legend><div class="counts">
        ${[3,4,5,6,7].map(n=>`<label><input type="radio" name="count" value="${n}" ${n===roomDefaults.capacity?'checked':''}><span>${n}</span></label>`).join('')}
      </div></fieldset>`}
      <fieldset><legend>Your color</legend><div class="colors">
        ${options.map(c=>`<label title="${c}"><input type="radio" aria-label="${c}" name="color" value="${c}" ${chosen===c?'checked':''}>${token(c)}</label>`).join('')}
      </div></fieldset>
      ${invite?`<p class="conditions">${settings.isPublic?'Public · ':''}${roomSettings(settings)}</p>`:`
        <div class="visibility-choice">
          <label class="toggle"><input id="make-public" type="checkbox" name="isPublic" aria-describedby="public-hint"> Make Public</label>
          <p id="public-hint" hidden>Public rooms require an internet connection.</p>
        </div>
        <details id="advanced">
          <summary>Advanced<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
            <path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
          </svg></summary>
        <fieldset><legend class="capture-title">Win Condition
          <button type="button" id="win-info" aria-label="Explain win conditions" aria-haspopup="dialog" aria-controls="win-help">?</button>
        </legend>
          <div class="counts win">
            <label><input type="radio" name="target" value="0" checked><span class="full-choice">Full Board</span></label>
            ${targets.map(n=>`<label><input type="radio" name="target" value="${n}"><span>${n} <small>points</small></span></label>`).join('')}
          </div>
        </fieldset>
        <fieldset><legend>Board shape</legend>
          <div class="counts shapes">
            <label><input type="radio" name="shape" value="square" checked><span>Square</span></label>
            <label><input type="radio" name="shape" value="honeycomb"><span>Honeycomb</span></label>
          </div>
          <label class="toggle"><input type="checkbox" name="diagonals" ${roomDefaults.diagonals?'checked':''}> Allow diagonal moves</label>
        </fieldset>
        <fieldset id="size-control">
          <legend>Cells per side <span id="cell-count" aria-live="polite"></span></legend>
          <div class="counts" id="sizes"></div>
          <div id="board-preview" aria-hidden="true"></div>
        </fieldset>
        <fieldset aria-describedby="capture-hint"><legend class="capture-title">Capture rule
          <button type="button" id="capture-info" aria-label="Explain capture rules" aria-haspopup="dialog" aria-controls="capture-help">?</button>
        </legend>
          <div class="counts capture-modes">
            ${captureModes.map(mode=>`<label><input type="radio" name="captureMode" value="${mode}" ${mode===roomDefaults.captureMode?'checked':''}><span>${captureInfo[mode].label}</span></label>`).join('')}
          </div>
          <p id="capture-hint" aria-live="polite">${captureInfo[roomDefaults.captureMode].hint}</p>
        </fieldset>
        <label class="toggle"><input type="checkbox" name="hide"> Hide scores until the end</label>
        <label class="toggle"><input type="checkbox" name="mining" aria-controls="diamond-options"> Diamonds</label>
        <label class="toggle" id="diamond-options" hidden><input type="checkbox" name="powers" checked> Powers visible</label>
        </details>`}
      <button class="primary">${invite?'Join room':'Create Room'}</button>
      <p class="agreement" id="room-notice">${playNotice}</p>
    </form></section>`
  renderAgreement()
  displayPortraits()
  $('back').onclick=()=>history.state?.setup?history.back():home()
  const fields=$('config').elements
  if(!invite) {
    networkControls()
    setupBoard(fields)
    $('advanced').addEventListener('change',()=>{$('config').dataset.custom='true'})
    $('win-info').onclick=()=>$('win-help').showModal()
    $('capture-info').onclick=()=>$('capture-help').showModal()
  }
  $('config').onsubmit=e=>{
    e.preventDefault()
    if (busy || leaving) return
    const color=fields.color.value
    if (invite) {
      stopPreview?.()
      stopPreview=null
      send('join',{code:invite,color,publicOnly:settings.isPublic===true})
    }
    else send('create',{tournament:!$('config').dataset.custom,solo:offline(),isPublic:!offline() && fields.isPublic.checked,capacity:Number(fields.count.value),hidden:fields.hide.checked,color,
      ...(fields.mining.checked?{mining:fields.powers.checked?'gradual':'gradual-hidden'}:{}),
      shape:fields.shape.value,size:Number(fields.size.value),
      diagonals:fields.diagonals.checked,captureMode:fields.captureMode.value,target:Number(fields.target.value)})
  }
  return fields.color
}

function lobby(doc) {
  const host=doc.members[0]===uid
  play.innerHTML=`<section class="panel lobby">
    <small>${doc.isPublic?'Public room':'Room'} code</small>
    <button id="copy" title="Copy code"><span>${code}</span>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 5V3H3v13h2"/></svg>
    </button>
    <div class="conditions">${roomSettings(room)}</div>
    <div class="roster">${Array.from({length:room.capacity},(_,i)=>{
      const p=room.players[i]
      return p?`<div>${portrait(p.uid,p.color)}<span class="roster-name">@${p.name}</span> ${i===0?'<small>Host</small>':''}</div>`:'<div class="open"><i></i>Open seat</div>'
    }).join('')}</div>
    ${doc.roles?'':host?'<button class="primary" id="start">Start game</button>':'<p>Waiting for @'+room.players[0].name+'</p>'}
    ${host && !doc.roles && doc.players.length===1?`<p class="solo-hint">${doc.isPublic?'Your game stays public when you play with bots.':'Start alone to play bots on this device.'}</p>`:''}
    <button id="leave">Leave room</button>
  </section>`
  displayPortraits()
  $('copy').onclick=async()=>{
    try { await navigator.clipboard.writeText(code); notice('Code copied') }
    catch { prompt('Copy room code',code) }
  }
  if ($('start')) $('start').onclick=()=>send('start',{localIfAlone:!doc.isPublic})
  $('leave').onclick=leaveRoom
}

function playerName(color) {
  const player=room.players.find(p=>p.color===color)
  return player?'@'+player.name:personalities[color].name
}

// SVG angles increase clockwise. The next seat is left of the bottom seat.
function wheel(me,points,winners,match=game,round=room.round+1,nameFor=playerName) {
  const {seats,turn,over,hidden}=match
  const step=2*Math.PI/seats.length
  const origin=seats.indexOf(me)
  const playing=!over && !paused(match)
  const stage=match===game?room.stage:null
  const displayRound=stage??round
  const prior=round>1 ? (watching?room.prior:roomTotals(rooms.get(code).history,round-1)) : null
  const rim=match===game?'wheel-rim':'example-rim'
  const angleFor=i=>Math.PI/2+(i-origin)*step
  return `<svg class="wheel" viewBox="-217 -115 434 230" aria-label="${over?'Review scores':'Turn order'}">
    <defs>
      <linearGradient id="${rim}" x1="25%" y1="0%" x2="65%" y2="100%">
        <stop stop-color="white" stop-opacity=".52"/>
        <stop offset=".5" stop-color="white" stop-opacity=".14"/>
        <stop offset="1" stop-color="#120929" stop-opacity=".32"/>
      </linearGradient>
    </defs>
    ${seats.map((color,i)=>{
      const angle=angleFor(i)
      const active=playing && i===turn
      const x=Math.cos(angle), y=Math.sin(angle)
      const polar=(r,a)=>[r*Math.cos(a),r*Math.sin(a)].join(' ')
      const a=angle-step/2,b=angle+step/2
      const arc=`M${polar(75,a)} A75 75 0 0 1 ${polar(75,b)} L${polar(30,b)} A30 30 0 0 0 ${polar(30,a)}Z`
      const name=color===me && !(watching && match===game)?'You':nameFor(color)
      const bot=match.bots?.has(color)
      const face=bot?avatar(color,palette[color]):''
      const player=match===game && room.players.find(p=>p.color===color && p.uid!==uid)
      const label=player?`<button class="wheel-profile" type="button" data-user="${encodeURIComponent(player.uid)}"
        aria-haspopup="dialog" aria-controls="public-profile">${name}</button>`:`<span>${name}</span>`
      const total=prior?`(${prior[color]>0?'+':''}${prior[color]})`:''
      const score=over||!hidden?points[i]:''
      const center=Math.abs(x)<0.1
      const edge=Math.max(64,Math.abs(x)*96)
      const width=center?206:215-edge
      const left=center?-width/2:x>0?edge:-215
      const top=(center?y*102:y*99)-20
      const align=center?'center':x<0?'right':'left'
      return `<g class="slice${i===origin?' self':''}${active?' active':''}" data-color="${color}"
        ${over?'role="button" tabindex="0" aria-pressed="false"':''}
        aria-label="${name} ${total} ${score}${active?' to move':''}${over?', show scoring tokens':''}">
        <title>${nameFor(color)}${bot?' · '+personalities[color].role:''} ${total}</title>
        <g class="sector" style="--shift:translate(${x*9}px,${y*9}px)">
          <path d="${arc}" fill="${palette[color]}" stroke="url(#${rim})"/>
          <text x="${x*53}" y="${y*53}" class="score" ${String(score).length>2?'textLength="35" lengthAdjust="spacingAndGlyphs"':''}>${score}</text>
        </g>
      </g>
      <foreignObject x="${left}" y="${top}" width="${width}" height="40">
        <div class="seat-name${bot?' bot-seat':''}" style="text-align:${align};justify-content:${align}">${face}${label}${prior?` <span class="seat-total">${total}</span>`:''}</div>
      </foreignObject>`
    }).join('')}
    ${winners.length?`<g class="needles" aria-label="Winners">
      ${winners.map(color=>`<path class="needle" transform="rotate(${angleFor(seats.indexOf(color))*180/Math.PI})"
        d="M0 -2 L22 -2 22 -5 33 0 22 5 22 2 0 2Z"><title>${nameFor(color)}</title></path>`).join('')}
      <circle r="4"/>
    </g>`:`<text class="round-number" aria-label="${stage?'Level':'Round'} ${displayRound}" font-size="${displayRound<100?25:18}">${displayRound}</text>`}
    <g class="signs">
      ${[-1,1].map(side=>`<g class="sign" transform="translate(${side*80*Math.sin(step/2)},${80*Math.cos(step/2)})">
        <circle r="11"/><text>${side<0?'+':'−'}</text>
      </g>`).join('')}
    </g>
  </svg>`
}

// Only the visible top token can contribute to a score. Filter the local
// view without touching the shared board, its moves or the result.
function reviewScore(color) {
  reviewed=color
  $('result')?.remove()
  const {seats,board}=game
  const pair=color && scoringNeighbors(seats,seats.indexOf(color))
  for (const slice of play.querySelectorAll('.slice')) {
    const active=slice.dataset.color===color
    slice.classList.toggle('active',active)
    slice.setAttribute('aria-pressed',String(active))
  }
  play.querySelectorAll('.board .cell').forEach((cell,i)=>{
    const top=board[i].at(-1)
    const hide=!!(pair && top && !pair.includes(top))
    cell.classList.toggle('filtered',hide)
    if (hide) cell.setAttribute('aria-hidden','true')
    else cell.removeAttribute('aria-hidden')
  })
}

function resultPopup(points,winners) {
  const high=Math.max(...points)
  const title=game.cancelled?'Game closed':winners.map(playerName).join(' & ')+(winners.length===1?' wins!':' win!')
  return `<div id="result" role="status" style="--winner:${palette[winners[0]]??'var(--accent)'}">
    <svg class="trophy" aria-hidden="true" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round">
      <path d="M17 11H47V23Q47 42 32 42Q17 42 17 23Z" fill="currentColor" fill-opacity=".17"/>
      <path d="M17 16H7Q7 33 20 33M47 16H57Q57 33 44 33M32 42V53M21 55H43"/>
      <path d="M32 17L34 22L40 22L35 26L37 32L32 28L27 32L29 26L24 22L30 22Z" fill="currentColor" stroke="none"/>
    </svg>
    <small>${room.stage?'Level '+room.stage:'Round '+(room.round+1)+' complete'}</small>
    <h3 id="result-title">${title}</h3>
    ${game.cancelled?'':`<b>${high} ${high===1?'point':'points'}</b>`}
  </div>`
}

function restartVote(vote) {
  const proposer=room.players.find(p=>p.uid===vote.yes[0])
  const agreed=vote.yes.includes(uid)
  const message=agreed?'Waiting for other players':`<span>@${proposer.name}</span> wants to restart`
  return `<div id="vote" class="waiting" role="dialog" aria-labelledby="vote-title">
    <small aria-live="polite">${vote.yes.length} of ${room.players.length} agreed</small>
    <h3 id="vote-title">${message}</h3>
    <p>Restarting clears this board. No points are awarded.</p>
    <div class="vote-actions">
      <button id="decline">${agreed?'Cancel request':'Decline'}</button>
      ${agreed?'':'<button id="agree" class="primary">Agree</button>'}
    </div>
  </div>`
}

function renderTotals() {
  const history=watching?null:rooms.get(code).history
  const levels=watching?{}:levelsFor(game,history,room.round)
  const totals=watching?room.prior:roomTotals(history,room.round)
  $('totals-note').textContent=room.stage?'Previous attempts':room.round===1?'Round 1 only.':'Rounds 1–'+room.round+' only.'
  $('ranking').innerHTML=cardSeats(game.seats,totals).map(color=>{
    const p=room.players.find(player=>player.color===color)
    const name=p?.uid===uid?'You':playerName(color)
    const level=levels[color]
    return `<tr><th scope="row"><span>${portrait(p?.uid,color)}${name}
      ${level && rooms.get(code).doc.botVersion===1?'<small>Lv. '+level+'</small>':''}</span></th><td>${totals[color]}</td></tr>`
  }).join('')
  displayPortraits()
}
$('totals').onclose=()=>{
  $('ranking').replaceChildren()
  if (profile) displayPortraits()
}

// Pan in world coordinates measured in cell heights. Adding a row above
// or a column to the left changes the board origin, never the camera.
function boardCamera(view,initial) {
  let x=0,y=0,left=0,top=0,right=0,bottom=0
  let board,layout,drag,frame,discardClick=false
  const clamp=(value,min,max)=>Math.max(min,Math.min(max,value))
  function paint() {
    board.style.transform=`translate(${100*(left-x)/layout.width}%,${100*(top-y)/layout.height}%)`
    positionNotes(view)
  }
  function glide(toX,toY) {
    cancelAnimationFrame(frame)
    const start=performance.now(),fromX=x,fromY=y,duration=filling?170:320
    function step(now) {
      const t=1-(1-clamp((now-start)/duration,0,1))**3
      x=fromX+(toX-fromX)*t
      y=fromY+(toY-fromY)*t
      paint()
      if (t<1) frame=requestAnimationFrame(step)
    }
    frame=requestAnimationFrame(step)
  }
  view.onpointerdown=e=>{
    if (!e.isPrimary || e.button!==0 || !e.target.closest('.board')) return
    discardClick=false
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,cell:e.target.closest('button.cell:enabled')}
  }
  view.onpointermove=e=>{
    if (drag?.id!==e.pointerId) return
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y
    if (!discardClick) {
      if (Math.hypot(dx,dy)<5) return
      discardClick=true
      view.setPointerCapture(e.pointerId)
      cancelAnimationFrame(frame)
    }
    const unit=view.clientWidth/initial.width
    x=clamp(x-dx/unit,left,right)
    y=clamp(y-dy/unit,top,bottom)
    drag.x=e.clientX
    drag.y=e.clientY
    paint()
  }
  view.onpointercancel=e=>{if (drag?.id===e.pointerId) drag=null}
  view.onpointerup=e=>{
    if (drag?.id!==e.pointerId) return
    const {cell,x,y}=drag
    drag=null
    // A browser can suppress the next native click after a quick swipe.
    // Complete a still tap on its original cell and consume any later click.
    if (e.pointerType==='touch' && !discardClick) {
      discardClick=true
      if (cell?.isConnected && Math.hypot(e.clientX-x,e.clientY-y)<5) cell.click()
    }
  }
  // Touch starts with implicit capture on the cell. Its lost-capture
  // event bubbles here when we take over the drag.
  view.onlostpointercapture=e=>{if (e.target===view) drag=null}
  view.onpointerleave=()=>{if (!discardClick) drag=null}
  view.blockDragClick=e=>{
    if (discardClick && e.detail && e.target.closest('.board')) e.stopPropagation()
  }
  view.addEventListener('click',view.blockDragClick,true)
  view.classList.add('growing')
  const visibleHeight=initial.target?initial.width:initial.height
  view.style.aspectRatio=initial.width+'/'+visibleHeight
  return (state,me)=>{
    const previous=layout
    const oldLeft=left,oldTop=top,oldRight=right,oldBottom=bottom
    layout=geometry(state)
    board=view.querySelector('.board')
    board.style.width=100*layout.width/initial.width+'%'
    left=state.bounds.x0*layout.stride
    top=state.bounds.y0
    right=left+(layout.cols-initial.cols)*layout.stride
    bottom=top+layout.height-visibleHeight
    if (!previous && !state.target) {
      x=(left+right)/2
      y=(top+bottom)/2
    }
    paint()
    if (!state.target || state.lastMove?.bonus==='grow') return
    if (!previous || (previous.cols===layout.cols && previous.rows===layout.rows) ||
        !state.lastMove || (drag && discardClick)) return
    const cell=layout.cells[state.lastMove.to]
    const cx=left+cell.x-x,cy=top+cell.y-y
    if (state.lastMove.color!==me && (cx<0 || cy<0 || cx>initial.width || cy>visibleHeight)) return
    glide(left<oldLeft?left:right>oldRight?right:x,top<oldTop?top:bottom>oldBottom?bottom:y)
  }
}

function positionBoard(view,me) {
  const scroll=game.bounds && (game.target || game.bounds.cols>10)
  view.classList.toggle('ten-wide',game.diamondVersion>=8 && !scroll && (game.bounds?.cols??game.size)===10)
  if (!scroll) {
    if (view.pan) {
      view.removeEventListener('click',view.blockDragClick,true)
      view.onpointerdown=view.onpointermove=view.onpointerup=view.onpointerleave=null
      view.onpointercancel=view.onlostpointercapture=view.pan=null
      view.classList.remove('growing')
      view.style.aspectRatio=''
      delete view.dataset.round
    }
    positionNotes(view)
    return
  }
  const key=[code,room.round,room.restartAt].join('/')
  if (view.dataset.round!==key) {
    if (view.blockDragClick) view.removeEventListener('click',view.blockDragClick,true)
    view.dataset.round=key
    view.pan=boardCamera(view,{...geometry({...room,size:10}),target:game.target})
  }
  view.pan(game,me)
}

let watching=false,stopAudience,viewers=[],chatSession

function closeChat() {
  $('chat').close()
  $('messages').replaceChildren()
  $('message').value=''
  $('chat-error').textContent=''
  $('send-chat').disabled=false
}
$('chat').onclose=()=>{if (!$('chat').open) closeChat()}

function stopChat() {
  chatSession?.stop()
  chatSession=null
  badge($('open-chat'),false,'Chat')
  closeChat()
}

function stopSocial() {
  stopAudience?.()
  stopAudience=null
  stopChat()
  viewers=[]
  watching=false
}

function displayAudience(ids) {
  viewers=ids
  const eye=$('audience')
  if (eye) {
    eye.hidden=!ids.length
    eye.querySelector('span').textContent=ids.length
    eye.setAttribute('aria-label',ids.length+(ids.length===1?' viewer':' viewers'))
  }
  const allowed=watching?ids.includes(uid) && ids.length>1:room?.players.length>=2
  if ($('open-chat')) $('open-chat').hidden=!allowed
  if (!allowed && chatSession) stopChat()
  if (allowed && $('open-chat') && !chatSession) followChat()
}

function refreshChatBadge() {
  const current=chatSession
  if (!current) return
  const log=$('messages')
  const {time,unread}=chatBadge(current.data,uid,current.seen)
  const atEnd=log.scrollHeight-log.scrollTop-log.clientHeight<8
  const read=$('chat').open && !document.hidden && atEnd
  if (read && time>current.seen) {
    current.seen=time
    try { localStorage.setItem(current.key,String(time)) } catch {}
  }
  const active=unread && !read
  badge($('open-chat'),active,active?'Chat, unread messages':'Chat')
}
$('messages').addEventListener('scroll',refreshChatBadge)
document.addEventListener('visibilitychange',refreshChatBadge)
window.addEventListener('storage',event=>{
  if (chatSession && event.key===chatSession.key) {
    chatSession.seen=Number(event.newValue)||0
    refreshChatBadge()
  }
})

function followChat() {
  const group=watching?'viewers':'players'
  const ref=fs.doc(db,'sparkRooms',code,'channels',group)
  const key=['duality.chatRead',uid,code,group].join('/')
  const current=chatSession={ref,key,seen:0,stop:()=>{}}
  try { current.seen=Number(localStorage.getItem(key))||0 } catch {}
  current.stop=fs.onSnapshot(ref,{includeMetadataChanges:true},snap=>{
    if (current!==chatSession || snap.metadata.fromCache || snap.metadata.hasPendingWrites) return
    current.data=snap.data()??null
    if ($('chat').open) renderChat()
    refreshChatBadge()
  },()=>{
    if (current!==chatSession) return
    if ($('chat').open && !leaving) notice('Chat is unavailable.')
    stopChat()
  })
}

function chatColor(author) {
  if (!watching) return room.players.find(p=>p.uid===author)?.color
  // The random viewer ID and room code give every client the same
  // assignment, even after a reload. No extra chat fields or writes.
  let seed=0
  for (const char of code+'/'+author) seed=(Math.imul(seed,31)+char.charCodeAt(0))>>>0
  return colors[seed%colors.length]
}

function renderChat(first=false) {
  const log=$('messages')
  const messages=chatSession.data?.messages??[]
  const follow=first || log.scrollHeight-log.scrollTop-log.clientHeight<50
  log.replaceChildren()
  if (!messages.length) log.textContent=chatSession.data===undefined?'Loading messages…':'No messages yet.'
  for (const msg of messages) {
    const item=document.createElement('p')
    const author=document.createElement('b')
    author.style.color=palette[chatColor(msg.uid)]??''
    author.textContent=msg.uid===uid?'You':'@'+msg.name
    item.classList.toggle('mine',msg.uid===uid)
    item.append(author,document.createTextNode(msg.text))
    log.append(item)
  }
  if (follow) log.scrollTop=log.scrollHeight
}

function openChat() {
  if ($('open-chat').hidden || !code) return
  if (offline()) return notice('Connect to use chat.')
  if (!chatSession) followChat()
  $('chat-title').textContent=watching?'Viewer chat':'Player chat'
  $('chat').showModal()
  renderChat(true)
  refreshChatBadge()
}

$('chat-form').onsubmit=async event=>{
  event.preventDefault()
  const current=chatSession
  const input=$('message'),button=$('send-chat')
  const text=input.value.trim()
  const peer=watching?viewers.find(id=>id!==uid):null
  if (!current || !$('chat').open || !text || button.disabled || (watching && !peer)) return
  button.disabled=true
  $('chat-error').textContent=''
  try {
    await postChat(fs,current.ref,uid,profile.name,text,peer)
    if (current!==chatSession) return
    if (input.value.trim()===text) input.value=''
    $('messages').scrollTop=$('messages').scrollHeight
    input.focus()
  } catch {
    if (current===chatSession) $('chat-error').textContent='Message not sent. Wait a moment and try again.'
  } finally {
    if (current===chatSession) button.disabled=false
  }
}

function watchGame(id) {
  if (code || profile.room || busy || leaving || offline()) return
  stopPreview?.()
  stopPreview=null
  stopPublic()
  code=id
  phoneFullscreen()
  roomHeader(true)
  watching=true
  playRoute()
  loading()
  const current=session
  const valid=()=>current===session && watching && code===id
  stopAudience=followAudience(fs,db,id,uid,true,displayAudience,doc=>{
    if (!valid()) return
    playback.update({...replay(doc),doc})
  },()=>{
    if (!valid()) return
    switchRoom(null)
    notice('This game is unavailable to watch.')
  })
}

const oldLabel={again:'Play again',clean:'Clean box',shift:'Move token',shield:'Shield',
  grow:'Expand board',block:'Block token',skip:'Lose a turn'}
const newLabel={...oldLabel,again:'Add one more token',clean:'Clear two cells',block:'Block two tokens',skip:'Lose three turns'}
const powerLabels=()=>game.diamondVersion>=13?newLabel:oldLabel
const glow=power=>palette[diamondColors[power]]
function diamond(power,hidden) {
  if (!power) return ''
  return `<svg class="gem ${hidden?'gray':power}" style="--glow:${hidden?'#9fa5ba':glow(power)}" viewBox="0 0 32 28" aria-hidden="true">
    <path fill="currentColor" d="M7 1h18l6 8-15 18L1 9Z"/>
    <path fill="#fff" opacity=".64" d="M1 9l6-8h6L9 9Zm8 0 7-8 7 8Z"/>
    <path fill="#fff" opacity=".28" d="M1 9h8l7 18Zm15-8h9l6 8h-8Z"/>
    <path fill="#100829" opacity=".36" d="M23 9h8L16 27Z"/>
  </svg>`
}

// Match the saved round's available powers and number of targets.
function showDiamondHelp() {
  const v=game.diamondVersion
  const titles={
    block:v>=13?'Block any two tokens':'Block one token',
    shield:'Protect your tokens',
    skip:v>=13?'Lose three turns':'Lose a turn',
    clean:v>=13?'Clear any two cells':'Clear one cell',
    shift:v>=13?'Move any token':'Move one token',
    again:v>=13?'Add one more token':'Play again',
    grow:'Expand board'
  }
  const size=game.bounds?.cols??game.size
  if ((v>=11 && game.target) || (v>=12 && size>=(v===13?12:10))) delete titles.grow
  if (v<8) {
    delete titles.skip
    delete titles.grow
    delete titles.block
    if (game.legacyDiamonds) delete titles.shield
  }
  $('diamond-list').innerHTML=progression.filter(power=>titles[power]).map(power=>
    `<li style="--glow:${glow(power)}">${diamond(power,false)}<b>${titles[power]}</b></li>`).join('')
  $('diamond-help').showModal()
  $('diamond-list').scrollTop=0
}

// Selection, rapid bot turns and the end fill replace the board DOM.
// Keep the start time per world cell so each motion can finish in place.
function animateTokens(view,move) {
  const id=[code,room.round,room.restartAt].join('/')
  if (view.motionId!==id) {
    view.motionId=id
    view.motions=new Map()
    view.fades=new Map()
    view.markAt=-Infinity
    view.parentElement.querySelectorAll('.power-note,.cleared-token').forEach(node=>node.remove())
  }
  const now=performance.now()
  const cells=view.querySelector('.board').children
  // A redraw (for example when selecting a source) must not reset the
  // clock. Only mark the latest move, never a superseded destination.
  clearTimeout(view.markTimer)
  if (move) view.markAt=now+1000
  if (game.lastMove) {
    const target=cells[game.lastMove.to]
    const mark=()=>{
      const elapsed=performance.now()-view.markAt
      if (elapsed<1000) target.style.setProperty('--mark-delay',-elapsed+'ms')
      target.classList.add('last')
    }
    if (view.markAt>now) view.markTimer=setTimeout(mark,view.markAt-now)
    else mark()
  }
  // Only fade newly visible cues. Board coordinates survive expansion,
  // and a source dot and a destination dot can occupy the same cell.
  const fades=new Map()
  for (const cue of view.querySelectorAll('.dot,.source,.gem')) {
    const gem=cue.classList.contains('gem')
    const cell=gem?cue.parentElement:cue
    const key=(gem?'gem:':cue.classList.contains('source')?'source:':'dot:')+cell.dataset.coord
    const start=view.fades.get(key)??now
    fades.set(key,start)
    if (now-start<1000) cue.style.setProperty('--cue-delay',(start-now)+'ms')
  }
  view.fades=fades
  const rapid=game.filled>0 && (!!filling || game.over)
  if (rapid) view.motions.clear()
  if (move && move.used!=='block') {
    const {from,to}=move
    const target=cells[to].dataset.coord
    const stack=game.board[to]
    view.motions.delete(target)
    if (stack.length) {
      // Add leaves the origin occupied. Move and Blue vacate it.
      const moved=from!==null && !game.board[from].length
      if (moved) view.motions.set(cells[from].dataset.coord,{at:now,depart:stack.at(-1)})
      view.motions.set(target,{at:now,wait:moved && stack.length===2?500:0,
        under:stack.length===2?stack[0]:null})
    }
  }
  for (const [coord,fx] of view.motions) {
    const elapsed=now-fx.at
    if (elapsed>=(fx.depart?500:fx.wait+920)) {
      view.motions.delete(coord)
      continue
    }
    const cell=view.querySelector(`[data-coord="${coord}"]`)
    if (!cell) continue
    if (rapid) cell.classList.add('rapid')
    cell.style.setProperty('--elapsed',elapsed+'ms')
    if (fx.depart) {
      if (!cell.querySelector('i')) {
        cell.insertAdjacentHTML('afterbegin',token(fx.depart))
        const ghost=cell.querySelector('i')
        ghost.className='depart'
        setTimeout(()=>ghost.remove(),500-elapsed)
      }
      continue
    }
    const piece=cell.querySelector('i')
    if (!piece) continue
    cell.style.setProperty('--wait',fx.wait+'ms')
    if (rapid && fx.wait) cell.style.setProperty('--wait','80ms')
    piece.classList.add('arrive')
    if (fx.under && elapsed<fx.wait+380) {
      piece.insertAdjacentHTML('beforebegin',token(fx.under))
      const previous=piece.previousElementSibling
      previous.className='under'
      setTimeout(()=>previous.remove(),fx.wait+380-elapsed)
    }
  }
}

// Follow the same world cell through pans and new rows, even when the
// player acts during the animation and the board buttons are replaced.
function positionNotes(view) {
  const area=view.parentElement
  for (const note of area.querySelectorAll('.power-note')) {
    const cell=view.querySelector(`[data-coord="${note.dataset.coord}"]`)
    if (!cell) {note.remove();continue}
    const frame=area.getBoundingClientRect(),box=cell.getBoundingClientRect()
    const x=box.left+box.width/2-frame.left,y=box.top+box.height/2-frame.top
    note.hidden=x<0 || x>frame.width || y<0 || y>frame.height
    const half=note.offsetWidth/2
    note.style.left=Math.max(half,Math.min(frame.width-half,x))+'px'
    note.style.top=Math.max(32,box.top-frame.top)+'px'
  }
}
function showPower(power,move,earned) {
  const area=play.querySelector('.board-area'),frame=area.getBoundingClientRect()
  const cells=$('position').querySelector('.board').children
  const target=cells[move.to]
  const box=target.getBoundingClientRect()
  const x=box.left+box.width/2-frame.left,y=box.top+box.height/2-frame.top
  if (x<0 || x>frame.width || y<0 || y>frame.height) return
  if (earned) {
    const note=document.createElement('span')
    note.className='power-note '+power
    note.setAttribute('role','status')
    note.textContent=t(powerLabels()[power])+(move.unavailable?' · '+t('No targets'):'')
    note.dataset.coord=target.dataset.coord
    note.style.setProperty('--glow',glow(power))
    area.append(note)
    positionNotes($('position'))
    note.addEventListener('animationend',event=>{
      if (event.animationName==='power-rise') note.remove()
    })
    setTimeout(()=>note.remove(),3200)
  } else if (power==='clean') {
    const effect=document.createElement('span')
    effect.className='cleared-token'
    effect.setAttribute('aria-hidden','true')
    Object.assign(effect.style,{left:x+'px',top:y+'px',width:box.height+'px'})
    effect.innerHTML=token(move.removed.at(-1))
    if (move.removed.length===2) effect.classList.add('stack')
    area.append(effect)
    setTimeout(()=>effect.remove(),680)
  }
}

let reminderKey,reminderTimer
function stopReminders() {
  clearInterval(reminderTimer)
  reminderKey=null
}
function remindTurn(active) {
  const key=active?[code,room.round,room.restartAt,game.turns??0].join('/'):null
  if (key===reminderKey) return
  stopReminders()
  if (!active) return
  reminderKey=key
  reminderTimer=setInterval(()=>{
    if (document.hidden || document.querySelector('dialog[open]') || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    for (const piece of document.querySelectorAll('#position .cell i')) {
      const angle=Math.random()*Math.PI*2
      // Keep the centering translate intact during the reminder.
      const dx=0.8*Math.cos(angle),dy=0.8*Math.sin(angle)
      piece.animate([0,-1,1,0].map(k=>({transform:`translate(${k*dx}px,${k*dy}px)`})),{duration:250,iterations:2,easing:'ease-in-out'})
    }
  },10000)
}

function draw(animate=false,finishedNow=false,pendingPower=false) {
  const {seats,turn,over,board,lastMove}=game
  const me=watching?seats[0]:room.players.find(p=>p.uid===uid).color
  const points=scores(game)
  const auto=game.auto.has(me)
  const catchingUp=!watching && rooms.get(code)?.room.round===room.round && rooms.get(code).room.revision>room.revision
  const manual=!pendingPower && !watching && !catchingUp && !filling && seats[turn]===me && !auto
  const {sources,destinations}=boardActions(manual?moves(game):[],selected)
  const waiting=paused(game)
  remindTurn(manual && !over && !waiting)
  $('room-number').textContent=isSolo(code)?'/ Solo':'/ '+code
  const winners=winnerColors(game,points)
  // Keep the controls mounted while the board changes. A bot move can
  // arrive between pointer-down and pointer-up, especially on touch screens.
  if (!play.querySelector('.match')) {
    play.innerHTML=`<section class="match">
      <div id="turn-order"></div>
      <div class="table">
        <div class="conditions"></div>
        <div class="board-area"><div id="position"></div></div>
        <div id="power-action" hidden></div>
        <div class="match-actions">
          <div id="turn-actions"></div>
          <button id="open-chat" hidden title="Chat" aria-label="Chat" aria-haspopup="dialog" aria-controls="chat">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">
              <path d="M20 14a4 4 0 0 1-4 4h-6l-6 4v-5a4 4 0 0 1-2-3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4Z" transform="translate(1 0)"/>
              <path d="M8 9h8m-8 4h5"/>
            </svg>
          </button>
          <button id="diamond-info" hidden aria-label="Diamond powers" title="Diamond powers" aria-haspopup="dialog" aria-controls="diamond-help">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true">
              <path d="M2 9 7 3h10l5 6-10 12L2 9Zm0 0h20M12 3 8 9l4 12 4-12-4-6Z"/>
            </svg>
          </button>
          <button id="show-totals" title="Total scores" aria-label="Total scores" aria-haspopup="dialog" aria-controls="totals">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M3 20h18M4 16V9h4v7m2 0V4h4v12m2 0v-5h4v5"/>
            </svg>
          </button>
          <button id="leave" aria-label="Leave" title="Leave">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5M9 12h12m-5-5 5 5-5 5"/>
            </svg>
          </button>
        </div>
      </div>
    </section>`
    $('leave').onclick=leaveRoom
    $('open-chat').onclick=openChat
    $('turn-order').onclick=event=>{
      const button=event.target.closest('.wheel-profile')
      if (!button) return
      const player=decodeURIComponent(button.dataset.user)
      $('public-profile').dataset.player=player
      renderPublicProfile(player)
      $('public-profile').showModal()
      displayPortraits()
    }
    $('diamond-info').onclick=showDiamondHelp
    $('show-totals').onclick=()=>{
      if (!room.round || game.over || (watching && !room.prior)) return
      renderTotals()
      $('totals').showModal()
    }
  }
  $('diamond-info').hidden=over || !game.mining || game.mining.endsWith('-hidden')
  if ($('diamond-info').hidden) $('diamond-help').close()
  $('show-totals').hidden=room.round===0 || (watching && !room.prior)
  $('show-totals').disabled=over
  if (!room.round || over) $('totals').close()
  else if ($('totals').open) renderTotals()
  $('turn-order').innerHTML=wheel(me,points,winners)
  play.querySelector('.conditions').innerHTML=`<span>${goal(room.target)}</span>
    <span id="audience" hidden><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M1 12Q12 -3 23 12Q12 27 1 12Z"/><circle cx="12" cy="12" r="3.5"/></svg><span></span></span>
    <span>${captureRule(room.captureMode)}${directionRule(room)}</span>`
  if (!watching && !stopAudience && (rooms.get(code)?.doc.live || (!isSolo(code) && room.players.length>1))) {
    stopAudience=followAudience(fs,db,code,uid,false,displayAudience,null,()=>displayAudience([]))
  }
  displayAudience(viewers)
  $('position').innerHTML=`${boardView(game,(i,position,coordinate)=>{
    const cell=board[i]
    const move=destinations.get(i)
    const source=!move && sources.has(i)
    const state=source?(i===selected?'source selected':'source'):
      move?.capture==='move' || move?.capture==='shift'?'dot target':move?'dot':''
    const gem=game.diamonds?.get(i)
    const action=move?.capture==='block'?' '+t('Block token'):move?.capture==='clean'?' clean box':move?.capture==='shift'?' move token here':source?' select to move':move?.capture==='add'?' add to capture':
      move?.capture==='move'?' move to capture':move?' place token':''
    const last=lastMove?.to===i
    const top=cell[cell.length-1]
    const protectedToken=!over && cell.length===1 && game.shields?.has(top)
    const blocked=!over && (game.skips?.has(top) || game.blocks?.has(i))
    const eliminated=!over && game.eliminated.has(top)
    const label=`${coordinate} ${top||(gem?'diamond':'empty')}${blocked?' '+t(game.skips.has(top)?powerLabels().skip:'Block token'):''}${protectedToken?' '+t('Shield'):''}${cell.length===2?' full':''}${action}${last?' last move':''}`
    return `<button ${position} data-coord="${coordinate}" class="cell ${state}${cell.length===2?' full':''}${eliminated?' eliminated':''}${blocked?' blocked':''}${protectedToken?' protected':''}" aria-label="${label}"
      ${source?`aria-pressed="${selected===i}"`:move?'':'disabled'}>${token(top)}${diamond(gem,game.mining?.endsWith('-hidden'))}</button>`
  })}
  ${game.vote && !watching?restartVote(game.vote):waiting?`<div class="waiting" role="status"><small>Paused</small>Waiting for ${waitingFor(game).map(playerName).join(', ')}</div>`:''}`
  positionBoard($('position'),me)
  animateTokens($('position'),animate && lastMove)
  if (animate && lastMove?.used==='clean') showPower(lastMove.used,lastMove,false)
  const hint=$('power-action')
  hint.hidden=!manual || !game.power || waiting
  if (!hint.hidden) {
    const prompt=game.legacyDiamonds?'Choose an empty cell':
      game.diamondVersion===7?'Choose an adjacent token':'Choose an adjacent cell'
    hint.textContent=selected!==null?prompt:game.powerLeft===1?
      (game.power==='clean'?'Clear one cell':'Block one token'):powerLabels()[game.power]
  }
  play.querySelectorAll('.board button').forEach((btn,i)=>btn.onclick=()=>{
    if (watching || busy) return
    const move=destinations.get(i)
    if (move) return send('move',{revision:room.revision,...move})
    if (!sources.has(i)) return
    selected=selected===i?null:i
    draw()
  })
  if (watching) $('turn-actions').innerHTML='<span class="watching">Watching</span>'
  if (over) {
    for (const slice of play.querySelectorAll('.slice')) {
      const toggle=()=>reviewScore(reviewed===slice.dataset.color?null:slice.dataset.color)
      slice.onclick=toggle
      slice.onkeydown=event=>{
        if (event.key!=='Enter' && event.key!==' ') return
        event.preventDefault()
        if (!event.repeat) toggle()
      }
    }
    if (reviewed) reviewScore(reviewed)
    if (!watching && !$('again')) {
      $('turn-actions').innerHTML='<button class="primary" id="again"></button>'
    }
    if (finishedNow) {
      $('position').insertAdjacentHTML('afterend',resultPopup(points,winners))
      const result=$('result')
      result.onanimationend=()=>result.remove()
    }
    if (watching) return
    nextRoundLabel($('again'),rooms.get(code).requester)
    $('again').onclick=()=>send('again')
  }
  else {
    $('result')?.remove()
    if (watching) return
    if (!$('restart')) {
      $('turn-actions').innerHTML=`<button id="restart" aria-label="Restart" title="Restart">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M3 4v6h6M3 10a9 9 0 1 1 2 8"/>
        </svg>
      </button>
      <button id="auto" aria-label="Automatic play">${botIcon}</button>`
      $('restart').onclick=()=>send('restart',{revision:room.revision})
    }
    $('restart').disabled=pendingPower || catchingUp || !!filling || waiting || game.away.size>0
    $('auto').disabled=pendingPower || catchingUp || !!filling
    $('auto').setAttribute('aria-pressed',String(auto))
    $('auto').title=auto?'Take back control':'Let a bot play for you'
    $('auto').onclick=()=>send('auto',{enabled:!auto})
  }
  if (game.vote) {
    const proposal=game.vote.id
    $('decline').onclick=()=>send('decline',{proposal})
    if ($('agree')) $('agree').onclick=()=>send('agree',{proposal})
  }
}

async function connect() {
  const [config, sdk, authSDK, firestore] = await Promise.all([
    fetch('/__/firebase/init.json').then(r=>r.json()),
    import('https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js'),
    import('https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js'),
    import('https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js')
  ])
  const firebaseApp=sdk.initializeApp(config)
  const analytics=setupAnalytics(firebaseApp)
  track=analytics.track
  acceptNotice=analytics.acceptNotice
  fs=firestore
  db=fs.getFirestore(firebaseApp)
  const auth = authSDK.getAuth(firebaseApp)
  authSDK.onAuthStateChanged(auth,user=>{
    if (user?.uid && user.uid===uid) return accountState(user)
    if (!user) {
      try { localStorage.removeItem(lastPlayer) } catch {}
    }
    if (!user && uid) history.replaceState(null,'',location.pathname+location.search)
    const fromGuest=!!uid && anonymous && user && !user.isAnonymous
    disconnect()
    $('register').hidden=$('logout').hidden=true
    if (!user) {
      loading()
      authSDK.signInAnonymously(auth).catch(err=>{
        $('register').hidden=false
        recover(err)
      })
      return
    }
    try { signIn(user,fromGuest) } catch(err) { recover(err) }
  })
  $('logout').onclick=()=>authSDK.signOut(auth).catch(failure)

  const existing=$('existing-account')
  $('stay-guest').onclick=()=>existing.close()
  existing.onclose=()=>{ $('sign-in').onclick=null }
  function loginError(error,message) {
    if (error.code==='auth/popup-closed-by-user') return
    if (error.code==='auth/unauthorized-domain' && location.hostname==='dualitygame.app') {
      $('signin-domain').showModal()
      return
    }
    notice(error.code==='auth/popup-blocked'?'Allow pop-ups to register with Google.':message)
  }
  async function googleLogin(provider,credential) {
    if (credential) await authSDK.signInWithCredential(auth,credential)
    else await authSDK.signInWithPopup(auth,provider)
    track('login',{method:'google'})
  }
  $('register').onclick=async()=>{
    const button=$('register')
    const guest=auth.currentUser
    const provider=new authSDK.GoogleAuthProvider()
    button.disabled=true
    try {
      if (!guest) return await googleLogin(provider)
      if (!guest.isAnonymous) return
      let linked
      try {
        linked=await authSDK.linkWithPopup(guest,provider)
      } catch (err) {
        if (!['auth/credential-already-in-use','auth/email-already-in-use'].includes(err.code)) throw err
        const credential=authSDK.GoogleAuthProvider.credentialFromError(err)
        // Switching to an existing account changes uid. Never silently abandon
        // guest rooms, a custom profile or a session that is still loading.
        const hasProgress=!receivedRooms || rooms.size || profile?.room || portraits.get(uid)?.photo ||
          !/^anonymous_\d{6}$/.test(profile?.name)
        if (credential && !hasProgress) return await googleLogin(provider,credential)
        // Some providers don't return a reusable credential. Open the new
        // sign-in popup directly from the player's next click in that case.
        $('guest-warning').hidden=!hasProgress
        $('sign-in').onclick=async()=>{
          existing.close()
          if (guest.uid!==uid) return
          button.disabled=true
          try {
            await googleLogin(provider,credential)
          } catch(error) {
            loginError(error,'Could not sign in. Please try again.')
          } finally {
            button.disabled=false
          }
        }
        existing.showModal()
        return
      }
      track('sign_up',{method:'google'})
      const user=linked.user
      if (uid!==user.uid) return
      accountState(user)
      if (googlePicture) await sendCommand({action:'photo',initial:true,photo:googlePicture})
        .catch(()=>notice('Registered. Google photo unavailable.'))
      if (uid===user.uid && user.email && /^anonymous_\d{6}$/.test(profile?.name)) {
        await sendCommand({action:'rename',name:defaultName(user.email),auto:true})
      }
      if (uid===user.uid && $('learn')) home()
    } catch(err) {
      loginError(err,'Could not finish registration. Please try again.')
    } finally {
      button.disabled=false
    }
  }
}

async function startOffline() {
  offlineMode=true
  disconnect()
  let player
  try { player=localStorage.getItem(lastPlayer) } catch {}
  selectPlayer({uid:player || 'offline'})
  let cached
  try { cached=JSON.parse(localStorage.getItem('duality.career/'+uid)) } catch {}
  profile={name:'you',points:0,room:null,legacy:null,previousPlay:cached?.played,
    performance:{totalScore:Number.isSafeInteger(cached?.base)?cached.base:0,solo:{}}}
  portraits.set(uid,{photo:null,stop(){}})
  $('register').hidden=$('logout').hidden=$('account').hidden=true
  const analytics=setupAnalytics({options:{}})
  acceptNotice=analytics.acceptNotice
  receivedRooms=true
  await loadSolo(session)
  firstScreen(false)
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(()=>console.warn('Offline reload unavailable.'))
}
const offlineRequest=new URLSearchParams(location.search).get('offline')==='1'
// Guest identities, local games, offline installs and preferences belong to
// their original origin. Send only new online visitors to the primary host.
function newVisitorOnFirebase() {
  if (!['dualidad-1cd03.web.app','dualidad-1cd03.firebaseapp.com'].includes(location.hostname)) return false
  if (new URLSearchParams(location.search).get('signin')==='1') return false
  if (location.hash.includes('solo-') || matchMedia('(display-mode: standalone)').matches || navigator.standalone) return false
  try { return localStorage.length===0 } catch { return false }
}

if (offlineRequest) history.replaceState(null,'','/')
if (!navigator.onLine || offlineRequest) startOffline()
else if (newVisitorOnFirebase()) location.replace('https://dualitygame.app/'+location.search+location.hash)
else connect().catch(startOffline)
