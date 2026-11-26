import { useEffect, useState } from 'react';
import { authFetch } from '../api/api';
import { StoryMedia } from './Stories';

function Thumbnail({ id }) {
  const [url,setUrl]=useState('');
  useEffect(() => { const abort=new AbortController(); let objectUrl; authFetch(`/api/stories/${id}/thumbnail`,{signal:abort.signal}).then(r=>{if(!r.ok)throw new Error();return r.blob();}).then(blob=>{if(!abort.signal.aborted){objectUrl=URL.createObjectURL(blob);setUrl(objectUrl);}}).catch(()=>{}); return () => {abort.abort();if(objectUrl)URL.revokeObjectURL(objectUrl);}; },[id]);
  return url ? <img src={url} alt="" style={{width:72,height:96,objectFit:'cover',borderRadius:10}}/> : <span style={{width:72,height:96,display:'block',background:'#343445',borderRadius:10}}/>;
}

export default function ProfileStories({authorId, viewerId}) {
  const [stories,setStories]=useState([]),[selected,setSelected]=useState(null),[error,setError]=useState(''),[more,setMore]=useState(false),[page,setPage]=useState(0);
  useEffect(() => { if(!authorId||!viewerId)return; const abort=new AbortController(); authFetch(`/api/stories/profile/${authorId}?limit=30&offset=${page*30}`,{signal:abort.signal}).then(r=>{if(!r.ok)throw new Error();return r.json();}).then(items=>{if(!abort.signal.aborted){setStories(previous=>page===0?items:[...previous,...items.filter(item=>!previous.some(old=>old.id===item.id))]);setMore(items.length===30);}}).catch(e=>{if(e.name!=='AbortError')setError('Не удалось загрузить истории профиля');}); return ()=>abort.abort(); },[authorId,viewerId,page]);
  const story=stories.find(item=>item.id===selected);
  useEffect(() => { if(selected && String(viewerId)!==String(authorId)) authFetch(`/api/stories/${selected}/views`,{method:'POST'}).catch(()=>{}); },[selected,viewerId,authorId]);
  async function remove() { try { const r=await authFetch(`/api/stories/${selected}`,{method:'DELETE'});if(!r.ok)throw new Error();setStories(items=>items.filter(item=>item.id!==selected));setSelected(null); } catch {setError('Не удалось удалить историю');} }
  if(!stories.length&&!error)return null;
  return <section aria-label="Истории в профиле" style={{margin:'18px 0'}}><strong>Истории</strong>{error&&<p role="alert">{error}</p>}<div style={{display:'flex',gap:8,overflowX:'auto',marginTop:10}}>{stories.map(item=><button key={item.id} type="button" aria-label="Открыть историю из профиля" onClick={()=>setSelected(item.id)} style={{border:0,padding:0,background:'transparent'}}><Thumbnail id={item.id}/></button>)}{more&&<button type="button" onClick={()=>setPage(n=>n+1)}>Ещё</button>}</div>{story&&<div className="penx-story-overlay" role="dialog" aria-label="История из профиля"><header><strong>История</strong><button onClick={()=>setSelected(null)} aria-label="Закрыть историю">✕</button></header><div className="penx-story-media"><StoryMedia key={story.id} story={story} paused={false} onEnded={()=>{}} onProgress={()=>{}} onReady={()=>{}}/></div><p>{story.description}</p>{String(viewerId)===String(authorId)&&<button type="button" onClick={remove}>Удалить историю</button>}</div>}</section>;
}
