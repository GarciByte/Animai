# Animai

Aplicación web para descubrir anime y personajes, y conversar con una IA que interpreta a tu personaje favorito.

---

## Índice

- [Animai](#animai)
  - [Índice](#índice)
  - [Descripción](#descripción)
  - [Características principales](#características-principales)
  - [Stack tecnológico](#stack-tecnológico)
    - [Backend](#backend)
    - [Frontend](#frontend)
    - [APIs externas](#apis-externas)
    - [Despliegue](#despliegue)
  - [Requisitos previos](#requisitos-previos)
  - [Instalación](#instalación)
  - [Variables de entorno](#variables-de-entorno)
    - [`backend/.env`](#backendenv)
    - [`frontend/.env.local`](#frontendenvlocal)
  - [Ejecución en desarrollo](#ejecución-en-desarrollo)
  - [Documentación de la API](#documentación-de-la-api)
  - [Cómo gestiona el backend las APIs externas](#cómo-gestiona-el-backend-las-apis-externas)
    - [Fuentes obligatorias y opcionales](#fuentes-obligatorias-y-opcionales)
    - [Límites de cada API](#límites-de-cada-api)
    - [Caché por fuente](#caché-por-fuente)
    - [Bloques no disponibles](#bloques-no-disponibles)
    - [Errores de AniList](#errores-de-anilist)
  - [Imágenes](#imágenes)
  - [Limitaciones conocidas](#limitaciones-conocidas)

---

## Descripción

**Animai** es una aplicación web que permite buscar, filtrar y explorar animes y personajes combinando datos de varias APIs externas (AniList, Tenrai, AnimeThemes y TMDB), y conversar con un modelo de IA (a través de OpenRouter) que interpreta a cualquier personaje de anime elegido por el usuario. La IA también puede analizar animes y personajes dando su opinión "en personaje", y traducir textos del inglés al español usando contexto adicional para mayor precisión.

La aplicación **no usa base de datos**: toda la información proviene de las APIs externas en tiempo real (con caché en memoria en el backend para reducir peticiones repetidas), y los datos propios del usuario — el personaje activo de la IA y el historial de chat — se guardan únicamente en el navegador (`localStorage`).

---

## Características principales

- 🔍 Buscador de anime con filtros combinables (vistas rápidas, orden, temporada, año, formato, estado, género) y scroll infinito. Los filtros se aplican solos tras una breve pausa, y solo cuenta la última petición.
- 📖 Ficha de detalle de anime con sinopsis traducible, ficha técnica, tags, tráiler, openings/endings, galería de imágenes, reseñas, noticias, animes relacionados/similares y enlaces externos.
  - **Tráiler**: se muestra el de AniList; solo si AniList no tiene ninguno se usan los vídeos promocionales de Tenrai.
  - **Openings y endings**: una tarjeta por versión (por ejemplo `ED1 v3 · Título (ep. 28)`), con el mejor vídeo disponible (sin créditos y de mayor resolución cuando existe). Las versiones con **spoiler** o contenido **NSFW** piden confirmación antes de mostrarse.
  - **Aviso de bloques no disponibles**: si alguna fuente externa falla de forma temporal, la ficha se muestra igualmente y avisa de qué falta, con un botón para reintentar.
- 👤 Buscador de personajes ordenado por popularidad, con scroll infinito.
- 🪪 Ficha de detalle de personaje con datos biográficos, descripción traducible y limpia de ruido, y sus apariciones en anime agrupadas por rol.
- 💬 Chat con una IA que interpreta al personaje que elijas — cambiable en cualquier momento desde la ficha de cualquier personaje.
- 🧠 Análisis con IA de animes y personajes, mostrado en un modal.
- 🌐 Traducción de textos al español usando IA con contexto adicional (anime o personaje) para mayor precisión.
- 💾 Todo el estado del usuario persiste en `localStorage`, sin necesidad de cuenta ni base de datos.

---

## Stack tecnológico

### Backend
- **NestJS** + TypeScript
- Caché en memoria (`@nestjs/cache-manager`), por fuente y con TTL propio
- Rate limiting (`@nestjs/throttler`)
- Validación de DTOs (`class-validator` / `class-transformer`)
- Documentación interactiva con **Swagger** (solo en desarrollo)
- Logging con **Winston** (consola + archivo rotativo diario), con serialización segura de errores

### Frontend
- **Next.js** (App Router) + React + TypeScript
- **Tailwind CSS v4**
- Componentes propios, sin librería de UI externa

### APIs externas
| API                                                                       | Uso                                                                       | Tipo                 |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------- | -------------------- |
| [AniList](https://anilist.co/) (GraphQL)                                  | Datos principales de anime y personajes                                   | Obligatoria          |
| [Tenrai](https://api.tenrai.org/) (compatible con Jikan v4 / MyAnimeList) | Noticias, imágenes, reseñas y vídeos promocionales (respaldo del tráiler) | Opcional             |
| [AnimeThemes](https://animethemes.moe/) (GraphQL)                         | Vídeos de openings y endings                                              | Opcional             |
| [TMDB](https://www.themoviedb.org/)                                       | Sinopsis, posters y backdrops en español                                  | Opcional             |
| [OpenRouter](https://openrouter.ai/)                                      | Modelo de IA para el chat, los análisis y las traducciones                | Necesaria para la IA |

> **Nota:** Jikan cerró en octubre de 2026 y se sustituyó por Tenrai, que mantiene la misma forma de respuesta. AnimeThemes migró de su API REST (`api.animethemes.moe`, retirada) a GraphQL (`rs.animethemes.moe/graphql`).

### Despliegue
- Backend en **[Render](https://render.com/)**
- Frontend en **[Vercel](https://vercel.com/)**
- URL: https://animai-app.vercel.app/

---

## Requisitos previos

- **Node.js** 20 o superior
- **pnpm**
- Claves de API de **TMDB** y **OpenRouter** (AniList, Tenrai y AnimeThemes no requieren clave)

---

## Instalación

```bash
git clone https://github.com/GarciByte/Animai
cd Animai

cd backend
pnpm install

cd ../frontend
pnpm install
```

---

## Variables de entorno

### `backend/.env`

| Variable                                                         | Descripción                                                          | Valor                                |
| ---------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------ |
| `PORT`                                                           | Puerto del servidor (Render lo asigna automáticamente en producción) | `3001` en local                      |
| `FRONTEND_URL`                                                   | URL del frontend, usada para configurar CORS                         |                                      |
| `ANILIST_API_URL`                                                | Endpoint GraphQL de AniList                                          | `https://graphql.anilist.co`         |
| `TENRAI_API_URL`                                                 | URL base de la API de Tenrai (incluye `/v1`)                         | `https://api.tenrai.org/v1`          |
| `ANIMETHEMES_API_URL`                                            | Endpoint **GraphQL** de AnimeThemes (incluye `/graphql`)             | `https://rs.animethemes.moe/graphql` |
| `TMDB_API_URL` / `TMDB_API_KEY`                                  | URL base y clave de la API de TMDB                                   |                                      |
| `OPENROUTER_API_URL` / `OPENROUTER_API_KEY` / `OPENROUTER_MODEL` | Configuración del modelo de IA                                       |                                      |
| `CACHE_TTL`                                                      | TTL por defecto de la caché en memoria (segundos)                    |                                      |
| `THROTTLE_TTL` / `THROTTLE_LIMIT`                                | Ventana y límite por defecto del rate limiting                       |                                      |
| `NODE_ENV`                                                       | `development` o `production` — desactiva Swagger en producción       |                                      |

> `JIKAN_API_URL` ya no se usa: si la tienes en tu `.env` o en el panel de Render, puedes borrarla.

### `frontend/.env.local`

| Variable              | Descripción                                   |
| --------------------- | --------------------------------------------- |
| `NEXT_PUBLIC_API_URL` | URL base del backend, **sin** `/api` al final |

---

## Ejecución en desarrollo

```bash
# Terminal 1 — backend
cd backend
pnpm run start:dev
# http://localhost:3001

# Terminal 2 — frontend
cd frontend
pnpm run dev
# http://localhost:3000
```

---

## Documentación de la API

En desarrollo, Swagger está disponible en **`http://localhost:3001/docs`**. Se desactiva automáticamente cuando `NODE_ENV=production`.

---

## Cómo gestiona el backend las APIs externas

### Fuentes obligatorias y opcionales

`GET /api/anime/:id` combina varias fuentes en paralelo:

- **AniList es obligatoria.** Si falla, la petición falla con el error correspondiente.
- **Tenrai, AnimeThemes y TMDB son opcionales.** Cada una tiene un límite de 10 s; si falla o se queda sin responder, el detalle se sirve igualmente sin ese bloque.
- Si AniList trae un tráiler utilizable de YouTube, **no se piden** los vídeos a Tenrai (se ahorra una petición).

### Límites de cada API

| API         | Límite                                                                                                                                                      | Cómo se respeta                                                                                                                                                        |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AniList     | **30 peticiones/min** (límite reducido vigente en la fecha de redacción; el cupo es compartido por todos los usuarios, porque comparten la IP del servidor) | Tras un `429` se deja de llamar el tiempo que indique `Retry-After`, y se responde `503` con los segundos de espera. Las peticiones simultáneas idénticas se unifican. |
| Tenrai      | 4 peticiones/s y 120/min                                                                                                                                    | Se espacian ~300 ms entre llamadas y se reintenta una vez ante un `429` corto.                                                                                         |
| AnimeThemes | 90 peticiones/min, con límites de ráfaga cortos                                                                                                             | Una sola consulta por anime en el caso normal; ante un `429` se pausa el tiempo indicado.                                                                              |

### Caché por fuente

Cada fuente se cachea por separado, con su propio TTL, en lugar de cachear el detalle completo:

| Fuente      | TTL si va bien                        | TTL si falla o queda incompleta |
| ----------- | ------------------------------------- | ------------------------------- |
| AniList     | 1 h                                   | no se cachea el error           |
| Tenrai      | 1 h                                   | 30 s                            |
| AnimeThemes | 24 h (1 h si el anime no tiene temas) | 30 s                            |
| TMDB        | 6 h                                   | 30 s                            |

Un fallo temporal de una fuente no se queda "pegado" una hora: a los 30 segundos solo esa fuente se vuelve a pedir. Las listas de búsqueda se cachean 5 minutos.

### Bloques no disponibles

La respuesta del detalle incluye un campo `unavailable` con los bloques que **fallaron** (`news`, `pictures`, `reviews`, `promoVideos`, `themes`, `tmdb`). Es distinto de "no hay datos" (por ejemplo, un anime sin ID de MyAnimeList o sin temas en AnimeThemes): en ese caso el bloque llega vacío y no aparece en `unavailable`. El frontend usa este campo para mostrar el aviso con el botón **Reintentar**.

### Errores de AniList

Los errores se traducen según su causa real:

| Situación                     | Respuesta                                      |
| ----------------------------- | ---------------------------------------------- |
| `404` de AniList              | `404` "no encontrado"                          |
| `429` (límite de peticiones)  | `503` con los segundos de espera en el mensaje |
| Sin conexión o tiempo agotado | `503`                                          |
| Otros errores                 | `502`                                          |

El logger serializa los errores de forma segura (sin referencias circulares ni objetos de petición completos), por lo que los fallos de las APIs externas quedan registrados en una sola línea compacta en `logs/`.

---

## Imágenes

- El frontend usa `images: { unoptimized: true }` en `next.config.ts` para no consumir la cuota de **Image Optimization** de Vercel (en el plan gratuito, al superarla las imágenes devuelven `402`). Como consecuencia, el navegador descarga las imágenes **tal cual las sirve el origen**.
- Por eso, en TMDB se piden tamaños reducidos (`w342` para pósters y `w780` para backdrops) y el tamaño grande (`w780` / `w1280`) solo se carga en el visor ampliado.
- Las imágenes de MyAnimeList (galería, noticias, avatares de reseñas) se piden sin `Referer` y, si aun así fallan (algunas devuelven `403`), se ocultan en lugar de mostrar un icono roto.

---

## Limitaciones conocidas

- Con el límite actual de AniList (30/min compartidos), una ráfaga de usuarios puede provocar avisos temporales de "inténtalo de nuevo en N s". Lo que ya está en caché sigue sirviéndose.
- La caché es **en memoria**: se vacía al reiniciar el servidor (incluido el reinicio por inactividad del plan gratuito de Render, tras el cual la primera petición tarda más).
- La asociación de un anime con sus temas en AnimeThemes se hace por ID externo (AniList, luego MyAnimeList) y, como último recurso, por coincidencia **exacta** del título romaji. En casos raros puede no encontrar los temas.
- TMDB agrupa todas las temporadas de una serie en una sola entrada: los pósters y backdrops mostrados son los de la serie, no los de una temporada concreta. La búsqueda prueba también el título sin sufijo de temporada y los títulos de las precuelas.
- Tenrai es un servicio de terceros y puede variar su disponibilidad o sus límites.