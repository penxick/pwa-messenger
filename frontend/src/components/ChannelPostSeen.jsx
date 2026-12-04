import { useEffect, useRef } from 'react';
import { request } from '../api/api';
import { visibilityPool } from '../api/visibilityPool';

export default function ChannelPostSeen({chatId,postId,active}) {
  const element=useRef(null);
  useEffect(()=>{
    if(!active || !element.current)return;
    const controller=new AbortController();let sent=false,stop=()=>{};
    const mark=()=>{if(sent)return;sent=true;request(`/api/channels/${encodeURIComponent(chatId)}/posts/${encodeURIComponent(postId)}/views`,{method:'POST',signal:controller.signal}).catch(()=>{});stop();};
    if(typeof IntersectionObserver==='function') stop=visibilityPool.observe(element.current,{rootMargin:'0px'},entry=>{if(entry.isIntersecting)mark();}); else mark();
    return()=>{stop();controller.abort();};
  },[chatId,postId,active]);
  return <span ref={element} aria-hidden="true"/>;
}
