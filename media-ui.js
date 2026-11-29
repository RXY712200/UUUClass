// Compact teacher-screen media bar. It lives in the upper workbench, not at the
// bottom edge, and never displaces the editor while media is unavailable.
(() => {
  const isTeacher = new URLSearchParams(location.search).get("role") === "teacher";
  const statusLine = document.getElementById("status");
  const panel = document.createElement("section");
  panel.id = "media-panel";
  panel.className = "media-panel";
  panel.setAttribute("aria-label", "教师屏幕");
  const heading = document.createElement("div");
  heading.className = "media-panel-heading";
  const title = document.createElement("strong");
  title.textContent = "教师屏幕";
  const status = document.createElement("p");
  status.id = "mediaStatus";
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  status.textContent = "屏幕广播尚未开始";
  heading.append(title, status);
  const controls = document.createElement("div");
  controls.className = "media-panel-controls";
  panel.append(heading, controls);
  if (statusLine?.parentNode) statusLine.after(panel);
  else document.body.append(panel);

  let current;
  let presentedAssignment = "";
  let watch = null;
  let stop = null;
  const stateLabels = {
    stopped: "屏幕广播已停止",
    starting: "正在连接媒体入口",
    "ingress-ready": "入口就绪，等待学生播放",
    idle: "屏幕广播尚未开始",
    "idle-warning": "电脑已30秒无操作，10秒后停止广播",
    stopping: "正在停止屏幕广播",
    "cleanup-uncertain": "画面已停止，服务器清理结果尚未确认",
    assigned: "已分配媒体接收",
    "grant-pending": "正在获取私有接收凭据",
    "helper-starting": "正在启动接收组件",
    "helper-ready": "接收组件已就绪",
    "room-joined": "已连接教师屏幕",
    "stream-bound": "正在接收教师屏幕",
    "stream-unbound": "教师屏幕流已断开",
    playing: "正在观看教师屏幕",
    "playing-synthetic": "合成测试画面（无真实RTC）",
    "retirement-uncertain": "接收凭据清理结果尚未确认",
    "media-failed": "教师屏幕连接失败",
  };
  function label(state) {
    return stateLabels[state] || state || "屏幕广播尚未开始";
  }
  function show(s) {
    const next = s || current;
    if (!next) return;
    const assignment = next.assignment;
    const key = assignment ? `${assignment.worker || ""}:${assignment.generation || ""}` : "";
    if (next.mustStop || !assignment || key !== presentedAssignment) {
      presentedAssignment = "";
      next.framePresented = false;
    } else if (current?.framePresented) {
      next.framePresented = true;
    }
    current = next;
    const state = current?.state || "stopped";
    const displayState = current?.framePresented && ["assigned", "stream-bound", "room-joined", "helper-ready"].includes(state)
      ? "playing"
      : state;
    status.textContent = label(displayState) + (current?.reason ? " · " + current.reason : "");
    panel.dataset.state = displayState;
    const canvas = document.getElementById("teacher-screen-canvas");
    const playing = ["playing", "playing-synthetic", "stream-bound"].includes(displayState) || current?.framePresented === true;
    if (canvas) canvas.hidden = !playing || current?.mustStop === true;
    if (watch) {
      watch.disabled = !current?.broadcast;
      watch.textContent = current?.assignment ? "重新请求观看" : "观看教师屏幕";
      watch.hidden = isTeacher;
    }
    if (stop) stop.disabled = !["starting", "ingress-ready", "idle-warning", "playing", "stream-bound"].includes(displayState);
  }
  if (isTeacher) {
    const select = document.createElement("select");
    select.id = "mediaSource";
    select.setAttribute("aria-label", "选择要分享的窗口或显示器");
    function addButton(labelText, action, id) {
      const b = document.createElement("button");
      b.textContent = labelText;
      if (id) b.id = id;
      b.onclick = () => Promise.resolve().then(action).catch((e) => (status.textContent = e.message));
      controls.append(b);
      return b;
    }
    addButton("选择屏幕来源", async () => {
      const sources = await classroom.media("sources");
      select.replaceChildren();
      for (const s of sources) {
        const o = document.createElement("option");
        o.value = s.token;
        o.textContent = s.label;
        select.append(o);
      }
    });
    addButton("开始广播", async () => show(await classroom.media("start", { sourceToken: select.value })), "mediaStart");
    stop = addButton("停止广播", async () => show(await classroom.media("stop")), "mediaStop");
    addButton("继续广播", async () => show(await classroom.media("continue")), "mediaContinue");
    controls.prepend(select);
    classroom.onMediaState?.(show);
  } else {
    watch = document.createElement("button");
    watch.id = "mediaWatch";
    watch.className = "primary";
    watch.textContent = "观看教师屏幕";
    watch.disabled = true;
    watch.onclick = async () => {
      try {
        const v = await classroom.act("mediaDemand", {
          broadcast: current?.broadcast,
          broadcastGeneration: current?.broadcastGeneration,
        });
        show(v.media || v);
      } catch (e) {
        status.textContent = e.message;
      }
    };
    controls.append(watch);
    const canvas = document.createElement("canvas");
    canvas.id = "teacher-screen-canvas";
    canvas.width = 1920;
    canvas.height = 1080;
    canvas.hidden = true;
    canvas.setAttribute("aria-label", "教师屏幕");
    panel.append(canvas);
    classroom.onMediaState?.(show);
    classroom.onMediaFrame?.((frame) => {
      // ACK every delivered frame, including late/invalid/stopped frames. The
      // previous canvas.hidden gate could deadlock the first valid frame: the
      // main process waited for this ACK before presenting the next one.
      let accepted = false;
      try {
        const assignment = current?.assignment;
        const stale = Number.isInteger(frame?.generation) && assignment && frame.generation < assignment.generation;
        const valid = !current?.mustStop && assignment && !stale &&
          frame?.width === 1920 && frame?.height === 1080 &&
          frame?.bgra?.length === 1920 * 1080 * 4;
        if (valid) {
          const bytes = new Uint8ClampedArray(frame.bgra.length);
          for (let i = 0; i < bytes.length; i += 4) {
            bytes[i] = frame.bgra[i + 2];
            bytes[i + 1] = frame.bgra[i + 1];
            bytes[i + 2] = frame.bgra[i];
            bytes[i + 3] = 255;
          }
          canvas.getContext("2d").putImageData(new ImageData(bytes, 1920, 1080), 0, 0);
          canvas.hidden = false;
          presentedAssignment = `${assignment.worker || ""}:${assignment.generation || ""}`;
          current = {...current, framePresented:true};
          accepted = true;
          show(current);
        }
      } finally {
        requestAnimationFrame(() => classroom.mediaFrameAck(frame?.key));
      }
      if (!accepted && current?.mustStop) canvas.hidden = true;
    });
  }
  window.mediaCompositionView = (result) => {
    if (result?.media) show(result.media);
  };
})();
