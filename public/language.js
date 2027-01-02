// Local dictionaries are available offline. Other languages use the browser's
// on-device Translator API when supported. No content goes to a translation site.
import {lines} from './phrases.js?v=55'

const codes='en es pt fr de it ru zh ja ko hi id'.split(' ')
const extra='ar bg bn cs da el fa fi he hr hu kn lt mr ms nl no pl ro sk sl sv ta te th tr uk vi zh-Hant'.split(' ')
const languages=[...codes,...extra]
export const countries='AW AF AO AI AX AL AD AE AR AM AS AQ TF AG AU AT AZ BI BE BJ BQ BF BD BG BH BS BA BL BY BZ BM BO BR BB BN BT BV BW CF CA CC CH CL CN CI CM CD CG CK CO KM CV CR CU CW CX KY CY CZ DE DJ DM DK DO DZ EC EG ER EH ES EE ET FI FJ FK FR FO FM GA GB GE GG GH GI GN GP GM GW GQ GR GD GL GT GF GU GY HK HM HN HR HT HU ID IM IN IO IE IR IQ IS IL IT JM JE JO JP KZ KE KG KH KI KN KR KW LA LB LR LY LC LI LK LS LT LU LV MO MF MA MC MD MG MV MX MH MK ML MT MM ME MN MP MZ MR MS MQ MU MW MY YT NA NC NE NF NG NI NU NL NO NP NR NZ OM PK PA PN PE PH PW PG PL PR KP PT PY PS PF QA RE RO RU RW SA SD SN SG GS SH SJ SB SL SV SM SO PM RS SS ST SR SK SI SE SZ SX SC SY TC TD TG TH TJ TK TM TL TO TT TN TR TV TW TZ UG UA UM UY US UZ VA VC VE VG VI VN VU WF WS YE ZA ZM ZW'.split(' ')
export function flag(region) {
  if (!countries.includes(region)) return ''
  return String.fromCodePoint(...[...region].map(c=>127397+c.charCodeAt(0)))
}
export function deviceCountry(locales) {
  for (const tag of locales) {
    try {
      const region=new Intl.Locale(tag).region
      if (countries.includes(region)) return region
    } catch {}
  }
  return ''
}
export function countryName(code) {
  if (!countries.includes(code)) return ''
  return Intl.DisplayNames?new Intl.DisplayNames([language],{type:'region'}).of(code):code
}
const catalog=new Map(lines.trim().split('\n').map(row=>{
  const values=row.split('|')
  if (values.length!==codes.length) throw Error('Missing translation for '+values[0])
  return [values[0],values]
}))
const countryGroups={
  es:'AR BO CL CO CR CU DO EC ES GQ GT HN MX NI PA PE PR PY SV UY VE',
  pt:'PT BR AO MZ CV',fr:'FR MC SN CI',de:'DE AT LI',it:'IT SM',ru:'RU',zh:'CN HK TW MO',
  ja:'JP',ko:'KR',hi:'IN',id:'ID',ar:'SA AE EG JO IQ',th:'TH',tr:'TR',vi:'VN',pl:'PL',uk:'UA',nl:'NL'
}
// Use regional device settings, never GPS or an IP lookup. Prefer the user's
// explicit browser language in multilingual regions.
export function deviceLanguage(locales,zone) {
  const match=zone?.split('/').at(-1)
  const region={
    Buenos_Aires:'AR',Cordoba:'AR',Mendoza:'AR',Rosario:'AR',Sao_Paulo:'BR',Lisbon:'PT',
    Santiago:'CL',Mexico_City:'MX',Montevideo:'UY',Lima:'PE',Bogota:'CO',Caracas:'VE',
    Madrid:'ES',Paris:'FR',Rome:'IT',Berlin:'DE',Moscow:'RU',Jakarta:'ID',
    Seoul:'KR',Shanghai:'CN',Tokyo:'JP',Taipei:'TW',Bangkok:'TH',Istanbul:'TR',Warsaw:'PL'
  }[match]
  for (const tag of locales) {
    let loc
    try {loc=new Intl.Locale(tag)} catch {continue}
    if (loc.language!=='en' && languages.includes(loc.language)) return loc.language
    const country=region || loc.region
    const code=Object.keys(countryGroups).find(k=>countryGroups[k].split(' ').includes(country))
    if (code) return code
    if (loc.language==='en') return 'en'
  }
  return 'en'
}

let language='en',translator=null
// Keep the same title in the header, tab and translated UI strings.
const titles={
  en:'Duality',es:'Dualidad',pt:'Dualidade',fr:'Dualité',de:'Dualität',it:'Dualità',
  ru:'Дуальность',zh:'二元性',ja:'二元性',ko:'이중성',hi:'द्वैत',id:'Dualitas',
  ar:'ازدواجية',bg:'Двойственост',bn:'দ্বৈততা',cs:'Dualita',da:'Dualitet',el:'Δυαδικότητα',
  fa:'دوگانگی',fi:'Kaksinaisuus',he:'דואליות',hr:'Dvojnost',hu:'Kettősség',kn:'ದ್ವೈತ',
  lt:'Dvilypumas',mr:'द्वैत',ms:'Dualiti',nl:'Dualiteit',no:'Dualitet',pl:'Dwoistość',
  ro:'Dualitate',sk:'Dualita',sl:'Dvojnost',sv:'Dualitet',ta:'இருமை',te:'ద్వంద్వత్వం',
  th:'ทวิภาวะ',tr:'İkilik',uk:'Двоїстість',vi:'Tính hai mặt','zh-Hant':'二元性'
}
export const gameName=code=>titles[code]??titles.en
const originals=new WeakMap()
const translated=new Map()
const preference='duality.language'
const attrs=['aria-label','title','placeholder','alt']
const branded=s=>s.replaceAll('Duality',gameName(language))
const lookup=s=>branded(catalog.get(s)?.[codes.indexOf(language)] || translated.get(s) || s)
export function t(s) {
  if (language==='en') return s
  if (s==='Duality') return gameName(language)
  if (catalog.has(s) || translated.has(s)) return lookup(s)
  if (/^Level [1-9]$/.test(s)) return lookup('Level')+' '+s.at(-1)
  if (s==='Full Board') return lookup('Full board')
  if (s==='Points') return lookup('points')
  if (s.startsWith('Infinite ')) return lookup('Infinite')+' · '+lookup(s.endsWith('square')?'Square':'Honeycomb')
  if (s.endsWith(' wants to play again.')) return s.split(' ')[0]+' '+lookup('wants to play again.')
  if (s.startsWith('Round ') && s.endsWith(' complete')) return lookup('Round')+' '+s.split(' ')[1]+' ✓'
  if (s.includes(' · ')) return s.split(' · ').map(t).join(' · ')
  const m=s.match(/^(Room|Round|First to|Honeycomb|Waiting for) (.+)$/)
  if (m) return lookup(m[1])+' '+m[2]
  const n=s.match(/^([+−-]?\d+) (career points|total|point|points)$/)
  if (n) return n[1]+' '+lookup(n[2])
  if (s.endsWith(' wins!')) return s.slice(0,-6)+' '+lookup('wins!')
  return s
}

let tasks=new Map()
function localize(node,attr='') {
  const read=()=>attr?node.getAttribute(attr):node.data
  const value=read()
  if (!value?.trim() || !/[A-Za-z]/.test(value) && !originals.has(node)) return
  let store=originals.get(node)
  if (!store) originals.set(node,store=new Map())
  const previous=store.get(attr)
  const raw=previous?.result===value?previous.source:value
  const key=raw.trim()
  const apply=result=>{
    const display=raw.replace(key,()=>key.includes('Duality')?branded(result):result)
    store.set(attr,{source:raw,result:display})
    if (display!==read()) {
      if (attr) node.setAttribute(attr,display)
      else node.data=display
    }
  }
  const result=t(key)
  apply(result)
  // Names, chat, comments and board coordinates are never passed for translation.
  if (!translator || result!==key || translated.has(key) || key.includes('@') ||
      /^(Duality|Golden|Minty|Coral|Bluemoon|Pinky|Lime|Violet|Google Analytics)$/.test(key)) return
  const active=translator
  if (!tasks.has(key)) tasks.set(key,active.translate(key).then(text=>{
    if (translator===active) translated.set(key,text)
    return text
  }).catch(()=>key))
  tasks.get(key).then(text=>{
    if (active===translator && node.isConnected && read()===store.get(attr)?.result && store.get(attr)?.source===raw) apply(text)
  })
}

const skip='script,style,[translate=no],#messages p,#comment-list p,#comment-list b,#greeting,.roster-name,#language,.cell,.board,.portrait'
function visit(root) {
  if (root.nodeType===3) {
    if (!root.parentElement?.closest(skip)) localize(root)
    return
  }
  if (root.nodeType!==1 || root.closest(skip)) return
  for (const attr of attrs) if (root.hasAttribute(attr)) localize(root,attr)
  for (const child of root.childNodes) visit(child)
}

export function setupLanguage() {
  const select=document.getElementById('language')
  const automatic=deviceLanguage(navigator.languages??[navigator.language],Intl.DateTimeFormat().resolvedOptions().timeZone)
  let saved='auto',generation=0
  try {saved=localStorage.getItem(preference)||'auto'} catch {}
  const symbol=code=>flag(({en:'GB',es:'ES',pt:'BR','zh-Hant':'TW',ar:'SA'})[code]??new Intl.Locale(code).maximize().region)
  function option(code) {
    const name=Intl.DisplayNames?new Intl.DisplayNames([code],{type:'language'}).of(code):code
    const item=new Option(name+' '+symbol(code),code)
    item.title=name
    item.setAttribute('aria-label',name)
    select.add(item)
  }
  for (const code of codes) option(code)
  const observer=new MutationObserver(changes=>{
    if (language==='en') return
    for (const change of changes) {
      if (change.type==='attributes') {
        if (!change.target.closest(skip)) localize(change.target,change.attributeName)
      } else if (change.type==='characterData') visit(change.target)
      else for (const node of change.addedNodes) visit(node)
    }
  })
  function apply(code,engine=null) {
    observer.disconnect()
    if (engine!==translator) translator?.destroy?.()
    translator=engine
    translated.clear()
    tasks.clear()
    language=code
    document.documentElement.lang=code
    select.options[0].textContent=t('Automatic')+' '+symbol(automatic)
    document.getElementById('language-flag').textContent=symbol(code)
    if (!codes.includes(code)) select.value=code===automatic && saved==='auto'?'auto':code
    document.title=gameName(code)
    visit(document.body)
    observer.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:attrs})
  }
  function selectLanguage(value,user=false) {
    const id=++generation
    const code=value==='auto'?automatic:value
    const native=codes.includes(code)
    apply(native?code:'en')
    if (globalThis.Translator?.availability && code!=='en') {
      const config={sourceLanguage:'en',targetLanguage:code}
      const start=()=>Translator.create(config).then(engine=>{
        if (id===generation) apply(code,engine)
        else engine.destroy()
      })
      const request=user && !native?start():Translator.availability(config).then(status=>{
        if (status==='available' && id===generation) return start()
        if (!native && id===generation) apply('en')
      })
      request.catch(()=>{
        if (id!==generation || native) return
        apply('en')
        select.value='en'
        try {localStorage.removeItem(preference)} catch {}
        const notice=document.getElementById('notice')
        const message='Language unavailable on this device.'
        notice.textContent=message
        setTimeout(()=>{if (notice.textContent===message) notice.textContent=''},4000)
      })
    }
  }
  select.value=codes.includes(saved)?saved:'auto'
  select.onchange=()=>{
    saved=select.value
    try {localStorage.setItem(preference,saved)} catch {}
    selectLanguage(select.value,true)
    document.getElementById('more').click()
  }
  selectLanguage(languages.includes(saved)?saved:'auto')
  if (globalThis.Translator?.availability) for (const code of extra) {
    Translator.availability({sourceLanguage:'en',targetLanguage:code}).then(status=>{
      if (status==='unavailable') return
      option(code)
      if (code===saved && generation===1 && language===code) select.value=code
    }).catch(()=>{})
  }
}
