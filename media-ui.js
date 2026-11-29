// Narrow media panel; classroom editor/check/material controls remain unchanged.
(() => {
  const panel=document.createElement('section');panel.id='media-panel';
  const heading=document.createElement('strong');heading.textContent='教师屏幕';
  const status=document.createElement('p');status.setAttribute('role','status');status.textContent='屏幕广播尚未开始';
  panel.append(heading,status);document.body.append(panel);
  const isTeacher=new URLSearchParams(location.search).get('role')==='teacher';
  let current;
  const stateLabels={stopped:'屏幕广播已停止',starting:'正在连接媒体入口', 'ingress-ready':'无RTC验证：入口就绪，尚非学生播放', 'idle-warning':'电脑已30秒无操作，10秒后停止广播',stopping:'正在停止屏幕广播','cleanup-uncertain':'画面已停止，服务器清理结果尚未确认'};
  function show(s){current=s;const old=document.getElementById('teacher-screen-canvas');if(s.mustStop&&old){old.style.display='none';old.getContext('2d').clearRect(0,0,old.width,old.height);}status.textContent=(stateLabels[s.state]||s.state||'屏幕广播尚未开始')+(s.reason?' · '+s.reason:'');}
  if(isTeacher){
    const select=document.createElement('select');select.setAttribute('aria-label','选择要分享的窗口或显示器');
    function button(label,action){const b=document.createElement('button');b.textContent=label;b.onclick=()=>Promise.resolve().then(action).catch(e=>status.textContent=e.message);panel.append(b);}
    panel.append(select);
    button('选择屏幕来源',async()=>{const sources=await classroom.media('sources');select.replaceChildren();for(const s of sources){const o=document.createElement('option');o.value=s.token;o.textContent=s.label;select.append(o);}});
    button('开始广播（需配置服务器）',async()=>show(await classroom.media('start',{sourceToken:select.value})));
    button('停止广播',async()=>show(await classroom.media('stop')));
    button('继续广播',async()=>show(await classroom.media('continue')));
    classroom.onMediaState?.(show);
  }else{
    const watch=document.createElement('button');watch.textContent='观看教师屏幕';watch.onclick=async()=>{try{const v=await classroom.act('mediaDemand',{broadcast:current?.broadcast,broadcastGeneration:current?.broadcastGeneration});show(v.media||v);}catch(e){status.textContent=e.message;}};panel.append(watch);
    const canvas=document.createElement('canvas');canvas.id='teacher-screen-canvas';canvas.width=1920;canvas.height=1080;canvas.style.cssText='display:none;width:100%;aspect-ratio:16/9;object-fit:contain;';canvas.setAttribute('aria-label','教师屏幕');panel.append(canvas);
    classroom.onMediaFrame?.(frame=>{
      if(current?.mustStop||!current?.assignment)return;
      if(frame.width!==1920||frame.height!==1080||frame.bgra.length!==1920*1080*4)return;
      const bytes=new Uint8ClampedArray(frame.bgra.length);for(let i=0;i<bytes.length;i+=4){bytes[i]=frame.bgra[i+2];bytes[i+1]=frame.bgra[i+1];bytes[i+2]=frame.bgra[i];bytes[i+3]=255;}
      canvas.getContext('2d').putImageData(new ImageData(bytes,1920,1080),0,0);canvas.style.display='block';
      requestAnimationFrame(()=>classroom.mediaFrameAck(frame.key));
    });
  }
  window.mediaCompositionView=result=>{if(result?.media)show(result.media);};
})();
