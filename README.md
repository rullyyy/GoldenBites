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

## Correo de pedidos (Brevo o Gmail + Turnstile)

La función usa **Brevo** si existe `BREVO_API_KEY`; si no, usa **Gmail** (`GMAIL_USER` + `GMAIL_APP_PASSWORD`).
Cada pedido manda 2 correos: uno a ti (al responderlo le contestas al cliente) y una confirmación al cliente.

**Brevo** (gratis, ~300 correos al día)

1. Crea una cuenta en https://www.brevo.com.
2. *Senders, Domains & Dedicated IPs → Senders → Add a sender*: `goldenbites.hmo@gmail.com` y confirma el enlace que llega a ese correo.
3. *SMTP & API → API Keys → Generate a new API key*. Cópiala.

**Gmail** (alternativa: el correo sale de tu Gmail y con tu foto)

1. En tu cuenta de Google activa la *Verificación en dos pasos*.
2. Ve a https://myaccount.google.com/apppasswords, crea una contraseña llamada "Golden Bites web" y copia las 16 letras.
3. En Cloudflare agrega `GMAIL_USER` y `GMAIL_APP_PASSWORD` y **borra** `BREVO_API_KEY`.

**Turnstile (anti-robots)**

1. Cloudflare → *Turnstile* → *Add widget*, con el dominio `goldenbites.pages.dev` (y tu dominio propio si lo tienes).
2. Te da una *Site Key* (pública) y una *Secret Key* (secreta).

**Dónde va cada cosa**

| Qué | Dónde |
|---|---|
| Remitente (`MAIL_FROM` = pedidos@goldenbiteshmo.com) y buzón donde llegan los pedidos (`ORDER_TO`) | `wrangler.toml`, sección `[vars]` |
| Site Key de Turnstile (pública) | `turnstileSiteKey` en `src/data/menu.ts` |
| `BREVO_API_KEY` | Cloudflare → Workers & Pages → goldenbites → *Settings → Variables and Secrets*, tipo **Secret** |
| `TURNSTILE_SECRET` | igual, tipo **Secret** |

Después de guardar los secretos, vuelve a desplegar (*Deployments → Retry deployment*).

## Códigos de descuento

Los códigos están en `src/data/discounts.ts` (código, porcentaje y fechas de vigencia, hora de Hermosillo).
Hoy: **FIRSTBITE13**, 13% sobre las galletas (el envío no se descuenta), del 1 dic 2026 al 28 feb 2027,
una vez por cliente. Se suma con el envío gratis.

- El cliente lo escribe en el paso 3 o llega con `goldenbiteshmo.com/pedido?codigo=FIRSTBITE13`.
- El servidor revisa el código y calcula el descuento; el navegador no puede alterarlo.
- **Una vez por cliente:** al llegarte el pedido, se guarda su teléfono y su correo en Cloudflare KV
  (`GB_DESCUENTOS`). Si cualquiera de los dos ya lo usó, ya no aplica.
- **Reactivar a un cliente** (p. ej. si cancelaste su pedido): Cloudflare → *Storage & Databases* → *KV* →
  `GB_DESCUENTOS` → busca y borra sus dos claves, `FIRSTBITE13:tel:6621234567` y `FIRSTBITE13:mail:correo@ejemplo.com`.
- Sin el KV conectado, los códigos responden "no están disponibles" (nunca se regalan).

**Conectar el KV (una vez):** crea el espacio `GB_DESCUENTOS` en Cloudflare → *Storage & Databases* → *KV* y
pega su ID en `wrangler.toml`, sección `[[kv_namespaces]]`.

## Panel de administración (`/admin`)

`goldenbiteshmo.com/admin` muestra los pedidos por día (con estado, pagado y nota interna) y un
calendario con la **lista de horneado** de cada día. Cada pedido que entra se guarda en Cloudflare D1
(`GB_DB`) además de mandarse por correo; si la base falla, el correo sale igual.

Estados: Nuevo → Confirmado → Horneando → Listo → Entregado (o Cancelado). Los cancelados no cuentan
en la lista de horneado. Los pedidos de antes de conectar la base solo están en los correos.

**Quién entra:** la puerta es Cloudflare Access. Pide el correo y manda un código de un solo uso; solo
los correos de la regla entran. Además, la API revisa en cada llamada el pase firmado de Access.

### Conectar (una vez, en el panel de Cloudflare)

1. **Base de datos:** *Storage & Databases* → *D1* → *Create* → nombre `goldenbites`. Copia su
   *Database ID* a `wrangler.toml` (`[[d1_databases]]` → `database_id`).
2. **Tablas:** en la base `goldenbites` → *Console*, pega y corre el contenido de
   `migrations/0001_pedidos.sql`.
3. **Puerta:** *Zero Trust* → *Access* → *Applications* → *Add an application* → *Self-hosted*.
   - Dominios: `goldenbiteshmo.com/admin` y `goldenbiteshmo.com/api/admin`.
   - Política *Allow* → *Include* → *Emails* → los correos de quienes administran.
   - Método de entrada: *One-time PIN*.
4. Copia de esa aplicación el *Application Audience (AUD) Tag* a `ACCESS_AUD` y tu dominio de equipo
   (p. ej. `goldenbites.cloudflareaccess.com`) a `ACCESS_TEAM_DOMAIN`, en `wrangler.toml`.

Hasta llenar el paso 4, la API del panel no deja entrar a nadie.

### Probarlo en tu compu

```
npx wrangler d1 migrations apply goldenbites --local
npm run build
npx wrangler pages dev dist --port 8788
node tools/seed-admin.mjs          # pedidos de ejemplo (necesita DRY_RUN=1 y ADMIN_DEV=1 en .dev.vars)
```

Luego abre `http://localhost:8788/admin`. La base local vive en `.wrangler/` y no toca la real.
