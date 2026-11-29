import test from 'node:test';
import assert from 'node:assert/strict';
import {createAniList,PRESETS,TTL} from '../server/anilist.js';
const card=(id,role='MAIN')=>({role,node:{id,name:{full:'C'+id},image:{large:'https://example.com/'+id},favourites:1000-id}});
function fixture() {
  let calls=0,now=0;
  const api=createAniList({clock:()=>now,fetcher:async(_url,options)=>{
    calls++;const {query,variables}=JSON.parse(options.body);
    if(query.includes('$search'))return {ok:true,json:async()=>({data:{Page:{media:[{id:1,title:{english:'Test'}}]}}})};
    if(!variables.ids)return {ok:true,json:async()=>({data:{Page:{pageInfo:{hasNextPage:false},characters:Array.from({length:30},(_,i)=>({
      ...card(i+1).node,media:{edges:[{characterRole:'MAIN',node:{id:1,title:{romaji:'Global'}}}]}
    }))}}})};
    return {ok:true,json:async()=>({data:{Page:{media:variables.ids.map((id,index)=>({id,title:{english:'Show'+id},characters:{
      pageInfo:{hasNextPage:false},edges:[...Array.from({length:30},(_,i)=>card(index*100+i+1,i%2?'SUPPORTING':'MAIN')),card(999,'BACKGROUND'),card(index*100+1)]
    }}))}}})};
  }});
  return {api,get calls(){return calls;},elapse(ms){now+=ms;}};
}
test('all five curated presets yield exactly 24 valid distinct popular characters',async()=>{
  const f=fixture();assert.equal(Object.keys(PRESETS).length,5);
  for(const preset of Object.keys(PRESETS)) {
    const cards=await f.api.roster({preset});assert.equal(cards.length,24);assert.equal(new Set(cards.map(c=>c.id)).size,24);
    assert.ok(cards.every(c=>['MAIN','SUPPORTING'].includes(c.role)&&c.image&&c.animeTitle));
    assert.ok(cards.every((c,i)=>!i||cards[i-1].popularity>=c.popularity));
  }
});
test('custom selection balances characters across shows and rejects duplicates',async()=>{
  const f=fixture(),cards=await f.api.roster({animeIds:[1,2,3]});
  for(const id of [1,2,3])assert.equal(cards.filter(c=>c.animeId===id).length,8);
  await assert.rejects(f.api.roster({animeIds:[1,1]}));
  await assert.rejects(f.api.roster({animeIds:[1]}));
});
test('30-minute cache coalesces concurrent requests and returns independent data',async()=>{
  const f=fixture();const [a,b]=await Promise.all([f.api.roster({preset:'modern-hits'}),f.api.roster({preset:'modern-hits'})]);
  assert.equal(f.calls,1);a.pop();assert.equal(b.length,24);
  f.elapse(TTL-1);await f.api.roster({preset:'modern-hits'});assert.equal(f.calls,1);
  f.elapse(1);await f.api.roster({preset:'modern-hits'});assert.equal(f.calls,2);
  await f.api.search('naruto');await f.api.search(' NARUTO ');assert.equal(f.calls,3);
});
test('upstream errors and short rosters fail cleanly without caching invalid data',async()=>{
  const failing=createAniList({fetcher:async()=>({ok:false,status:429})});
  await assert.rejects(failing.search('naruto'),e=>e.status===503);
  const empty=createAniList({fetcher:async()=>({ok:true,json:async()=>({data:{Page:{media:[]}}})})});
  await assert.rejects(empty.roster({animeIds:[1,2]}),e=>e.status===422);
});

