import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

// Windows DPAPI binds the device secret to the current Windows account.
// Only the public identifier is ever returned through a tool.
export function identity() {
  if (process.platform !== "win32") throw new Error("Fable MCP requires a Windows user profile.");
  const script = `
    $ErrorActionPreference = "Stop"
    Add-Type -AssemblyName System.Security
    $directory = Join-Path ([Environment]::GetFolderPath("LocalApplicationData")) "FableMCP"
    [IO.Directory]::CreateDirectory($directory) | Out-Null
    $file = Join-Path $directory "device.dpapi"
    $scope = [Security.Cryptography.DataProtectionScope]::CurrentUser
    if (![IO.File]::Exists($file)) {
      $key = New-Object byte[] 32
      [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($key)
      $data = [Security.Cryptography.ProtectedData]::Protect($key,$null,$scope)
      $temp = Join-Path $directory ([Guid]::NewGuid().ToString())
      [IO.File]::WriteAllBytes($temp,$data)
      try { [IO.File]::Move($temp,$file) }
      catch [IO.IOException] { if (![IO.File]::Exists($file)) { throw } }
      finally { if ([IO.File]::Exists($temp)) { [IO.File]::Delete($temp) } }
    }
    $key = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($file),$null,$scope)
    [Console]::OpenStandardOutput().Write($key,0,$key.Length)
  `;
  const shell = join(process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const key = execFileSync(shell, ["-NoProfile", "-NonInteractive", "-Command", script], {
    windowsHide: true, stdio: ["ignore", "pipe", "ignore"], timeout: 12000,
  });
  if (key.length !== 32) throw new Error("Invalid device key.");
  const secret = key.toString("hex");
  const device = createHash("sha256").update(secret).digest("base64url").slice(0, 24);
  return { secret, device };
}
