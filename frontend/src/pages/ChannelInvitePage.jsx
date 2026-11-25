import {useEffect,useState} from 'react';
import {useLocation,useNavigate,useParams} from 'react-router-dom';
import {request} from '../api/api';
import ProtectedImage from '../components/ProtectedImage';
import '../components/Groups.css';

export default function ChannelInvitePage({authenticated}){
  const {token}=useParams(),navigate=useNavigate(),location=useLocation();
  const [channel,setChannel]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  useEffect(()=>{const controller=new AbortController();request(`/api/channel-invites/${encodeURIComponent(token)}`,{signal:controller.signal}).then(setChannel).catch(e=>{if(e.name!=='AbortError')setError(e.message||'Приглашение недоступно');});return()=>controller.abort();},[token]);
  async function join(){if(!authenticated){navigate('/login',{state:{returnTo:location.pathname}});return;}setBusy(true);try{const value=await request(`/api/channel-invites/${encodeURIComponent(token)}`,{method:'POST'});navigate(`/chats/${value.chatId??value.id}`,{replace:true});}catch(e){setError(e.message||'Не удалось подписаться');}finally{setBusy(false);}}
  return <main className="penx-group-overlay" style={{'--group-bg':'#071631','--group-card':'#091b39','--group-input':'#06142b','--group-text':'#fff','--group-muted':'#9ca3af','--group-border':'#13294d','--group-accent':'#a100ff'}}><section className="penx-group-panel"><header><strong>Приглашение в канал</strong></header><div className="penx-group-content">{channel?<><div className="penx-group-picture">{channel.avatarUrl?<ProtectedImage src={channel.avatarUrl} alt=""/>:(channel.name||'?')[0]}</div><h2>{channel.name}</h2><p>{channel.subscriberCount??channel.memberCount??0} подписчиков</p><button type="button" disabled={busy} onClick={join}>{authenticated?'Подписаться':'Войти и подписаться'}</button></>:!error&&<p>Загрузка…</p>}{error&&<p role="alert">{error}</p>}<button type="button" onClick={()=>navigate(authenticated?'/chats':'/login')}>Назад</button></div></section></main>;
}
