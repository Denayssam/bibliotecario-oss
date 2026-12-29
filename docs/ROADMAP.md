# Hoja de ruta

**Español** · [English](ROADMAP.en.md)

Todo aquí es una **propuesta**: nada de lo de abajo está hecho salvo que el README o la guía de instalación lo digan, y ninguna fecha
ni precio de esta página es un compromiso. Las ideas, los votos y los pull requests son bienvenidos en los issues.

## Lo que ya está

- El tablero (Apps, Resumen, Decidir, Tareas, Fallos, Semana, Equipo) en los planes gratis de Firebase y Cloudflare Workers.
- La puerta MCP para agentes de IA, en solo lectura por defecto; las escrituras, con `DOOR_WRITES = "on"`.
- Respaldos: locales (`npm run backup`) y, si quieres, diarios a Cloudflare R2.
- Español e inglés: la interfaz y la puerta enteras, con `lang` en `public/config.js`.

## Lo siguiente, cuando el repo sea público

- **Publicar la puerta en directorios MCP**, para que un equipo la encuentre desde su agente: el Official MCP Registry, Glama, mcp.so,
  MCP Market y la lista awesome-mcp-servers. Cada uno pide un repo público y una descripción corta; `llms.txt` es el texto de partida.
- **Agentes además de Claude.** VS Code, Codex y Cursor entran por regresos que la puerta ya acepta (README, "Conecta tu agente"), pero ninguno
  está probado todavía. Se busca: un reporte corto por cliente (funciona / falla, con el regreso que mandó).
- **Más idiomas.** El mecanismo está (`public/i18n.js`); falta quien traduzca y pruebe con un equipo real.

## Más adelante: una versión alojada (idea, no está hecha)

Para un equipo que no quiera administrar Firebase y Cloudflare, un Bibliotecario alojado podría tener tres planes. Los nombres, los
límites y los precios están abiertos; nada está decidido:

| Plan (propuesta) | Para | Idea |
| --- | --- | --- |
| Gratis | probarlo | una app, un equipo pequeño |
| Solo | un fundador con varias apps | todas las apps, una persona, respaldo a R2 incluido |
| Equipo | un equipo de personas y agentes | todas las apps, varias personas, los controles del dueño |

La edición que instalas tú sigue siendo gratis y MIT en cualquier caso.

## Preguntas abiertas

- ¿El respaldo a R2 debería llevar también las fotos de los fallos y las tablas de D1? Hoy se quedan en el respaldo local (tiempo
  de CPU en el plan gratis).
- ¿Una llave propia opcional (AES-GCM) para el respaldo a R2, además del cifrado en reposo de R2?
