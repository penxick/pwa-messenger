import {useEffect,useState} from 'react';
import {useLocation,useNavigate,useParams} from 'react-router-dom';
import {request} from '../api/api';
import '../components/Groups.css';

export default function PublicChannelPage({authenticated}){
  const {slug}=useParams(),navigate=useNavigate(),location=useLocation();const [channel,setChannel]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  useEffect(()=>{if(!authenticated)return;const controller=new AbortController();request(`/api/channels/by-slug/${encodeURIComponent(slug)}`,{signal:controller.signal}).then(setChannel).catch(e=>{if(e.name!=='AbortError')setError(e.message||'Канал недоступен');});return()=>controller.abort();},[slug,authenticated]);
  async function open(){if(!authenticated){navigate('/login',{state:{returnTo:location.pathname}});return;}setBusy(true);try{if(!channel.subscribed)await request(`/api/channels/${channel.id}/subscribe`,{method:'POST'});navigate(`/chats/${channel.id}`,{replace:true});}catch(e){setError(e.message||'Не удалось подписаться');}finally{setBusy(false);}}
  return <main className="penx-group-overlay" style={{'--group-bg':'#071631','--group-card':'#091b39','--group-input':'#06142b','--group-text':'#fff','--group-muted':'#9ca3af','--group-border':'#13294d','--group-accent':'#a100ff'}}><section className="penx-group-panel"><header><strong>Публичный канал</strong></header><div className="penx-group-content">{channel?<><h2>{channel.name}</h2><p>@{channel.slug}</p><button type="button" disabled={busy} onClick={open}>{channel.subscribed?'Открыть':'Подписаться'}</button></>:!authenticated?<button type="button" onClick={open}>Войти и открыть канал</button>:!error&&<p>Загрузка…</p>}{error&&<p role="alert">{error}</p>}<button type="button" onClick={()=>navigate(authenticated?'/chats':'/login')}>Назад</button></div></section></main>;
}
