# EVOLUTION-004 · Contratación Barrio

Base local `369e65d`. Sólo presentación de los cinco pasos y tarjetas de candidatos. La revisión conserva el envío explícito. Los datos de prueba de especialidades de Plomería son sintéticos y se habilitan en el simulador con `tasks=yes`.

## Validación local

- 500 pruebas, TypeScript y build con configuración sintética aprobados.
- 23 casos de navegador aprobados entre barrio-request, barrio, recommendations y wizard. Revisar las cinco escenas a 360 × 800, 390 × 844 y escritorio con `scripts/qa-r1/barrio-request-browser.mjs`. Comprueba cada fila de revisión por coordenadas, incluido el importe, y el regreso sin publicar.
- Regresión mobile-browser de Trabajos con 27 de 30 aprobados. Pendiente para EVOLUTION-005 el solapamiento de «Salir hacia domicilio» con la navegación inferior al recorrer los controles en Trabajos Profesional. Confirmado con la misma geometría sobre el bundle anterior y el nuevo, con datos sintéticos. Reproducir con accepted a 360 px normal y largo, y a 390 px largo. Al centrar el botón con scroll se puede tocar. Mantener las aserciones existentes.
- Sin despliegue. Faltan pruebas en dispositivo con teclado, texto ampliado y cuentas QA sobre una versión publicada.
