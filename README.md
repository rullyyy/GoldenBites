# Golden Bites · sitio web

Sitio estático en **Astro** + **GSAP**, publicado en **Cloudflare Pages**.
Los pedidos los recibe una función propia (`functions/api/order.ts`) que manda dos correos
desde el Gmail del negocio: uno para Golden Bites y una confirmación para el cliente.

## Desarrollo

```powershell
npm install
npm run dev
```

Abre http://localhost:4321

- Precios, nombres y descripciones: `src/data/menu.ts`
- Plantillas de correo: `functions/_lib/emails.ts`
- Imágenes: `node tools/brand.mjs` regenera todo `public/` (recortes, máscaras del logo, imágenes de correo) a partir de `Assets/`
- Tarifas de envío: `shipping` en `src/data/menu.ts` (precio por km de distancia desde la cocina). El cliente marca su casa en el mapa y el costo se calcula solo, también en el servidor.
- Probar la función de pedidos sin mandar correos: `node tools/test-order.mjs` (deja vistas previas en `tools/out/`)

## Publicar en Cloudflare Pages

1. Sube el proyecto a GitHub.
2. Cloudflare → *Workers & Pages* → *Create* → *Pages* → *Connect to Git* → elige el repositorio.
3. Framework preset: **Astro** · Build command: `npm run build` · Output: `dist`.
4. Queda en `https://<nombre>.pages.dev`. Después puedes conectar tu dominio en *Custom domains*.

## Correo de pedidos (Gmail + Turnstile)

**Gmail**

1. En tu cuenta de Google activa la *Verificación en dos pasos*.
2. Ve a https://myaccount.google.com/apppasswords, crea una contraseña llamada "Golden Bites web" y copia las 16 letras.

**Turnstile (anti-robots)**

1. Cloudflare → *Turnstile* → *Add widget*, con el dominio `<nombre>.pages.dev` (y tu dominio propio si lo tienes).
2. Te da una *Site Key* (pública) y una *Secret Key* (secreta).

**Variables en Cloudflare Pages** (*Settings → Variables and Secrets*, en *Production*):

| Nombre | Tipo | Valor |
|---|---|---|
| `GMAIL_USER` | Texto | `goldenbites.hmo@gmail.com` |
| `GMAIL_APP_PASSWORD` | Secreto | la contraseña de aplicación |
| `TURNSTILE_SECRET` | Secreto | Secret Key de Turnstile |
| `PUBLIC_TURNSTILE_SITE_KEY` | Texto | Site Key de Turnstile |

Después de guardarlas, vuelve a desplegar (*Deployments → Retry deployment*).

Gmail permite alrededor de 500 correos al día; cada pedido usa 2.
