// A child who wants a closer look puts two fingers on a house and spreads them.
// iOS sends whatever both were on a click when they lift, as if it had been tapped.
//
// So on the node this is used on, no click counts after a second finger has joined
// the first, until all of them are up and one comes down alone again. A key or a
// screen reader sends a click with no finger, and that always counts.
export function oneFinger(node: HTMLElement) {
  let several = false;
  // the browser's own word for "no other finger is down". Counting them here would go wrong for
  // good if a lift were ever missed
  const onDown = (e: PointerEvent) => { several = !e.isPrimary; };
  const onClick = (e: MouseEvent) => {
    if (several && e.detail) { e.preventDefault(); e.stopPropagation(); }
  };
  addEventListener('pointerdown', onDown, true);   // anywhere, not only here: the other finger can be on the bar
  node.addEventListener('click', onClick, true);
  return {
    destroy() {
      removeEventListener('pointerdown', onDown, true);
      node.removeEventListener('click', onClick, true);
    },
  };
}
