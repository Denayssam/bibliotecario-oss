// The public edition has no extra screens: app.js runs the core alone (Apps, Resumen, Decidir, Tareas, Fallos, Semana, Equipo).
// To add a screen of your own, register its route here (see the README, "Add your own screens").
export const edition = 'core';
export const extraRoutes = () => [];
export const homeRoute = null;
export function startExtras() {}
export function extrasSignedIn() {}
export function extrasSignedOut() {}
export function extrasSyncMeta() {}
export const readsSyncMeta = false;
