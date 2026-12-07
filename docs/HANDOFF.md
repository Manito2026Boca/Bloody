# Relevo de MANITO

## Estado al 2026-12-07

- `github/main` y [la metadata pública de producción](https://app.manitoapp.com.ar/pwa-version.json) coincidían en `525509c`.
- El soporte privado por trabajo y la bandeja de casos escalados están desplegados. La última configuración de Gemini documentada está apagada. Quedaron pendientes la prueba humana de soporte, la verificación de la cuota gratuita y la configuración de servidor para una eventual activación. Ver [informe de soporte](SUPPORT_AI_001_FREE_HELP_REPORT.md).
- El cierre de QA R1/R2 del 23/10 documentó que el paso de revisión exige publicar explícitamente. El pedido de prueba R2 llegó a pago manual confirmado y calificación guardada. La espera de confirmación en vivo (N4) quedó sin probar. El informe completo está en la rama local `codex/qa-cycle-001/integration`: `git show 933dacc:docs/qa/QA_R1_R2_PRODUCTION_REPORT_2026-10-23.md`.
- La consola de cuentas Admin desarrollada en `f5ded71` (`codex/admin-console-001`) y el trabajo histórico de la web pública en `861df44` (`codex/web-001-public-site`) se conservan como referencias en ramas locales. Confirmar su alcance antes de retomar o integrar.
- QA automatizado del 07/12 sobre producción `525509c`: Cliente QA 1 en Chrome (360×800) y Plomería QA en Edge (390×844) ingresaron con sus UUID originales y vieron el mismo pedido histórico completado y con pago confirmado. Ambos vieron el acceso de soporte y quedaron fuera de Admin. En los dos tamaños, el asistente de pedidos llegó a revisión sin publicar y el pedido vencido mostró cómo continuar. Evidencia local ignorada en `outputs/browser-qa-2026-12-07/live-review/`. Pasaron 8 casos simulados del asistente de pedidos, 31 de estados y 18 de soporte. Sigue pendiente recorrer un pedido nuevo de punta a punta en un entorno QA, comprobar el envío de correos y validar soporte con un Admin.
- Las contraseñas históricas rechazadas se reemplazaron con autorización sólo para Cliente QA 1 y Plomería QA. El archivo local `outputs/qa-credentials/qa-two-browser.dpapi.xml` está cifrado para el usuario de Windows, con ACL restringida y excluido de Git. Identidades y perfiles conservados.
- Tarea activa: ninguna. Retomar a partir del próximo pedido del usuario.

## Alternar entre Codex y Claude Code

1. Abrir la misma carpeta local de MANITO en ambos. En esta PC es `C:/Users/JereR/Documents/ChatGPT/Manito/manito-compartido`. En Codex usar el proyecto en modo local para continuar sobre esa carpeta. En Claude Code ejecutar `claude` desde esa carpeta.
2. Al empezar, leer `AGENTS.md` y este archivo, correr `git status --short --branch` y comprobar el commit con `git log -1 --oneline`. Leer sólo la documentación pertinente a la tarea. Consultar GitHub o la metadata publicada cuando haga falta saber qué está integrado o desplegado.
3. Trabajar con un asistente a la vez en la carpeta compartida. Los cambios guardados en disco quedan disponibles de inmediato para el otro asistente cuando relea los archivos. Si hay trabajo simultáneo, usar ramas y worktrees separados según [el flujo del repo](DEVELOPMENT_MULTIAGENT.md).
4. Antes de cambiar, actualizar el estado de este archivo con la rama/commit, qué se hizo, pruebas y sus límites, dónde quedaron artefactos relevantes y el siguiente paso. Hacer un commit local de alcance acotado o identificar los cambios pendientes explícitamente. Para recuperar trabajo desde otra PC o una sesión en la nube, publicar la rama de trabajo cuando se autorice y abrir esa rama en el otro entorno.
5. El historial de chats y la memoria de cada producto son propios de cada asistente. Guardar decisiones duraderas y enlaces a la evidencia en el repositorio. Para operaciones externas usar las cuentas y permisos autorizados en cada herramienta. Mantener credenciales en el gestor de secretos y evitar copiar sesiones o archivos `.env` al relevo.

Para iniciar un relevo: «Leé `AGENTS.md` y `docs/HANDOFF.md`, confirmá la rama y los cambios pendientes, y retomá desde el próximo paso indicado. Actualizá el relevo al cerrar».

## Encargo futuro para Claude Code

Por ahora, Codex sigue como asistente principal. El usuario pedirá más adelante un prompt de traspaso y auditoría. Al prepararlo, actualizar el estado con la evidencia de ese momento.

- Darle la ruta del proyecto, la rama y el commit exactos, los cambios pendientes y el estado verificado de producción y migraciones. Para orientarse, incluir las reglas de `AGENTS.md`, el [roadmap](MANITO_PRODUCT_ROADMAP.md), el [flujo de trabajo](DEVELOPMENT_MULTIAGENT.md) y los informes y pruebas relevantes. Distinguir qué está publicado, qué quedó local y qué falta verificar.
- Priorizar una auditoría defensiva de ciberseguridad, inicialmente de solo lectura. Revisar autenticación y recuperación de cuenta, separación de permisos entre cliente, profesional y Admin, RLS y RPC de Supabase, secretos, privacidad de PIN/chat/soporte y transiciones de pagos. Reutilizar las pruebas existentes e identificar brechas de cobertura. Proponer mejoras ordenadas por impacto y esfuerzo.
- Pedir un informe con hallazgos verificables, severidad, impacto, referencia de archivo y línea, corrección propuesta, prueba de regresión y límites de lo verificado. Registrar los artefactos en rutas acordadas del proyecto, sin credenciales ni datos personales.
- Antes de devolver el trabajo a Codex, actualizar este relevo con la rama y commit, archivos tocados, decisiones, pruebas ejecutadas, hallazgos abiertos y el siguiente paso concreto. Cualquier corrección o intervención en producción se decide por separado.
