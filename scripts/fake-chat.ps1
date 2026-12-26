# A stand-in for a chat app: shows a notification with a reply box and writes
# down what comes back through it, the way WhatsApp's own app hears a reply.
# Windows PowerShell 5.1 (powershell.exe -MTA), for the test machine only.
param([string]$Out)
$ErrorActionPreference = 'Stop'
$id = 'Ash.Test.WhatsApp'
Add-Type -TypeDefinition @'
using System; using System.IO; using System.Runtime.InteropServices; using System.Text;
[StructLayout(LayoutKind.Sequential)] public struct Input { [MarshalAs(UnmanagedType.LPWStr)] public string Key; [MarshalAs(UnmanagedType.LPWStr)] public string Value; }
[ComImport, Guid("53E31837-6600-4A81-9395-75CFFE746F94"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface ICallback { void Activate([MarshalAs(UnmanagedType.LPWStr)] string app, [MarshalAs(UnmanagedType.LPWStr)] string args, [MarshalAs(UnmanagedType.LPArray, SizeParamIndex = 3)] Input[] data, uint count); }
[ComVisible(true), ClassInterface(ClassInterfaceType.None), Guid("7C1A0E52-5C0B-4C0E-9B0E-6A5A7E57C4A7")]
public class Heard : ICallback {
  public static string Out;
  public void Activate(string app, string args, Input[] data, uint count) {
    var s = new StringBuilder("args=" + args);
    foreach (var d in data) s.Append(" " + d.Key + "=" + d.Value);
    File.AppendAllText(Out, s + "\n");
  }
}
[ComImport, Guid("00000001-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IFactory { [PreserveSig] int CreateInstance(IntPtr outer, ref Guid iid, out IntPtr obj); [PreserveSig] int LockServer(bool on); }
public class Factory : IFactory {
  public int CreateInstance(IntPtr outer, ref Guid iid, out IntPtr obj) { IntPtr u = Marshal.GetIUnknownForObject(new Heard()); int r = Marshal.QueryInterface(u, ref iid, out obj); Marshal.Release(u); return r; }
  public int LockServer(bool on) { return 0; }
}
public static class Server {
  [DllImport("ole32.dll")] static extern int CoRegisterClassObject(ref Guid c, [MarshalAs(UnmanagedType.IUnknown)] object f, uint ctx, uint flags, out uint cookie);
  public static int Start(string path) { Heard.Out = path; Guid g = typeof(Heard).GUID; uint k; return CoRegisterClassObject(ref g, new Factory(), 4, 1, out k); }
}
'@
$key = "HKCU:\Software\Classes\AppUserModelId\$id"
New-Item -Force $key | Out-Null
Set-ItemProperty $key DisplayName 'WhatsApp'
Set-ItemProperty $key CustomActivator '{7C1A0E52-5C0B-4C0E-9B0E-6A5A7E57C4A7}'
"class: $([Server]::Start($Out))"
[void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
[void][Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom, ContentType = WindowsRuntime]
$xml = New-Object Windows.Data.Xml.Dom.XmlDocument
$xml.LoadXml('<toast launch="chat=7"><visual><binding template="ToastGeneric"><text>Sam</text><text>Are you coming tonight?</text></binding></visual><actions><input id="answer" type="text" placeHolderContent="Reply"/><action content="Send" arguments="reply;chat=7" hint-inputId="answer"/></actions></toast>')
$tell = [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($id)
$tell.Show((New-Object Windows.UI.Notifications.ToastNotification $xml))
"shown, Windows says: $($tell.Setting)"
Start-Sleep -Seconds 2
"in the notification centre: $([Windows.UI.Notifications.ToastNotificationManager]::History.GetHistory($id).Count)"
Start-Sleep -Seconds 90
