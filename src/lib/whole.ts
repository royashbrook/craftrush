// Words on the street are read whole or not at all. Cut off at the edge, a price of
// 500 reads as 50, and half a town's name is no name.
//
// Measured, and not left to an IntersectionObserver: WebKit's is wrong about signs that stick.

/** Hides every price and sign that the side of the screen or a button in a corner cuts into, and shows the others. */
export function wholeWords(street: HTMLElement) {
  const edge = street.getBoundingClientRect();
  const over = [...street.parentElement!.querySelectorAll('.townStep, #btnMine')].map((el) => el.getBoundingClientRect());
  const words = [...street.querySelectorAll('.plotPrice, .townSign')].map((el) => {
    const r = el.getBoundingClientRect(), left = r.left + 1, right = r.right - 1;   // rounding is not cutting
    const cut = left < edge.left || right > edge.right
      || over.some((o) => o.left < right && o.right > left && o.top < r.bottom && o.bottom > r.top);
    return { el, cut };
  });
  for (const { el, cut } of words) el.classList.toggle('cut', cut);
}
