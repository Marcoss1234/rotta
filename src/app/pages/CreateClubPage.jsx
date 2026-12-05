import { useEffect, useRef, useState } from "react";
import { registerClub } from "@/app/api.js";
import { AuthCard, AuthShell } from "@/app/components/auth/AuthShell.jsx";
import WizardSteps from "@/app/components/auth/WizardSteps.jsx";
import { Button, Field, Input, Notice, PasswordInput } from "@/app/ui/index.js";

// Pasos 1 y 2 del alta de un club (docs/alta-club-asistente.md): la cuenta del administrador y el club.
// Es pública, pero solo funciona con un código que da el equipo de Rotta. Al crearse el club, el servidor ya deja la
// sesión iniciada: la app se recarga dentro del club nuevo y sigue el asistente (equipos e invitaciones).

const USERNAME_PATTERN = /^[a-z0-9._-]{3,30}$/;
const ADDRESS_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DRAFT_KEY = "rotta-alta-borrador";

// Las mismas reglas que el servidor (backend/club_signup.py y password_auth.py), para avisar en cada campo antes de enviar.
export function accountProblems({ code, name, username, email, password }) {
  const user = username.trim().toLowerCase();
  const problems = {};
  if (code.replace(/[\s-]/g, "").length < 8) problems.code = "Escribe el código que te han dado";
  if (name.trim().length < 2) problems.name = "Escribe tu nombre y apellidos";
  if (!USERNAME_PATTERN.test(user)) problems.username = "Usa de 3 a 30 letras sin acentos, números o . _ -";
  if (!EMAIL_PATTERN.test(email.trim())) problems.email = "Escribe un correo válido, por ejemplo nombre@correo.es";
  if (password.length < 8) problems.password = "Al menos 8 caracteres";
  else if (user && password.toLowerCase().includes(user)) problems.password = "La contraseña no puede contener tu usuario";
  return problems;
}

export function clubProblems({ clubName, address, accepts }) {
  const problems = {};
  const cleanName = clubName.trim().replace(/\s+/g, " ");
  if (cleanName.length < 2 || cleanName.length > 40) problems.clubName = "El nombre del club tiene de 2 a 40 caracteres";
  const cleanAddress = address.trim().toLowerCase();
  if (cleanAddress && !ADDRESS_PATTERN.test(cleanAddress)) problems.address = "Usa de 3 a 30 letras minúsculas, números o guiones";
  if (!accepts) problems.accepts = "Tienes que aceptar las condiciones para crear el club";
  return problems;
}

function readDraft() {
  try {
    return JSON.parse(window.sessionStorage.getItem(DRAFT_KEY)) ?? {};
  } catch {
    return {};
  }
}

// Mientras se rellena, se guarda en esta pestaña (nunca la contraseña) por si se recarga la página.
function saveDraft(draft) {
  try {
    window.sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Sin almacenamiento: solo se pierde la ayuda de recordar.
  }
}

function forgetDraft() {
  try {
    window.sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    // Nada.
  }
}

// El móvil recuerda el club para entrar directamente en él (igual que con ?club=).
function rememberClub(slug) {
  try {
    window.localStorage.setItem("rotta-club", slug);
  } catch {
    // Sin almacenamiento: el enlace lleva ?club=.
  }
}

export default function CreateClubPage({ goTo = (url) => window.location.assign(url) }) {
  const draft = useRef(readDraft()).current;
  const fromLink = useRef(new URLSearchParams(window.location.search).get("codigo") ?? "").current;
  const [step, setStep] = useState(1);
  const [code, setCode] = useState(fromLink || draft.code || "");
  const [name, setName] = useState(draft.name ?? "");
  const [username, setUsername] = useState(draft.username ?? "");
  const [email, setEmail] = useState(draft.email ?? "");
  const [password, setPassword] = useState("");
  const [clubName, setClubName] = useState(draft.clubName ?? "");
  const [address, setAddress] = useState(draft.address ?? "");
  const [accepts, setAccepts] = useState(false);
  const [problems, setProblems] = useState({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const titleRef = useRef(null);

  useEffect(() => {
    document.title = "Crear tu club | Rotta";
  }, []);

  // Sin la contraseña: si se recarga la página, se vuelve al paso 1 con lo escrito y solo falta la contraseña.
  useEffect(() => {
    saveDraft({ code, name, username, email, clubName, address });
  }, [code, name, username, email, clubName, address]);

  // Al cambiar de paso, el foco va al título para que se lea (y no se quede en un botón que ya no está).
  useEffect(() => {
    titleRef.current?.focus();
  }, [step]);

  const changing = (setter, key) => (event) => {
    setter(event.target.value);
    setProblems((current) => (current[key] ? { ...current, [key]: undefined } : current));
  };

  const focusFirst = (found, order) => {
    const first = order.find((key) => found[key]);
    if (first) document.getElementById(`alta-${first}`)?.focus();
  };

  const next = (event) => {
    event.preventDefault();
    const found = accountProblems({ code, name, username, email, password });
    setProblems(found);
    setError("");
    if (Object.keys(found).length) return focusFirst(found, ["code", "name", "username", "email", "password"]);
    setStep(2);
  };

  const create = async (event) => {
    event.preventDefault();
    const found = clubProblems({ clubName, address, accepts });
    setProblems(found);
    setError("");
    if (Object.keys(found).length) return focusFirst(found, ["clubName", "address", "accepts"]);
    setBusy(true);
    try {
      const data = await registerClub({
        code: code.trim(),
        club_name: clubName.trim().replace(/\s+/g, " "),
        slug: address.trim().toLowerCase() || undefined,
        name: name.trim(),
        username: username.trim().toLowerCase(),
        password,
        email: email.trim(),
        accepts_terms: true,
      });
      forgetDraft();
      rememberClub(data.club.slug);
      goTo(`/app?club=${encodeURIComponent(data.club.slug)}`);
    } catch (requestError) {
      setBusy(false);
      if (requestError.status === 403) {
        // Código malo, caducado o gastado: el servidor lo dice igual en todos los casos.
        setStep(1);
        setProblems({ code: requestError.message });
      } else if (requestError.status === 409) {
        setProblems({ address: requestError.message });
      } else {
        setError(requestError.message);
      }
    }
  };

  return (
    <AuthShell neutral compact>
      <AuthCard>
        <WizardSteps current={step} />
        {step === 1 ? (
          <form onSubmit={next} noValidate className="space-y-4">
            <header className="space-y-1">
              <h1 ref={titleRef} tabIndex={-1} className="font-display text-2xl font-extrabold leading-tight text-ink focus:outline-none">Tu cuenta</h1>
              <p className="text-sm text-ink-muted">Serás la persona que administra el club. Empezamos por ti.</p>
            </header>
            <Field id="alta-code" label="Código de invitación" hint="Te lo ha dado el equipo de Rotta." error={problems.code}>
              <Input id="alta-code" value={code} onChange={changing(setCode, "code")} autoCapitalize="characters" autoCorrect="off" spellCheck={false} autoComplete="off" required hint="Te lo ha dado el equipo de Rotta." error={problems.code} />
            </Field>
            <Field id="alta-name" label="Nombre y apellidos" error={problems.name}>
              <Input id="alta-name" value={name} onChange={changing(setName, "name")} autoComplete="name" maxLength={120} required error={problems.name} />
            </Field>
            <Field id="alta-username" label="Usuario" hint="Con él entrarás a la app. Por ejemplo, martin.garcia" error={problems.username}>
              <Input id="alta-username" value={username} onChange={changing(setUsername, "username")} autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={64} required hint="Con él entrarás a la app. Por ejemplo, martin.garcia" error={problems.username} />
            </Field>
            <Field id="alta-password" label="Contraseña" hint="Al menos 8 caracteres. Mejor una que no uses en otro sitio." error={problems.password}>
              <PasswordInput id="alta-password" value={password} onChange={changing(setPassword, "password")} autoComplete="new-password" required hint="Al menos 8 caracteres. Mejor una que no uses en otro sitio." error={problems.password} />
            </Field>
            <Field id="alta-email" label="Correo de contacto" hint="Solo lo guardamos para poder contactar contigo. Por ahora no se envían correos ni sirve para recuperar la cuenta: si pierdes la contraseña, pídesela al equipo de Rotta." error={problems.email}>
              <Input id="alta-email" type="email" value={email} onChange={changing(setEmail, "email")} autoComplete="email" autoCapitalize="none" maxLength={200} required hint="Solo lo guardamos para poder contactar contigo. Por ahora no se envían correos ni sirve para recuperar la cuenta: si pierdes la contraseña, pídesela al equipo de Rotta." error={problems.email} />
            </Field>
            {error && <Notice tone="error">{error}</Notice>}
            <Button type="submit" size="lg" block>Siguiente</Button>
            <p className="text-center text-sm text-ink-muted">
              ¿Ya tienes cuenta?{" "}
              <a href="/app" className="font-semibold text-ink underline underline-offset-2 hover:text-club-text">Entrar</a>
            </p>
          </form>
        ) : (
          <form onSubmit={create} noValidate className="space-y-4">
            <header className="space-y-1">
              <h1 ref={titleRef} tabIndex={-1} className="font-display text-2xl font-extrabold leading-tight text-ink focus:outline-none">Tu club</h1>
              <p className="text-sm text-ink-muted">Así lo verán tus jugadores y sus familias.</p>
            </header>
            <Field id="alta-clubName" label="Nombre del club" hint="Por ejemplo, C.V. Costa Azul" error={problems.clubName}>
              <Input id="alta-clubName" value={clubName} onChange={changing(setClubName, "clubName")} maxLength={40} autoComplete="organization" required disabled={busy} hint="Por ejemplo, C.V. Costa Azul" error={problems.clubName} />
            </Field>
            <Field id="alta-address" label="Dirección del club en la app" optional hint="Si la dejas vacía, te damos una automática. Solo minúsculas, números y guiones." error={problems.address}>
              <Input id="alta-address" value={address} onChange={changing(setAddress, "address")} autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={30} disabled={busy} hint="Si la dejas vacía, te damos una automática. Solo minúsculas, números y guiones." error={problems.address} />
            </Field>
            <div>
              <label className="flex items-start gap-3 text-sm text-ink">
                <input
                  id="alta-accepts"
                  type="checkbox"
                  className="mt-0.5 h-5 w-5 shrink-0 accent-[rgb(var(--c-club))]"
                  checked={accepts}
                  disabled={busy}
                  aria-invalid={problems.accepts ? true : undefined}
                  onChange={(event) => {
                    setAccepts(event.target.checked);
                    setProblems((current) => ({ ...current, accepts: undefined }));
                  }}
                />
                <span>
                  Acepto las condiciones de uso (versión de prueba) y la{" "}
                  <a href="/app/privacidad" target="_blank" rel="noreferrer" className="font-semibold underline underline-offset-2">política de privacidad</a>. Sé que el club tendrá datos de menores y que debo tratarlos con cuidado.
                </span>
              </label>
              {problems.accepts && <p className="mt-1 text-sm font-semibold text-danger-text">{problems.accepts}</p>}
            </div>
            {error && <Notice tone="error">{error}</Notice>}
            <div className="flex gap-2">
              <Button type="button" variant="secondary" size="lg" disabled={busy} onClick={() => { setError(""); setStep(1); }}>Atrás</Button>
              <Button type="submit" size="lg" className="flex-1" busy={busy} busyLabel="Creando tu club…">Crear mi club</Button>
            </div>
          </form>
        )}
      </AuthCard>
    </AuthShell>
  );
}
