// One local record per game. The prefix keeps device-only IDs out of invite codes.
import {commands, replay, finalScores, RoomError} from './spark.js?v=26'

export const isSolo=id=>typeof id==='string' && /^solo-[0-9]{6}$/.test(id)

// Reuse the same validated commands, seeded replay and round transitions as
// multiplayer. No Firebase SDK is involved. The caller commits the record atomically.
export async function soloTurn(uid,name,saved,data) {
  const creating=data.action==='quick' || data.action==='create'
  if (!creating && (!saved || saved.id!==data.code || !isSolo(data.code) ||
      saved.doc.members.length!==1 || saved.doc.members[0]!==uid)) {
    throw new RoomError('This solo game is unavailable on this device.')
  }
  const code=creating?null:data.code.slice(5)
  const profile={name,room:data.action==='open'?null:code,round:data.round??0}
  let doc=saved?.doc,history=saved?.history??[]
  const local={
    local:true,
    doc:(_,collection,id,...rest)=>rest.length?'archive':collection,
    runTransaction:(_,work)=>work({
      get:key=>({data:()=>key==='sparkProfiles'?profile:doc}),
      set:(key,value)=>{
        if (key==='sparkRooms') doc={...value,started:true,version:6,playedAt:Date.now()}
        else if (key==='archive') {
          const result=finalScores(replay(doc).game)
          history=[...history,{round:value.round,version:value.version,result}]
        } else throw new RoomError('Unavailable in a solo game.')
      },
      update:(key,fields)=>{
        if (key==='sparkRooms') doc={...doc,...fields}
        else if (key==='sparkProfiles') Object.assign(profile,fields)
        else throw new RoomError('Unavailable in a solo game.')
      }
    })
  }
  const id=await commands(local,null,uid,()=>history)({...data,code})
  if (!creating && doc===saved.doc) return saved
  return {id:creating?'solo-'+id:saved.id,doc,history,revision:(saved?.revision??0)+1}
}

function request(req) {
  return new Promise((resolve,reject)=>{
    req.onsuccess=()=>resolve(req.result)
    req.onerror=()=>reject(req.error)
  })
}

export async function openSoloStore(uid,onChange) {
  // Transactions on this store serialize two tabs trying to play the same turn.
  const opening=indexedDB.open('duality-solo',1)
  opening.onupgradeneeded=()=>opening.result.createObjectStore('games')
  const db=await request(opening)
  const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('duality-solo'):null
  const read=()=>db.transaction('games').objectStore('games')
  if (channel) channel.onmessage=async({data:id})=>{
    if (!isSolo(id)) return
    const record=await request(read().get([uid,id]))
    if (record) onChange(record)
  }
  return {
    close(){channel?.close();db.close()},
    list:()=>request(read().getAll(IDBKeyRange.bound([uid,''],[uid,'\uffff']))),
    async send(name,data) {
      const tx=db.transaction('games','readwrite')
      const games=tx.objectStore('games')
      const saved=isSolo(data.code)?await request(games.get([uid,data.code])):null
      const next=await soloTurn(uid,name,saved,data)
      if (saved!==next) {
        await new Promise((resolve,reject)=>{
          tx.oncomplete=resolve
          tx.onabort=()=>reject(new RoomError(tx.error?.name==='ConstraintError'?
            'Game number taken. Try again.':'Could not save this game. Check device storage.'))
          if (saved) games.put(next,[uid,next.id])
          else games.add(next,[uid,next.id])
        })
        channel?.postMessage(next.id)
      }
      return next
    }
  }
}
