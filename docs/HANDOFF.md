# Relevo de MANITO

## Estado al 2026-12-07

- `github/main` y [la metadata pública de producción](https://app.manitoapp.com.ar/pwa-version.json) coincidían en `525509c`.
- El soporte privado por trabajo y la bandeja de casos escalados están desplegados. La última configuración de Gemini documentada está apagada. Quedaron pendientes la prueba humana de soporte, la verificación de la cuota gratuita y la configuración de servidor para una eventual activación. Ver [informe de soporte](SUPPORT_AI_001_FREE_HELP_REPORT.md).
- El cierre de QA R1/R2 del 23/10 documentó que el paso de revisión exige publicar explícitamente. El pedido de prueba R2 llegó a pago manual confirmado y calificación guardada. La espera de confirmación en vivo (N4) quedó sin probar. El informe completo está en la rama local `codex/qa-cycle-001/integration`: `git show 933dacc:docs/qa/QA_R1_R2_PRODUCTION_REPORT_2026-10-23.md`.
- La consola de cuentas Admin desarrollada en `f5ded71` (`codex/admin-console-001`) y el trabajo histórico de la web pública en `861df44` (`codex/web-001-public-site`) se conservan como referencias en ramas locales. Confirmar su alcance antes de retomar o integrar.
- Tarea activa: ninguna asignada después de preparar el relevo. Retomar a partir del próximo pedido del usuario.

## Alternar entre Codex y Claude Code

1. Abrir la misma carpeta local de MANITO en ambos. En esta PC es `C:/Users/JereR/Documents/ChatGPT/Manito/manito-compartido`. En Codex usar el proyecto en modo local para continuar sobre esa carpeta. En Claude Code ejecutar `claude` desde esa carpeta.
2. Al empezar, leer `AGENTS.md` y este archivo, correr `git status --short --branch` y comprobar el commit con `git log -1 --oneline`. Leer sólo la documentación pertinente a la tarea. Consultar GitHub o la metadata publicada cuando haga falta saber qué está integrado o desplegado.
3. Trabajar con un asistente a la vez en la carpeta compartida. Los cambios guardados en disco quedan disponibles de inmediato para el otro asistente cuando relea los archivos. Si hay trabajo simultáneo, usar ramas y worktrees separados según [el flujo del repo](DEVELOPMENT_MULTIAGENT.md).
4. Antes de cambiar, actualizar el estado de este archivo con la rama/commit, qué se hizo, pruebas y sus límites, dónde quedaron artefactos relevantes y el siguiente paso. Hacer un commit local de alcance acotado o identificar los cambios pendientes explícitamente. Para recuperar trabajo desde otra PC o una sesión en la nube, publicar la rama de trabajo cuando se autorice y abrir esa rama en el otro entorno.
5. El historial de chats y la memoria de cada producto son propios de cada asistente. Guardar decisiones duraderas y enlaces a la evidencia en el repositorio. Para operaciones externas usar las cuentas y permisos autorizados en cada herramienta. Mantener credenciales en el gestor de secretos y evitar copiar sesiones o archivos `.env` al relevo.

Para iniciar un relevo: «Leé `AGENTS.md` y `docs/HANDOFF.md`, confirmá la rama y los cambios pendientes, y retomá desde el próximo paso indicado. Actualizá el relevo al cerrar».
