# GRIMAR Checador

- `sitio/`: lo que se publica en Cloudflare (Worker `checador-electronico`). App del taller en `/`, app del empleado en `/app/`.
- `build/`: fuentes de la app del taller (`python3 armar_admin.py pNN` genera `sitio/index.html`; `python3 sincronizar_reglas.py` copia `reglas.js` a la app del empleado).
- `sql/`: scripts de Supabase (solo tablas `gr_`). `grimar_personal.sql` tiene todo acumulado.
- `GRIMAR_Personal_guia_integracion_PC.md`: guía para el programa de cobranza/PC.

Cada cambio en la rama `main` se publica solo en Cloudflare.

Conectado a Cloudflare Workers Builds el 10-dic-2026.
