// Sonido de los avisos. Cada quien lo puede apagar en «Mi cuenta»; se recuerda en este navegador.
const CLAVE = 'cti_sonido';

export const sonidoActivo = () => { try { return localStorage.getItem(CLAVE) !== 'no'; } catch { return true; } };
export const guardarSonido = (activo) => { try { localStorage.setItem(CLAVE, activo ? 'si' : 'no'); } catch { /* sin almacenamiento */ } };

export const sonar = () => {
  if (!sonidoActivo()) return;
  new Audio('/Sonidos/minecraft_exp.mp3').play().catch(() => {}); // el navegador lo bloquea hasta el primer clic
};
