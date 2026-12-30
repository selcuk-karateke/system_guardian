import { tr } from './settings';
import { toast } from './toast';

/** Copies text with the async clipboard API, falling back to a hidden textarea. */
export async function copyText(text: string, what = 'Text'): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    try {
      area.select();
      if (!document.execCommand('copy')) throw new Error('Clipboard unavailable');
    } catch {
      toast(tr(`${what} konnte nicht kopiert werden.`, `Could not copy ${what}.`));
      return;
    } finally {
      area.remove();
    }
  }
  toast(tr(`${what} kopiert.`, `${what} copied.`));
}
