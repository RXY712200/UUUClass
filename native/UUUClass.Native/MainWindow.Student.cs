using System.IO;
using System.Text.Json.Nodes;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using UUUClass.Native.Core;

namespace UUUClass.Native;

/// <summary>Shared state helpers plus the networked student workflow.</summary>
public partial class MainWindow
{
    private TextBlock _identitySummary = null!;
    private Button _joinButton = null!;
    private Button _attendancePending = null!;
    private Button _checkPending = null!;
    private Button _presencePending = null!;
    private StackPanel _materialsPanel = null!;
    private JsonNode? _joinStatus;
    private string _loadedExerciseId = "";
    // The exercise id whose switch the student declined: keep showing the current
    // unsaved document without repeatedly prompting, and never claim it is loaded.
    private string _declinedExerciseId = "";

    private string _pendingExerciseId = "";
    private Button? _switchExercise;
    private string _shownAttendance = "";
    private string _shownCheck = "";
    private string _shownChallenge = "";
    private readonly HashSet<string> _ackedChecks = new();
    private readonly HashSet<string> _dismissedAttendance = new();
    private readonly Dictionary<string, string> _materialCache = new();

    // ------------------------------------------------------------ helpers

    public JsonNode? CurrentExercise()
    {
        var exercises = Classroom.Get("exercises").Arr();
        return exercises.At(-1);
    }

    public IEnumerable<(string Id, JsonNode? Record)> StudentKeys(JsonNode? classroom)
    {
        var seen = new HashSet<string>();
        if (classroom == null) yield break;
        void Offer(string? id)
        {
            if (!string.IsNullOrEmpty(id) && seen.Add(id)) { }
            else if (!string.IsNullOrEmpty(id) && seen.Contains(id)) seen.Remove(id);
        }
        var ids = new List<string>();
        void Add(string? id)
        {
            if (string.IsNullOrEmpty(id)) return;
            if (ids.Contains(id)) return;
            ids.Add(id);
        }
        foreach (var item in classroom.Get("roster").Arr()) Add(item?.GetValue<string>());
        foreach (var (key, _) in classroom.Get("students").Entries()) Add(key);
        foreach (var (key, _) in classroom.Get("unmatched").Entries()) Add(key);
        foreach (var (key, _) in classroom.Get("identityArchive").Entries()) Add(key);
        foreach (var exercise in classroom.Get("exercises").Arr())
        {
            foreach (var (key, _) in exercise.Get("drafts").Entries()) Add(key);
            foreach (var (key, _) in exercise.Get("submissions").Entries()) Add(key);
        }
        foreach (var round in classroom.Get("attendance").Arr())
            foreach (var (key, _) in round.Get("confirmations").Entries()) Add(key);
        foreach (var id in ids) yield return (id, classroom.Get("unmatched").Get(id) ?? classroom.Get("students").Get(id));
    }

    public string StudentLabel(JsonNode? classroom, string? id, bool historical = false)
    {
        if (classroom == null || string.IsNullOrEmpty(id)) return "学号未知";
        var self = _state.Get("identity");
        if (!IsTeacher && self.Str("id") == id)
        {
            var label = self.Str("label");
            if (label.Length > 0) return label;
            var numberText = self.Str("studentId", id.All(char.IsDigit) ? id : "");
            return (numberText.Length == 0 ? "学号未知" : "学号 " + numberText)
                + " · " + self.Str("name", "姓名未知");
        }
        var unmatched = classroom.Get("unmatched").Get(id);
        if (unmatched != null && !historical)
        {
            return $"{unmatched.Str("label", "未知")} · 填报学号：{unmatched.Str("claimedId", "未知")} · 填报姓名：{unmatched.Str("claimedName", "未知")}";
        }
        if (unmatched != null)
            return $"{unmatched.Str("label", "未知")} · 填报学号：{unmatched.Str("claimedId", "未知")} · 填报姓名：{unmatched.Str("claimedName", "未知")}";
        var record = classroom.Get("students").Get(id) ?? classroom.Get("identityArchive").Get(id);
        var name = record.Str("name", "");
        var number = record.Str("studentId");
        if (record == null && id.All(char.IsDigit)) number = id;
        var displayId = number.Length == 0 ? "学号未知" : "学号 " + number;
        return displayId + " · " + (string.IsNullOrWhiteSpace(name) ? "姓名未知" : name);
    }

    private bool _renderEditorBusy;

    private async void RenderEditorFromState()
    {
        if (IsTeacher || _renderEditorBusy) return;
        var exercise = CurrentExercise();
        var identityId = _state.Get("identity").Str("id");
        var submission = exercise?.Get("submissions").Get(identityId);
        var draft = exercise?.Get("drafts").Get(identityId);
        var exerciseId = exercise?.Str("id") ?? "";
        if (exerciseId != _loadedExerciseId)
        {
            _pendingExerciseId = exerciseId;
            if (exerciseId != _declinedExerciseId)
            {
                _renderEditorBusy = true;
                try
                {
                    var applied = await TryApplyExerciseAsync(exercise, exerciseId, submission ?? draft);
                    if (!applied) return;
                }
                finally
                {
                    _renderEditorBusy = false;
                }
            }
            else
            {
                // The student declined once. Keep showing the document they are
                // editing and expose an explicit action instead of prompting again.
                UpdateSwitchAction();
                return;
            }
        }
        else
        {
            _pendingExerciseId = "";
            _declinedExerciseId = "";
            UpdateSwitchAction();
        }
        UpdateAnswerButtons(exercise);
        if (!IsTeacher)
        {
            var title = submission != null ? "已交卷 · " + exercise.Str("title", "") : exercise.Str("title", "暂无练习");
            ExerciseTitle.Text = string.IsNullOrEmpty(title) ? "暂无练习" : title;
            if (submission != null) _reviewOverride = null;
        }
    }

    /// <summary>
    /// Applies the exercise document only when the unsaved-work decision allows it.
    /// Returns false when the student cancelled or the save failed; the caller keeps
    /// the current document and the pending exercise stays visible as an action.
    /// </summary>
    private string _loadedCssPolicy = "choice";

    private async Task<bool> TryApplyExerciseAsync(JsonNode? exercise, string exerciseId, JsonNode? source)
    {
        if (IsLocalDirty)
        {
            var decision = await AskUnsavedLocalAsync();
            if (decision == "cancel")
            {
                _declinedExerciseId = exerciseId;
                ShowInfo("已保留尚未保存的内容，未切换到新的练习文档。可在编辑区上方随时切换到新练习。");
                UpdateSwitchAction();
                return false;
            }
            if (decision == "save" && !await SaveLocalAsync(false))
            {
                _declinedExerciseId = exerciseId;
                UpdateSwitchAction();
                return false;
            }
        }
        _resources=(source ?? exercise).Get("resources")?.DeepClone();
        _suppressCssEvents = true;
        if (source != null)
        {
            HtmlEditor.Text = source.Str("html");
            CssEditor.Text = source.Str("css");
            CssFilename.Text = source.Str("cssFilename");
            SelectCssMode(source.Str("cssMode") == "external");
            // Work saved before cssMode existed keeps its saved stylesheet visible.
            _legacyPreviewCss = source.Get("cssMode") == null && !string.IsNullOrWhiteSpace(source.Str("css"));
        }
        else if (exercise != null)
        {
            HtmlEditor.Text = exercise.Str("html");
            CssEditor.Text = exercise.Str("css");
            CssFilename.Text = exercise.Str("cssFilename");
            SelectCssMode(exercise.Str("cssPolicy", "choice") == "external");
            _legacyPreviewCss = false;
        }
        _suppressCssEvents = false;
        _localPath = "";
        _resourcePath = "";
        _localBaseline = LocalEditorSnapshot();
        IsLocalDirty = false;
        _declinedExerciseId = "";
        _pendingExerciseId = "";
        _loadedExerciseId = exerciseId;
        _loadedCssPolicy = exercise.Str("cssPolicy", "choice");
        ApplyCssLayout();
        RenderPreview(true);
        UpdateSwitchAction();
        if(exerciseId.Length>0)_ = PromptExerciseSaveAsync(exerciseId);
        return true;
    }

    private async Task PromptExerciseSaveAsync(string exerciseId)
    {
        while(_localSaveTask!=null)await _localSaveTask;
        if(_loadedExerciseId!=exerciseId || _localPath.Length>0)return;
        if(!await SaveLocalAsync(true) && _loadedExerciseId==exerciseId)
            ShowError("本练习尚未保存到本地。请点击“保存到本地”重新选择位置；课堂签到和交卷不受影响。");
    }

    /// <summary>Explicit escape hatch after a declined prompt; never auto-prompts.</summary>
    private async void SwitchToPendingExerciseAsync()
    {
        var exercise = CurrentExercise();
        var exerciseId = exercise?.Str("id") ?? "";
        if (exerciseId.Length == 0 || exerciseId == _loadedExerciseId) return;
        var identityId = _state.Get("identity").Str("id");
        var source = exercise.Get("submissions").Get(identityId) ?? exercise.Get("drafts").Get(identityId);
        _declinedExerciseId = "";
        _renderEditorBusy = true;
        try
        {
            await TryApplyExerciseAsync(exercise, exerciseId, source);
        }
        finally
        {
            _renderEditorBusy = false;
        }
    }

    private void UpdateSwitchAction()
    {
        if (_switchExercise == null) return;
        var pending = !string.IsNullOrEmpty(_pendingExerciseId) && _pendingExerciseId != _loadedExerciseId;
        _switchExercise.Visibility = pending ? Visibility.Visible : Visibility.Collapsed;
        if (!pending) return;
        var title = CurrentExercise()?.Str("title", "");
        _switchExercise.Content = string.IsNullOrWhiteSpace(title) ? "切换到当前练习" : "切换到当前练习：" + title;
    }
    // ------------------------------------------------------- student bar

    private void BuildStudentBar()
    {
        var bar = StudentBarPanel;
        bar.Children.Clear();
        _identitySummary = new TextBlock
        {
            Text = "尚未加入课堂",
            FontSize = 13,
            Foreground = (Brush)FindResource("Muted"),
            VerticalAlignment = VerticalAlignment.Center,
            Margin = new Thickness(0, 0, 12, 0),
        };
        bar.Children.Add(_identitySummary);
        _joinButton = Button2("加入课堂", async () =>
        {
            await ShowJoinDialogAsync();
        });
        bar.Children.Add(_joinButton);
        _attendancePending = Button2("签到待确认", async () =>
        {
            var round = Classroom.Get("attendance").At(-1);
            if (round != null) await ShowAttendanceDialogAsync(round);
        });
        _attendancePending.Visibility = Visibility.Collapsed;
        bar.Children.Add(_attendancePending);
        _checkPending = Button2("课堂抽查待确认", async () => await ShowCheckDialogAsync(_state.Get("check")));
        _checkPending.Visibility = Visibility.Collapsed;
        bar.Children.Add(_checkPending);
        _presencePending = Button2("席位确认待处理", async () => await ShowPresenceDialogAsync());
        _presencePending.Visibility = Visibility.Collapsed;
        bar.Children.Add(_presencePending);
        _materialsPanel = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
        bar.Children.Add(_materialsPanel);
        bar.Children.Add(Button2("打开本地图片", async () => await OpenLocalImageAsync()));
        bar.Children.Add(Button2("未确认内容", async () => await ShowPendingArchiveAsync()));
    }

    private void RenderStudentPanels()
    {
        var identity = _state.Get("identity");
        var joined = !string.IsNullOrEmpty(identity.Str("id"));
        _identitySummary.Text = joined ? "已加入：" + StudentLabel(Classroom, identity.Str("id"), true) : "尚未加入课堂";
        _joinButton.Content = joined ? "查看加入信息" : "加入课堂";
        var round = Classroom.Get("attendance").At(-1);
        var roundOpen = round != null && round.Get("closed") == null && round.Long("until") > Now() && round.Get("confirmed") == null;
        _attendancePending.Visibility = roundOpen ? Visibility.Visible : Visibility.Collapsed;
        var check = _state.Get("check");
        var checkOpen = check != null && check.Long("until") > Now();
        _checkPending.Visibility = checkOpen ? Visibility.Visible : Visibility.Collapsed;
        var challenge = _state.Str("challenge");
        _presencePending.Visibility = !string.IsNullOrEmpty(challenge) ? Visibility.Visible : Visibility.Collapsed;
        RenderMaterials();
        AutoOpenStudentDialogs(round, roundOpen, check, checkOpen, challenge);
        _ = SyncJoinStatusAsync();
    }

    private void RefreshCountdownsStudent()
    {
        UpdateStatus();
    }

    private void AutoOpenStudentDialogs(JsonNode? round, bool roundOpen, JsonNode? check, bool checkOpen, string challenge)
    {
        if (!OnCurrentDesktop()) return;
        if (roundOpen && round.Str("id") != _shownAttendance && !_dismissedAttendance.Contains(round.Str("id")))
        {
            _shownAttendance = round.Str("id");
            _ = ShowAttendanceDialogAsync(round);
        }
        if (checkOpen && check.Str("id") != _shownCheck)
        {
            _shownCheck = check.Str("id");
            _ = ShowCheckDialogAsync(check);
        }
        if (!string.IsNullOrEmpty(challenge) && challenge != _shownChallenge)
        {
            _shownChallenge = challenge;
            _ = ShowPresenceDialogAsync();
        }
    }

    private async Task SyncJoinStatusAsync()
    {
        if (_core == null) return;
        try
        {
            var status = await _core.CallAsync("join-status", null, 20);
            var recovered = _joinStatus.Str("phase") != "ready" && status.Str("phase") == "ready";
            _joinStatus = status;
            var phase = status.Str("phase");
            if (recovered && !Classroom.HasEnded()) {
                await Task.Delay(1000);
                foreach (var key in _materialState.Where(pair => pair.Value == "failed" && _materialAttempts.GetValueOrDefault(pair.Key) < 3).Select(pair => pair.Key).ToArray()) _materialState.Remove(key);
                RenderMaterials();
            }
            SetTransportNote(phase switch
            {
                "ready" => "教师端课堂连接",
                "connecting" => "正在连接教师端",
                "disconnected" => "与教师端断开，正在重连",
                "identity-mismatch" => "教师证书校验失败",
                "error" => "连接失败",
                "revoked" => "课堂连接已撤销",
                _ => "尚未加入课堂",
            });
            if (phase is "error" or "identity-mismatch" or "revoked")
                ShowError(status.Str("message"));
        }
        catch
        {
            // join status is advisory
        }
    }

    private async Task ShowJoinDialogAsync()
    {
        if (_bridge == null) return;
        var dialog = new JoinWindow(_joinStatus) { Owner = this };
        if (dialog.ShowDialog() != true) return;
        await ApplyJoinAsync(dialog.JoinText, dialog.StudentId, dialog.StudentName);
    }

    /// <summary>Applies a join bundle and identity, shared by paste, file dialog and drop.</summary>
    internal async Task ApplyJoinAsync(string joinText, string studentId, string studentName)
    {
        try
        {
            if (!string.IsNullOrWhiteSpace(joinText))
            {
                var configured = await _core!.CallAsync("import-join", new JsonObject { ["value"] = joinText }, 60);
                if (!configured.Bool("enabled"))
                {
                    ShowError(configured.Str("message", "未能识别课堂加入信息。"));
                    return;
                }
            }
            var joined = await ActAsync("join", new JsonObject
            {
                ["id"] = studentId,
                ["name"] = studentName,
            }, quiet: true);
            if (joined == null || string.IsNullOrEmpty(joined.Get("identity").Str("id"))) return;
            var label = _state.Get("identity").Str("label");
            ShowInfo(string.IsNullOrEmpty(label) ? "已加入课堂。" : $"未匹配名单，已作为{label}加入。作答和签到会保留。");
            await RefreshAsync();
        }
        catch (CoreException error)
        {
            ShowError(MapError(error.Message));
        }
    }

    private async Task ShowAttendanceDialogAsync(JsonNode round)
    {
        var dialog = new CountdownWindow("课堂签到",
            "教师已发起签到。请在倒计时结束前确认；确认结果会计入课堂记录。", round.Long("until"),
            new[] { ("确认签到", "confirm"), ("稍后", "later") })
        { Owner = this };
        var response = dialog.ShowDialog();
        if (dialog.Decision == "confirm")
        {
            await ActAsync("confirm", new JsonObject { ["check"] = round.Str("id") });
        }
        else _dismissedAttendance.Add(round.Str("id"));
    }

    private async Task ShowCheckDialogAsync(JsonNode? check)
    {
        if (check == null) return;
        var id = check.Str("id");
        var trigger = check.Str("trigger") == "automatic" ? "随机课堂抽查：" : "教师课堂抽查：";

        var dialog = new CountdownWindow("课堂抽查",
            trigger + "请确认你仍在课堂。超时未确认会按“未应”记录。", check.Long("until"),
            new[] { ("我在课堂", "confirm"), ("无法确认", "decline"), ("稍后", "later") })
        { Owner = this };
        dialog.Loaded += (_, _) => _ = AcknowledgeAsync();
        async Task AcknowledgeAsync() {
            if (!_ackedChecks.Contains(id) && await ActAsync("checkAck", new JsonObject { ["check"] = id }) != null) _ackedChecks.Add(id);
        }
        dialog.ShowDialog();
        if (dialog.Decision is "confirm" or "decline")
            await ActAsync("checkRespond", new JsonObject { ["check"] = id, ["decision"] = dialog.Decision });
    }

    private async Task ShowPresenceDialogAsync()
    {
        var challenge = _state.Str("challenge");
        if (string.IsNullOrEmpty(challenge)) return;
        var dialog = new MessageDialogWindow("课堂席位确认",
            "课堂席位已满，教师端正在确认你是否仍在课堂。请及时确认以保留席位；未确认可能释放当前会话，但已有作答记录会保留。",
            "", new[] { "我仍在课堂", "稍后" }, 0, 1, MessageBoxImage.Question)
        { Owner = this };
        var confirmed = dialog.ShowDialog() == true && dialog.Response == 0;
        if (confirmed) await ActAsync("present", new JsonObject { ["challenge"] = challenge });
    }

    private async void ApplyStudentWindowPolicy()
    {
        if (IsTeacher || _core == null || _windowPolicyApplying) return;
        var policy = _state.Get("windowPolicy");
        var identity = _state.Get("identity");
        var phase = _joinStatus.Str("phase");
        // An expired local test release restores the teacher policy immediately.
        if (_windowReleaseUntil > 0 && DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() >= _windowReleaseUntil)
            _windowReleaseUntil = 0;
        var released = _windowReleaseUntil > 0;
        var enabled = !string.IsNullOrEmpty(identity.Str("id")) && Classroom != null && !Classroom.HasEnded()
                      && phase == "ready" && policy != null;
        var active = enabled && policy.Bool("active") && !released;
        var onTop = enabled && policy.Bool("onTop") && !released;
        if (active == _windowPolicyActive && onTop == _windowPolicyOnTop) return;
        _windowPolicyApplying = true;
        try
        {
            await _core.CallAsync("apply-window-policy", new JsonObject
            {
                ["policy"] = new JsonObject { ["active"] = active, ["onTop"] = onTop },
            });
            _windowPolicyActive = active;
            _windowPolicyOnTop = onTop;
        }
        catch (CoreException error)
        {
            System.Diagnostics.Debug.WriteLine("window policy: " + error.Message);
        }
        finally
        {
            _windowPolicyApplying = false;
        }
    }

    private bool _windowPolicyApplying;
    private bool _windowPolicyActive;
    private bool _windowPolicyOnTop;
    private long _windowReleaseUntil;

    /// <summary>Reads the authorized local window release, if any, and re-applies policy.</summary>
    internal async Task RefreshMaintenanceReleaseAsync()
    {
        if (_core == null || IsTeacher) return;
        try
        {
            var status = await _core.CallAsync("student-maintenance-status");
            _windowReleaseUntil = status.Get("windowRelease").Long("releasedUntil");
            if(!status.Bool("localActive")&&_administratorEnabled){_administratorEnabled=false;_administratorState=null;BuildMenu();}
            ApplyStudentWindowPolicy();
        }
        catch (CoreException)
        {
            /* status is advisory; the policy stays enforced */
        }
    }

    // ----------------------------------------------------------- materials

    private readonly Dictionary<string, string> _materialState = new();
    private readonly HashSet<string> _materialPending = new();
    private readonly Dictionary<string, int> _materialAttempts = new();

    /// <summary>
    /// Classroom images download automatically as soon as they arrive (join,
    /// rejoin or a late reconnect), are cached by the core in the student materials
    /// directory and are only opened in the viewer when the student clicks them.
    /// </summary>
    private void RenderMaterials()
    {
        if (_materialsPanel == null) return;
        _materialsPanel.Children.Clear();
        var materials = Classroom.Get("materials").Arr();
        var currentIds = materials.Select(item => item.Str("id")).ToHashSet();
        foreach (var key in _materialCache.Keys.Where(key => !currentIds.Contains(key)).ToArray()) _materialCache.Remove(key);
        foreach (var key in _materialState.Keys.Where(key => !currentIds.Contains(key)).ToArray()) _materialState.Remove(key);
        foreach (var key in _materialAttempts.Keys.Where(key => !currentIds.Contains(key)).ToArray()) _materialAttempts.Remove(key);
        if (materials.Count == 0) return;
        _materialsPanel.Children.Add(new TextBlock { Text = "课堂图片", FontSize = 12, Margin = new Thickness(0, 0, 6, 0), VerticalAlignment = VerticalAlignment.Center });
        foreach (var material in materials)
        {
            var id = material.Str("id");
            var name = material.Str("name", "课堂图片");
            var state = _materialCache.ContainsKey(id) ? "available" : _materialState.GetValueOrDefault(id, "");
            var button = Button2(
                state switch
                {
                    "downloading" => name + "（下载中…）",
                    "failed" => name + "（下载失败，点击重试）",
                    _ => name,
                },
                async () => await OpenMaterialAsync(material));
            button.FontSize = 12;
            button.IsEnabled = state != "downloading";
            _materialsPanel.Children.Add(button);
            if (state.Length == 0 && !Classroom.HasEnded()) _ = Dispatcher.InvokeAsync(async () => await DownloadMaterialAsync(material, false));
        }
    }

    private async Task DownloadMaterialAsync(JsonNode material, bool userInitiated)
    {
        var id = material.Str("id");
        if (Classroom.HasEnded() || _materialCache.ContainsKey(id) || !_materialPending.Add(id)) return;
        _materialState[id] = "downloading";
        _materialAttempts[id] = _materialAttempts.GetValueOrDefault(id) + 1;
        try
        {
            var result = await _core!.CallAsync("retrieve-material", new JsonObject
            {
                ["id"] = id,
                ["type"] = material.Str("type"),
                ["name"] = material.Str("name"),
                ["sha256"] = material.Str("sha256"),
            }, 120);
            var dataUrl = result.Str("dataUrl");
            if (string.IsNullOrWhiteSpace(dataUrl)) throw new CoreException("图片下载失败", "ERROR");
            while (_materialCache.Count >= 4) _materialCache.Remove(_materialCache.Keys.First());
            _materialCache[id] = dataUrl;
            _materialState[id] = "available";
            if (userInitiated) new ImageViewerWindow(dataUrl, material.Str("name", "课堂图片")) { Owner = this }.ShowDialog();
            else ShowInfo("课堂图片已下载：" + material.Str("name", "课堂图片"));
        }
        catch (Exception error)
        {
            _materialState[id] = "failed";
            if (userInitiated) await ShowOperationErrorAsync("图片下载失败", MapError(error.Message));
            else ShowError("图片下载失败：" + MapError(error.Message));
        }
        finally
        {
            _materialPending.Remove(id);
            RenderMaterials();
        }
    }

    private async Task OpenMaterialAsync(JsonNode material)
    {
        var id = material.Str("id");
        if (_materialCache.TryGetValue(id, out var dataUrl))
        {
            new ImageViewerWindow(dataUrl, material.Str("name", "课堂图片")) { Owner = this }.ShowDialog();
            return;
        }
        await DownloadMaterialAsync(material, true);
    }

    private async Task OpenLocalImageAsync()
    {
        var path = FileDropPicker.Pick(this, "打开本地图片", "图片", ImageExtensions);
        if (path != null) await OpenDroppedImageAsync(path);
    }

    private async Task ShowPendingArchiveAsync()
    {
        if (_core == null) return;
        try
        {
            var items = await _core.CallAsync("pending-archive");
            new PendingArchiveWindow(items, async id =>
            {
                var removed = await _core.CallAsync("dismiss-pending", new JsonObject { ["id"] = id });
                if (removed?.GetValue<bool>() != true) throw new CoreException("该条记录未能删除", "NOT_FOUND");
            })
            { Owner = this }.ShowDialog();
        }
        catch (Exception)
        {
            ShowError("无法读取未确认内容");
        }
    }
}
