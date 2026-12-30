/** Stop HUD navigation shortcuts in the modal without overriding native control keys. */
export function openHandoffDialog(dialog: HTMLDialogElement, opener: HTMLElement | null, close: () => void) {
  const keydown = (event: KeyboardEvent) => {
    event.stopPropagation();
    if (event.key !== 'Escape' || event.isComposing) return;
    event.preventDefault();
    close();
  };
  const cancel = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
    close();
  };
  dialog.addEventListener('keydown', keydown);
  dialog.addEventListener('cancel', cancel);
  dialog.showModal();
  return () => {
    dialog.removeEventListener('keydown', keydown);
    dialog.removeEventListener('cancel', cancel);
    dialog.close();
    if (opener?.isConnected) opener.focus({ preventScroll: true });
  };
}
