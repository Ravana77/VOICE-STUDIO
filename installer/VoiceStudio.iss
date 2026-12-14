; Voice Studio installer for Windows (Inno Setup 6). Built by .github/workflows/windows-e2e.yml:
;   ISCC.exe /DAppVersion=0.2.0 /DSourceDir=<unpacked release folder> installer\VoiceStudio.iss
; Installs for the current user only (no administrator rights), into the user's own
; Programs folder, with Start menu shortcuts. It contains the same files as the portable zip.
; Python packages and speech models are not inside: "Set up Voice Studio" installs them into
; the app folder afterwards (about 3 GB), and models download from Settings or the shortcut.
; Uninstalling removes the program files and its Python environment, and keeps the data and
; models folders (voices, clips, settings) unless the user deletes them.

#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif
#ifndef SourceDir
  #error SourceDir must point at the unpacked release folder
#endif

[Setup]
AppId={{6B7F3C52-5E1D-4C1E-9F4A-2C7D0B9E8A31}
AppName=Voice Studio
AppVersion={#AppVersion}
AppPublisher=Voice Studio project
AppPublisherURL=https://github.com/Ravana77/VOICE-STUDIO
DefaultDirName={localappdata}\Programs\Voice Studio
DefaultGroupName=Voice Studio
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputBaseFilename=VoiceStudio-{#AppVersion}-windows-setup
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
LicenseFile={#SourceDir}\THIRD_PARTY_LICENCES.md
UninstallDisplayName=Voice Studio
SetupLogging=yes

[Files]
Source: "{#SourceDir}\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion

[Dirs]
Name: "{app}\data"; Flags: uninsneveruninstall
Name: "{app}\models"; Flags: uninsneveruninstall

[Icons]
Name: "{group}\Voice Studio"; Filename: "{app}\Voice Studio.cmd"; WorkingDir: "{app}"
Name: "{group}\Set up Voice Studio (Python packages, about 3 GB)"; Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; \
  Parameters: "-NoProfile -ExecutionPolicy Bypass -NoExit -File ""{app}\setup.ps1"" -SpeechEngine"; WorkingDir: "{app}"
Name: "{group}\Download speech models"; Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; \
  Parameters: "-NoProfile -ExecutionPolicy Bypass -NoExit -File ""{app}\download-model.ps1"""; WorkingDir: "{app}"
Name: "{group}\Voice Studio folder"; Filename: "{app}"
Name: "{group}\Uninstall Voice Studio"; Filename: "{uninstallexe}"

[Run]
Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; \
  Parameters: "-NoProfile -ExecutionPolicy Bypass -NoExit -File ""{app}\setup.ps1"" -SpeechEngine"; WorkingDir: "{app}"; \
  Description: "Set up now (installs Python packages, about 3 GB; needs Python 3.10 to 3.13)"; Flags: postinstall nowait skipifsilent unchecked

[UninstallDelete]
; The Python environment is rebuilt by setup.ps1, so it goes with the program. data\ and models\ stay.
Type: filesandordirs; Name: "{app}\.venv"
Type: filesandordirs; Name: "{app}\backend"
