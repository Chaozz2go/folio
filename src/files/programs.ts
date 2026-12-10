/**
 * File types Windows runs as a program (or that run one) when opened. Opening such an
 * attachment asks first: in a team folder anybody can put one there. The same list is
 * in the backend (`PROGRAM_EXTENSIONS`), which refuses without the user's yes.
 */
const PROGRAM_EXTENSIONS = new Set([
  "exe",
  "com",
  "scr",
  "pif",
  "cpl",
  "msi",
  "msp",
  "msix",
  "appx",
  "appinstaller",
  "application",
  "appref-ms",
  "bat",
  "cmd",
  "ps1",
  "psm1",
  "psd1",
  "vbs",
  "vbe",
  "js",
  "jse",
  "wsf",
  "wsh",
  "hta",
  "jar",
  "lnk",
  "url",
  "scf",
  "reg",
  "inf",
  "msc",
  "chm",
  "gadget",
  "xll",
  "iso",
  "img",
  "vhd",
  "vhdx",
  "sh",
  "py",
  "pyw",
]);

/** The file name of a page destination like `<../dateien/setup.exe>`. */
export function attachmentName(dest: string): string {
  const inner = dest.trim().replace(/^<(.*)>$/, "$1");
  let name = inner.split("/").pop() ?? inner;
  try {
    name = decodeURIComponent(name);
  } catch {
    // not encoded
  }
  return name;
}

/** Whether opening the file starts a program. Windows ignores dots and spaces at the end of a name. */
export function isProgram(name: string): boolean {
  const plain = name.replace(/[. ]+$/, "").toLowerCase();
  const dot = plain.lastIndexOf(".");
  return dot >= 0 && PROGRAM_EXTENSIONS.has(plain.slice(dot + 1));
}
