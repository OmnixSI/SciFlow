import { currentCards } from './revisions.mjs';
import { clean, hash, newId } from './domain.mjs';
import { alexPaper, scholarPaper, crossrefPaper, doiOf, receive } from './open-literature.mjs';

const titleKey = title => clean(title,650).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const unique = values => [...new Set(values.filter(Boolean))];
const yearRange = p => 'publication_year:' + p.from + '-' + p.to;

function requestFor(index,q,plan) {
  const query = clean(q,500);
  const size = plan.limit;
  if (index === 'Crossref') {
    return ['https://api.crossref.org/works', {
      'query.bibliographic':query, rows:size,
      filter:'from-pub-date:'+plan.from+'-01-01,until-pub-date:'+plan.to+'-12-31',
    }, x=>x.message?.items, row=>({
      ...crossrefPaper(row), notices: (Array.isArray(row['update-to']) ? row['update-to'] : []).slice(0,5)
        .map(record=>({type:clean(record.type,80),doi:doiOf(record.DOI)})).filter(x=>x.doi),
    })];
  }
  if (index === 'Semantic Scholar') {
    return ['https://api.semanticscholar.org/graph/v1/paper/search',{
      query,limit:size,year:plan.from+'-'+plan.to,fields:'title,year,venue,authors,externalIds,openAccessPdf,isOpenAccess',
    },x=>x.data, scholarPaper];
  }
  const params = {filter:yearRange(plan),per_page:size,
    select:'id,doi,title,publication_year,authorships,primary_location,best_oa_location,open_access,locations,referenced_works,is_retracted'};
  if(index==='OpenAlex') params.search=query;
  else if(index==='notices') {
    const doi=doiOf(query);
    if(!doi) throw new Error('请指定可核对的 DOI 标识。');
    params.filter='doi:https://doi.org/'+doi;
  } else if(index==='references' || index==='cites') {
    if(!/^W\d+(?:\|W\d+){0,19}$/.test(query)) throw new Error('无效的 OpenAlex 文献标识。');
    params.filter+=','+(index==='references'?'openalex_id':'cites')+':'+query;
  } else throw new Error('请选择可用的学术索引。');
  return ['https://api.openalex.org/works',params,x=>x.results,row=>({...alexPaper(row),retracted:row.is_retracted===true})];
}

export async function queryIndex(fetcher,index,query,plan,parent) {
  const [base,params,rows,transform] = requestFor(index,query,plan);
  const signal=AbortSignal.any([parent,AbortSignal.timeout(13000)]);
  const url = new URL(base);
  url.search = new URLSearchParams(params).toString();
  const res=await fetcher(url.href,{signal,redirect:'error',credentials:'omit',headers:{Accept:'application/json'}});
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error('HTTP '+res.status+(res.status===429?' · 请求限流':''));
  }
  const packet = await receive(res, 5*1024*1024, signal);
  const list = rows(JSON.parse(packet.toString('utf8')));
  if (!Array.isArray(list)) throw new Error(index+' 返回的题录格式有误。');
  return list.slice(0,plan.limit).flatMap(raw=>{
    const row=transform(raw);
    const doi=doiOf(row.doi);
    const title=clean(row.title,650);
    const year=Number(row.year);
    if(!title || !Number.isInteger(year) || year < plan.from || year>plan.to) return [];
    return [{ doi,title,year,origin:index,venue:clean(row.venue,180),authors:row.authors.slice(0,8).map(a=>clean(a,100)).filter(Boolean),
      openUrls:row.openUrls.filter(u=>u.length<=1600).slice(0,5),
      openAlexId:/^https:\/\/openalex\.org\/W\d+$/.test(row.openAlexId)?row.openAlexId:'',
      referencedWorks:row.referencedWorks?.slice(0,40) || [],retracted:row.retracted===true,notices:row.notices || [] }];
  });
}

export function combineNeighbours(records,rows,round) {
  let added=0;
  for(const row of rows) {
    const doi=doiOf(row.doi), title=titleKey(row.title);
    const sameTitle=records.find(x=>title && titleKey(x.title)===title);
    let item=records.find(x=>doi && x.doi===doi);
    if(!item && sameTitle && (!doi || !sameTitle.doi) && (!sameTitle.year || !row.year || sameTitle.year===row.year)) item=sameTitle;
    if (!item) {
      item = { ...row,id:newId('near'),doi,origins:[],rounds:[],relatedVersion:sameTitle?.id };
      records.push(item); added++;
    }
    item.doi ||= doi;
    item.rounds=unique([...item.rounds,round]);
    item.origins=unique([...item.origins,row.origin]);
    item.retracted ||= !!row.retracted;
    item.openAlexId ||= row.openAlexId;
    item.referencedWorks=unique([...(item.referencedWorks??[]),...(row.referencedWorks??[])]).slice(0,40);
    item.openUrls=unique([...(item.openUrls??[]),...(row.openUrls??[])]).slice(0,5);
    if(row.evidenceId) {
      item.evidenceId = row.evidenceId;
      item.evidenceHash = row.evidenceHash;
    }
    if(row.notices?.length) item.notices = row.notices;
    if(row.similarity != null) item.similarity = Math.max(item.similarity ?? -1,row.similarity);
  }
  // "update-to" is on the correction/retraction record, not on its target.
  for(const notice of records) for(const change of notice.notices ?? []) {
    const target=records.find(x=>x.doi===change.doi);
    if(target) {
      target.update=change.type;
      if(/retract/i.test(change.type)) target.retracted=true;
    }
  }
  return added;
}

function tokens(text) {
  const terms=text.normalize('NFKC').toLowerCase().match(/[\p{Script=Han}]+|[a-z0-9]{2,}/gu)??[];
  return unique(terms.flatMap(w=>/^\p{Script=Han}/u.test(w) && w.length>2 ?
    Array.from({length:w.length-1},(_,i)=>w.slice(i,i+2)):[w]));
}

export function evidenceDigest(c) {
  return hash(JSON.stringify([c.title,c.doi,c.locator,c.excerpt,c.attachment?.digest]));
}

// Only the active project's papers and evidence enter a search. Unrelated private
// notes or papers from another project cannot cross this boundary.
export async function localNeighbours(p,query,plan,semantic,signal) {
  const words=tokens(query);
  const all=p.papers.map(row=>({paperId:row.id,doi:row.doi,title:row.title,year:row.year,
    authors:row.authors,venue:row.venue,openAlexId:row.openAlexId,referencedWorks:row.referencedWorks,
    retracted:!!row.retracted,excluded:row.status==='排除',origin:'本机题录'}));
  for(const card of currentCards(p)){
    const paper=all.find(x=>x.paperId===card.paperId || (doiOf(x.doi) && doiOf(x.doi)===doiOf(card.doi)));
    if(p.revisions?.some(x=>x.previous===card.id)) continue;
    all.push({ ...paper,title:card.title,doi:card.doi||paper?.doi,origin:'本机摘录',evidenceId:card.id,
      evidenceHash:evidenceDigest(card),excerpt:clean(card.excerpt,2000),relation:card.relation });
  }
  const ranked=all.filter(x=>!x.year || (x.year>=plan.from && x.year<=plan.to)).map(row=>{
    const text=[row.title,row.excerpt].filter(Boolean).join(' ').normalize('NFKC').toLowerCase();
    const hits=words.filter(w=>text.includes(w)).length;
    return {row,hits,text,key:hash('novelty:'+text)};
  }).sort((a,b)=>b.hits-a.hits || Number(!!b.row.evidenceId)-Number(!!a.row.evidenceId)).slice(0,60);
  let scores;
  if (ranked.length && semantic) {
    try { scores=await semantic(query,ranked.map(({key,text})=>({key,text}))); }
    catch { signal.throwIfAborted(); }
  }
  signal.throwIfAborted();
  const rows=ranked.map(({row,hits,key})=>{
    const similarity=scores?.get(key);
    const weight=hits/Math.max(words.length,1)+(similarity ?? 0)+(row.evidenceId?0.08:0);
    return {row,weight,hits,similarity};
  }).filter(x=>x.hits || x.similarity>=0.45 || (x.row.relation==='反证' && query===plan.queries[2]))
    .sort((a,b)=>b.weight-a.weight).slice(0,plan.limit).map(({row,similarity})=>{
      const {excerpt,...meta}=row;
      return {...meta,similarity};
    });
  return {rows,method:scores?'BGE 语义重排与词项匹配':'本机词项匹配',examined:ranked.length};
}
