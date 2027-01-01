// A transcript is one bounded document. Transaction retries preserve order
// for simultaneous sends. The rules separately validate the exact append.
export function postChat(fs,ref,uid,name,text,peer=null) {
  return fs.runTransaction(ref.firestore,async tx=>{
    const old=(await tx.get(ref)).data()?.messages??[]
    const messages=[...old.slice(-29),{uid,name,text:text.trim()}]
    tx.set(ref,{messages,peer,at:fs.serverTimestamp()})
  })
}

export function audienceIds(docs,now=Date.now()) {
  return docs.filter(item=>{
    const seen=item.data({serverTimestamps:'estimate'}).seen
    return (seen?.toMillis?.()??seen)>now-90000
  }).map(item=>item.id)
}

// One presence record per signed-in viewer. Keep the current round
// subscription entirely separate from a participant's directory.
export function followAudience(fs,db,code,uid,watching,onCount,onBoard,onError) {
  const ref=fs.doc(db,'sparkRooms',code)
  const audience=fs.collection(ref,'viewers')
  const mine=fs.doc(audience,uid)
  let generation=0,running=false,docs=[],pulse,expiry,stopCount,stopBoard
  function count() {onCount(audienceIds(docs))}
  function suspend() {
    if (!running) return
    running=false
    generation++
    clearInterval(pulse)
    clearInterval(expiry)
    stopCount?.()
    stopBoard?.()
    docs=[]
    count()
    if (watching) fs.deleteDoc(mine).catch(()=>{}) // expiry covers an interrupted delete
  }
  async function resume() {
    if (document.hidden || !navigator.onLine || running) return
    running=true
    const current=++generation
    const valid=()=>running && generation===current
    const fail=err=>{ if (valid()) onError(err) }
    try {
      if (watching) {
        const heartbeat=()=>fs.setDoc(mine,{seen:fs.serverTimestamp()})
        await heartbeat()
        if (!valid()) return
        pulse=setInterval(()=>heartbeat().catch(fail),45000)
        stopBoard=fs.onSnapshot(ref,{includeMetadataChanges:true},snap=>{
          if (!valid() || snap.metadata.fromCache || snap.metadata.hasPendingWrites) return
          const doc=snap.data()
          if (!doc?.started || (doc.isPublic?!doc.live:doc.members.length<2) || doc.members.includes(uid)) return fail()
          onBoard(doc)
        },fail)
      }
      const active=fs.query(audience,fs.where('seen','>',new Date(Date.now()-90000)))
      stopCount=fs.onSnapshot(active,snap=>{
        if (!valid()) return
        docs=snap.docs
        count()
      },fail)
      expiry=setInterval(count,5000)
    } catch(err) { fail(err) }
  }
  function visibility() {if (document.hidden) suspend();else resume()}
  const events=[[document,'visibilitychange',visibility],[window,'pagehide',suspend],
    [window,'pageshow',resume],[window,'offline',suspend],[window,'online',resume]]
  for(const [target,event,handler] of events) target.addEventListener(event,handler)
  resume()
  return ()=>{
    for(const [target,event,handler] of events) target.removeEventListener(event,handler)
    suspend()
  }
}

export function isCommentOwner(user) {
  return user?.emailVerified===true && user.email?.toLowerCase()==='mario.chalita@mi.unc.edu.ar'
}

export function submitComment(fs,db,uid,name,text) {
  const ref=fs.doc(fs.collection(db,'sparkComments'))
  const batch=fs.writeBatch(db)
  const at=fs.serverTimestamp()
  batch.set(fs.doc(db,'sparkCommentLimits',uid),{id:ref.id,at})
  batch.set(ref,{uid,name,text:text.trim(),at,unread:true})
  return batch.commit()
}

// Use the server timestamp of the last append. This still distinguishes
// identical messages after the rolling transcript has filled up.
export function chatBadge(data,uid,seen) {
  const time=data?.at?.toMillis?.()??data?.at??0
  const last=data?.messages.at(-1)
  return {time,unread:!!last && last.uid!==uid && time>seen}
}
