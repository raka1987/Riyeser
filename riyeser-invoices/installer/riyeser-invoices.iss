; Riyeser Invoices - Windows Setup (Inno Setup 6).
; Built by .github/workflows/riyeser-invoices.yml from the staged folder:
;   stage\RiyeserInvoices.exe (+ WebView2 .dlls), stage\node\node.exe,
;   stage\app\{server,shared,web\dist,package.json}, stage\MicrosoftEdgeWebview2Setup.exe
; Installs for the person running it (no admin needed). Their data lives in
; %LOCALAPPDATA%\Riyeser\Invoices and is never removed by Setup or by uninstalling.

#ifndef AppVersion
  #define AppVersion "2.0.0"
#endif
#ifndef Stage
  #define Stage "..\stage"
#endif

[Setup]
AppId={{6C2E1B7A-4F0D-4E9B-9A4B-2D7C3F1E8A55}
AppName=Riyeser Invoices
AppVersion={#AppVersion}
AppVerName=Riyeser Invoices {#AppVersion}
AppPublisher=Riyeser
AppPublisherURL=https://riyeser.com
AppSupportURL=https://riyeser.com
DefaultDirName={localappdata}\Programs\Riyeser\Invoices
DefaultGroupName=Riyeser
DisableProgramGroupPage=yes
DisableDirPage=yes
PrivilegesRequired=lowest
OutputDir=..\release
OutputBaseFilename=Riyeser-Invoices-Setup-{#AppVersion}
SetupIconFile={#Stage}\riyeser-invoices.ico
UninstallDisplayIcon={app}\RiyeserInvoices.exe
UninstallDisplayName=Riyeser Invoices
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
CloseApplications=yes
RestartApplications=no

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Put Riyeser Invoices on the desktop"; GroupDescription: "Shortcuts:"

[Files]
Source: "{#Stage}\*"; DestDir: "{app}"; Excludes: "MicrosoftEdgeWebview2Setup.exe"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#Stage}\MicrosoftEdgeWebview2Setup.exe"; DestDir: "{tmp}"; Flags: deleteafterinstall; Check: NeedsWebView2

[InstallDelete]
; Old program files go before the new ones are copied (never the data folder).
Type: filesandordirs; Name: "{app}\app"
Type: filesandordirs; Name: "{app}\node"

[Icons]
Name: "{group}\Riyeser Invoices"; Filename: "{app}\RiyeserInvoices.exe"
Name: "{userdesktop}\Riyeser Invoices"; Filename: "{app}\RiyeserInvoices.exe"; Tasks: desktopicon

[Run]
Filename: "{tmp}\MicrosoftEdgeWebview2Setup.exe"; Parameters: "/silent /install"; StatusMsg: "Adding Microsoft Edge WebView2…"; Check: NeedsWebView2; Flags: waituntilterminated
Filename: "{app}\RiyeserInvoices.exe"; Description: "Open Riyeser Invoices"; Flags: nowait postinstall skipifsilent

[UninstallRun]
Filename: "{sys}\taskkill.exe"; Parameters: "/F /IM RiyeserInvoices.exe /T"; Flags: runhidden; RunOnceId: "StopInvoices"

[Code]
const
  WebView2Key = 'SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';

function HasVersion(Root: Integer; Key: String): Boolean;
var
  V: String;
begin
  Result := RegQueryStringValue(Root, Key, 'pv', V) and (V <> '') and (V <> '0.0.0.0');
end;

function NeedsWebView2(): Boolean;
begin
  Result := not (HasVersion(HKLM64, WebView2Key) or HasVersion(HKLM32, 'SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}')
    or HasVersion(HKCU, WebView2Key));
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Code: Integer;
begin
  // A running copy holds its files: close it before copying the new ones.
  if CurStep = ssInstall then
    Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /IM RiyeserInvoices.exe /T', '', SW_HIDE, ewWaitUntilTerminated, Code);
end;
