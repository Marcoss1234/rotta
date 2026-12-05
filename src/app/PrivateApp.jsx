import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { getMe, getOnboarding } from "@/app/api.js";
import AppLayout from "@/app/components/AppLayout.jsx";
import { AuthError, AuthLoading } from "@/app/components/auth/AuthShell.jsx";
import AccessRequestsPage from "@/app/pages/AccessRequestsPage.jsx";
import LiveMatchPage from "@/app/pages/LiveMatchPage.jsx";
import ShopPage from "@/app/pages/ShopPage.jsx";
import AccessStatusPage from "@/app/pages/AccessStatusPage.jsx";
import ChangePasswordPage from "@/app/pages/ChangePasswordPage.jsx";
import ChatPage from "@/app/pages/ChatPage.jsx";
import ClubSetupWizard from "@/app/pages/ClubSetupWizard.jsx";
import ConsentPage from "@/app/pages/ConsentPage.jsx";
import { consentIsCurrent } from "@/app/privacy.js";
import { loadClubStructure } from "@/app/teams.js";
import { rememberInvitedTeam } from "@/app/invite.js";
import { loadClubIdentity, useClubIdentity } from "@/app/clubIdentity.js";
import EventsPage from "@/app/pages/EventsPage.jsx";
import HomePage from "@/app/pages/HomePage.jsx";
import LoginPage from "@/app/pages/LoginPage.jsx";
import PlayedMatchesPage from "@/app/pages/PlayedMatchesPage.jsx";
import ProfilePage from "@/app/pages/ProfilePage.jsx";
import RankingPage from "@/app/pages/RankingPage.jsx";
import RewardsPage from "@/app/pages/RewardsPage.jsx";
import RatingSheetPage from "@/app/pages/RatingSheetPage.jsx";
import RosterPage from "@/app/pages/RosterPage.jsx";
import UsersPage from "@/app/pages/UsersPage.jsx";
import ClubTeamsPage from "@/app/pages/ClubTeamsPage.jsx";
import DuelsPage from "@/app/pages/DuelsPage.jsx";
import { syncPushSubscription } from "@/app/notifications.js";

// La pizarra pesa bastante: solo se descarga al entrar en ella.
// El minijuego también: se descarga solo al jugar y, mientras se juega, el resto de la app no está montado.
const DuelPlayPage = lazy(() => import("@/app/pages/DuelPlayPage.jsx"));
const BoardsPage = lazy(() => import("@/app/pages/BoardsPage.jsx"));
const BoardEditorPage = lazy(() => import("@/app/pages/BoardEditorPage.jsx"));
const boardLoading = <p role="status" className="text-zinc-300">Cargando la pizarra…</p>;
import useAppViewport from "@/app/useAppViewport.js";

export default function PrivateApp() {
  const [session, setSession] = useState({ state: "loading", user: null, onboarding: null });
  useAppViewport();
  const club = useClubIdentity();

  const refresh = useCallback(async () => {
    try {
      // Los equipos del club, a la vez que la sesión: así ninguna pantalla se pinta con los de serie.
      const [user] = await Promise.all([getMe(), loadClubStructure(), loadClubIdentity()]);
      rememberInvitedTeam(user);
      // Un club recién creado sigue en el asistente de alta (equipos e invitaciones) hasta terminarlo.
      // Si no se puede saber, no se bloquea la app.
      const onboarding = user.role === "admin" && user.status === "approved" ? await getOnboarding().catch(() => null) : null;
      setSession({ state: "ready", user, onboarding });
    } catch (error) {
      setSession({ state: error.status === 401 ? "anonymous" : "error", user: null, onboarding: null });
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    document.title = `App | ${club.name}`;
  }, [club.name]);

  const userId = session.user?.status === "approved" ? session.user.id : null;
  useEffect(() => {
    // Es un extra: si falla, la app sigue funcionando sin avisos.
    if (userId) syncPushSubscription().catch(() => {});
  }, [userId]);

  const signedOut = useCallback(() => setSession({ state: "anonymous", user: null, onboarding: null }), []);
  const signedIn = useCallback((user) => {
    // Recién creada la cuenta: si vino por el enlace de un equipo, se apunta en su solicitud.
    rememberInvitedTeam(user);
    setSession((current) => ({ state: "ready", user, onboarding: current.onboarding }));
    // Al entrar como administrador se mira por dónde va el asistente de alta (si lo hay).
    if (user.role === "admin" && user.status === "approved") {
      getOnboarding().then((onboarding) => setSession((current) => ({ ...current, onboarding }))).catch(() => {});
    }
  }, []);
  const onboardingProgress = useCallback((onboarding) => setSession((current) => ({ ...current, onboarding })), []);

  if (session.state === "loading") return <AuthLoading />;
  if (session.state === "error") return <AuthError onRetry={refresh} />;
  if (session.state === "anonymous") {
    return <LoginPage onSignedIn={signedIn} />;
  }
  if (session.user.must_change_password) {
    return <ChangePasswordPage onChanged={signedIn} onSignedOut={signedOut} />;
  }
  // Antes de nada, aceptar la privacidad (y el permiso de su madre, padre o tutor si es menor de 14).
  if (!consentIsCurrent(session.user)) {
    return <ConsentPage user={session.user} onSaved={signedIn} onSignedOut={signedOut} />;
  }
  if (session.user.status !== "approved") {
    return <AccessStatusPage user={session.user} onSignedOut={signedOut} onRefresh={refresh} />;
  }

  if (session.user.role === "admin" && session.onboarding && !session.onboarding.done) {
    return <ClubSetupWizard onboarding={session.onboarding} onProgress={onboardingProgress} onAccessLost={refresh} />;
  }

  const isAdmin = session.user.role === "admin";
  const dueling = session.user.role !== "familia";
  return (
    <Routes>
      {/* A pantalla completa y fuera de AppLayout: solo el minijuego (menos memoria y menos consultas). */}
      {dueling && (
        <Route
          path="duelos/jugar/:duelId"
          element={
            <Suspense fallback={<p role="status" className="fixed inset-0 z-[70] flex items-center justify-center bg-canvas text-ink-muted">Cargando el minijuego…</p>}>
              <DuelPlayPage onAccessLost={refresh} />
            </Suspense>
          }
        />
      )}
      <Route
        path="*"
        element={
    <AppLayout isAdmin={isAdmin} user={session.user}>
      <Routes>
        <Route index element={<HomePage user={session.user} onAccessLost={refresh} onboarding={session.onboarding} onOnboardingChange={onboardingProgress} />} />
        <Route path="partidos/jugados" element={<PlayedMatchesPage user={session.user} onAccessLost={refresh} />} />
        <Route path="eventos" element={<EventsPage onAccessLost={refresh} />} />
        <Route path="plantillas" element={<RosterPage user={session.user} onAccessLost={refresh} />} />
        <Route path="plantillas/pizarra" element={<Suspense fallback={boardLoading}><BoardsPage user={session.user} onAccessLost={refresh} /></Suspense>} />
        <Route path="plantillas/pizarra/:boardId" element={<Suspense fallback={boardLoading}><BoardEditorPage onAccessLost={refresh} /></Suspense>} />
        <Route path="ranking" element={<RankingPage user={session.user} onAccessLost={refresh} />} />
        <Route path="ranking/recompensas" element={<RewardsPage user={session.user} onAccessLost={refresh} />} />
        <Route path="ranking/notas" element={<RatingSheetPage onAccessLost={refresh} user={session.user} />} />
        <Route
          path="solicitudes"
          element={isAdmin || session.user.role === "entrenador" ? <AccessRequestsPage onAccessLost={refresh} /> : <Navigate to="/app" replace />}
        />
        <Route path="chat" element={<ChatPage onAccessLost={refresh} />} />
        <Route path="directo/:liveId" element={<LiveMatchPage onAccessLost={refresh} />} />
        <Route path="tienda" element={<ShopPage onAccessLost={refresh} />} />
        <Route path="duelos" element={session.user.role === "familia" ? <Navigate to="/app" replace /> : <DuelsPage user={session.user} onAccessLost={refresh} />} />
        <Route
          path="usuarios"
          element={isAdmin ? <UsersPage currentUser={session.user} onAccessLost={refresh} /> : <Navigate to="/app" replace />}
        />
        <Route path="equipos" element={isAdmin ? <ClubTeamsPage onAccessLost={refresh} /> : <Navigate to="/app" replace />} />
        <Route path="perfil" element={<ProfilePage user={session.user} onSignedOut={signedOut} onUserChanged={signedIn} onAccessLost={refresh} />} />
        <Route path="*" element={<Navigate to="/app" replace />} />
      </Routes>
    </AppLayout>
        }
      />
    </Routes>
  );
}
