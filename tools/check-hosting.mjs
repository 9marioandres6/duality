// Use the same public config endpoints as Firebase's web SDK. Never print the key.
import assert from 'node:assert/strict'
const host='dualitygame.app'
const origin='https://'+host
const get=async url=>{
  const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(15000)})
  assert.equal(response.status,200,'Public Firebase endpoint returned HTTP '+response.status)
  return response
}
const config=await (await get(origin+'/__/firebase/init.json')).json()
assert.equal(config.projectId,'dualidad-1cd03')
assert.match(await (await get(origin+'/')).text(),/<title>Duality<\/title>/)
console.log('Duality Hosting and HTTPS verified on '+host)
try {
  const auth=await get('https://identitytoolkit.googleapis.com/v1/projects?key='+encodeURIComponent(config.apiKey))
  const {authorizedDomains}=await auth.json()
  if (authorizedDomains.includes(host)) console.log('Firebase Auth authorized domain verified for '+host)
  else console.log('::warning::Add '+host+' in Firebase Authentication settings under Authorized domains.')
} catch {
  console.log('::warning::Could not verify the Firebase Auth authorized domains using public configuration.')
}
