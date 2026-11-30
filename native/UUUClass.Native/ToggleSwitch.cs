using System.Windows;
using System.Windows.Controls.Primitives;

namespace UUUClass.Native;

/// <summary>
/// Native left-to-right sliding switch for two-state settings that apply
/// immediately. The whole control is the toggle, so clicking the label, the track
/// or pressing Space flips it; the visual style lives in Theme.xaml.
/// </summary>
public sealed class ToggleSwitch : ToggleButton
{
    public ToggleSwitch()
    {
        IsThreeState = false;
        Focusable = true;
        if (Application.Current?.TryFindResource("ToggleSwitch") is Style style) Style = style;
    }

    public ToggleSwitch(string label, bool initial) : this()
    {
        Content = label;
        IsChecked = initial;
    }
}
