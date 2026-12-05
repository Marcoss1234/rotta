import { Suspense, lazy } from "react";
import { MotionConfig } from "framer-motion";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { ThemeProvider } from "@/app/useTheme.js";

const PrivateApp = lazy(() => import("@/app/PrivateApp.jsx"));
// Prueba de temas: se ve sin entrar en la app.
const ThemeLabPage = lazy(() => import("@/app/pages/ThemeLabPage.jsx"));
// Catálogo de los componentes de src/app/ui: solo en el ordenador (npm run dev) y en la demo, no en la app publicada.
const UiCatalogPage = import.meta.env.DEV ? lazy(() => import("@/app/ui/UiCatalogPage.jsx")) : null;
// La política de privacidad se ve sin iniciar sesión.
const PrivacyPage = lazy(() => import("@/app/pages/PrivacyPage.jsx"));
// Crear un club nuevo (con el código de invitación): también se abre sin tener cuenta.
const CreateClubPage = lazy(() => import("@/app/pages/CreateClubPage.jsx"));

// De momento Rotta es solo la app; la web de presentación vendrá más adelante.
export default function App() {
  return (
    <ThemeProvider>
      <MotionConfig reducedMotion="user">
        <BrowserRouter>
          <Routes>
            <Route
              path="/app/privacidad"
              element={
                <Suspense fallback={<div className="min-h-screen bg-void" />}>
                  <PrivacyPage />
                </Suspense>
              }
            />
            <Route
              path="/app/crear-club"
              element={
                <Suspense fallback={<div className="min-h-screen bg-void" />}>
                  <CreateClubPage />
                </Suspense>
              }
            />
            <Route
              path="/app/*"
              element={
                <Suspense fallback={<div className="min-h-screen bg-void" />}>
                  <PrivateApp />
                </Suspense>
              }
            />
            <Route
              path="/tema"
              element={
                <Suspense fallback={<div className="min-h-screen bg-zinc-100" />}>
                  <ThemeLabPage />
                </Suspense>
              }
            />
            {UiCatalogPage && (
              <Route
                path="/componentes"
                element={
                  <Suspense fallback={<div className="min-h-screen bg-canvas" />}>
                    <UiCatalogPage />
                  </Suspense>
                }
              />
            )}
            <Route path="*" element={<Navigate to="/app" replace />} />
          </Routes>
        </BrowserRouter>
      </MotionConfig>
    </ThemeProvider>
  );
}
