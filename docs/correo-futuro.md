# Correo electrónico: integración futura (05-12-2026)

**Estado hoy:** no hay envío de correos. `contact_email` (pedido al crear un club) se guarda **sin verificar** y no sirve para recuperar cuentas. La app no debe decir que existe recuperación por correo.

## Qué haría falta
1. Elegir servicio de envío (Resend, Brevo, Amazon SES, Mailgun…); mirar plan gratis, dominio propio con SPF/DKIM/DMARC. Clave en variable de entorno, nunca en el código.
2. **Verificar el correo:** enlace de un solo uso con caducidad corta (guardado con hash) → pone `contact_email_verified: true`.
3. **Restablecer contraseña:** `POST` público que responde siempre igual exista o no la cuenta; enlace de un solo uso (hash, 30-60 min); límites por IP y por cuenta (`limits.allow`); al usarlo, cierra las sesiones y aplica `_reject_weak_password`. Solo con correo verificado.
4. Textos y política de privacidad: avisar de que se envían correos; el correo es dato personal.

## Reglas que no se rompen
- Nunca copiar `contact_email` a `email` (lo usa `ADMIN_EMAILS` para dar rol de administrador principal).
- Mientras no exista, la vía es `tools/restablecer-admin.py` (solo administradores).
