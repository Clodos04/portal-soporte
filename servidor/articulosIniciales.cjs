// Artículos con los que empieza el Centro de ayuda. Solo se cargan la primera vez, cuando la tabla todavía no existe:
// después soporte los edita o elimina desde el portal y aquí ya no se vuelve a tocar nada.
// Los asesores no tienen acceso a Configuración, Panel de control, Administrador de tareas ni al disco: los pasos usan
// solo el navegador y acciones físicas.
module.exports = [
  {
    titulo: 'Cómo crear una solicitud', categoria: 'Usar el portal', palabras: 'ticket reportar falla nueva guia asistente',
    contenido: `1. Entra a Inicio o a Solicitudes y toca «Nueva solicitud».
2. El asistente te pregunta qué falla y te lleva a la categoría correcta. Si prefieres llenar todo tú, ciérralo y usa el formulario.
3. Elige tu campaña y tu equipo, y cuenta qué pasa.
4. Al guardar se abre el chat de tu solicitud. Ahí te contesta el asistente y después el técnico.

Si tienes una captura de pantalla del error, agrégala: ayuda mucho.`
  },
  {
    titulo: 'Qué escribir para que te atiendan más rápido', categoria: 'Usar el portal', palabras: 'descripcion detalle captura consejo',
    contenido: `Entre más claro sea el reporte, menos preguntas te hará el técnico. Incluye:

- El mensaje de error exacto, tal como aparece.
- Desde qué hora ocurre y qué estabas haciendo.
- Si le pasa solo a tu equipo o también a tus compañeros.
- El número de tu posición, por ejemplo B-02-150.`
  },
  {
    titulo: 'Qué significa el estado de tu solicitud', categoria: 'Usar el portal', palabras: 'abierto proceso cerrado seguimiento',
    contenido: `- Abierto: la recibimos y está en espera de un técnico.
- En proceso: un técnico ya la está atendiendo. Puedes escribirle por el chat.
- Cerrado: se resolvió. Al abrirla ves cómo se resolvió y puedes calificar la atención.

Cada cambio te llega a la campana de arriba, aunque no hayas tenido el portal abierto.`
  },
  {
    titulo: 'La falla regresó después de cerrar mi solicitud', categoria: 'Usar el portal', palabras: 'reabrir volver abrir sigue fallando otra vez',
    contenido: `Si es la misma falla, no hace falta levantar otra solicitud:

1. Abre la solicitud cerrada en Solicitudes.
2. Toca «Reabrir» y cuenta qué sigue fallando.

Le avisamos al técnico que la atendió. Solo se puede reabrir durante los 7 días siguientes al cierre; después, crea una nueva.`
  },
  {
    titulo: 'Cómo cambiar tu contraseña del portal', categoria: 'Usar el portal', palabras: 'clave password cuenta acceso olvide',
    contenido: `1. Toca tu nombre, arriba a la derecha.
2. En «Mi cuenta» escribe tu contraseña actual y la nueva.
3. Guarda el cambio. En otros equipos donde tuvieras abierta tu cuenta se cerrará la sesión.

Si la olvidaste, pide a Soporte Técnico que te ponga una nueva.`
  },
  {
    titulo: 'No escucho o no me escuchan con la diadema', categoria: 'Equipo', palabras: 'audio microfono sonido volumen usb diadema',
    contenido: `1. Revisa que el botón de silencio del control no esté activado. Si el foco está en rojo, presiónalo una vez.
2. Sube el volumen con la ruedita del control.
3. Acerca el micrófono a unos dos dedos de tu boca.
4. Desconecta la diadema, espera 5 segundos y conéctala en un puerto USB de la parte de atrás del CPU.
5. Recarga Touchpoint. Si el navegador pregunta por el micrófono, elige «Permitir».

Si el sonido se corta al mover el cable, o el control se calienta, deja de usarla y crea una solicitud: hay que cambiarla.`
  },
  {
    titulo: 'El teclado no responde o repite letras', categoria: 'Equipo', palabras: 'teclas pegadas tecla usb teclado',
    contenido: `1. Desconecta el teclado y conéctalo en un puerto USB de la parte de atrás del CPU.
2. Presiona una por una las teclas Windows, Ctrl, Alt y Shift: a veces una queda atorada.
3. Límpialo con un paño seco. No uses agua ni líquidos.

Si sigue igual, crea una solicitud. No quites las teclas ni las fuerces.`
  },
  {
    titulo: 'El mouse se congela o brinca', categoria: 'Equipo', palabras: 'cursor clic raton scroll mouse',
    contenido: `1. Limpia con un paño seco la parte de abajo, donde está la luz.
2. Úsalo sobre una superficie lisa y sin brillo. Una hoja blanca sirve para probar.
3. Conéctalo en un puerto USB de la parte de atrás del CPU.

Si la luz de abajo no enciende, o el clic ya no responde, crea una solicitud para cambiarlo.`
  },
  {
    titulo: 'La computadora está muy lenta', categoria: 'Equipo', palabras: 'lentitud trabada tarda congelada rendimiento cpu',
    contenido: `1. Cierra las pestañas y programas que no uses. Deja solo Touchpoint y tus herramientas de trabajo.
2. Si no estás en llamada, reinicia desde Inicio con la opción «Reiniciar», no «Apagar».

Si al volver sigue lenta, crea una solicitud. Si aparece una pantalla azul, anota el texto en mayúsculas que muestra.`
  },
  {
    titulo: 'Se derramó líquido en el equipo', categoria: 'Equipo', palabras: 'agua cafe mojado derrame liquido',
    contenido: `1. Desconecta de inmediato lo que se mojó.
2. No lo agites ni lo vuelvas a conectar, aunque parezca seco.
3. Avisa a tu supervisor y crea una solicitud para que un técnico lo revise.`
  },
  {
    titulo: 'Touchpoint no carga o se queda congelado', categoria: 'Touchpoint', palabras: 'pagina error sesion navegador cache touchpoint',
    contenido: `1. Recarga la página completa con Ctrl + Shift + R.
2. Cierra el navegador por completo y vuelve a abrirlo.
3. Borra la memoria del navegador con Ctrl + Shift + Supr: marca «Imágenes y archivos en caché» y acepta.
4. Prueba en otro navegador: si usas Chrome, abre Edge, o al revés.
5. Confirma que tu usuario no esté abierto en otra computadora.

Si sigue igual, crea una solicitud y copia el mensaje exacto que aparece.`
  },
  {
    titulo: 'Se cayó la red o fallan varias posiciones', categoria: 'Red', palabras: 'internet conexion cable masiva isla caida red',
    contenido: `1. Revisa, sin jalarlo, que el cable de red esté firme en el CPU y en la pared.
2. Pregunta a tus compañeros si les pasa lo mismo y anota sus posiciones.
3. Anota la hora en que empezó.

No reinicies ni muevas los equipos: así el técnico puede ver qué pasó. Con un solo reporte por isla es suficiente.`
  }
];
