/** Lets the phone handle taps, scrolling and drawing before a long background calculation goes on. */
export const breathe = () => new Promise<void>((r) => { setTimeout(r, 16); });
