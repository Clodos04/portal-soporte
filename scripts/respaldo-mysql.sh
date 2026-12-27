#!/usr/bin/env bash
# Respaldo del portal: la base de datos (BD "sav") con mysqldump y, si se indica, la carpeta de archivos adjuntos.
# Comprime las copias y borra las viejas.
#
# Variables (las mismas del portal; defínelas en el entorno donde lo ejecutes):
#   DB_HOST DB_PORT DB_USER DB_PASSWORD DB_NAME      -> base a respaldar
#   DESTINO_RESPALDOS   carpeta donde guardar (por defecto ./respaldos)
#   DIAS_RETENCION      cuántos días conservar (por defecto 14)
#   UPLOADS_DIR         carpeta de adjuntos del portal (opcional). Sin ella solo se respalda la base: los archivos
#                       que suben las personas NO están en la base y se perderían.
#
# Uso:   ./scripts/respaldo-mysql.sh
# IMPORTANTE: prueba una restauración al menos una vez (ver docs/RESPALDOS-Y-MONITOREO.md). Un respaldo que
# nunca se ha restaurado no se sabe si sirve.

set -euo pipefail

: "${DB_HOST:?Falta DB_HOST}" "${DB_USER:?Falta DB_USER}" "${DB_PASSWORD:?Falta DB_PASSWORD}" "${DB_NAME:?Falta DB_NAME}"
DB_PORT="${DB_PORT:-3306}"
DESTINO="${DESTINO_RESPALDOS:-./respaldos}"
RETENCION="${DIAS_RETENCION:-14}"

mkdir -p "$DESTINO"
ARCHIVO="$DESTINO/${DB_NAME}_$(date +%Y%m%d_%H%M%S).sql.gz"

# La contraseña se pasa por variable de entorno (no por la línea de comandos) para que no aparezca en `ps`.
MYSQL_PWD="$DB_PASSWORD" mysqldump \
  --host="$DB_HOST" --port="$DB_PORT" --user="$DB_USER" \
  --single-transaction --routines --triggers --no-tablespaces \
  "$DB_NAME" | gzip > "$ARCHIVO"

# Verificación mínima: el archivo debe tener contenido
if [ ! -s "$ARCHIVO" ]; then
  echo "ERROR: el respaldo quedó vacío: $ARCHIVO" >&2
  rm -f "$ARCHIVO"
  exit 1
fi

# mysqldump termina su archivo con «Dump completed»: si no está, se cortó a la mitad
if ! gunzip -c "$ARCHIVO" | tail -n 3 | grep -q 'Dump completed'; then
  echo "ERROR: el respaldo quedó incompleto: $ARCHIVO" >&2
  mv "$ARCHIVO" "$ARCHIVO.incompleto"
  exit 1
fi
echo "Base respaldada: $ARCHIVO ($(du -h "$ARCHIVO" | cut -f1))"

# Archivos adjuntos
if [ -n "${UPLOADS_DIR:-}" ]; then
  if [ ! -d "$UPLOADS_DIR" ]; then
    echo "ERROR: no existe la carpeta de adjuntos: $UPLOADS_DIR (la base sí se respaldó)" >&2
    exit 1
  fi
  ADJUNTOS="$DESTINO/adjuntos_$(date +%Y%m%d_%H%M%S).tar.gz"
  tar -czf "$ADJUNTOS" -C "$UPLOADS_DIR" .
  echo "Adjuntos respaldados: $ADJUNTOS ($(du -h "$ADJUNTOS" | cut -f1))"
else
  echo "AVISO: no se respaldaron los archivos adjuntos (falta UPLOADS_DIR)." >&2
fi

# Borrar copias más viejas que la retención (solo se llega aquí si el respaldo de hoy salió bien)
find "$DESTINO" \( -name "${DB_NAME}_*.sql.gz" -o -name "adjuntos_*.tar.gz" \) -type f -mtime +"$RETENCION" -delete
