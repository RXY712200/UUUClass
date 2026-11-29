const role=new URLSearchParams(location.search).get('role');
document.querySelector('#role').textContent=role==='teacher'?'教师端':'学生端';
const labels={starting:'正在启动',waiting:'等待首帧',recovering:'等待恢复帧',playing:'正在播放',stopped:'已停止',error:'媒体错误'};
function show(s){document.querySelector('#state').textContent=labels[s.state]||s.state;document.querySelector('#state').dataset.state=s.state;document.querySelector('#detail').textContent=s.error|| (s.firstPresentation?`实际显示代次 ${s.generation}，解码输出序号 ${s.decodedOrdinal}`:'');}
function error(e){document.querySelector('#detail').textContent=e.message;}
async function refresh(){const list=await mediaDemo.sources(),select=document.querySelector('#source');select.replaceChildren(new Option('请选择来源',''));for(const s of list)select.add(new Option(s.label,s.token));}
if(role==='teacher'){
  document.querySelector('#teacher').hidden=false;
  document.querySelector('#refresh').onclick=()=>refresh().catch(error);
  document.querySelector('#start').onclick=()=>mediaDemo.start(document.querySelector('#source').value).catch(error);
  document.querySelector('#stop').onclick=()=>mediaDemo.stop().catch(error);
  refresh().catch(error);
}
mediaDemo.onState(show);mediaDemo.state().then(show).catch(error);
