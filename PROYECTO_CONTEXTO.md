# Contexto y Estado del Proyecto: Finanzas App (USDT & Bolívares)

## 1. Descripción General
Aplicación web responsiva (PWA instalable) para gestión de finanzas personales diseñada para operar con doble moneda: **USDT** (moneda base de referencia) y **Bolívares (VES)**, además de soporte para deudas/ingresos en **$ BCV** (dólares calculados a tasa oficial BCV).

## 2. Tecnologías y Stack
- **Frontend:** React 19 + Vite 8 + Tailwind CSS + Lucide React + `vite-plugin-pwa`.
- **Backend / Persistencia:** Supabase (PostgreSQL + Supabase Auth con RLS). Soporta modo offline/local vía `localStorage`.
- **Tasas de Cambio:** Consulta automática vía API pública (`https://ve.dolarapi.com/v1/dolares`) con selección entre Paralelo y BCV, y edición manual en caliente.

## 3. Ubicación del Código y Archivos Clave
Ruta local: `C:\Users\Admin\.gemini\antigravity\scratch\finanzas-app`

- `src/App.jsx`: Componente raíz, orquestación de estado, autenticación y llamadas a la base de datos.
- `src/components/RateBar.jsx`: Barra superior con tasas (Paralelo, BCV, tasa activa editable) y estado de sincronización Supabase / Local.
- `src/components/Dashboard.jsx`: Resumen general (Disponible libre, total cuentas, total ahorros, deudas pendientes y por cobrar, recordatorios de vencimiento próximos y cuentas/billeteras).
- `src/components/Movements.jsx`: Registro de Ingresos, Gastos (con categorías personalizables y frecuencia) y Cambios (USDT ↔ Bs.) con comisión de Binance por defecto (`0.06 USDT`). Exportación a CSV.
- `src/components/Debts.jsx`: Módulo dividido en dos vistas:
  - **Lo que debo (Payable):** Deudas a pagar, abonos parciales o totales en USDT, $ BCV o Bs., y edición completa con botón de lápiz.
  - **Me deben (Receivable):** Préstamos otorgados a cobrar, con opción de descontar de cuenta origen y sumar al registrar abonos/cobros.
- `src/components/Savings.jsx`: Ahorros y metas con aportes, retiros e historial, incluyendo la opción "Marcar como pendiente por reponer".
- `src/lib/formatters.js`: Formateo y conversiones exactas entre USDT, $ BCV y VES.
- `src/lib/dataService.js`: Capa de datos (manejo unificado de Supabase con fallback a `localStorage` y deduplicación de categorías).
- `src/lib/supabase.js`: Cliente Supabase inicializado vía variables de entorno.
- `supabase_schema.sql`: Esquema SQL completo con tablas (`accounts`, `categories`, `transactions`, `debts`, `debt_payments`, `savings_goals`, `savings_movements`), políticas RLS y grants para usuarios autenticados.
- `.env`: Variables con credenciales de Supabase del usuario.
- `iniciar-finanzas.bat`: Script para arranque rápido en local (`npm run dev -- --host`).

## 4. Estado Actual del Sistema
- Aplicación completamente operativa y compilando sin errores (`npm run build`).
- Sincronización en la nube configurada y conectada al proyecto Supabase del usuario.
- Base de datos lista con columna `direction` en `debts` para préstamos por cobrar y comisiones configuradas en cambios.
