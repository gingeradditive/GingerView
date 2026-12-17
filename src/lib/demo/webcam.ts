/**
 * La telecamera della stampante simulata: un'immagine disegnata qui, perché nella demo
 * non c'è nessun Crowsnest da cui prendere lo stream. Il punto rosso lampeggia, così si
 * vede che l'immagine è "viva".
 */

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360">
<rect width="640" height="360" fill="#1b1b1b"/>
<path d="M120 300 L520 300 L440 200 L200 200 Z" fill="#2b2b2b" stroke="#444" stroke-width="2"/>
<path d="M160 250 L480 250 M320 200 L320 300 M260 200 L230 300 M380 200 L410 300" stroke="#3a3a3a" stroke-width="1.5"/>
<path d="M270 262 q50 -22 100 0 v-70 q-50 -20 -100 0 Z" fill="#d72e28"/>
<ellipse cx="320" cy="192" rx="50" ry="10" fill="#e8534d"/>
<path d="M312 60 h16 v80 l-8 14 l-8 -14 Z" fill="#8a8a8a"/>
<circle cx="40" cy="40" r="8" fill="#d72e28"><animate attributeName="opacity" values="1;0.15;1" dur="1.6s" repeatCount="indefinite"/></circle>
<text x="58" y="46" font-family="system-ui,sans-serif" font-size="18" font-weight="600" fill="#fff">Virtual G2 camera</text>
</svg>`;

export const demoWebcamImage = `data:image/svg+xml,${encodeURIComponent(svg)}`;
