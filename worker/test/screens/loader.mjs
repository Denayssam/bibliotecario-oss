// Hook de Node: las pantallas importan Firebase de https://www.gstatic.com/...; en la prueba se sirve el falso.
const FAKE = new URL('./fake-firebase.mjs', import.meta.url).href;
export async function resolve(specifier, context, next) {
  if (specifier.startsWith('https://www.gstatic.com/firebasejs/')) return { url: FAKE, shortCircuit: true };
  if (specifier.startsWith('https://')) return { url: `data:text/javascript,export default {}`, shortCircuit: true };
  return next(specifier, context);
}
