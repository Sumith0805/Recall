// Tiny shared state so one Echo can walk between pages.
// home: where the galaxy's Echo stands on screen (Incidents page), as a viewport rect.
// incoming: the walking Echo is heading back into the galaxy (galaxy Echo stays hidden until it arrives).
// dir: -1 / 0 / 1, which way the shared Echo is walking right now.
export const walkBus = { dir: 0, home: null, homeMounted: false, leftHomeAt: 0, incoming: false };
