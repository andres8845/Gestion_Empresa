
# Mercadito Daniela

Guía para ejecutar el proyecto en un entorno de desarrollo.

## 1. Requisitos

Tener instalados:

- Docker Desktop
- Node.js 24 y npm (para utilizar Prisma Studio localmente)

Antes de comenzar, asegurarse de que Docker Desktop esté encendido.

## 2. Configurar las variables de entorno

### Archivo .env de la raíz

Crear un archivo `.env` en la raíz del proyecto:

```env
POSTGRES_DB=name_db
POSTGRES_USER=user_example
POSTGRES_PASSWORD=TU_CONTRASENA

DATABASE_URL=postgresql://user_example:TU_CONTRASENA@postgres:5432/name_db?schema=public
SEED_USER_PASSWORD=CAMBIAR_POR_UNA_CONTRASENA_SEGURA
```

Si Windows bloquea el puerto 5433 de PostgreSQL, agregue `POSTGRES_PORT=55439` al mismo `.env` y vuelva a crear el servicio con `docker compose up -d postgres`. Prisma Studio y los comandos locales de Prisma usarán también ese puerto. La conexión entre contenedores conserva `postgres:5432`.

Reemplazar `TU_CONTRASENA` por la contraseña compartida por el equipo. `SEED_USER_PASSWORD` es la contraseña para las cuentas de demostración que crea el seed; configúrala antes de ejecutarlo. El seed almacena su hash con bcrypt. Para usuarios que ya existen, actualiza su estado activo y conserva el hash de contraseña existente. No uses credenciales de demostración en producción y nunca subas un archivo `.env` real a GitHub.

## 3. Levantar el proyecto

Desde la raíz del proyecto ejecutar:

```bash
docker compose up -d --build
```

Este comando construye e inicia:

- Frontend: Next.js
- Backend: NestJS
- Base de datos: PostgreSQL

Comprobar que los contenedores están funcionando:

```bash
docker compose ps
```

## 4. Configurar Prisma

En una instalación nueva, aplicar las migraciones existentes:

```bash
docker compose exec backend npx prisma migrate deploy
```

Generar Prisma Client:

```bash
docker compose exec backend npx prisma generate
```

Reiniciar el backend después de generar el cliente:

```bash
docker compose restart backend
```

No es necesario ejecutar `prisma init` ni crear una nueva migración. Aplique también las migraciones nuevas al actualizar el proyecto.

## 5. Acceder al proyecto

Una vez levantados los contenedores:

| Servicio | Dirección |
|---|---|
| Frontend | http://localhost:3000 |
| Backend | http://localhost:3001 |
| PostgreSQL | localhost:5433 |
| Prisma Studio | http://localhost:5555 |

La API de autenticación se documenta en [http://localhost:3001/api/docs](http://localhost:3001/api/docs); su documento OpenAPI JSON está en `http://localhost:3001/api/docs-json`. Antes de iniciar por primera vez, aplica también la migración `auth_sessions` con `docker compose exec backend npx prisma migrate deploy` y genera Prisma Client. Las sesiones usan cookies HttpOnly y vencen tras 30 minutos de inactividad.

El endpoint de usuarios autorizados lista cuentas activas y no incluye hashes. El esquema actual no registra parentescos, por lo que la API no puede identificar cuáles cuentas pertenecen a familiares.

El seed carga también los demás datos de demostración del proyecto, así que ejecútalo únicamente en una base de desarrollo. Para cargarlos después de configurar `.env` y aplicar las migraciones, ejecuta desde `backend`:

```bash
npx prisma db seed
```

El seed necesita `SEED_USER_PASSWORD` en el `.env` de la raíz.

Prisma Studio requiere iniciarse por separado.

## 6. Abrir Prisma Studio

Prisma Studio permite visualizar y administrar los registros de PostgreSQL desde el navegador.

Primero, instalar las dependencias locales del backend si todavía no están instaladas:

```bash
cd backend
npm ci
```

Después ejecutar:

```bash
npx prisma studio --port 5555
```

Abrir en el navegador:

http://localhost:5555

La conexión se obtiene automáticamente desde `backend/.env`.

**No es necesario escribir DATABASE_URL en la consola.**

Mantener abierta la terminal de Prisma Studio mientras se utiliza.

## 7. Comandos de Docker

Todos estos comandos se ejecutan desde la raíz del proyecto.

### Iniciar los contenedores

```bash
docker compose up -d
```

### Detener los contenedores

```bash
docker compose down
```

### Reiniciar el backend

```bash
docker compose restart backend
```

### Reconstruir los contenedores

```bash
docker compose up -d --build
```

### Ver los contenedores activos

```bash
docker compose ps
```

### Ver logs del backend

```bash
docker compose logs -f backend
```

### Ver logs del frontend

```bash
docker compose logs -f frontend
```

## 8. Comandos de Prisma

Ejecutar desde la raíz del proyecto.

### Validar el esquema

```bash
docker compose exec backend npx prisma validate
```

### Formatear el esquema

```bash
docker compose exec backend npx prisma format
```

### Generar Prisma Client

```bash
docker compose exec backend npx prisma generate
```

### Aplicar migraciones existentes

```bash
docker compose exec backend npx prisma migrate deploy
```

### Crear una nueva migración

Solo cuando se modifique `schema.prisma`:

```bash
docker compose exec backend npx prisma migrate dev --name nombre_migracion
```

Las nuevas migraciones deben incluirse en Git.

## 9. Pruebas de autenticación con PostgreSQL aislado

La suite HTTP existente usa un Prisma simulado. Para comprobar persistencia real, la suite `backend/test/auth.postgres.e2e-spec.ts` requiere una base de datos independiente cuyo nombre incluya `test`; nunca la apuntes a la base principal. Con PostgreSQL de Docker iniciado, crea una base vacía dedicada desde la raíz:

```bash
docker compose exec postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "CREATE DATABASE gestion_empresa_test;"'
```

Luego, en PowerShell desde `backend`, configura una URL con el usuario, contraseña y puerto local de tu PostgreSQL (codifica caracteres especiales de la contraseña en formato URL), aplica las migraciones y corre las pruebas:

```powershell
$env:AUTH_TEST_DATABASE_URL = "postgresql://USUARIO:CONTRASENA@localhost:5433/gestion_empresa_test?schema=public"
$env:DATABASE_URL = $env:AUTH_TEST_DATABASE_URL
npx prisma migrate deploy
npx prisma generate
npm run test:e2e
```

La suite real solo se activa cuando `AUTH_TEST_DATABASE_URL` está configurada y el nombre de la base contiene `test`. Crea una cuenta temporal con nombre único y elimina únicamente esa cuenta y sus sesiones al finalizar. La suite comprueba la persistencia del hash del token, `/auth/yo`, `/users/authorized`, logout y rechazo de una sesión expirada. Sin esa variable, el caso de PostgreSQL se marca como omitido; los demás tests e2e siguen ejecutándose.

## 10. Solución de problemas

### El puerto 5432 está ocupado

El proyecto utiliza el puerto 5433 de Windows para PostgreSQL y el 5432 dentro de Docker.

Verificar que `docker-compose.yml` conserve:

```yaml
ports:
  - "127.0.0.1:5433:5432"
```

### Prisma Studio no abre

Verificar que:

1. PostgreSQL esté funcionando.
2. Exista `backend/.env`.
3. DATABASE_URL utilice `localhost:5433`.
4. Se haya ejecutado `npm ci` dentro de backend.
5. Prisma Studio siga ejecutándose en la terminal.

### El backend presenta errores

Revisar los logs:

```bash
docker compose logs --tail=100 backend
```

Si falta Prisma Client:

```bash
docker compose exec backend npx prisma generate
docker compose restart backend
```

## 11. Recomendaciones

- No subir archivos `.env` a GitHub.
- No eliminar el volumen de PostgreSQL si se desea conservar la información.
- No ejecutar `docker compose down -v` salvo que se quiera eliminar también los volúmenes.
- Cuando se descarguen nuevas migraciones del repositorio, ejecutar `prisma migrate deploy`.
- Mantener las versiones de Prisma y las dependencias sincronizadas entre los colaboradores.

## Sugerencias de compra con Gemini

La pantalla `/sugerencias` ya está habilitada. Consulta todo el historial de ventas activas, excluye anulaciones y suma los paquetes en las unidades del producto base. Los movimientos de venta conservan la conversión histórica; en ventas antiguas sin movimientos se utiliza el detalle con la conversión actual del producto.

Para activar la interpretación con IA, agregue estas variables al `.env` de `Gestion_Empresa` (el mismo que utiliza Docker Compose):

```env
GEMINI_API_KEY=SU_CLAVE_PRIVADA
GEMINI_MODEL=gemini-3.5-flash-lite
GEMINI_DAILY_REQUEST_LIMIT=10
```

Obtenga la clave en [Google AI Studio](https://aistudio.google.com/apikey). Para producción, utilice un proyecto con facturación y cuota apropiadas. Revise los [precios del proveedor](https://ai.google.dev/gemini-api/docs/pricing). Guarde la clave en el gestor de secretos del alojamiento; nunca la envíe al navegador, la suba a Git ni use `NEXT_PUBLIC_GEMINI_API_KEY`.

Desde la carpeta `Gestion_Empresa`, actualice el backend y aplique la nueva tabla de análisis:

```bash
docker compose up -d --build backend frontend
docker compose exec backend npx prisma migrate deploy --config prisma7.config.ts
docker compose exec backend npx prisma generate --config prisma7.config.ts
docker compose restart backend
```

Si solo cambia la clave o el modelo, ejecute `docker compose up -d --force-recreate backend`; un simple `restart` no actualiza las variables del contenedor. Sin Docker, configure las variables en el proceso del backend; `.env.example` sirve como referencia. El modelo es configurable para poder reemplazarlo cuando el proveedor cambie su disponibilidad.

### Uso y cálculo

1. Abra **Sugerencias**. La consulta inicial calcula reposición sin consumir Gemini.
2. Ajuste cobertura (1–90 días), entrega (0–60 días) y reserva (0–100%). Los valores iniciales de 7 días, 2 días y 20% son supuestos, no datos del proveedor.
3. Pulse **Actualizar cálculos** para consultar ventas e inventario actuales o **Generar análisis con IA** para obtener la interpretación de Gemini.
4. Filtre por comprar, reducir/posponer o mantener. Cada producto muestra cantidades, prioridad, tendencia, motivo y, cuando corresponde, explicación de IA.

La demanda diaria combina 70% del promedio de los últimos 14 días y 30% del promedio de hasta 90 días. Para productos nuevos se divide entre los días disponibles desde su creación y el inicio del historial del negocio. Se contabilizan también días sin ventas; no se divide solo entre días con ventas. Se comparan los últimos 14 días con los 14 anteriores para detectar cambios mayores al 20%, siempre que exista historial suficiente.

```text
objetivo = máximo(stock mínimo, demanda diaria × (cobertura + entrega) × (1 + reserva / 100))
compra = máximo(0, objetivo − stock actual)
```

Las unidades se redondean hacia arriba a enteros y las libras a centésimas. El historial completo aporta el total vendido; la reposición utiliza períodos recientes para no diluir cambios de demanda con años anteriores. Agotamientos recientes o stock negativo reducen la confianza: vender poco no necesariamente significa poca demanda. La estimación no incluye pedidos pendientes, caducidad, promociones futuras, estacionalidad aprendida ni presupuesto. El costo es una estimación en lempiras basada en el costo actual; si falta algún costo se muestra como total parcial.

Gemini interpreta hasta 40 productos priorizados para limitar tokens. Todos los productos base activos reciben cálculos; no se envían clientes, usuarios, pagos ni información de tarjetas. La IA recibe métricas agregadas y no puede modificar las cantidades calculadas ni ejecutar compras. La pantalla distingue motivos calculados y explicaciones de IA. No se entrena un modelo propio ni hace falta cargar archivos manualmente: cada consulta usa PostgreSQL.

### Consumo y fallos

Los análisis completados se guardan en `suggestion_analyses` y se reutilizan durante 6 horas si no cambian los datos, el día local, los parámetros o el modelo. Consultar la pantalla nunca genera llamadas facturables. Solo el botón de IA puede generar una llamada nueva. Los valores de ejemplo de `replenishment_suggestions` no se usan para tomar decisiones.

El límite predeterminado es de **10 intentos diarios en toda la aplicación**, incluidos intentos fallidos; puede configurarse entre 0 y 50. Cero desactiva las llamadas nuevas. El día se cuenta en UTC−6. Un bloqueo transaccional de PostgreSQL protege el límite entre procesos y usuarios concurrentes, con una pausa global de 2 minutos entre intentos. No hay reintentos automáticos. Cada llamada limita la entrada a 40 productos y la salida a 4096 tokens; el límite de solicitudes no equivale a un presupuesto monetario exacto. Configure además las cuotas y alertas del proveedor.

Si la clave falta, hay un error de red, se alcanza la cuota o Gemini devuelve una respuesta inválida, siguen disponibles las cantidades calculadas. La salida JSON se valida y se rechazan IDs desconocidos o duplicados y respuestas truncadas. El registro conserva usuario, fecha, modelo y estado del intento, sin guardar la clave ni errores sensibles del proveedor.

API protegida por la sesión existente:

- `GET /sugerencias?coverageDays=7&leadDays=2&safetyPercent=20`: cálculos y explicación guardada, sin consumir IA.
- `POST /sugerencias/analizar`: mismos parámetros en JSON; genera o reutiliza interpretación con límite diario.

Pruebas del backend: `npm test`. Para generar el cliente antes de compilar: `npx prisma generate --config prisma7.config.ts`.

## Cierre real de caja

La pantalla de cierre utiliza `GET /caja/resumen`, `POST /caja/cerrar` y `GET /caja/ultimo-cierre`. El backend calcula todos los pagos de la sesión, sin el límite de 100 ventas, excluye ventas anuladas y suma al efectivo inicial únicamente ventas y abonos en efectivo. Tarjeta y fiado se informan por separado. Los importes de abonos de clientes eliminados se recuperan de su copia contable en auditoría.

El POST recibe `{ "sessionId": 3, "actualAmount": 560 }`. El esperado se calcula en el servidor y se guardan `closed_at`, `expected_amount`, `actual_amount`, `difference` y `status = cerrada` en `cash_register_sessions`, junto con la auditoría `cierre_caja`. La transacción comparte el bloqueo con ventas y abonos; si la caja cambió concurrentemente, devuelve 409 para actualizar y volver a contar. Un formulario viejo no puede cerrar una caja nueva. Cada apertura crea otra sesión.

Los cierres anteriores sin importes registrados se identifican en pantalla; no se convierten silenciosamente en un cuadre de cero. Ya no se usa `cajaMock` ni estado en memoria para ocultar o reabrir una caja.

Aplique las migraciones y regenere Prisma como se indica arriba al actualizar una instalación. Las pruebas `test/cash-closing.postgres.e2e-spec.ts` requieren `COMMERCE_TEST_DATABASE_URL` apuntando a una base aislada con `test` en su nombre; verifican más de 100 ventas, decimales, autorizaciones, abonos archivados, cierres simultáneos, carreras con ventas/abonos y persistencia tras reiniciar.
