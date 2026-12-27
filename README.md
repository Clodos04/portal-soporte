# CTI · Clodos TI Assist

Portal de soporte técnico: las personas reportan una falla, un asistente les da el primer consejo por chat y soporte la
atiende, da seguimiento y mide los tiempos.

## Qué hace

| Para quien reporta | Para soporte |
| --- | --- |
| Crear solicitudes con formulario o asistente guiado, con archivos adjuntos | Lista, tablero, filtros guardados, cambios en grupo y exportar a Excel |
| Chat con respuestas automáticas y después con el técnico | Prioridad, SLA con semáforo y avisos de solicitudes nuevas en vivo |
| Ver en qué va (recibida, en atención, resuelta) y reabrir si la falla sigue | Notas internas e historial de cambios de cada ticket |
| Centro de ayuda con soluciones rápidas | Escribir los artículos de ayuda y los consejos del asistente |
| Avisos guardados, encuesta de atención y buzón de sugerencias | Reportes, satisfacción, equipos con más fallas y actividades |

## Con qué está hecho

- **Pantallas:** React 19, Vite y Tailwind (`src/`). Se compilan a `dist/` y se sirven en `/CTI/`.
- **Servidor:** Node.js con Express y Socket.io (`server.cjs` y `servidor/`). API en `/api`.
- **Datos:** MySQL (`sav`) y, solo de lectura, la base de Centinela.

| Carpeta o archivo | Qué hay |
| --- | --- |
| `server.cjs` | Sesiones, tickets, chat, catálogos y reportes |
| `servidor/` | Avisos, centro de ayuda y cuenta propia |
| `respuestasChat.cjs` | Reglas y consejos del asistente automático |
| `src/views/`, `src/components/`, `src/utils/` | Pantallas, piezas compartidas y cálculos |
| `pruebas/` | Pruebas automáticas (las de `npm test` no tocan ninguna base real) |
| `scripts/` | Respaldo y migración de contraseñas |

## Correrlo en una computadora

Necesita Node.js 22.15 o superior y una base MySQL.

```bash
npm install
cp .env.example .env    # y completa los valores
npm run build           # compila las pantallas
npm start               # portal y API en el puerto de PORT
```

Para trabajar en las pantallas con recarga al momento: `npm run dev`.

## Antes de subir un cambio

```bash
npm test        # asistente, seguridad, contraseñas y pantallas
npm run lint
npm run build
```

## Desplegar

1. Respalda la base ([docs/RESPALDOS-Y-MONITOREO.md](docs/RESPALDOS-Y-MONITOREO.md)).
2. Fusiona el cambio en `main` y vuelve a desplegar el servicio.
3. Revisa que `/api/health` responda `"estado":"ok"`.

Las variables de entorno están explicadas en [.env.example](.env.example). `UPLOADS_DIR` debe apuntar a un volumen
permanente o los adjuntos se pierden al redesplegar. Las tablas y columnas nuevas se crean solas al arrancar.

## Migrar contraseñas a bcrypt (una sola vez)

El servidor convierte a bcrypt la contraseña de cada persona cuando inicia sesión; quien no ha entrado desde
entonces (incluidos los usuarios inactivos) la sigue teniendo en texto plano. `scripts/migrar-passwords.cjs`
las convierte todas de una vez. Córrelo una vez, en un horario con poco uso, desde la carpeta del portal y con las
mismas variables `DB_*` del portal (del entorno o de su `.env`).

**Antes de `--aplicar`, haz un respaldo de la base.** Un hash bcrypt no se puede volver a texto plano: el respaldo es
la única forma de deshacer el cambio. Basta con la tabla `usuarios`
(`mysqldump --single-transaction -h HOST -P PUERTO -u USUARIO -p BASE usuarios > usuarios_antes_de_bcrypt.sql`)
o la base completa (ver [docs/RESPALDOS-Y-MONITOREO.md](docs/RESPALDOS-Y-MONITOREO.md)).

```bash
node scripts/migrar-passwords.cjs             # simula: cuenta y lista (solo id y usuario) las pendientes; no escribe nada
node scripts/migrar-passwords.cjs --aplicar   # las convierte dentro de una transacción e imprime cuántas migró
```

- Es idempotente: lo que ya es hash bcrypt no se toca, así que correrlo de nuevo no cambia nada.
- Nunca imprime contraseñas ni hashes.
- Las contraseñas vacías o `NULL` no se tocan (hoy esas personas no pueden entrar): asígnales una desde Usuarios.
- Avisa de las contraseñas de más de 72 bytes (bcrypt ignora el resto) para pedir que se cambien.
- Se niega a escribir si la columna `usuarios.password` no es de texto o mide menos de 60 caracteres (cortaría el hash).
- Pruebas sin base de datos: `npm run test:passwords`.
