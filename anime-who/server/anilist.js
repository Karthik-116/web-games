export const TTL = 30 * 60 * 1000;
export const PRESETS = Object.freeze({
  'shonen-legends': {name:'Shonen Legends',ids:[20,21,269,813,11061,5114]},
  'modern-hits': {name:'Modern Hits',ids:[113415,16498,101922,127230,21459,151807]},
  'mind-games-seinen': {name:'Mind Games & Seinen',ids:[1535,1575,98659,19,101348,9253]},
  'top-100-all-time': {name:'Top 100 All-Time',ids:[]},
  'romance-comedy': {name:'Romance & Comedy',ids:[101921,140960,124080,154587,150672,20464]}
});
const characterFields = 'id name { full } image { large } favourites';
const mediaFields = 'id title { english romaji }';
const showsQuery = `query ($ids:[Int],$page:Int) { Page(page:1,perPage:6) { media(id_in:$ids,type:ANIME) { ${mediaFields} characters(page:$page,perPage:50,sort:FAVOURITES_DESC) { pageInfo { hasNextPage } edges { role node { ${characterFields} } } } } } }`;
const globalQuery = `query ($page:Int) { Page(page:$page,perPage:50) { pageInfo { hasNextPage } characters(sort:FAVOURITES_DESC) { ${characterFields} media(type:ANIME,perPage:25,sort:POPULARITY_DESC) { edges { characterRole node { ${mediaFields} } } } } } }`;
export class AniListError extends Error {
  constructor(message,status=502) { super(message);this.status=status; }
}
export function createAniList({fetcher=fetch,clock=Date.now}={}) {
  const cache=new Map(), pending=new Map();
  async function cached(key,work) {
    const entry=cache.get(key);
    if(entry && entry.expires>clock()) return structuredClone(entry.value);
    if(!pending.has(key)) pending.set(key,(async()=>{
      const value=await work();
      for(const [k,e] of cache) if(e.expires<=clock()) cache.delete(k);
      if(cache.size>=500) cache.delete(cache.keys().next().value);
      cache.set(key,{value,expires:clock()+TTL});return value;
    })().finally(()=>pending.delete(key)));
    return structuredClone(await pending.get(key));
  }
  async function query(query,variables) {
    let response;
    try { response=await fetcher('https://graphql.anilist.co',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},
      body:JSON.stringify({query,variables}),signal:AbortSignal.timeout(15000)}); }
    catch { throw new AniListError('Anime archives are unavailable. Please retry.'); }
    if(response.status===429) throw new AniListError('Anime archives are busy. Please retry shortly.',503);
    if(!response.ok) throw new AniListError('Anime archives request failed.');
    let result;
    try { result=await response.json(); } catch {throw new AniListError('Invalid anime archives response.');}
    if(result.errors?.length || !result.data) throw new AniListError('Anime archives could not complete this query.');
    return result.data;
  }
  const title=m=>m?.title?.english || m?.title?.romaji;
  function normalize(c,m,role) {
    if(!['MAIN','SUPPORTING'].includes(role) || !Number.isInteger(c?.id) || !c.name?.full?.trim() || !title(m)?.trim())return null;
    try {if(new URL(c.image?.large).protocol!=='https:')return null;} catch{return null;}
    return {id:c.id,name:c.name.full,image:c.image.large,animeTitle:title(m),animeId:m.id,role,popularity:c.favourites??0};
  }
  const rank=(a,b)=>b.popularity-a.popularity || Number(b.role==='MAIN')-Number(a.role==='MAIN') || a.id-b.id;
  async function search(term) {
    if(typeof term!=='string'||term.trim().length<2||term.trim().length>80) throw new AniListError('Search with 2–80 characters.',400);
    const text=term.trim();
    return cached('search:'+text.toLowerCase(),async()=>{
      const d=await query(`query($search:String){Page(page:1,perPage:12){media(search:$search,type:ANIME,isAdult:false,sort:POPULARITY_DESC){${mediaFields} coverImage{medium}}}}`,{search:text});
      return d.Page.media.map(m=>({id:m.id,title:title(m),image:m.coverImage?.medium})).filter(m=>m.title);
    });
  }
  async function roster({preset,animeIds}={}) {
    let ids,custom=false;
    if(animeIds!==undefined) {
      if(!Array.isArray(animeIds)||animeIds.length<2||animeIds.length>6||!animeIds.every(n=>Number.isInteger(n)&&n>0)||new Set(animeIds).size!==animeIds.length)
        throw new AniListError('Select 2–6 distinct anime.',400);
      ids=[...animeIds].sort((a,b)=>a-b);custom=true;
    } else {
      if(!Object.hasOwn(PRESETS,preset))throw new AniListError('Choose a curated preset.',400);
      ids=PRESETS[preset].ids;
    }
    return cached('roster:'+JSON.stringify({ids,custom}),async()=>{
      const pools=new Map(ids.map(id=>[id,new Map()]));
      const unique=new Map();
      if(!ids.length) {
        for(let page=1;page<=10;page++) {
          const d=await query(globalQuery,{page});
          for(const c of d.Page.characters) {
            const edges=c.media?.edges??[];
            const edge=edges.find(e=>e.characterRole==='MAIN')??edges.find(e=>e.characterRole==='SUPPORTING');
            const card=edge&&normalize(c,edge.node,edge.characterRole);
            if(card&&!unique.has(card.id))unique.set(card.id,card);
          }
          if(unique.size>=24||!d.Page.pageInfo.hasNextPage)break;
        }
      } else {
        for(let page=1;page<=10;page++) {
          const d=await query(showsQuery,{ids,page});
          for(const m of d.Page.media) for(const edge of m.characters.edges) {
            const card=normalize(edge.node,m,edge.role);
            if(card) {pools.get(m.id)?.set(card.id,card);if(!unique.has(card.id))unique.set(card.id,card);}
          }
          if((!custom&&unique.size>=24)||(custom&&unique.size>=24&&[...pools.values()].every(p=>p.size>=Math.ceil(24/ids.length)))||!d.Page.media.some(m=>m.characters.pageInfo.hasNextPage))break;
        }
      }
      let cards=[...unique.values()].sort(rank);
      if(custom) {
        const lists=ids.map(id=>[...pools.get(id).values()].sort(rank)), selected=new Map();
        while(selected.size<24) {
          let added=false;
          for(const list of lists) {
            while(list.length&&selected.has(list[0].id))list.shift();
            if(list.length&&selected.size<24){const c=list.shift();selected.set(c.id,c);added=true;}
          }
          if(!added)break;
        }
        cards=[...selected.values()].sort(rank);
      }
      if(cards.length<24)throw new AniListError('These anime do not provide 24 eligible unique characters. Select more shows.',422);
      return cards.slice(0,24);
    });
  }
  return {search,roster};
}

