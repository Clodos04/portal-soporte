# React + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and [`typescript-eslint`](https://typescript-eslint.io) in your project.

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
