# Runbook de respuesta a brechas de seguridad y privacidad

- **Estado:** borrador operativo para el primer corte del issue #85.
- **Alcance:** RentTrust Deposits, frontend Next.js, API, base de datos, almacenamiento de evidencia y servicios de escrow/Stellar.
- **Responsable de mantenerlo:** equipo de seguridad/privacidad (pendiente de designar).
- **Última revisión:** 6 de diciembre de 2026.

> Los nombres, correos y teléfonos de responsables están pendientes de confirmación. Completar la tabla de contactos antes de usar este runbook en producción. Los plazos marcados como «objetivo interno» no sustituyen los plazos legales o contractuales aplicables.

## 1. Propósito

Definir cómo detectar, contener, evaluar, notificar y documentar una brecha de seguridad que afecte datos personales, credenciales, evidencia de depósitos o la disponibilidad de la plataforma.

Una **brecha de datos personales** es la destrucción, pérdida, alteración, divulgación o acceso no autorizado a datos personales, ya sea por causa accidental o ilícita. Incluye incidentes de confidencialidad, integridad y disponibilidad.

Ejemplos:

- acceso no autorizado a la base de datos o a archivos de evidencia;
- exposición de cookies, tokens, códigos OTP, documentos de identidad o correos;
- enlaces prefirmados de almacenamiento compartidos con terceros;
- pérdida o corrupción de evidencia necesaria para una disputa;
- filtración de claves de firma, secretos de sesión o credenciales de proveedores;
- error de configuración que muestra datos de un usuario a otro;
- dependencia comprometida o vulnerabilidad explotada.

## 2. Roles y responsabilidades

| Rol                     | Responsabilidad principal                                                              | Asignación actual      |
| ----------------------- | -------------------------------------------------------------------------------------- | ---------------------- |
| Incident Commander (IC) | Coordina el incidente, toma decisiones y mantiene la línea de tiempo.                  | Pendiente de designar  |
| Security Lead           | Investiga, contiene y erradica la causa técnica.                                       | Pendiente de designar  |
| Privacy Lead            | Evalúa el impacto en datos personales y decide junto con Legal si hay notificación.    | Pendiente de designar  |
| Legal Counsel           | Interpreta obligaciones legales, contractuales y regulatorias; aprueba comunicaciones. | Pendiente de confirmar |
| Engineering On-call     | Ejecuta cambios técnicos, rotaciones y despliegues de mitigación.                      | Pendiente de designar  |
| Comms/Support           | Prepara respuestas a usuarios, anfitriones y socios; evita especulaciones.             | Pendiente de designar  |
| Data/Service Owner      | Aporta contexto sobre tablas, proveedores y flujos afectados.                          | Pendiente de designar  |

Regla de oro: una sola persona (IC) centraliza decisiones y comunicación. Nadie comunica públicamente ni notifica a autoridades sin revisión de Legal y del Privacy Lead.

## 3. Severidad y objetivos internos

| Nivel            | Criterio orientativo                                                                                                              | Objetivo interno                                                                                         |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| **S1 — Crítica** | Exfiltración confirmada o probable de datos personales, evidencia o credenciales; acceso a producción; impacto masivo o en curso. | Confirmar IC en 15 min; contención inicial en 1 h; evaluación en 24 h; decisión de notificación en 72 h. |
| **S2 — Alta**    | Acceso indebido limitado, pérdida de disponibilidad relevante o riesgo razonable de daño para personas identificables.            | Confirmar IC en 30 min; contención en 4 h; evaluación en 48 h; decisión de notificación en 72 h.         |
| **S3 — Media**   | Incidente contenido, sin evidencia de acceso a datos personales, pero con riesgo latente o impacto operativo acotado.             | Triage en 4 h; contención en 24 h; evaluación en 5 días hábiles.                                         |
| **S4 — Baja**    | Evento de seguridad sin datos personales ni impacto operativo relevante.                                                          | Registrar, corregir y revisar en el ciclo ordinario.                                                     |

Los objetivos son metas internas de respuesta, no plazos legales. Si hay indicios de riesgo para derechos de las personas, escalar de inmediato y no esperar a tener certeza total.

## 4. Detección y reporte inicial

Fuentes de detección:

- alertas de Sentry y errores 5xx sostenidos;
- picos anómalos de respuestas 429 (rate limiting) o de intentos de autenticación;
- eventos de auditoría inusuales en depósitos, evidencia o administración;
- reportes de usuarios, anfitriones o socios;
- avisos de proveedores (hosting, almacenamiento, correo, Sentry, Stellar/Trustless Work);
- alertas de dependencias, rotación de credenciales o cambios de configuración;
- revisión de accesos y logs de infraestructura.

Al recibir un reporte, registrar de inmediato:

- hora UTC de detección y de ocurrencia estimada;
- quien reporta y cómo se puede contactar;
- sistemas, cuentas, tablas, archivos o endpoints afectados;
- evidencia inicial (capturas, IDs de Sentry, hashes, consultas);
- acciones ya ejecutadas y personas involucradas.

No borrar logs, archivos ni mensajes. No reproducir datos personales en canales generales: usar identificadores internos y referencias a los artefactos.

## 5. Fases de respuesta

### Fase 1 — Triage inicial (objetivo: 0–30 min)

1. El IC abre un canal privado del incidente y una bitácora con hora UTC.
2. Confirmar si hay datos personales, credenciales, evidencia o sistemas de producción involucrados.
3. Asignar severidad preliminar.
4. Activar a Security Lead, Privacy Lead y Legal según severidad.
5. Congelar cambios no relacionados y evitar despliegues que puedan destruir evidencia.

### Fase 2 — Contención (objetivo: 1–4 h)

Elegir la medida menos disruptiva que detenga la exposición:

- revocar sesiones y rotar `SESSION_SECRET`;
- deshabilitar o restringir el endpoint afectado;
- rotar credenciales de almacenamiento, base de datos, correo, Sentry o proveedores;
- invalidar enlaces prefirmados y revisar políticas del bucket;
- bloquear IPs o patrones de abuso en el proxy/WAF;
- aislar una instancia o restaurar desde un respaldo verificado;
- parchear o revertir la dependencia o despliegue responsable.

Registrar cada acción, hora, responsable y efecto observado. Preservar copia de los logs y del estado anterior antes de reiniciar o desplegar.

### Fase 3 — Evaluación (objetivo: 24–48 h)

Responder por escrito:

- ¿Qué datos se vieron afectados? Categorías y volumen aproximado.
- ¿Cuántas personas y qué jurisdicciones?
- ¿Los datos estaban cifrados o se accedió a ellos en claro?
- ¿Hubo exfiltración confirmada o solo exposición potencial?
- ¿Qué evidencia sostiene la conclusión?
- ¿Existe riesgo de fraude, suplantación, daño reputacional, pérdida económica o discriminación?
- ¿Hay obligaciones contractuales con anfitriones, hoteles, proveedores o contrapartes de pago?
- ¿Se requiere notificar a autoridades, personas afectadas, socios o aseguradora?

Documentar hechos, hipótesis y vacíos por separado. No presentar una hipótesis como hecho confirmado.

### Fase 4 — Decisión y notificación (objetivo interno: 72 h)

La decisión final corresponde a Legal y Privacy Lead, con base en la ley aplicable y los contratos. Considerar:

- **Personas afectadas:** notificación clara y directa cuando exista riesgo razonable de daño, con hechos conocidos, datos afectados, posibles consecuencias, medidas tomadas y recomendaciones.
- **Autoridad de protección de datos:** en Costa Rica, la Agencia de Protección de Datos de los Habitantes (PRODHAB), cuando corresponda según la Ley N.º 8968 y su reglamento.
- **Socios y encargados:** cuando el incidente afecte datos que ellos controlan o cuando sea necesario para contener el riesgo.
- **Autoridades policiales o judiciales:** si hay indicios de delito o existe requerimiento legal.
- **Aseguradora:** según la póliza aplicable.

No asumir automáticamente el plazo de 72 horas de otras jurisdicciones. Confirmar con asesoría legal el plazo y el canal exigidos para Costa Rica y para cualquier jurisdicción de personas afectadas.

### Fase 5 — Recuperación y cierre

1. Verificar que la causa raíz esté contenida y que no haya persistencia del atacante.
2. Restaurar servicios de forma controlada y monitorear errores, accesos y 429.
3. Confirmar la integridad de depósitos, evidencia y registros de auditoría.
4. Comunicar el estado a los involucrados.
5. Cerrar el incidente solo cuando exista evidencia de contención y un plan de acciones pendientes.

### Fase 6 — Post-incidente (objetivo: 5 días hábiles)

- Realizar un postmortem sin culpa con línea de tiempo y causa raíz.
- Definir acciones correctivas con responsable y fecha.
- Actualizar este runbook, el aviso de privacidad, los controles y las pruebas.
- Revisar si hace falta capacitación o comunicación adicional.
- Conservar el expediente según la política de retención y las obligaciones legales.

## 6. Preservación de evidencia

- Mantener una bitácora única con horas UTC, autor y acción.
- Guardar IDs de eventos de Sentry, líneas de log, consultas, capturas, hashes y versiones de despliegue.
- Conservar copias de logs y archivos en un espacio de acceso restringido; no editarlos.
- Documentar la cadena de custodia: quién accedió, cuándo y para qué.
- Redactar datos personales en tickets y canales amplios; guardar la evidencia completa solo en el repositorio seguro del incidente.
- No enviar bases de datos completas por correo ni adjuntarlas a herramientas de terceros sin aprobación.

## 7. Comunicación

Principios:

- una sola voz autorizada;
- lenguaje claro, sin minimizar ni especular;
- no incluir datos personales innecesarios;
- no atribuir culpa ni aceptar responsabilidad legal sin revisión;
- indicar qué sabemos, qué estamos haciendo y dónde consultar.

Plantilla mínima para personas afectadas:

1. Qué ocurrió y cuándo.
2. Qué datos pudieron verse afectados.
3. Posibles consecuencias.
4. Medidas adoptadas.
5. Qué puede hacer la persona (cambiar contraseña, revisar movimientos, etc.).
6. Canal de contacto y fecha de próxima actualización.

## 8. Contactos

| Función                     | Nombre    | Correo    | Teléfono  | Suplente  |
| --------------------------- | --------- | --------- | --------- | --------- |
| Incident Commander          | Pendiente | Pendiente | Pendiente | Pendiente |
| Security Lead               | Pendiente | Pendiente | Pendiente | Pendiente |
| Privacy Lead                | Pendiente | Pendiente | Pendiente | Pendiente |
| Legal Counsel               | Pendiente | Pendiente | Pendiente | Pendiente |
| Hosting/cloud provider      | Pendiente | Pendiente | Pendiente | —         |
| Almacenamiento de evidencia | Pendiente | Pendiente | Pendiente | —         |
| Soporte a usuarios          | Pendiente | Pendiente | Pendiente | —         |

## 9. Referencias

- Aviso de privacidad: `/legal/privacy`.
- Rate limiting y notas de despliegue: `docs/security/rate-limiting.md`.
- Observabilidad y redacción de logs: `frontend/server/observability/logger.ts`.
- Ley N.º 8968, Ley de Protección de la Persona frente al tratamiento de sus datos personales, y su reglamento.
- PRODHAB: autoridad de protección de datos de los habitantes en Costa Rica.
