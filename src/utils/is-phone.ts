/** Usual limit between phones and tablets, on the short side of the screen, in CSS pixels */
const TABLET_MIN_SCREEN_SIDE = 600;

/** A touch device with a small screen. Tablets and touch laptops are not phones. */
export function isPhone(): boolean {
  return (
    window.matchMedia('(hover: none) and (pointer: coarse)').matches &&
    Math.min(window.screen.width, window.screen.height) < TABLET_MIN_SCREEN_SIDE
  );
}
