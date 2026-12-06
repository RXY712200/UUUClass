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
        // The switch style lives in the merged Theme dictionary; a dynamic resource
        // reference resolves it through the window's resources at load time.
        SetResourceReference(StyleProperty, "ToggleSwitch");
    }

    public ToggleSwitch(string label, bool initial) : this()
    {
        Content = label;
        IsChecked = initial;
    }
}
