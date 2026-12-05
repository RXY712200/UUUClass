using System.Runtime.InteropServices;
using System.IO;
using System.Text.Json.Nodes;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media.Imaging;
using System.Windows.Media;
using System.Windows.Threading;
using UUUClass.Native.Core;

namespace UUUClass.Native;

/// <summary>
/// Native media control plane UI. The teacher selects an explicit source and
/// starts/stops/continues the broadcast; the student window shows the received
/// media state. Every state comes from the core media authority, never from the
/// window's own assumptions, and unavailable runtime/provider configuration is
/// reported with its concrete reason.
/// </summary>
public partial class MainWindow
{
    private ChoicePicker? _mediaSource;
    private Button? _mediaStart;
    private Button? _mediaStop;
    private Button? _mediaContinue;
    private Button? _mediaRefresh;
    private Button? _studentWatch;
    private Button? _broadcastEntryJoin;
    private Button? _broadcastEntryStart;
    private bool _watchPending;
    private Button? _runtimeRetry;
    private DispatcherTimer? _mediaIdleTimer;
    private bool _mediaWarningOpen;
    private MessageDialogWindow? _mediaWarningDialog;
    private bool _mediaWarningCancelled;
    private BroadcastBorder? _broadcastBorder;
    private CursorHighlight? _cursorHighlight;

    [StructLayout(LayoutKind.Sequential)]
    private struct LastInputInfo
    {
        public uint cbSize;
        public uint dwTime;
    }

    [DllImport("user32.dll")]
    private static extern bool GetLastInputInfo(ref LastInputInfo info);

    [DllImport("kernel32.dll")]
    private static extern uint GetTickCount();

    /// <summary>System-wide idle seconds, the same telemetry the approved idle rule uses.</summary>
    private static double SystemIdleSeconds()
    {
        try
        {
            var info = new LastInputInfo { cbSize = (uint)Marshal.SizeOf<LastInputInfo>() };
            if (!GetLastInputInfo(ref info)) return 0;
            var elapsed = (uint)(GetTickCount() - info.dwTime);
            return elapsed / 1000.0;
        }
        catch
        {
            return 0;
        }
    }

    private void BuildMediaControls()
    {
        if (MediaControls == null) return;
        MediaPanel.Visibility = Visibility.Collapsed;
        BroadcastEntryPanel.Visibility = Visibility.Collapsed;
        HeaderActions.Children.Clear();
        var entryButton = Ui.Button("直播", () =>
        {
            BroadcastEntryPanel.Visibility = BroadcastEntryPanel.Visibility == Visibility.Visible
                ? Visibility.Collapsed : Visibility.Visible;
            if (BroadcastEntryPanel.Visibility == Visibility.Collapsed) MediaPanel.Visibility = Visibility.Collapsed;
        });
        HeaderActions.Children.Add(entryButton);
        BroadcastEntryActions.Children.Clear();
        if (IsTeacher)
        {
            _broadcastEntryStart = Ui.Button("启动直播", () => MediaPanel.Visibility = Visibility.Visible, primary: true);
            BroadcastEntryActions.Children.Add(_broadcastEntryStart);
        }
        else
        {
            _broadcastEntryJoin = Ui.Button("加入直播", async () =>
            {
                MediaPanel.Visibility = Visibility.Visible;
                if (_state?.Get("media").Str("receiverStatus") is not ("playing" or "playing-synthetic"))
                    await WatchTeacherAsync();
            }, primary: true);
            _broadcastEntryJoin.IsEnabled = false;
            BroadcastEntryActions.Children.Add(_broadcastEntryJoin);
        }
        BroadcastEntryActions.Children.Add(Ui.Button("收起", () =>
        {
            MediaPanel.Visibility = Visibility.Collapsed;
            BroadcastEntryPanel.Visibility = Visibility.Collapsed;
        }));
        MediaControls.Children.Clear();
        _runtimeRetry=Ui.Button("重试媒体组件准备",async()=>{if(_core!=null)await _core.CallAsync("runtime-retry");});
        _runtimeRetry.Visibility=Visibility.Collapsed;
        MediaControls.Children.Add(_runtimeRetry);
        if (!IsTeacher)
        {
            _studentWatch = Ui.Button("观看教师屏幕", async () => await WatchTeacherAsync(), primary: true);
            MediaControls.Children.Add(_studentWatch);
            return;
        }

        _mediaSource = new ChoicePicker { MinWidth = 190, Margin = new Thickness(0, 0, 8, 0), MinHeight = 30 };
        _mediaSource.SetItems(new[] { ("正在读取屏幕来源…", "") });
        MediaControls.Children.Add(_mediaSource);

        _mediaRefresh = Ui.Button("刷新来源", async () => await LoadMediaSourcesAsync());
        _mediaRefresh.Margin = new Thickness(0, 0, 8, 0);
        MediaControls.Children.Add(_mediaRefresh);

        _mediaStart = Ui.Button("开始广播", async () => await StartBroadcastAsync(), primary: true);
        _mediaStart.Margin = new Thickness(0, 0, 8, 0);
        MediaControls.Children.Add(_mediaStart);

        _mediaStop = Ui.Button("停止广播", async () => await StopBroadcastAsync());
        _mediaStop.Margin = new Thickness(0, 0, 8, 0);
        MediaControls.Children.Add(_mediaStop);

        _mediaContinue = Ui.Button("继续广播", async () => await ContinueBroadcastAsync());
        _mediaContinue.Visibility = Visibility.Collapsed;
        MediaControls.Children.Add(_mediaContinue);

        _mediaIdleTimer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(2) };
        _mediaIdleTimer.Tick += async (_, _) => await ReportIdleAsync();
        _mediaIdleTimer.Start();
    }

    private async Task LoadMediaSourcesAsync()
    {
        if (_core == null || !IsTeacher) return;
        try
        {
            var result = await _core.CallAsync("media-sources", null, 60);
            var items = new List<(string Text, string Tag)>();
            foreach (var item in result.Get("sources").Arr())
            {
                var token = item.Str("token");
                if (string.IsNullOrWhiteSpace(token)) continue;
                items.Add((item.Str("label", token), token));
            }
            if (items.Count == 0) items.Add(("未发现可广播的屏幕来源", ""));
            var previous = _mediaSource?.SelectedTag ?? "";
            _mediaSource?.SetItems(items, items.Any(item => item.Tag == previous) ? previous : null);
            var runtime = result.Get("runtime");
            if (result.Str("reason") is { Length: > 0 } reason)
                MediaStatus.Text = reason;
            else if (items.Count == 1 && items[0].Tag.Length == 0 && runtime != null)
                MediaStatus.Text = "未发现屏幕来源；请确认桌面可被捕获。";
        }
        catch (CoreException error)
        {
            MediaStatus.Text = "读取屏幕来源失败：" + MapError(error.Message);
        }
    }

    private async Task StartBroadcastAsync()
    {
        if (_core == null) return;
        var token = _mediaSource?.SelectedTag ?? "";
        if (string.IsNullOrWhiteSpace(token))
        {
            await ShowOperationErrorAsync("没有可广播的屏幕来源", "请先刷新来源并选择一个显示器。");
            return;
        }
        _broadcastBorder?.Close(); _broadcastBorder=null;
        _cursorHighlight?.Close(); _cursorHighlight=null;
        MediaStatus.Text = "正在开始广播…";
        try
        {
            var result = await _core.CallAsync("media-start", new JsonObject { ["sourceToken"] = token }, 180);
            ApplyMediaState(result.Get("media"));
        }
        catch (CoreException error)
        {
            await ShowOperationErrorAsync("无法开始屏幕广播", MapError(error.Message));
            MediaStatus.Text = "广播未开始：" + MapError(error.Message);
        }
    }

    private async Task StopBroadcastAsync()
    {
        if (_core == null) return;
        try
        {
            var result = await _core.CallAsync("media-stop", null, 120);
            ApplyMediaState(result.Get("media"));
        }
        catch (CoreException error)
        {
            await ShowOperationErrorAsync("停止广播失败", MapError(error.Message));
        }
    }

    private async Task ContinueBroadcastAsync()
    {
        if (_core == null) return;
        try
        {
            var result = await _core.CallAsync("media-continue", null, 60);
            ApplyMediaState(result.Get("media"));
        }
        catch (CoreException error)
        {
            await ShowOperationErrorAsync("继续广播失败", MapError(error.Message));
        }
    }

    private async Task ReportIdleAsync()
    {
        if (_core == null || !IsTeacher) return;
        if (_state?.Get("media") == null) return;
        try
        {
            await _core.CallAsync("media-idle", new JsonObject { ["seconds"] = SystemIdleSeconds() }, 15);
        }
        catch (CoreException)
        {
            /* idle telemetry is advisory */
        }
    }

    /// <summary>
    /// Student-side explicit request for the current teacher broadcast. The teacher
    /// authority derives the assignment, grant and receiver from this demand; the
    /// window never fabricates a media assignment of its own.
    /// </summary>
    private async Task WatchTeacherAsync()
    {
        if (_core == null || IsTeacher || _watchPending) return;
        var media = _state?.Get("media");
        var broadcast = media.Str("broadcast");
        if (string.IsNullOrEmpty(broadcast))
        {
            MediaStatus.Text = "教师尚未开始屏幕广播";
            return;
        }
        MediaStatus.Text = "正在请求观看教师屏幕…";
        try
        {
            _watchPending=true;if(_studentWatch!=null)_studentWatch.IsEnabled=false;
            var result = await ActAsync("mediaDemand", new JsonObject
            {
                ["broadcast"] = broadcast,
                ["broadcastGeneration"] = media.Long("broadcastGeneration"),
            }, quiet: true);
            ApplyMediaState(result?.Get("media"));
            await RefreshAsync();
        }
        catch (CoreException error)
        {
            MediaStatus.Text = "无法观看教师屏幕：" + MapError(error.Message);
        }
        finally{_watchPending=false;ApplyMediaState(_state?.Get("media"));}
    }

    private static string MediaStateLabel(string state, string reason) => state switch
    {
        "starting" => "正在连接媒体服务器…",
        "ingress-ready" => "屏幕广播进行中",
        "idle-warning" => "电脑已 30 秒无操作，10 秒后将停止广播",
        "stopping" => "正在停止广播…",
        "stopped" => reason.Length > 0 ? "广播已停止：" + reason : "屏幕广播尚未开始",
        "cleanup-uncertain" => "广播已停止，但媒体服务器确认未完成：" + reason,
        "media-failed" => "媒体故障：" + reason,
        _ => reason.Length > 0 ? reason : "屏幕广播尚未开始",
    };

    private static string MediaReasonLabel(string reason) => reason switch
    {
        "teacher-stop" => "教师停止",
        "teacher-system-idle" => "电脑长时间无操作，已按规则自动停止",
        "teacher-idle-stop" => "教师选择在空闲提醒时停止",
        "classroom-ended" => "课堂已结束",
        "teacher-exit" => "教师端退出",
        "teacher-lease-expired" => "教师端连接中断",
        "media-host-lost" => "媒体服务器连接丢失",
        "insufficient-allowance" => "媒体用量额度已用尽",
        "server-media-ended" => "媒体服务结束了本次广播",
        "start-failed" => "启动失败，清理已执行",
        "media-failure" => "媒体管道故障",
        _ => reason,
    };

    private void ApplyMediaState(JsonNode? media)
    {
        if (media == null) return;
        var provisioning=media.Get("provisioning");
        if(_runtimeRetry!=null)_runtimeRetry.Visibility=provisioning.Str("phase")=="failed"?Visibility.Visible:Visibility.Collapsed;
        var state = media.Str("state", "stopped");
        _mediaState = state;
        if(state!="idle-warning" && _mediaWarningOpen) {
            _mediaWarningCancelled=true;
            _mediaWarningDialog?.Close();
        }
        if(IsTeacher){
            var device=media.Get("capture").Str("device");
            if(state is "ingress-ready" or "idle-warning") { if(_cursorHighlight==null){_cursorHighlight=new CursorHighlight();_cursorHighlight.Show();} }
            else {_cursorHighlight?.Close();_cursorHighlight=null;}
            if(state is not ("ingress-ready" or "idle-warning") || device.Length==0){_broadcastBorder?.Close();_broadcastBorder=null;}
            else if(_broadcastBorder?.Device!=device){_broadcastBorder?.Close();_broadcastBorder=BroadcastBorder.Open(device);}
        }
        _frameBroadcast = media.Str("broadcast");
        _frameGeneration = media.Long("broadcastGeneration");
        var rawReason = media.Str("reason");
        var label = MediaStateLabel(state, MediaReasonLabel(rawReason));
        MediaStatus.Text = label;
        var live = state is "starting" or "ingress-ready" or "idle-warning" or "stopping";
        if(IsTeacher)MediaStatus.Text=media.Str("sourceError") is {Length:>0} sourceError?sourceError:label;
        if (_mediaStart != null) _mediaStart.IsEnabled = IsTeacher && !live && Classroom != null && !Classroom.HasEnded();
        if (_mediaStop != null) _mediaStop.IsEnabled = IsTeacher && live;
        if (_mediaContinue != null) _mediaContinue.Visibility = state == "idle-warning" ? Visibility.Visible : Visibility.Collapsed;
        if (media.Get("sources") is JsonArray sources && _mediaSource != null && sources.Count > 0 && _mediaSource.SelectedIndex < 0)
            _ = LoadMediaSourcesAsync();
        if (!IsTeacher)
        {
            var receiverStatus=media.Str("receiverStatus");
            var hasBroadcast=!string.IsNullOrEmpty(media.Str("broadcast"));
            var receiverFailed=state=="media-failed" || media.Str("error").Length>0 || receiverStatus is "retirement-uncertain" or "stream-unbound";
            MediaStatus.Text = provisioning.Str("phase") is "preparing" or "failed" ? provisioning.Str("message") :
                !hasBroadcast ? "等待教师开始广播" :
                receiverFailed ? "画面连接中断，请点击重新连接" :
                receiverStatus=="playing" ? "正在观看教师屏幕" :
                receiverStatus is "grant-pending" or "helper-starting" or "helper-ready" or "room-joined" or "stream-bound" ? "正在连接教师画面…" :
                media.Get("assignment")!=null ? "画面已停止，可重新连接" :
                media.Str("reason")=="capacity-or-allowance-unavailable" ? "当前观看容量不足，可稍后重试" :
                media.Str("reason").StartsWith("所有可用媒体 AppId", StringComparison.Ordinal) ? media.Str("reason") :
                "教师正在广播，等待分配画面";
            if (_studentWatch != null)
            {
                var receiverState = media.Str("receiverStatus");
                var playing = receiverState is "playing" or "playing-synthetic";
                var connecting = receiverState is "grant-pending" or "helper-starting" or "helper-ready" or "room-joined" or "stream-bound";
                var failed = state == "media-failed" || media.Str("error").Length > 0 || receiverState is "retirement-uncertain" or "stopped" or "stream-unbound";
                _studentWatch.Content = playing ? "正在观看教师屏幕" : connecting && !failed ? "正在连接…" : media.Get("assignment") != null || failed ? "重新连接" : "观看教师屏幕";
                _studentWatch.IsEnabled = !_watchPending && !playing && (!connecting || failed) && !string.IsNullOrEmpty(media.Str("broadcast"));
            }
            // The window owns the actual surface: keep the last painted frame while
            // playback continues, and clear it as soon as playback stops or fails.
            if (!MediaFrameSelfTest && (!hasBroadcast || receiverFailed || receiverStatus == "stopped"))
            {
                ScreenFrameHost.Visibility = Visibility.Collapsed;
                ScreenFrame.Source = null;
                _frameBitmap = null;
            }
        }
        BroadcastEntryStatus.Text = MediaStatus.Text;
        if (_broadcastEntryJoin != null)
        {
            var playing = media.Str("receiverStatus") is "playing" or "playing-synthetic";
            _broadcastEntryJoin.Content = playing ? "查看直播" : "加入直播";
            _broadcastEntryJoin.IsEnabled = playing || (_studentWatch?.IsEnabled == true);
        }
        if (_broadcastEntryStart != null)
        {
            _broadcastEntryStart.Content = live ? "查看直播" : "启动直播";
            _broadcastEntryStart.IsEnabled = Classroom != null && !Classroom.HasEnded();
        }
    }

    private void ScreenFrameHost_SizeChanged(object sender, SizeChangedEventArgs e)
    {
        // The screen broadcast is always shown in the mainstream 16:9 frame; the
        // decoded BGRA frame is 1920x1080 and is letterboxed, never stretched.
        var width = ScreenFrameHost.ActualWidth > 0 ? ScreenFrameHost.ActualWidth : e.NewSize.Width;
        if (width <= 0) return;
        var height = Math.Round(width * 9.0 / 16.0);
        if (Math.Abs(ScreenFrameHost.Height - height) > 1) ScreenFrameHost.Height = height;
    }

    internal bool MediaFrameSelfTest;
    private WriteableBitmap? _frameBitmap;
    private byte[] _frameBuffer = Array.Empty<byte>();
    private readonly byte[] _frameMarker = new byte[4];
    private long _lastFrameSeq;
    private int _frameReading;
    private string _mediaState = "stopped";
    private string _frameBroadcast = "";
    private long _frameGeneration;

    /// <summary>
    /// Paints one decoded frame announced by the core. The frame bytes stay in the
    /// bounded shared buffer; this handler copies them into the WPF surface. A burst
    /// of frames never queues: while a copy is in progress newer frames are dropped.
    /// </summary>
    private async Task ShowMediaFrameAsync(JsonNode frame)
    {
        if (IsTeacher) return;
        var seq = frame.Long("seq");
        if (seq <= _lastFrameSeq) return;
        var file = frame.Str("file");
        var width = (int)frame.Long("width");
        var height = (int)frame.Long("height");
        var stride = (int)frame.Long("stride");
        if (file.Length == 0 || width != 1920 || height != 1080 || stride != width * 4) return;
        var broadcast = frame.Str("broadcast");
        var broadcastGeneration = frame.Long("broadcastGeneration");
        if (Interlocked.CompareExchange(ref _frameReading, 1, 0) != 0) return;
        try
        {
            var expected = stride * height;
            // [before marker][pixels][after marker]: both markers must match the
            // announced sequence, proving the read did not overlap another write.
            if (_frameBuffer.Length != expected + 8) _frameBuffer = new byte[expected + 8];
            var raw = _frameBuffer;
            await using (var stream = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite, 1 << 20, true))
            {
                var read = 0;
                while (read < raw.Length)
                {
                    var chunk = await stream.ReadAsync(raw.AsMemory(read, raw.Length - read));
                    if (chunk <= 0) break;
                    read += chunk;
                }
                if (read < raw.Length) return;
                // A writer could start after our first marker read, yet before
                // pixels finished copying. Recheck the opening marker after the full read.
                if (await RandomAccess.ReadAsync(stream.SafeFileHandle, _frameMarker, 0) != _frameMarker.Length
                    || BitConverter.ToUInt32(_frameMarker, 0) != (uint)seq) return;
            }
            var before = BitConverter.ToUInt32(raw, 0);
            var after = BitConverter.ToUInt32(raw, (int)expected + 4);
            // The frame event is raised on a reader thread; every WPF object and every
            // bitmap property below is touched on the window dispatcher only, and the
            // frame is dropped if its sequence/scope is stale or playback stopped
            // while the asynchronous read was in flight.
            await Dispatcher.InvokeAsync(() =>
            {
                try
                {
                    if (seq <= _lastFrameSeq) return;
                    if (before != (uint)seq || after != (uint)seq)
                    {
                        return;
                    }
                    if (_mediaState is not ("starting" or "ingress-ready" or "idle-warning")) return;
                    if (broadcast.Length > 0 && (broadcast != _frameBroadcast || broadcastGeneration != _frameGeneration)) return;
                    if (_frameBitmap == null || _frameBitmap.PixelWidth != width || _frameBitmap.PixelHeight != height)
                    {
                        _frameBitmap = new WriteableBitmap(width, height, 96, 96, PixelFormats.Bgra32, null);
                        ScreenFrame.Source = _frameBitmap;
                    }
                    _frameBitmap.WritePixels(new Int32Rect(0, 0, width, height), raw, stride, 4);
                    _lastFrameSeq = seq;
                    if (ScreenFrameHost.Visibility != Visibility.Visible)
                    {
                        ScreenFrameHost.Visibility = Visibility.Visible;
                        MediaStatus.Text = "正在接收教师屏幕画面";
                    }
                }
                catch (Exception error)
                {
                    App.Trace("media frame paint failed: " + error);
                    ShowError("显示教师画面失败：" + error.Message);
                }
            });
        }
        catch (IOException error)
        {
            App.Trace("media frame read failed: " + error.Message);
        }
        catch (Exception error)
        {
            App.Trace("media frame paint failed: " + error);
            await Dispatcher.InvokeAsync(() => ShowError("显示教师画面失败：" + error.Message));
        }
        finally
        {
            Interlocked.Exchange(ref _frameReading, 0);
        }
    }

    /// <summary>Renders the media surface from authoritative state after each refresh.</summary>
    private void RenderMedia()
    {
        var media = _state?.Get("media");
        if (media == null)
        {
            if (MediaStatus != null)
                MediaStatus.Text = IsTeacher ? "尚未开始屏幕广播" : "等待课堂媒体状态";
            return;
        }
        ApplyMediaState(media);
    }

    private async void OnCoreEvent(string name, JsonNode? data)
    {
        if(name=="media.status"&&data!=null&&!IsTeacher){
            var status=data.Str("status");
            Dispatcher.BeginInvoke(new Action(()=>{if(_state?.Get("media") is JsonObject media){media["receiverStatus"]=status;ApplyMediaState(media);}}));
            return;
        }
        if (name == "media.frame" && data != null && !IsTeacher)
        {
            await ShowMediaFrameAsync(data);
            return;
        }
        if (name != "media.state" || data == null) return;
        // Never block the core stdout reader on UI work: a modal dialog opened here
        // would stop draining the pipe, stall the core event loop and expire the
        // host lease. Post the UI update and return to the reader immediately.
        Dispatcher.BeginInvoke(new Action(() =>
        {
            ApplyMediaState(data);
            if (data.Str("state") == "idle-warning" && !_mediaWarningOpen)
            {
                _mediaWarningOpen = true;
                _ = PromptIdleWarningAsync(data.Long("seconds") > 0 ? (int)data.Long("seconds") : 10);
            }
        }));
        await Task.CompletedTask;
    }

    private async Task PromptIdleWarningAsync(int seconds)
    {
        try
        {
            _mediaWarningCancelled=false;
            var remaining = Math.Max(1, seconds);
            var dialog = new MessageDialogWindow(
                "屏幕广播即将停止",
                IdleWarningText(remaining),
                "继续广播会重新开始闲置计时。",
                new[] { "继续广播", "立即停止广播" },
                0,
                1,
                MessageBoxImage.Warning)
            {
                Owner = IsLoaded && IsVisible ? this : null,
            };
            _mediaWarningDialog=dialog;
            // Live countdown: the authority also enforces the same 10 s deadline, so
            // the broadcast stops even if this window is left untouched.
            var timer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(1) };
            timer.Tick += (_, _) =>
            {
                remaining -= 1;
                if (remaining <= 0)
                {
                    timer.Stop();
                    if (dialog.IsVisible) dialog.Close();
                }
                else dialog.SetMessage(IdleWarningText(remaining));
            };
            timer.Start();
            var answer = dialog.ShowDialog();
            timer.Stop();
            if(_mediaWarningCancelled)return;
            if (answer == true && dialog.Response == 0) await ContinueBroadcastAsync();
            else await StopBroadcastAsync();
        }
        finally
        {
            _mediaWarningDialog=null;
            _mediaWarningOpen = false;
        }
    }

    private static string IdleWarningText(int seconds) =>
        $"电脑已 30 秒无操作，{seconds} 秒后将停止广播。课堂和作业会保留。";
}
