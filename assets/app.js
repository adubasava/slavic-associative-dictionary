/* SAS: lightweight browser-only explorer. No frameworks, remote scripts or telemetry. */
import { LABELS as T } from './labels.js';
// Default strings for the new section. If a key also exists in the user's
// personalized labels.js, the user's value has precedence.
const FALLBACK_LABELS = {
  NAV_ABOUT: 'О проекте',
  VIEW_ABOUT_ARIA: 'О проекте',
  ABOUT_INTRO: 'Интерактивный научный ресурс для поиска и изучения ассоциативных связей в русском, белорусском, болгарском и украинском языках. Доступны поиск по стимулам и реакциям, сопоставление ассоциативных полей и визуализация сетей.',
  ABOUT_METHOD: 'Основу составляют материалы ассоциативных экспериментов 1998–1999 гг. Электронный корпус получен из печатного словаря и проверен посредством сопоставления прямого и обратного разделов, контрольных сумм и опубликованных частотных списков. Редакторские исправления документированы.',
  ABOUT_SOURCE_LABEL: 'Источник:',
  ABOUT_SOURCE_CITATION: 'Славянский ассоциативный словарь: русский, белорусский, болгарский, украинский / Н. В. Уфимцева, Г. А. Черкасова, Ю. Н. Караулов, Е. Ф. Тарасов. — М., 2004. — 800 с.',
  COMPARE_MODE_LABEL: 'Режим',
  COMPARE_MODE_INTER: 'Между языками',
  COMPARE_MODE_INTRA: 'Внутри языка',
  COMPARE_FIRST_STIMULUS: 'Первый стимул',
  COMPARE_SECOND_STIMULUS: 'Второй стимул',
  COMPARE_COMMON: 'Общих реакций',
  COMPARE_JACCARD: 'Коэффициент Жаккара',
  COMPARE_UNION: 'Всего разных реакций в объединении',
  COMPARE_FIELD_SIZE: 'Разных реакций',
  COMPARE_SHARED_CHART: 'Общие реакции: частоты',
  COMPARE_SHARED_TABLE: 'Все общие реакции',
  COMPARE_NO_SHARED: 'Совпадающих реакций нет.',
  COMPARE_SAME_WORD: 'Выберите два разных стимула.',
  COMPARE_NO_INTRA: 'Выбранное слово отсутствует среди стимулов; выберите стимул из списка.',
  DICTIONARY_SORT_LABEL: 'Сортировка',
  DICTIONARY_SORT_FREQ: 'По частоте',
  DICTIONARY_SORT_ALPHA: 'По алфавиту',
  NETWORK_FULL_IN: 'Все стимулы, вызвавшие это слово — демонстрационная выборка',
  NETWORK_FULL_OUT: 'Все реакции на это слово',
  DEMO_SAMPLE_NOTE: 'Показатели демонстрационной выборки: обратные связи рассчитаны только по статьям этой демоверсии, а не по полному корпусу.',
  NETWORK_TABLE_WORD: 'Слово',
  NETWORK_TABLE_FREQ: 'Частота'
};
// Simple interpolation lets you edit explanatory text with {placeholders} in labels.js.
const label = (key, vars={}) => String(T[key] ?? FALLBACK_LABELS[key] ?? key).replace(/\{([a-z]+)\}/g, (_match,name)=>String(vars[name] ?? ''));
function applyInterfaceLabels() {
  for(const node of document.querySelectorAll('[data-label]')) node.textContent=label(node.dataset.label);
  for(const node of document.querySelectorAll('[data-placeholder]')) node.setAttribute('placeholder',label(node.dataset.placeholder));
  for(const node of document.querySelectorAll('[data-aria-label]')) node.setAttribute('aria-label',label(node.dataset.ariaLabel));
  for(const node of document.querySelectorAll('[data-content-label]')) node.setAttribute('content',label(node.dataset.contentLabel));
}

const LANGS = {ru:T.LANG_RU,be:T.LANG_BE,bg:T.LANG_BG,uk:T.LANG_UK};
const LANG_ORDER = Object.keys(LANGS);
const PRESET = {ru:'СЧАСТЬЕ',be:'ШЧАСЦЕ',bg:'ЩАСТИЕ',uk:'ЩАСТЯ'};
const DISPLAY_LIMIT = 25;
const byId = id => document.getElementById(id);
const norm = value => String(value ?? '').normalize('NFC').trim().toLocaleLowerCase();
// Language-specific alphabetical order, matching the local SAS Explorer.
// This also handles Ё, Ў, І, Ї, Є, Ґ and the Bulgarian Ъ/Ь sequence.
const ALPHABETS = {
  ru:'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ',
  be:'АБВГДЕЁЖЗІЙКЛМНОПРСТУЎФХЦЧШЫЬЭЮЯ',
  bg:'АБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЬЮЯ',
  uk:'АБВГҐДЕЄЖЗИІЇЙКЛМНОПРСТУФХЦЧШЩЬЮЯ'
};
const ALPHABET_RANKS = Object.fromEntries(
  Object.entries(ALPHABETS).map(([lang, letters]) =>
    [lang, new Map(Array.from(letters.toLowerCase(), (ch, i) => [ch, i]))])
);
const SORT_ALIASES = {be:{'и':'і','щ':'шч','ъ':'ь'}};
function alphabetKey(value, lang) {
  const ranks=ALPHABET_RANKS[lang], aliases=SORT_ALIASES[lang]||{};
  const chars=[];
  const name=norm(value);
  for(const ch of name){
    for(const letter of aliases[ch]||ch){
      const rank=ranks.get(letter);
      if(rank!==undefined) chars.push(rank);
      else if(/\p{L}/u.test(letter)) chars.push(256+letter.codePointAt(0));
    }
  }
  return {chars,name};
}
function compareAlphabetKeys(a,b){
  const aa=a.chars,bb=b.chars;
  for(let i=0;i<Math.min(aa.length,bb.length);i++){
    if(aa[i]!==bb[i])return aa[i]-bb[i];
  }
  return aa.length-bb.length || (a.name<b.name?-1:a.name>b.name?1:0);
}
const nf = new Intl.NumberFormat('ru-RU');
const fmt = n => nf.format(n);
const cache = new Map();
const reverseCache = new Map();
const state = {view:'dictionary',lang:'ru',term:'', selected:null, loaded:DISPLAY_LIMIT, filter:'', netIn:12, netOut:12, compare:{...PRESET}, compareLimit:8, compareMode:'inter', intraSecond:{}, dictionarySort:{direct:'freq',reverse:'freq'}, manifest:null};
let renderSeq = 0;
let suggestions = [];
let suggestionIndex = -1;

function el(tag, attrs={}, ...children) {
  const node=document.createElement(tag);
  for(const [key,value] of Object.entries(attrs)) {
    if(value===undefined||value===null) continue;
    if(key==='class') node.className=value;
    else if(key==='text') node.textContent=value;
    else if(key==='title') node.title=value;
    else if(key==='value') node.value=value;
    else node.setAttribute(key,String(value));
  }
  for(const child of children) {
    if(child===undefined||child===null) continue;
    node.append(typeof child==='string' ? document.createTextNode(child) : child);
  }
  return node;
}
function clear(node) {node.replaceChildren();}
function empty(message,detail='') {return el('div',{class:'empty-state'},el('div',{},el('strong',{text:message}),detail));}
async function getData(lang) {
  if(cache.has(lang)) return cache.get(lang);
  const promise=fetch(`./data/${lang}.json`).then(resp=>{
    if(!resp.ok) throw new Error(label('ERROR_JSON_FETCH',{lang,status:resp.status}));
    return resp.json();
  }).then(data=>{
    if(!Array.isArray(data.articles)) throw new Error(T.ERROR_DATA_FORMAT);
    const articles=data.articles.map(([id,stimulus,pairs])=>({id,stimulus,pairs, key:norm(stimulus),sortKey:alphabetKey(stimulus,lang)}));
    // Sort once when loading each language, not on every dropdown change.
    articles.sort((a,b)=>compareAlphabetKeys(a.sortKey,b.sortKey));
    return {articles,exact:new Map(articles.map(a=>[a.key,a]))};
  }).catch(err=>{cache.delete(lang);throw err;});
  cache.set(lang,promise);
  return promise;
}
function getArticle(data,term) {
  if(!term) return null;
  return data.exact.get(norm(term)) || data.articles.find(a=>a.key.includes(norm(term))) || null;
}
function getDefault(data,lang) {return getArticle(data,PRESET[lang]) || getArticle(data,'БАБУШКА') || data.articles[0] || null;}
function directTerms(data,query) {
  const q=norm(query); const words=data.articles;
  if(!q) return words.slice(0,9).map(a=>a.stimulus);
  return words.filter(a=>a.key.startsWith(q)).concat(words.filter(a=>!a.key.startsWith(q)&&a.key.includes(q))).slice(0,9).map(a=>a.stimulus);
}
function getReverse(data,lang) {
  if(reverseCache.has(lang)) return reverseCache.get(lang);
  const map=new Map();
  for (const article of data.articles) for (const [react,freq] of article.pairs) {
    const key=norm(react);
    if(!map.has(key)) map.set(key,{term:react,items:[]});
    map.get(key).items.push([article.stimulus,freq,article.id]);
  }
  for(const info of map.values()) info.items.sort((a,b)=>b[1]-a[1]||compareAlphabetKeys(alphabetKey(a[0],lang),alphabetKey(b[0],lang)));
  reverseCache.set(lang,map); return map;
}
function reverseTerms(map,query) {
  const q=norm(query);
  if(!q) return [];
  const starts=[], includes=[];
  for(const [key,item] of map) {
    if(key.startsWith(q)) {starts.push(item.term); if(starts.length>=9) break;}
    else if(key.includes(q)&&includes.length<9) includes.push(item.term);
  }
  return starts.concat(includes).slice(0,9);
}
function getReverseResult(map,term) {
  const key=norm(term);if(!key) return null;
  if(map.has(key)) return map.get(key);
  // Don't select an arbitrary 'contains' match; dropdown offers explicit candidates.
  return null;
}
function metrics(pairs) {
  return {distinct:pairs.length, total:pairs.reduce((s,p)=>s+p[1],0),single:pairs.reduce((s,p)=>s+(p[1]===1),0)};
}
function escapeCsv(cell) {return '"'+String(cell).replaceAll('"','""')+'"';}
function downloadFile(filename,body,type) {
  const blob=new Blob([body],{type});const url=URL.createObjectURL(blob);
  const a=el('a',{href:url,download:filename});document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
function updateURL() {
  const p=new URLSearchParams({view:state.view,lang:state.lang});
  if(state.term) p.set('term',state.term);
  history.replaceState(null,'','#'+p.toString());
}
function restoreURL() {
  const p=new URLSearchParams(location.hash.replace(/^#/,''));
  const view=p.get('view');const lang=p.get('lang');
  if(['dictionary','compare','network','about'].includes(view)) state.view=view;
  if(lang in LANGS) state.lang=lang;
  if(p.get('term')) state.term=p.get('term').slice(0,200);
}
function showView(view,{fromUser=false}={}) {
  if(!['dictionary','compare','network','about'].includes(view))return;
  state.view=view;
  if(view!=='dictionary') ++renderSeq; // avoid stale async dictionary updates
  for(const name of ['dictionary','compare','network','about']) byId('view-'+name).hidden=name!==view;
  document.querySelectorAll('.nav-link').forEach(button=>{
    const active=button.dataset.view===view;
    button.classList.toggle('is-active',active);
    if(active)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');
  });
  if(fromUser) {
    updateURL();
    if(window.innerWidth<=710) window.scrollTo({top:0,behavior:'smooth'});
  }
  if(view==='dictionary') renderDictionary();
  if(view==='compare') renderCompare();
  if(view==='network') renderNetwork();
  if(view==='about') renderAbout();
}
// The “About” page is authored as plain Markdown. A small built-in renderer
// handles paragraphs, simple lists, headings, links and bold text without
// importing external scripts or interpreting arbitrary HTML from the file.
function appendAboutInline(parent, source) {
  const pattern=/\*\*([^*\n]+)\*\*|\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g;
  let pos=0, match;
  while((match=pattern.exec(source))!==null){
    if(match.index>pos) parent.append(document.createTextNode(source.slice(pos,match.index)));
    if(match[1]!==undefined) parent.append(el('strong',{text:match[1]}));
    else if(match[2]!==undefined) {
      try {
        const url=new URL(match[3]);
        if(['http:','https:'].includes(url.protocol)) parent.append(el('a',{href:url.href,target:'_blank',rel:'noopener noreferrer',text:match[2]}));
        else parent.append(document.createTextNode(match[0]));
      } catch { parent.append(document.createTextNode(match[0])); }
    }
    pos=pattern.lastIndex;
  }
  if(pos<source.length) parent.append(document.createTextNode(source.slice(pos)));
}
function renderAboutMarkdown(text) {
  const container=byId('about-content');
  clear(container);
  const blocks=String(text).replace(/\r\n?/g,'\n').trim().split(/\n[\t ]*\n+/).filter(Boolean);
  for(const block of blocks){
    const lines=block.split('\n').map(s=>s.trim()).filter(Boolean);
    if(!lines.length)continue;
    if(lines.every(line=>/^[-*]\s+/.test(line))){
      const list=el('ul');
      for(const line of lines){const li=el('li');appendAboutInline(li,line.replace(/^[-*]\s+/,''));list.append(li);}
      container.append(list);
    } else if(lines.length===1 && /^#{1,3}\s+/.test(lines[0])) {
      const paragraph=el('p');appendAboutInline(paragraph,'**'+lines[0].replace(/^#{1,3}\s+/,'')+'**');container.append(paragraph);
    } else {
      const paragraph=el('p');appendAboutInline(paragraph,lines.join(' '));container.append(paragraph);
    }
  }
}
async function renderAbout(){
  const container=byId('about-content');
  // Reuse loaded text during this visit. A browser refresh loads the updated file.
  if(container.dataset.loaded==='true')return;
  try {
    const response=await fetch('./content/about.md');
    if(!response.ok)throw new Error(`HTTP ${response.status}`);
    const contents=await response.text();
    renderAboutMarkdown(contents);
    container.dataset.loaded='true';
  } catch(error) {
    // Keep an informative fallback if someone forgets to copy content/about.md.
    clear(container);
    container.append(el('p',{text:label('ABOUT_INTRO')}),el('p',{text:label('ABOUT_METHOD')}),
      el('p',{text:`${label('ABOUT_SOURCE_LABEL')} ${label('ABOUT_SOURCE_CITATION')}`}));
    console.warn('Не удалось загрузить content/about.md:',error);
  }
}

// One shared focus is used by dictionary, comparison and network.
// A reaction without a corresponding stimulus remains searchable in dictionary/network;
// comparison displays that the stimulus is absent, never invents a translation.
function focusWord(word,{lang=state.lang,view=state.view,pushNetworkHistory=true}={}){
  const term=String(word||'').trim();if(!term)return;
  if(view==='network'&&pushNetworkHistory&&state.term&&norm(state.term)!==norm(term)){
    net.history.push(state.term);if(net.history.length>30)net.history.shift();
  }
  state.lang=lang;state.term=term;state.loaded=DISPLAY_LIMIT;state.filter='';state.selected=null;
  byId('term-search').value=term;
  byId('network-focus').value=term;
  hideSuggest();showView(view,{fromUser:true});updateURL();
}
function chooseTerm(term){focusWord(term,{view:'dictionary'});}
async function populateDictionaryStimuli(data){
  const select=byId('dictionary-stimulus-select');
  select.replaceChildren(el('option',{value:'',text:T.STIMULUS_PICK}));
  for(const a of data.articles)select.append(el('option',{value:a.stimulus,text:a.stimulus}));
  select.value=data.exact.has(norm(state.term)) ? data.exact.get(norm(state.term)).stimulus : '';
}
// Keep sorting independent for the direct and reverse article tables.
// Panels are recreated when the chosen word changes; both preferences persist.
function makeDictionaryPanel(result){
  const wrapper=el('div',{class:'dictionary-panel'});
  wrapper.append(el('div',{class:'dictionary-direction',text:result.reverse?T.DIRECTION_IN:T.DIRECTION_OUT}));
  if(result.reverse) wrapper.append(el('p',{class:'demo-sample-note',text:label('DEMO_SAMPLE_NOTE')}));
  const m=metrics(result.pairs);
  const head=el('div',{class:'article-head'},el('h3',{text:result.name}),el('div',{class:'article-actions'}));
  const actions=head.querySelector('.article-actions');
  const csv=el('button',{class:'button-secondary',type:'button',text:T.DOWNLOAD_CSV});
  csv.addEventListener('click',()=>{
    const heading=[T.CSV_HEADER_STIMULUS,T.CSV_HEADER_REACTION,T.CSV_HEADER_FREQUENCY];
    const rows=result.pairs.map(([word,freq])=>result.reverse?[word,result.name,freq]:[result.name,word,freq]);
    const lines=[heading,...rows].map(r=>r.map(escapeCsv).join(';'));
    downloadFile(`sas_${state.lang}_${result.reverse?'reverse':'direct'}_${result.id||'term'}.csv`,'\uFEFF'+lines.join('\r\n')+'\r\n','text/csv;charset=utf-8');
  });actions.append(csv);
  const netButton=el('button',{class:'button-secondary',type:'button',text:T.SHOW_NETWORK});
  netButton.addEventListener('click',()=>focusWord(result.name,{view:'network'}));actions.append(netButton);
  if(!result.reverse){
    const compareButton=el('button',{class:'button-secondary',type:'button',text:T.COMPARE_LANGUAGES});
    compareButton.addEventListener('click',()=>focusWord(result.name,{view:'compare'}));actions.append(compareButton);
  }
  wrapper.append(head);
  const stats=el('div',{class:'metrics'});
  const labels=result.reverse?[T.METRIC_STIMULI,T.METRIC_TOTAL,T.METRIC_SINGLE_LINKS]:[T.METRIC_DISTINCT,T.METRIC_TOTAL,T.METRIC_SINGLE_REACTIONS];
  [m.distinct,m.total,m.single].forEach((value,i)=>stats.append(el('div',{},el('span',{class:'metric-label',text:labels[i]}),el('strong',{class:'metric-value',text:fmt(value)}))));
  wrapper.append(stats);
  const sortSelect=el('select',{class:'dictionary-sort-select','aria-label':label('DICTIONARY_SORT_LABEL')},
    el('option',{value:'freq',text:label('DICTIONARY_SORT_FREQ')}),
    el('option',{value:'alpha',text:label('DICTIONARY_SORT_ALPHA')}));
  const sortDirection=result.reverse?'reverse':'direct';
  sortSelect.value=state.dictionarySort[sortDirection];
  const tableHead=el('div',{class:'list-header'},
    el('label',{class:'dictionary-sort'},el('span',{text:label('DICTIONARY_SORT_LABEL')}),sortSelect),
    el('input',{class:'result-filter',type:'search',placeholder:result.reverse?T.FILTER_STIMULI:T.FILTER_REACTIONS,'aria-label':result.reverse?T.FILTER_STIMULI_ARIA:T.FILTER_REACTIONS_ARIA}));
  const table=el('table',{class:'response-table'},el('thead',{},el('tr',{},el('th',{text:result.reverse?T.TABLE_STIMULUS:T.TABLE_REACTION}),el('th',{text:T.TABLE_RELATIVE_FREQ}),el('th',{text:T.TABLE_FREQUENCY}))),el('tbody'));
  const more=el('button',{class:'show-more',type:'button',text:T.SHOW_MORE});
  let loaded=DISPLAY_LIMIT,filter='';
  const max=Math.max(1,...result.pairs.map(p=>p[1]));
  function paintRows(){
    const tbody=table.querySelector('tbody');clear(tbody);
    const rows=result.pairs.filter(p=>norm(p[0]).includes(norm(filter)));
    // Sort only the current article: keep the original exported data untouched.
    if(state.dictionarySort[sortDirection]==='alpha')rows.sort((a,b)=>compareAlphabetKeys(alphabetKey(a[0],state.lang),alphabetKey(b[0],state.lang)));
    else rows.sort((a,b)=>b[1]-a[1]||compareAlphabetKeys(alphabetKey(a[0],state.lang),alphabetKey(b[0],state.lang)));
    for(const [word,freq] of rows.slice(0,loaded)){
      const button=el('button',{class:'reaction-button',type:'button',title:T.OPEN_WORD_LINKS,text:word});
      button.addEventListener('click',()=>chooseTerm(word));
      tbody.append(el('tr',{},el('td',{},button),el('td',{},el('span',{class:'frequency-track'},el('i',{style:`width:${Math.max(1,freq/max*100).toFixed(2)}%`,'aria-hidden':'true'}))),el('td',{class:'frequency-number',text:fmt(freq)})));
    }
    more.hidden=rows.length<=loaded;
    if(!rows.length)tbody.append(el('tr',{},el('td',{colspan:'3',text:T.NO_FILTER_MATCHES})));
  }
  tableHead.querySelector('input').addEventListener('input',e=>{filter=e.target.value;loaded=DISPLAY_LIMIT;paintRows();});
  sortSelect.addEventListener('change',()=>{
    state.dictionarySort[sortDirection]=sortSelect.value;
    loaded=DISPLAY_LIMIT;
    paintRows(); // Repaint only the table belonging to this control.
  });
  more.addEventListener('click',()=>{loaded+=DISPLAY_LIMIT;paintRows();});
  wrapper.append(tableHead,table,more);paintRows();return wrapper;
}
async function renderDictionary(){
  const seq=++renderSeq,target=byId('dictionary-result');clear(target);
  target.append(el('div',{class:'state-loading',text:T.LOAD_DATA}));
  byId('language').value=state.lang;
  byId('term-search').placeholder=T.WORD_ENTER_ANY;
  try{
    const data=await getData(state.lang);
    if(seq!==renderSeq||state.view!=='dictionary')return;
    populateDictionaryStimuli(data);
    if(!state.term){state.term=getDefault(data,state.lang)?.stimulus||'';updateURL();}
    byId('term-search').value=state.term;
    const direct=data.exact.get(norm(state.term));
    const reverse=getReverse(data,state.lang).get(norm(state.term));
    clear(target);
    if(!direct&&!reverse){target.append(empty(T.WORD_NOT_FOUND,T.WORD_NOT_FOUND_DETAIL));return;}
    if(direct)target.append(makeDictionaryPanel({name:direct.stimulus,id:direct.id,pairs:direct.pairs,reverse:false}));
    if(reverse)target.append(makeDictionaryPanel({name:reverse.term,id:null,pairs:reverse.items.map(x=>[x[0],x[1]]),reverse:true}));
  }catch(err){if(seq!==renderSeq||state.view!=='dictionary')return;clear(target);target.append(empty(T.DICTIONARY_LOAD_FAILED,err.message));}
}
function hideSuggest(){byId('suggestions').hidden=true;clear(byId('suggestions'));suggestions=[];suggestionIndex=-1;}
let suggestTimer;
async function suggest(){
  const lang=state.lang,query=byId('term-search').value;
  if(!query.trim()){hideSuggest();return;}
  const data=await getData(lang);
  if(lang!==state.lang||query!==byId('term-search').value)return;
  const reverse=getReverse(data,lang),all=new Map();
  for(const word of directTerms(data,query))all.set(norm(word),word);
  for(const word of reverseTerms(reverse,query))if(!all.has(norm(word)))all.set(norm(word),word);
  const q=norm(query);
  suggestions=[...all.values()].sort((a,b)=>{
    const score=s=>(norm(s)===q?0:norm(s).startsWith(q)?1:2);
    return score(a)-score(b)||compareAlphabetKeys(alphabetKey(a,lang),alphabetKey(b,lang));
  }).slice(0,12);
  suggestionIndex=-1;
  const list=byId('suggestions');clear(list);
  for(const term of suggestions){
    const b=el('button',{type:'button',role:'option','aria-selected':'false',text:term});
    b.addEventListener('mousedown',e=>e.preventDefault());
    b.addEventListener('click',()=>chooseTerm(term));list.append(b);
  }
  list.hidden=!suggestions.length;
}
function keySuggest(e){
  const list=byId('suggestions');
  if(e.key==='Escape'){hideSuggest();return;}
  if(e.key==='ArrowDown'&&suggestions.length){e.preventDefault();suggestionIndex=(suggestionIndex+1)%suggestions.length;}
  else if(e.key==='ArrowUp'&&suggestions.length){e.preventDefault();suggestionIndex=(suggestionIndex-1+suggestions.length)%suggestions.length;}
  else if(e.key==='Enter'){e.preventDefault();chooseTerm(suggestions[suggestionIndex>=0?suggestionIndex:0]||byId('term-search').value);return;}
  else return;
  [...list.children].forEach((b,i)=>{b.setAttribute('aria-selected',String(i===suggestionIndex));b.style.background=i===suggestionIndex?'#edf4ed':'';});
}

// Авторская таблица сопоставления стимулов; не выводим эквивалентность из
// номеров статей: они различаются между языками и содержат дополнительные слова.
let compareMapPromise=null;
let compareGroupId=null;
let compareSourceKey=null;
function getCompareMap(){
  if(compareMapPromise)return compareMapPromise;
  compareMapPromise=fetch('./data/stimulus_map.json').then(response=>{
    if(!response.ok)throw new Error(label('ERROR_MAP_FETCH',{status:response.status}));
    return response.json();
  }).then(data=>{
    if(!Array.isArray(data.groups)||!data.groups.length)throw new Error(T.ERROR_MAP_FORMAT);
    const index=new Map();
    for(let i=0;i<data.groups.length;i++){
      const group=data.groups[i];
      for(const lang of LANG_ORDER){
        for(const stimulus of group[lang]||[]){
          const key=`${lang}:${norm(stimulus)}`;
          if(!index.has(key))index.set(key,[]);
          index.get(key).push(i);
        }
      }
    }
    return {groups:data.groups,index};
  }).catch(err=>{compareMapPromise=null;throw err;});
  return compareMapPromise;
}
function pickEquivalent(group,fromLang,selected,toLang){
  const choices=group[toLang]||[];
  if(!choices.length)return '';
  const source=group[fromLang]||[];
  const variant=source.findIndex(word=>norm(word)===norm(selected));
  // При двух вариантах любви: КАХАННЕ соответствует КОХАННЯ,
  // ЛЮБОЎ — ЛЮБОВ; в остальных случаях берём первый вариант.
  return choices[variant>=0&&variant<choices.length?variant:0];
}
function setCompareGroup(map,fromLang,stimulus){
  const ids=map.index.get(`${fromLang}:${norm(stimulus)}`)||[];
  compareSourceKey=`${fromLang}:${norm(stimulus)}`;
  if(!ids.length){
    // Не подставлять произвольные похожие написания при отсутствии соответствия.
    compareGroupId=null;
    for(const lang of LANG_ORDER)state.compare[lang]=lang===fromLang?stimulus:'';
    return;
  }
  // Для омонимичных стимулов (например, болгарского ЖЕНА) сохраняем
  // ранее выбранное понятие, если оно содержит тот же стимул.
  const id=ids.includes(compareGroupId)?compareGroupId:ids[0];
  compareGroupId=id;
  const group=map.groups[id];
  for(const lang of LANG_ORDER){
    state.compare[lang]=lang===fromLang?stimulus:pickEquivalent(group,fromLang,stimulus,lang);
  }
}

function fieldMap(article){
  // Whole-response comparison, as in the original Streamlit tool.
  // Do not split punctuation-delimited expressions or merge different spellings.
  const result=new Map();
  if(!article)return result;
  for(const [text,frequency] of article.pairs){
    const f=Number(frequency)||0;
    if(f>0)result.set(text,(result.get(text)||0)+f);
  }
  return result;
}
function makeIntraChart(shared,firstName,secondName){
  const section=el('section',{class:'intra-section'},el('div',{class:'intra-section-heading',text:label('COMPARE_SHARED_CHART')}));
  const scale=Math.max(1,...shared.flatMap(x=>[x.left,x.right]));
  const chart=el('div',{class:'intra-chart'});
  for(const item of shared.slice(0,20)){
    const row=el('div',{class:'intra-chart-row'});
    row.append(el('span',{class:'intra-chart-word',title:item.name,text:item.name}));
    const bars=el('div',{class:'intra-chart-bars'});
    for(const [n,kind,title] of [[item.left,'first',firstName],[item.right,'second',secondName]]){
      bars.append(el('div',{class:'intra-bar-row',title:`${title}: ${fmt(n)}`},
        el('span',{class:`intra-bar-track ${kind}`},el('i',{style:`width:${(100*n/scale).toFixed(2)}%`})),
        el('span',{class:'intra-bar-value',text:fmt(n)})));
    }
    row.append(bars);chart.append(row);
  }
  section.append(chart);return section;
}
async function renderIntraCompare(seq){
  const target=byId('intra-result');clear(target);
  target.append(el('div',{class:'state-loading',text:T.LOAD_DATA}));
  try{
    const lang=state.lang,data=await getData(lang);
    if(seq!==compareRenderSeq||state.view!=='compare'||state.compareMode!=='intra')return;
    byId('intra-language').value=lang;
    const firstSelect=byId('intra-first'),secondSelect=byId('intra-second');
    const first=data.exact.get(norm(state.term))||null;
    const firstName=first?.stimulus||'';
    let secondName=state.intraSecond[lang]||'';
    if(!data.exact.has(norm(secondName)) || norm(secondName)===norm(firstName)){
      const suggestions=norm(firstName)==='друг'?['ВРАГ','РАДОСТЬ']:
        norm(firstName)==='враг'?['ДРУГ','РАДОСТЬ']:['РАДОСТЬ','ДРУГ','ВРАГ'];
      secondName=(suggestions.map(s=>data.exact.get(norm(s))).find(a=>a&&a.key!==norm(firstName))||
        data.articles.find(a=>a.key!==norm(firstName)))?.stimulus||'';
    }
    state.intraSecond[lang]=secondName;
    const fillSelect=(select,value)=>{
      clear(select);
      select.append(el('option',{value:'',text:T.STIMULUS_PICK}));
      for(const item of data.articles)select.append(el('option',{value:item.stimulus,text:item.stimulus}));
      select.value=value;
    };
    fillSelect(firstSelect,firstName);fillSelect(secondSelect,secondName);
    if(!first){clear(target);target.append(empty(label('COMPARE_NO_INTRA')));return;}
    const second=data.exact.get(norm(secondName));
    if(!second || first.key===second.key){clear(target);target.append(empty(label('COMPARE_SAME_WORD')));return;}
    const af=fieldMap(first),bf=fieldMap(second);
    const shared=[];
    for(const [name,count] of af){if(bf.has(name))shared.push({name,left:count,right:bf.get(name),total:count+bf.get(name)});}
    shared.sort((a,b)=>b.total-a.total||compareAlphabetKeys(alphabetKey(a.name,lang),alphabetKey(b.name,lang)));
    const union=af.size+bf.size-shared.length;
    const jaccard=union?shared.length/union:0;
    clear(target);
    const stats=el('div',{class:'intra-metrics'},
      el('div',{},el('span',{text:`${first.stimulus} · ${label('COMPARE_FIELD_SIZE')}`}),el('strong',{text:fmt(af.size)})),
      el('div',{},el('span',{text:`${second.stimulus} · ${label('COMPARE_FIELD_SIZE')}`}),el('strong',{text:fmt(bf.size)})),
      el('div',{},el('span',{text:label('COMPARE_COMMON')}),el('strong',{text:fmt(shared.length)})),
      el('div',{},el('span',{text:label('COMPARE_JACCARD')}),el('strong',{text:`${(100*jaccard).toFixed(2).replace('.',',')} %`})));
    target.append(stats);
    if(!shared.length){target.append(empty(label('COMPARE_NO_SHARED')));return;}
    target.append(el('div',{class:'intra-legend'},
      el('span',{},el('i',{class:'intra-legend-first'}),first.stimulus),
      el('span',{},el('i',{class:'intra-legend-second'}),second.stimulus)));
    target.append(makeIntraChart(shared,first.stimulus,second.stimulus));
    const section=el('section',{class:'intra-section'},el('div',{class:'intra-section-heading',text:`${label('COMPARE_SHARED_TABLE')} (${fmt(shared.length)})`}));
    const table=el('table',{class:'intra-table'},
      el('thead',{},el('tr',{},el('th',{text:T.TABLE_REACTION}),el('th',{text:first.stimulus}),el('th',{text:second.stimulus}))),
      el('tbody'));
    const tbody=table.querySelector('tbody');
    for(const item of shared){tbody.append(el('tr',{},el('td',{text:item.name}),el('td',{text:fmt(item.left)}),el('td',{text:fmt(item.right)})));}
    section.append(el('div',{class:'intra-table-scroll'},table));target.append(section);
  }catch(err){
    if(seq!==compareRenderSeq||state.view!=='compare')return;
    clear(target);target.append(empty(T.COMPARE_LOAD_FAILED,err.message));
  }
}
let compareRenderSeq=0;
async function renderCompare(){
  const seq=++compareRenderSeq;
  const intra=state.compareMode==='intra';
  byId('compare-mode').value=state.compareMode;
  byId('compare-limit-control').hidden=intra;
  byId('compare-focus').hidden=intra;
  byId('intra-controls').hidden=!intra;
  byId('intra-result').hidden=!intra;
  byId('compare-grid').hidden=intra;
  if(intra){await renderIntraCompare(seq);return;}
  const target=byId('compare-grid');clear(target);
  target.append(el('div',{class:'state-loading',text:T.COMPARE_LOADING}));
  try {
    const [ru,be,bg,uk,map]=await Promise.all([...LANG_ORDER.map(getData),getCompareMap()]);
    if(seq!==compareRenderSeq||state.view!=='compare')return;
    const all=[ru,be,bg,uk];
    // Применяем установленный групповой выбор или начальные значения из PRESET.
    const source=`${state.lang}:${norm(state.term||PRESET[state.lang])}`;
    if(source!==compareSourceKey)setCompareGroup(map,state.lang,state.term||PRESET[state.lang]);
    byId('compare-focus').textContent=compareGroupId===null?label('COMPARE_NO_EQ_TERM',{term:state.term}):'';
    clear(target);
    for(let i=0;i<LANG_ORDER.length;i++){
      const lang=LANG_ORDER[i],data=all[i];
      const current=data.exact.get(norm(state.compare[lang]))||null;
      const card=el('div',{class:`compare-card lang-${lang}`});
      const top=el('div',{class:'compare-top'},
        el('div',{class:'lang-label'},el('span',{class:'lang-dot'}),LANGS[lang]),
        el('span',{class:'card-kicker',text:lang.toUpperCase()}));
      const sel=el('select',{class:'compare-select','aria-label':label('COMPARE_SELECT_STIMULUS_ARIA',{language:LANGS[lang]})});
      sel.append(el('option',{value:'',text:T.COMPARE_NO_EQ_OPTION}));
      for(const article of data.articles){
        const op=el('option',{value:article.stimulus,text:article.stimulus});
        if(current&&article.stimulus===current.stimulus)op.selected=true;
        sel.append(op);
      }
      sel.value=current?.stimulus||'';
      sel.addEventListener('change',()=>{
        if(!sel.value)return;
        state.lang=lang;state.term=sel.value;
        setCompareGroup(map,lang,sel.value);
        updateURL();renderCompare();
      });
      card.append(top,sel);
      if(!current){
        card.append(el('div',{class:'compare-unavailable',text:T.COMPARE_NO_EQ_IN_LANG}));
        target.append(card);
        continue;
      }
      const m=metrics(current.pairs);
      const meta=el('div',{class:'compare-meta'},
        el('span',{},el('strong',{text:fmt(m.distinct)}),T.COMPARE_COUNT_REACTIONS),
        el('span',{},el('strong',{text:fmt(m.total)}),T.COMPARE_COUNT_FREQUENCIES),
        el('span',{},el('strong',{text:fmt(m.single)}),T.COMPARE_COUNT_SINGLES));
      const rows=el('div',{class:state.compareLimit==='all'?'compare-rows compare-rows-all':'compare-rows'});
      const max=current.pairs[0]?.[1]||1;
      for(const [name,freq] of current.pairs.slice(0,state.compareLimit==='all'?undefined:state.compareLimit)){
        rows.append(el('div',{class:'compare-row'},
          el('span',{class:'reaction',title:name,text:name}),
          el('span',{class:'bar'},el('i',{style:`width:${freq/max*100}%`,'aria-hidden':'true'})),
          el('span',{class:'n',text:fmt(freq)})));
      }
      card.append(el('h3',{class:'compare-title',text:current.stimulus}),meta,rows);
      target.append(card);
    }
  }catch(err){
    if(seq!==compareRenderSeq||state.view!=='compare')return;
    clear(target);target.append(empty(T.COMPARE_LOAD_FAILED,err.message));
  }
}

function svgEl(tag,attrs={},text=''){
  const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
  for(const [key,value] of Object.entries(attrs))node.setAttribute(key,String(value));
  if(text)node.textContent=text;
  return node;
}
const net={model:null, svg:null, viewport:null, nodes:new Map(), edges:[], scale:1, px:0, py:0,
           width:1000,height:600, pointer:null, hovered:null, history:[], seq:0};
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const abbrev=(word,max=29)=>[...word].length>max?[...word].slice(0,max-1).join('')+'…':word;
function networkFocus(word,{push=true}={}){
  const term=String(word||'').trim();if(!term)return;
  focusWord(term,{view:'network',pushNetworkHistory:push});
}
function networkZoom(nextScale,atX=net.width/2,atY=net.height/2){
  const scale=clamp(nextScale,0.22,4);
  const wx=(atX-net.width/2-net.px)/net.scale;
  const wy=(atY-net.height/2-net.py)/net.scale;
  net.px=atX-net.width/2-wx*scale;
  net.py=atY-net.height/2-wy*scale;
  net.scale=scale;
  updateViewport();
}
function updateViewport(){
  if(net.viewport)net.viewport.setAttribute('transform',`translate(${(net.width/2+net.px).toFixed(2)} ${(net.height/2+net.py).toFixed(2)}) scale(${net.scale.toFixed(5)})`);
}
function fitNetwork(){
  const data=net.model;if(!data)return;
  const el=byId('network-svg'); const box=el.getBoundingClientRect();
  net.width=Math.max(300,Math.round(box.width));net.height=Math.max(350,Math.round(box.height));
  el.setAttribute('viewBox',`0 0 ${net.width} ${net.height}`);
  let maxX=310,maxY=180;
  for(const node of data.nodes){
    const width=node.center?100:Math.min(180,[...node.word].length*7.4+18);
    maxX=Math.max(maxX,Math.abs(node.x)+node.r+width);
    maxY=Math.max(maxY,Math.abs(node.y)+node.r+18);
  }
  net.scale=clamp(Math.min((net.width-65)/(2*maxX),(net.height-68)/(2*maxY),1.16),.2,1.16);
  net.px=0;net.py=0;updateViewport();
}
function networkNeighbors(raw,field){
  const d=new Map();
  for(const item of raw){
    const name=String(item[0]);const key=norm(name);const freq=Number(item[1])||0;
    if(!key||freq<=0)continue;
    if(d.has(key))d.get(key).freq+=freq;
    else d.set(key,{word:name,key,freq});
  }
  return [...d.values()].sort((a,b)=>b.freq-a.freq||a.word.localeCompare(b.word,'ru'));
}
function placeSide(nodes,side){
  const n=nodes.length;if(!n)return;
  const cols=n>16?2:1;
  for(let i=0;i<n;i++){
    const col=i%cols,row=Math.floor(i/cols),count=Math.ceil((n-col)/cols);
    const dy=Math.min(53,520/Math.max(count-1,1));
    nodes[i].x=side*(285+col*198);
    nodes[i].y=(row-(count-1)/2)*dy+(col?13:0);
  }
}
function modelNetwork(focal,inbound,outbound){
  const nodes=[{id:'center',word:focal,center:true,side:0,r:25,x:0,y:0,freq:0}];
  const known=new Map([[norm(focal),nodes[0]]]);
  const edges=[],left=[],right=[];
  const max=Math.max(1,...inbound.map(x=>x.freq),...outbound.map(x=>x.freq));
  function collect(items,side){
    for(const entry of items){
      if(entry.key===norm(focal))continue;
      let node=known.get(entry.key);
      if(!node){
        node={id:'n'+nodes.length,word:entry.word,key:entry.key,side,r:clamp(10+Math.sqrt(entry.freq/max)*13,10,23),freq:entry.freq,x:0,y:0};
        nodes.push(node);known.set(entry.key,node);(side<0?left:right).push(node);
      }
      edges.push({from:side<0?node:nodes[0],to:side<0?nodes[0]:node,word:entry.word,freq:entry.freq,side,neighbor:node});
    }
  }
  collect(inbound,-1); collect(outbound,1);
  placeSide(left,-1);placeSide(right,1);
  return {nodes,edges,leftCount:inbound.length,rightCount:outbound.length};
}
function edgeGeometry(edge){
  const a=edge.from,b=edge.to,dx=b.x-a.x,dy=b.y-a.y,len=Math.max(1,Math.hypot(dx,dy));
  const nx=dx/len,ny=dy/len;
  const x1=a.x+nx*(a.r+1),y1=a.y+ny*(a.r+1);
  const x2=b.x-nx*(b.r+7),y2=b.y-ny*(b.r+7);
  const bend=(edge.side===-1?-1:1)*11;
  const mx=(x1+x2)/2-ny*bend,my=(y1+y2)/2+nx*bend;
  edge.path.setAttribute('d',`M${x1.toFixed(2)},${y1.toFixed(2)} Q${mx.toFixed(2)},${my.toFixed(2)} ${x2.toFixed(2)},${y2.toFixed(2)}`);
  const t=.52;
  const lx=(1-t)*(1-t)*x1+2*(1-t)*t*mx+t*t*x2;
  const ly=(1-t)*(1-t)*y1+2*(1-t)*t*my+t*t*y2;
  edge.label.setAttribute('transform',`translate(${lx.toFixed(2)} ${ly.toFixed(2)})`);
}
function paintNetworkPositions(){
  if(!net.model)return;
  for(const node of net.model.nodes)node.group?.setAttribute('transform',`translate(${node.x.toFixed(2)} ${node.y.toFixed(2)})`);
  for(const edge of net.model.edges)edgeGeometry(edge);
}
function hideNetworkTip(){byId('network-tooltip').hidden=true;}
function hoverNetwork(node,e){
  if(net.hovered!==node){
    net.hovered=node;
    if(net.model){
      for(const entry of net.model.nodes){
        entry.group?.classList.toggle('is-dim',!!node&&!entry.center&&entry!==node);
        entry.group?.classList.toggle('is-hover',entry===node);
      }
      for(const edge of net.model.edges)edge.group?.classList.toggle('is-dim',!!node&&!node.center&&edge.neighbor!==node);
    }
  }
  if(!node||!e){hideNetworkTip();return;}
  const tip=byId('network-tooltip');
  if(node.center){
    tip.replaceChildren(
      el('span',{class:'tt-head',text:node.word}),
      el('span',{class:'tt-detail',text:label('NETWORK_TOOLTIP_COUNTS',{incoming:net.model.leftCount,outgoing:net.model.rightCount})})
    );
  }else{
    const edges=net.model.edges.filter(edge=>edge.neighbor===node).sort((a,b)=>a.side-b.side);
    const reciprocal=edges.some(edge=>edge.side<0)&&edges.some(edge=>edge.side>0);
    const center=net.model.nodes[0].word;
    tip.replaceChildren(el('span',{class:'tt-head',text:reciprocal?`${node.word} ↔ ${center}`:node.word}));
    for(const edge of edges){
      tip.append(el('span',{class:'tt-detail',text:`${edge.from.word} → ${edge.to.word}: ${fmt(edge.freq)}`}));
    }
  }
  tip.hidden=false;
  const b=byId('network-stage').getBoundingClientRect();
  const x=e.clientX-b.left+13,y=e.clientY-b.top+13;
  tip.style.left=`${clamp(x,6,Math.max(6,b.width-tip.offsetWidth-6))}px`;
  tip.style.top=`${clamp(y,6,Math.max(6,b.height-tip.offsetHeight-6))}px`;
}
function paintNetwork(model){
  const svg=byId('network-svg');svg.replaceChildren();net.svg=svg;net.model=model;
  net.nodes=new Map(model.nodes.map(node=>[node.id,node]));
  const defs=svgEl('defs');
  const marker=svgEl('marker',{id:'net-arrowhead',viewBox:'0 0 10 10',refX:'8',refY:'5',markerWidth:'8',markerHeight:'8',orient:'auto-start-reverse',markerUnits:'userSpaceOnUse'});
  marker.append(svgEl('path',{d:'M1,1 L9,5 L1,9 z',fill:'#8da4b7'}));defs.append(marker);
  svg.append(defs);
  const viewport=svgEl('g',{class:'net-viewport'});net.viewport=viewport;
  const edgeLayer=svgEl('g',{class:'net-edges'}),nodeLayer=svgEl('g',{class:'net-nodes'});
  viewport.append(edgeLayer,nodeLayer);svg.append(viewport);
  for(const edge of model.edges){
    const group=svgEl('g',{class:'net-edge',opacity:'0.92'});
    const width=clamp(1.2+Math.log1p(edge.freq)*.64,1.2,4.6);
    const path=svgEl('path',{fill:'none',stroke:'#9cafbf','stroke-width':width,'stroke-linecap':'round','marker-end':'url(#net-arrowhead)'});
    const label=svgEl('g',{class:'net-freq'});
    const t=fmt(edge.freq),rw=19+t.length*7;
    label.append(svgEl('rect',{x:-rw/2,y:-10,width:rw,height:19,rx:4,fill:'#fff',opacity:'.96'}));
    label.append(svgEl('text',{'text-anchor':'middle',y:'3','font-family':'system-ui, sans-serif','font-size':'11',fill:'#566b79'},t));
    group.append(path,label);edgeLayer.append(group);
    edge.group=group;edge.path=path;edge.label=label;
  }
  for(const node of model.nodes){
    const group=svgEl('g',{class:'net-node',tabindex:'0',role:'button','data-net-id':node.id,'aria-label':node.center?node.word:label('NETWORK_OPEN_NODE_ARIA',{word:node.word})});
    const color=node.center?'#285eab':node.side===-1?'#4b95b0':'#df9468';
    group.append(svgEl('circle',{r:node.r,fill:color,stroke:node.center?'#173d73':'#fff','stroke-width':node.center?2.5:2,class:'net-main-circle'}));
    group.append(svgEl('circle',{r:node.r+8,class:'net-hit'}));
    const text=svgEl('text',{x:node.center?0:node.side<0?-node.r-9:node.r+9,
      y:node.center?-node.r-14:4,'text-anchor':node.center?'middle':node.side<0?'end':'start',
      'font-family':'system-ui, sans-serif','font-size':node.center?'16':'12.5',
      'font-weight':node.center?'700':'400',fill:'#27343a'},abbrev(node.word,node.center?32:29));
    group.append(text);nodeLayer.append(group);node.group=group;
    group.append(svgEl('title',{},node.word));
  }
  paintNetworkPositions();fitNetwork();
  if(!model.edges.length){
    svg.append(svgEl('text',{x:net.width/2,y:net.height/2+90,'text-anchor':'middle',fill:'#67736e','font-size':13},T.NETWORK_NO_LINKS));
  }
}
function graphTarget(event){
  const group=event.target?.closest?.('.net-node');
  return group ? net.nodes.get(group.getAttribute('data-net-id'))||null : null;
}
function onGraphPointerDown(e){
  if(e.button!==0 && e.pointerType==='mouse')return;
  const node=graphTarget(e);net.pointer={id:e.pointerId,x:e.clientX,y:e.clientY,lastX:e.clientX,lastY:e.clientY,
    moved:0,node};
  net.svg.setPointerCapture(e.pointerId);
  net.svg.classList.add(node?'is-dragging':'is-panning');
  if(node){hideNetworkTip();hoverNetwork(null,null);}
}
function onGraphPointerMove(e){
  const p=net.pointer;
  if(p&&e.pointerId===p.id){
    const dx=e.clientX-p.lastX,dy=e.clientY-p.lastY;
    p.moved+=Math.hypot(dx,dy);p.lastX=e.clientX;p.lastY=e.clientY;
    if(p.node){p.node.x+=dx/net.scale;p.node.y+=dy/net.scale;paintNetworkPositions();}
    else{net.px+=dx;net.py+=dy;updateViewport();}
    return;
  }
  hoverNetwork(graphTarget(e),e);
}
function onGraphPointerUp(e){
  const p=net.pointer;if(!p||e.pointerId!==p.id)return;
  net.pointer=null;
  net.svg.classList.remove('is-dragging','is-panning');
  if(net.svg.hasPointerCapture(e.pointerId))net.svg.releasePointerCapture(e.pointerId);
  if(p.node&&p.moved<7&&!p.node.center)networkFocus(p.node.word);
}
function initGraphEvents(){
  const svg=byId('network-svg');
  svg.addEventListener('pointerdown',onGraphPointerDown);
  svg.addEventListener('pointermove',onGraphPointerMove);
  svg.addEventListener('pointerup',onGraphPointerUp);
  svg.addEventListener('pointercancel',e=>{net.pointer=null;svg.classList.remove('is-dragging','is-panning');});
  svg.addEventListener('pointerleave',()=>{if(!net.pointer)hoverNetwork(null,null);});
  svg.addEventListener('keydown',e=>{
    if(e.key!=='Enter'&&e.key!==' ')return;
    const node=graphTarget(e);if(!node||node.center)return;
    e.preventDefault();networkFocus(node.word);
  });
  svg.addEventListener('wheel',e=>{
    if(state.view!=='network')return;
    e.preventDefault();
    const box=svg.getBoundingClientRect();
    networkZoom(net.scale*(e.deltaY<0?1.13:1/1.13),e.clientX-box.left,e.clientY-box.top);
  },{passive:false});
  if('ResizeObserver'in window){new ResizeObserver(()=>{if(net.model&&state.view==='network')fitNetwork();}).observe(byId('network-stage'));}
}

function networkDetailBlock(title,items,lang){
  const details=el('details',{class:'network-detail'});
  const summary=el('summary',{text:`${title} (${fmt(items.length)})`});
  const content=el('div',{class:'network-detail-content'});
  details.append(summary,content);
  details.addEventListener('toggle',()=>{
    if(!details.open||content.childElementCount)return;
    if(!items.length){content.append(empty(T.NETWORK_NO_LINKS));return;}
    const table=el('table',{class:'network-detail-table'},
      el('thead',{},el('tr',{},el('th',{text:label('NETWORK_TABLE_WORD')}),el('th',{text:label('NETWORK_TABLE_FREQ')}))),el('tbody'));
    for(const item of [...items].sort((a,b)=>compareAlphabetKeys(alphabetKey(a.word,lang),alphabetKey(b.word,lang)))){
      const button=el('button',{class:'reaction-button',type:'button',text:item.word,title:T.OPEN_WORD_LINKS});
      button.addEventListener('click',()=>networkFocus(item.word));
      table.querySelector('tbody').append(el('tr',{},el('td',{},button),el('td',{text:fmt(item.freq)})));
    }
    content.append(table);
  });
  return details;
}
function paintNetworkDetails(incoming,outgoing,lang){
  const target=byId('network-details');clear(target);
  target.append(el('p',{class:'demo-sample-note',text:label('DEMO_SAMPLE_NOTE')}));
  target.append(networkDetailBlock(label('NETWORK_FULL_IN'),incoming,lang),
                networkDetailBlock(label('NETWORK_FULL_OUT'),outgoing,lang));
}
async function renderNetwork(){
  const seq=++net.seq;
  const input=byId('network-focus');
  byId('network-language-select').value=state.lang;
  byId('network-back').disabled=net.history.length===0;
  hideNetworkTip();
  try{
    const data=await getData(state.lang);
    if(seq!==net.seq||state.view!=='network')return;
    const desired=state.term||getDefault(data,state.lang)?.stimulus||'';
    const a=data.exact.get(norm(desired));
    const rev=getReverse(data,state.lang).get(norm(desired));
    const focus=a?.stimulus||rev?.term||desired;
    if(!state.term){state.term=focus;updateURL();}
    input.value=focus;
    const list=byId('network-terms');list.replaceChildren();
    const stimulusSelect=byId('network-stimulus-select');
    stimulusSelect.replaceChildren(el('option',{value:'',text:T.STIMULUS_PICK}));
    const sortedArticles=data.articles; // Already sorted for the chosen language by getData().
    for(const article of sortedArticles){
      list.append(el('option',{value:article.stimulus}));
      stimulusSelect.append(el('option',{value:article.stimulus,text:article.stimulus}));
    }
    stimulusSelect.value=a?.stimulus||'';
    const incoming=networkNeighbors((rev?.items||[]).map(([name,n])=>[name,n]));
    const outgoing=networkNeighbors(a?.pairs||[]);
    const inSlice=incoming.slice(0,state.netIn).filter(x=>x.key!==norm(focus));
    const outSlice=outgoing.slice(0,state.netOut).filter(x=>x.key!==norm(focus));
    paintNetwork(modelNetwork(focus,inSlice,outSlice));
    paintNetworkDetails(incoming,outgoing,state.lang);
  }catch(err){
    if(seq!==net.seq)return;
    const svg=byId('network-svg');svg.replaceChildren(svgEl('text',{x:25,y:50,fill:'#775c55'},err.message));
  }
}

async function switchLanguage(lang){
  const previousLang=state.lang,previousWord=state.term;
  let nextWord='';
  try{
    const map=await getCompareMap();
    const ids=map.index.get(`${previousLang}:${norm(previousWord)}`)||[];
    if(ids.length){const group=map.groups[ids.includes(compareGroupId)?compareGroupId:ids[0]];
      nextWord=pickEquivalent(group,previousLang,previousWord,lang);}
  }catch(_err){/* nonessential mapping: still allow language change */}
  if(!nextWord){const data=await getData(lang);nextWord=getDefault(data,lang)?.stimulus||'';}
  net.history=[];focusWord(nextWord,{lang,view:state.view,pushNetworkHistory:false});
}
function initEvents(){
  byId('compare-mode').addEventListener('change',e=>{
    state.compareMode=e.target.value==='intra'?'intra':'inter';renderCompare();
  });
  byId('intra-language').addEventListener('change',e=>switchLanguage(e.target.value));
  byId('intra-first').addEventListener('change',e=>{
    if(!e.target.value)return;
    state.term=e.target.value;state.selected=null;updateURL();renderCompare();
  });
  byId('intra-second').addEventListener('change',e=>{
    state.intraSecond[state.lang]=e.target.value;renderCompare();
  });
  byId('compare-limit').addEventListener('change',e=>{
    state.compareLimit=e.target.value==='all'?'all':Number(e.target.value);
    if(state.view==='compare')renderCompare();
  });
  document.querySelectorAll('.nav-link').forEach(button=>button.addEventListener('click',()=>showView(button.dataset.view,{fromUser:true})));
  byId('brand-link').addEventListener('click',e=>{e.preventDefault();showView('dictionary',{fromUser:true});});
  byId('language').addEventListener('change',event=>switchLanguage(event.target.value));
  byId('dictionary-stimulus-select').addEventListener('change',e=>{if(e.target.value)chooseTerm(e.target.value);});
  byId('dictionary-random').addEventListener('click',async()=>{
    const lang=state.lang;const data=await getData(lang);if(lang!==state.lang||state.view!=='dictionary')return;
    const options=data.articles.filter(a=>a.key!==norm(state.term));
    const pool=options.length?options:data.articles;
    if(pool.length)chooseTerm(pool[Math.floor(Math.random()*pool.length)].stimulus);
  });
  byId('term-search').addEventListener('input',()=>{clearTimeout(suggestTimer);suggestTimer=setTimeout(suggest,110);});
  byId('term-search').addEventListener('keydown',keySuggest);
  byId('term-search').addEventListener('change',e=>{if(e.target.value.trim()&&norm(e.target.value)!==norm(state.term))chooseTerm(e.target.value);});
  byId('term-search').addEventListener('blur',()=>setTimeout(hideSuggest,180));
  byId('network-language-select').addEventListener('change',e=>switchLanguage(e.target.value));
  byId('network-stimulus-select').addEventListener('change',e=>{if(e.target.value)networkFocus(e.target.value);});
  byId('network-random').addEventListener('click',async()=>{
    const lang=state.lang,data=await getData(lang);
    if(lang!==state.lang||state.view!=='network'||!data.articles.length)return;
    const choices=data.articles.filter(a=>a.key!==norm(state.term));
    const pool=choices.length?choices:data.articles;
    networkFocus(pool[Math.floor(Math.random()*pool.length)].stimulus);
  });
  byId('network-focus').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();networkFocus(e.target.value);e.target.blur();}});
  byId('network-focus').addEventListener('change',e=>networkFocus(e.target.value));
  byId('network-in-count').addEventListener('input',e=>{
    state.netIn=Number(e.target.value);byId('network-in-value').textContent=String(state.netIn);renderNetwork();
  });
  byId('network-out-count').addEventListener('input',e=>{
    state.netOut=Number(e.target.value);byId('network-out-value').textContent=String(state.netOut);renderNetwork();
  });
  byId('network-back').addEventListener('click',()=>{
    const word=net.history.pop();if(word)networkFocus(word,{push:false});
  });
  byId('network-fit').addEventListener('click',fitNetwork);
  byId('network-zoom-in').addEventListener('click',()=>networkZoom(net.scale*1.25));
  byId('network-zoom-out').addEventListener('click',()=>networkZoom(net.scale/1.25));
  byId('download-svg').addEventListener('click',()=>{
    const svg=byId('network-svg').cloneNode(true);
    svg.setAttribute('xmlns','http://www.w3.org/2000/svg');
    svg.setAttribute('width',String(net.width));svg.setAttribute('height',String(net.height));
    downloadFile(`sas_network_${state.lang}_${norm(state.term).replace(/[^\p{L}\p{N}]+/gu,'_').slice(0,40)}.svg`,
      new XMLSerializer().serializeToString(svg),'image/svg+xml;charset=utf-8');
  });
  initGraphEvents();
  window.addEventListener('hashchange',()=>{restoreURL();showView(state.view);});
}
async function init(){
  applyInterfaceLabels();
  initEvents();restoreURL();
  byId('language').value=state.lang;
  byId('term-search').value=state.term;
  showView(state.view);updateURL();
}
init();
