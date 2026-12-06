# Rate limiting del frontend

## Objetivo

Reducir abuso automatizado en los endpoints más sensibles sin agregar dependencias ni romper el runtime edge de Next.js.

La lógica pura vive en `frontend/lib/rate-limit.ts` y el middleware solo resuelve la IP, consulta la regla y construye la respuesta 429. Los tests unitarios no dependen de Next.js.

## Políticas vigentes

| Ruta                     | Bucket                 | Límite | Ventana | Motivo                                              |
| ------------------------ | ---------------------- | ------ | ------- | --------------------------------------------------- |
| `/api/auth/otp/request`  | `api:auth:otp:request` | 5      | 10 min  | Evita spam de correos y códigos.                    |
| `/api/auth/otp/verify`   | `api:auth:otp:verify`  | 10     | 10 min  | Limita fuerza bruta sin bloquear errores de tipeo.  |
| `/api/public/deposits/*` | `api:public:deposits`  | 60     | 1 min   | Enlaces públicos compartidos y lecturas frecuentes. |
| `/api/evidence/*`        | `api:evidence`         | 30     | 1 min   | Uploads autenticados y costosos.                    |
| `/login`                 | `page:login`           | 30     | 1 min   | Página de acceso.                                   |

Los límites son por IP y por bucket. Un mismo cliente puede consumir su cupo de `/login` sin afectar el cupo de evidencia.

## Identificación del cliente

Se usa, en este orden:

1. el primer valor de `x-forwarded-for`;
2. `x-real-ip`;
3. `unknown` si no hay encabezados utilizables.

El proxy de despliegue debe **sobrescribir** estos encabezados, no confiar en valores enviados por el cliente. Si el proxy los agrega sin sanear, un atacante puede rotar IPs falsas y evadir el límite.

## Respuestas

- APIs: `429` con `Content-Type: application/json`, cuerpo `{ "error": "Too many requests. Please try again later." }`.
- `/login`: `429` con texto plano en español.
- Ambas respuestas incluyen `Retry-After` en segundos y `Cache-Control: no-store`.

## Limitación importante: store en memoria

El store por defecto es un `Map` a nivel de módulo. Por lo tanto:

- cada instancia, isolate o contenedor tiene su propio contador;
- los contadores se reinician en cold starts, despliegues y reinicios;
- no hay coordinación entre regiones ni réplicas;
- el límite efectivo puede multiplicarse por la cantidad de instancias.

**Producción necesita un store compartido** (Redis, Upstash, base de datos u otro backend con operaciones atómicas). Al migrar:

- conservar `getClientIp`, `buildRateLimitKey`, `getRateLimitRule` y las políticas;
- reemplazar `FixedWindowRateLimiter.check` por una operación atómica en el store;
- mantener `Retry-After` y el contrato de respuesta;
- definir TTL igual a la ventana;
- agregar timeouts y fallback explícito si el store no responde (por ejemplo, permitir tráfico y alertar, o fallar cerrado según el riesgo).

El `Map` poda ventanas expiradas y tiene un tope de 10 000 claves (`maxEntries`). Al alcanzar el tope, expulsa las ventanas más antiguas para evitar crecimiento sin límite.

## Privacidad

La IP se conserva solo en memoria y como parte de la clave de la ventana. No se escribe en logs ni se envía a Sentry. La documentación de observabilidad debe mantener esa garantía al agregar nuevos campos.

## Pruebas

Desde `frontend/`:

```bash
pnpm test
pnpm typecheck
pnpm lint
```

Los tests cubren:

- extracción de IP desde `x-forwarded-for` y `x-real-ip`;
- fallback a `unknown`;
- clave por IP y bucket;
- ventana fija con reloj inyectable;
- aislamiento entre claves;
- mapeo de rutas y límites relativos;
- poda al alcanzar `maxEntries`.

## Operación

Monitorear:

- cantidad de 429 por ruta y por ventana;
- errores 5xx y latencia de los endpoints limitados;
- intentos repetidos desde una misma IP;
- efectividad de los límites después de un despliegue (recordar que el `Map` se reinicia).

Revisar los límites si hay falsos positivos legítimos (por ejemplo, redes compartidas de hoteles) o si el abuso continúa. Ajustar las políticas en `frontend/lib/rate-limit.ts` y actualizar esta tabla y los tests.
