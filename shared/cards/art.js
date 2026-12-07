// Final card art. Every card shows generated placeholder art (client/js/art.js) until it
// is listed here. Map a card ID (Codex number, e.g. KF-001) or token ID to an image path
// relative to index.html, or to a full URL:
//
//   export const CARD_ART = {
//     'KF-001': 'client/img/cards/KF-001.webp',
//     'KF-002': 'https://cdn.example.com/knotwood/KF-002.png',
//   };
//
// The image fills the 200 x 140 illustration window (cropped to cover, so a 10:7 image
// fits exactly). Colour variants are hue-shifted copies of the same image, and foil and
// collector finishes draw their sheen over it. Files under client/ are served by the
// game server. A raw card entry in this folder can set `img` instead.
export const CARD_ART = {};
