# HxH Tracker

Tracker minimalista de progreso para **Hunter x Hunter (2011)** — 148 capítulos repartidos en 6 temporadas. Sincroniza el capítulo actual entre dispositivos mediante un *Sync ID* en la URL, sin login. Next.js 15 (App Router) + Tailwind CSS v4 + Neon, PWA instalable con soporte offline básico.

## 1. Poner en marcha en local

```bash
npm install
npm run gen:icons   # genera los iconos PWA en public/icons (sólo hace falta una vez)
npm run dev
```

Sin configurar la base de datos la app funciona igualmente: guarda todo en `localStorage` del navegador (modo "sólo en este dispositivo"). Para tener sincronización multi-dispositivo, sigue el paso 2.

## 2. Conectar la base de datos (Neon)

1. Crea un proyecto en [console.neon.tech](https://console.neon.tech) y ejecuta [`db/schema.sql`](db/schema.sql) en su **SQL Editor**.
2. Pulsa **Connect** y copia la cadena de conexión.
3. Copia `.env.local.example` a `.env.local` y pégala en `DATABASE_URL`.
4. Reinicia `npm run dev`. La barra superior debería pasar a "Sincronizado".

> `DATABASE_URL` es secreta y sólo la usa el servidor (`app/api/progress`). El navegador sólo puede leer o escribir la fila cuyo `sync_id` conoce.

## 3. Desplegar en Vercel

1. Sube este proyecto a un repositorio (GitHub/GitLab/Bitbucket) o usa `vercel --prod` directamente desde esta carpeta.
2. Importa el repo en [vercel.com/new](https://vercel.com/new).
3. En **Environment Variables**, añade `DATABASE_URL` con el mismo valor de tu `.env.local`.
4. Deploy. Next.js y Tailwind no necesitan configuración adicional en Vercel.

## Cómo funciona la sincronización

- Al abrir la app se genera (o reutiliza) un **Sync ID** de 6 caracteres, guardado en la URL (`?sync=xxxxx`) y en `localStorage`.
- Cada cambio de capítulo se escribe al instante en `localStorage` (carga siempre inmediata) y, con un pequeño *debounce*, en Neon.
- Al abrir el mismo enlace en otro dispositivo, se lee el valor guardado en Neon y, cualquier cambio posterior se refleja en los demás en unos 15 segundos o al volver a la app.
- Sin conexión, seguís usando el último valor visto en local; al reconectar se sincroniza solo.
- Botón **"Copiar enlace"** y **QR** en la barra superior para abrir el mismo progreso en el móvil al instante.

## Estructura

```
app/                 Next.js App Router (layout, página, manifest, favicon)
components/          UI (hero, controles, temporadas, sync, QR, rewatch, export…)
lib/                 Lógica de datos: temporadas, ritmo/fechas, sync-id, Neon, hook de progreso
public/sw.js         Service worker básico (cache-first del shell, offline)
scripts/             Generador de iconos PWA (rasteriza public/icon.svg con sharp)
db/schema.sql        Tabla de progreso
```

## Notas de diseño

- Sin librerías de animación pesadas: todo se anima con CSS (`transition`/`@keyframes`), pensado para carga instantánea.
- Spoilers ocultos por defecto: el enlace compartido sólo revela el número de capítulo; hay que activar "Spoilers visibles" para ver los nombres de los arcos.
- Atajos de teclado en escritorio: `→` +1, `Shift` + `→` +2, `←` −1.
