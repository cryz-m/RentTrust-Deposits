# Public catalog + stay requests

Objective: public property catalog (propiocr-style) where guests request a stay; the host approves and the existing `/d/[slug]` deposit link drives the rest of the process.
Branch: `feat/public-catalog` · Delivery: ask-on-risk · Test runner: `pnpm test` (node:test, frontend/)

## Specs

- S1. "Catálogo público": anyone can browse properties without an account (`/propiedades`, `/propiedades/[id]`). Only properties the host marks as public and active are listed. Hosts opt in (default not public).
- S2. "Link compartido": the host keeps sharing the `/d/...` link, and that link accompanies the guest through the whole process ("el admin comparte para todo el proceso").
- S3. "A) Solicitud: el huésped elige fechas y deja su correo (ahí recién se loguea). Al anfitrión le llega la solicitud y, si la aprueba, se genera el link `/d/...` de siempre."
  - Guest fills the form first; login (OTP, code auto-sent) happens only when submitting.
  - A host cannot request their own property. Check-out must be after check-in; check-in cannot be in the past.
- S4. Host sees incoming requests in the dashboard and can approve (deposit amount prefilled from the property default) or decline. Approval creates the deposit through the existing `createDepositLink` and stores the link on the request; a request can only be decided once.
- S5. Guest sees their requests and, once approved, the `/d/...` link. Email notifications: host on new request, guest on approval/decline.

## Tasks

| ID | Specs | Route | Status | Commit |
|----|-------|-------|--------|--------|
| T0 | (prior) quick UX fixes | inline | done | 5e7bee4 |
| T1 | S1, S3, S4 | inline | done | 1a90633 |
| T2 | S3, S4, S5 | inline | done | 9a13525 |
| T3 | S1, S3 | inline | done, browser-verified | 91ca6f8 |
| T4 | S4, S5 | inline | done, browser-verified | 91ca6f8 + follow-up fix |

- T1: schema (`Property.isPublic`, `StayRequest`) + additive migration. Risk: item 1 (migration, additive only).
- T2: server services (catalog, stay requests, notifications) + API routes + tests.
- T3: public pages `/propiedades`, `/propiedades/[id]` with request form + inline OTP; home link.
- T4: host dashboard requests panel, property "publicar en catálogo" toggle, guest requests view.

## Log

- L1 (2026-12-04, user): "https://github.com/Joaco2603/propiocr creo que es algo mas apropiado copiar propiocr ese nivel encuentra 24 y solo login y asi para cuando inicie sesion o quiera alquilar algo nose aun no me suena /goal mejora la experiencia de usuario"
- L2 (user): "Catálogo público" → then "Arreglos rápidos" first (done in T0).
- L3 (user): "creo que las 2 uno publico y link para compatir el admin comparte para todo el proceso"
- L4 (user): "A) Solicitud"
- L5: assumption — `isPublic` defaults to false so no existing property (and its address) becomes public without the host's consent.
- L6: date-only requests get CR default times (check-in 15:00, check-out 11:00 local) so deposit windows work.
- L7: tests 93/93, typecheck and lint clean. Browser check blocked: user's running `next dev` (PID 13217) holds the pre-migration Prisma client (PATCH isPublic → 500 "Unknown argument"); restart needed. Killing it was denied.
- L8: home link to `/propiedades` edited in `frontend/app/page.tsx` but left uncommitted because that file carries the user's own pending changes.
- L9: browser E2E after dev-server restart: publish → catalog/filter → request + auto OTP → host approve → guest "Mis solicitudes" link → /d/ page prefilled with correct dates. Fixed: header not refreshing after inline login; host deposit list not refreshing after approval.
