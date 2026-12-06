using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;

namespace UUUClass.Native;

/// <summary>
/// Select-like control built from the product's own rounded button and a native
/// context menu. The stock WPF ComboBox keeps legacy chrome that clashes with the
/// rest of the shell, so the teacher selects use this instead.
/// </summary>
public sealed class ChoicePicker : Button
{
    private readonly List<(string Text, string Tag)> _items = new();
    private string _tag = "";
    private int _index = -1;

    public event Action<string>? Changed;

    public ChoicePicker()
    {
        HorizontalContentAlignment = HorizontalAlignment.Left;
        HorizontalAlignment = HorizontalAlignment.Stretch;
        Margin = new Thickness(0, 4, 0, 8);
        MinHeight = 32;
        Padding = new Thickness(12, 5, 12, 5);
        SetResourceReference(StyleProperty, "ToolButton");
        Click += (_, _) => OpenMenu();
        UpdateText();
    }

    public int SelectedIndex => _index;

    public string SelectedTag => _tag;

    public void SetItems(IEnumerable<(string Text, string Tag)> items, string? selectTag = null)
    {
        _items.Clear();
        _items.AddRange(items);
        var target = selectTag ?? _tag;
        _index = _items.FindIndex(item => item.Tag == target);
        if (_index < 0 && _items.Count > 0) _index = 0;
        _tag = _index >= 0 ? _items[_index].Tag : "";
        UpdateText();
    }

    public void Select(string tag, bool notify = false)
    {
        var index = _items.FindIndex(item => item.Tag == tag);
        if (index < 0 || index == _index) return;
        _index = index;
        _tag = _items[index].Tag;
        UpdateText();
        if (notify) Changed?.Invoke(_tag);
    }

    public void SelectIndex(int index, bool notify = false)
    {
        if (index < 0 || index >= _items.Count) return;
        _index = index;
        _tag = _items[index].Tag;
        UpdateText();
        if (notify) Changed?.Invoke(_tag);
    }

    private void UpdateText() =>
        Content = _index >= 0 ? _items[_index].Text + "   ▾" : "▾";

    private void OpenMenu()
    {
        if (_items.Count == 0) return;
        var menu = new ContextMenu { PlacementTarget = this, Placement = PlacementMode.Bottom };
        for (var index = 0; index < _items.Count; index++)
        {
            var captured = index;
            var item = new MenuItem
            {
                Header = _items[index].Text,
                IsChecked = index == _index,
            };
            item.Click += (_, _) => SelectIndex(captured, notify: true);
            menu.Items.Add(item);
        }
        menu.IsOpen = true;
    }
}
