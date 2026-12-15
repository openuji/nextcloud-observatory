const instances = new WeakMap<HTMLDetailsElement, () => void>();

/** Initialize once per native disclosure. Calling cleanup releases its listener. */
export function enhanceDisclosure(root: HTMLDetailsElement): () => void {
  const existing = instances.get(root);
  if (existing) return existing;
  const summary = root.querySelector(':scope > summary');
  if (!(summary instanceof HTMLElement)) return () => {};

  function onKeydown(event: KeyboardEvent) {
    if (
      event.key !== 'Escape' ||
      event.defaultPrevented ||
      !root.open ||
      !(event.target instanceof Element) ||
      event.target.closest('details') !== root
    )
      return;
    // Let inputs, selects, textareas and editable controls keep their own Escape.
    if (
      event.target.closest(
        'input, select, textarea, [contenteditable], [role="combobox"], [role="textbox"]',
      )
    )
      return;
    event.preventDefault();
    root.open = false;
    (summary as HTMLElement).focus();
  }
  root.addEventListener('keydown', onKeydown);
  let active = true;
  const cleanup = () => {
    if (!active) return;
    active = false;
    root.removeEventListener('keydown', onKeydown);
    instances.delete(root);
  };
  instances.set(root, cleanup);
  return cleanup;
}
