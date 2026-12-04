import { useEffect, useRef, useState } from 'react';
import { request } from '../api/api';
import './Groups.css';

const PAGE=50;
export default function ChannelComments({chatId,postId,userId,canModerate,palette,onClose,onCountChanged}) {
  const base=`/api/channels/${encodeURIComponent(chatId)}/posts/${encodeURIComponent(postId)}/comments`;
  const [items,setItems]=useState([]),[more,setMore]=useState(false),[text,setText]=useState(''),[reply,setReply]=useState(null),[edit,setEdit]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const sequence=useRef(0), loadedPages=useRef(1), refreshing=useRef(false);
  async function load(offset=0){const current=++sequence.current;try{const next=await request(`${base}?limit=${PAGE}&offset=${offset}`);if(current!==sequence.current)return;loadedPages.current=offset?Math.floor(offset/PAGE)+1:1;setItems(previous=>offset?[...previous,...next.filter(item=>!previous.some(old=>old.id===item.id))]:next);setMore(next.length===PAGE);}catch(e){if(e.name!=='AbortError'&&current===sequence.current)setError(e.message||'Не удалось загрузить комментарии');}}
  useEffect(()=>{
    let disposed=false; const controller=new AbortController();
    async function refresh(){
      if(disposed||refreshing.current||document.visibilityState!=='visible')return;
      refreshing.current=true; const current=++sequence.current, pages=loadedPages.current;
      try {
        const all=[]; let next=[];
        for(let i=0;i<pages;i++){next=await request(`${base}?limit=${PAGE}&offset=${i*PAGE}`,{signal:controller.signal});all.push(...next);if(next.length<PAGE)break;}
        if(!disposed&&current===sequence.current){setItems(all);setMore(next.length===PAGE);}
      } catch(e){if(e.name!=='AbortError'&&!disposed&&current===sequence.current)setError(e.message||'Не удалось обновить комментарии');}
      finally {refreshing.current=false;}
    }
    const timer=window.setInterval(refresh,5000);const onVisible=()=>{if(document.visibilityState==='visible')void refresh();};
    document.addEventListener('visibilitychange',onVisible);
    return()=>{disposed=true;controller.abort();window.clearInterval(timer);document.removeEventListener('visibilitychange',onVisible);};
  },[base]);
  useEffect(()=>{let alive=true;queueMicrotask(()=>{if(alive)load();});return()=>{alive=false;sequence.current++;};},[base]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(()=>{const can=e=>e.preventDefault();const back=e=>{e.preventDefault();onClose();};document.addEventListener('penx:edge-can-back',can);document.addEventListener('penx:edge-back',back);return()=>{document.removeEventListener('penx:edge-can-back',can);document.removeEventListener('penx:edge-back',back);};},[onClose]);
  async function submit(e){e.preventDefault();if(!text.trim()||busy)return;setBusy(true);setError('');try{await request(edit?`${base}/${encodeURIComponent(edit.id)}`:base,{method:edit?'PATCH':'POST',body:JSON.stringify({text:text.trim(),replyToId:reply?.id??null})});setText('');setEdit(null);setReply(null);await load();onCountChanged?.();}catch(err){if(err.name!=='AbortError')setError(err.message||'Не удалось отправить комментарий');}finally{setBusy(false);}}
  async function remove(id){if(!window.confirm('Удалить комментарий?'))return;setBusy(true);try{await request(`${base}/${encodeURIComponent(id)}`,{method:'DELETE'});await load();onCountChanged?.();}catch(e){setError(e.message||'Не удалось удалить комментарий');}finally{setBusy(false);}}
  return <div className="penx-group-overlay" style={{'--group-bg':palette.pageBg,'--group-card':palette.cardBg,'--group-input':palette.inputBg,'--group-text':palette.text,'--group-muted':palette.muted,'--group-border':palette.border,'--group-accent':palette.accent}}><section className="penx-group-panel" role="dialog" aria-modal="true" aria-label="Комментарии"><header><button type="button" onClick={onClose}>← Назад</button><strong>Комментарии</strong><span/></header><div className="penx-group-content">{items.map(item=><article key={item.id}><strong>{item.senderName}</strong>{item.replyToId&&<small> · Ответ на комментарий</small>}<p>{item.text}</p>{item.editedAt&&<small>изменено</small>}<button type="button" onClick={()=>{setReply(item);setEdit(null);}}>Ответить</button>{String(item.senderId)===String(userId)&&<button type="button" onClick={()=>{setEdit(item);setReply(null);setText(item.text);}}>Изменить</button>}{(canModerate||String(item.senderId)===String(userId))&&<button type="button" disabled={busy} onClick={()=>remove(item.id)}>Удалить</button>}</article>)}{more&&<button type="button" onClick={()=>load(items.length)}>Ещё комментарии</button>}{error&&<p role="alert">{error}</p>}</div><form onSubmit={submit} className="penx-group-content">{(reply||edit)&&<p>{edit?'Редактирование':`Ответ: ${reply.senderName}`} <button type="button" onClick={()=>{setReply(null);setEdit(null);setText('');}}>Отмена</button></p>}<label>Комментарий<textarea value={text} maxLength={4000} onChange={e=>setText(e.target.value)}/></label><button disabled={busy||!text.trim()}>Отправить</button></form></section></div>;
}
