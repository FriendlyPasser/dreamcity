// One line-icon set (24×24, round 1.8px strokes in currentColor) so every entry reads alike.
const svg=(d:string)=>`<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
export const ICON={
 people:svg('<circle cx="9" cy="8" r="3"/><path d="M3.5 19c.6-3 2.8-5 5.5-5s4.9 2 5.5 5"/><circle cx="17" cy="9" r="2.3"/><path d="M15.8 14.2c2.3.2 4 1.9 4.6 4.8"/>'),
 heart:svg('<path d="M12 19.5s-7-4.3-7-9.4A3.9 3.9 0 0 1 12 8a3.9 3.9 0 0 1 7 2.1c0 5.1-7 9.4-7 9.4z"/>'),
 swap:svg('<path d="M4 8h14M14.5 4.5 18 8l-3.5 3.5M20 16H6M9.5 12.5 6 16l3.5 3.5"/>'),
 bread:svg('<path d="M5 11.5a3.5 3.5 0 0 1 1.5-6.5h11a3.5 3.5 0 0 1 1.5 6.5V19H5z"/><path d="M9 9.5v3M12 9v3M15 9.5v3"/>'),
 bolt:svg('<path d="M13 3 5.5 13.5H12L11 21l7.5-10.5H12z"/>'),
 cloud:svg('<path d="M7.5 18a4 4 0 0 1-.6-8A5.5 5.5 0 0 1 17.5 9.5 3.6 3.6 0 0 1 17 18z"/>'),
 sound:svg('<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>'),
 shield:svg('<path d="M12 3.5 5 6v5.5c0 4.3 3 7.6 7 9 4-1.4 7-4.7 7-9V6z"/><path d="m9 12 2 2 4-4"/>'),
 flame:svg('<path d="M12 20.5c-3.6 0-6-2.4-6-5.6 0-3.5 3-5.4 3.6-9.4 2.4 1.4 3.9 3.6 4.1 5.8.8-.6 1.4-1.6 1.6-2.7 1.7 1.6 2.7 3.8 2.7 6.3 0 3.2-2.4 5.6-6 5.6z"/>'),
 book:svg('<path d="M12 6.5C10.3 5.2 7.8 4.5 4.5 4.5v13c3.3 0 5.8.7 7.5 2 1.7-1.3 4.2-2 7.5-2v-13c-3.3 0-5.8.7-7.5 2zM12 6.5v13"/>'),
 cross:svg('<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8.5v7M8.5 12h7"/>'),
 tree:svg('<path d="M12 3.5 6 12h3l-3.5 5h13L15 12h3z"/><path d="M12 17v3.5"/>'),
 bus:svg('<rect x="5" y="3.5" width="14" height="14" rx="3"/><path d="M5 10.5h14M8 20.5v-3M16 20.5v-3"/><circle cx="8.5" cy="14" r=".8"/><circle cx="15.5" cy="14" r=".8"/>'),
 eye:svg('<path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>'),
 factory:svg('<path d="M3.5 20V10l5 3V10l5 3V6.5h3V20z"/><path d="M3.5 20h17M17.5 6.5V4M7 16.5h1.5M12 16.5h1.5"/>'),
 briefcase:svg('<rect x="4" y="8" width="16" height="11" rx="2.5"/><path d="M9 8V6.5A2.5 2.5 0 0 1 11.5 4h1A2.5 2.5 0 0 1 15 6.5V8M4 12.5h16"/>'),
 eyeOff:svg('<path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/><path d="M4 4l16 16"/>'),
 age:svg('<circle cx="8.5" cy="7.5" r="2.8"/><path d="M4 19c.5-3.2 2.2-5 4.5-5s4 1.8 4.5 5"/><circle cx="16.5" cy="11" r="2.1"/><path d="M13.5 19c.4-2.2 1.6-3.5 3-3.5s2.6 1.3 3 3.5"/>'),
 wealth:svg('<path d="M6.5 6.5 15 4.5l1.5 2"/><rect x="3.5" y="6.5" width="17" height="12" rx="2.5"/><path d="M15 10.5h5.5v4H15a2 2 0 0 1 0-4z"/><circle cx="15.5" cy="12.5" r=".5"/>'),
};
