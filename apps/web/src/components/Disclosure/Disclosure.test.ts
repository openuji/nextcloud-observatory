// @vitest-environment jsdom
import { afterEach, it, expect, vi } from 'vitest';
import { enhanceDisclosure } from './Disclosure.behavior';

afterEach(() => {
  document.body.replaceChildren();
});
function fixture() {
  document.body.innerHTML =
    '<details open><summary>First</summary><a href="#one">Link</a><input aria-label="Name"></details><details open><summary>Second</summary></details>';
  return [...document.querySelectorAll('details')];
}
it('is idempotent and restores focus only for its instance', () => {
  const [first, second] = fixture();
  const add = vi.spyOn(first!, 'addEventListener');
  const cleanup = enhanceDisclosure(first!);
  expect(enhanceDisclosure(first!)).toBe(cleanup);
  expect(add).toHaveBeenCalledTimes(1);
  first!.querySelector('a')!.dispatchEvent(
    new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    }),
  );
  expect(first!.open).toBe(false);
  expect(second!.open).toBe(true);
  expect(document.activeElement).toBe(first!.querySelector('summary'));
  cleanup();
});
it('cleans up, permits reinitialization, and ignores editable controls and unrelated keys', () => {
  const [first] = fixture();
  const cleanup = enhanceDisclosure(first!);
  first!
    .querySelector('input')!
    .dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
  first!.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
  );
  expect(first!.open).toBe(true);
  cleanup();
  first!
    .querySelector('summary')!
    .dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
  expect(first!.open).toBe(true);
  const next = enhanceDisclosure(first!);
  expect(next).not.toBe(cleanup);
  cleanup(); // A stale cleanup must not unregister a newer initialization.
  expect(enhanceDisclosure(first!)).toBe(next);
  first!
    .querySelector('summary')!
    .dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
  expect(first!.open).toBe(false);
  next();
});
it('does not close an outer instance for nested disclosure Escape or prevented events', () => {
  const [first] = fixture();
  const nested = document.createElement('details');
  nested.open = true;
  nested.innerHTML = '<summary>Nested</summary>';
  first!.append(nested);
  const cleanup = enhanceDisclosure(first!);
  nested
    .querySelector('summary')!
    .dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
  expect(first!.open).toBe(true);
  const event = new KeyboardEvent('keydown', {
    key: 'Escape',
    bubbles: true,
    cancelable: true,
  });
  event.preventDefault();
  first!.querySelector('summary')!.dispatchEvent(event);
  expect(first!.open).toBe(true);
  cleanup();
});
