import { PORTABLE_HUD } from '../data/hudIdentity';
// Open a folder in local Ubuntu-24.04 through VS Code when available.
// The HUD itself only reads.

const VSCODE_DISTRO = 'Ubuntu-24.04';

// Always a window of its own (windowId=_blank): otherwise VS Code replaces the folders of the window
// that is already open.
export const vscodeLink = (folder: string) => `vscode://vscode-remote/wsl+${VSCODE_DISTRO}${folder}?windowId=_blank`;

/** Where Codex and Claude work (they are not OpenClaw agents, so OpenClaw does not know it). */
export const BRIDGE_FOLDERS: Record<string, string> = PORTABLE_HUD ? {} : {};
