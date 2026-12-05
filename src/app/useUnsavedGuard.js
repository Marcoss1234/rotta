import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

// Avisa antes de salir de una pantalla con cambios sin guardar:
// - al cerrar o recargar la pestaña (aviso del navegador);
// - al pulsar un enlace de la app (se pregunta antes de ir).
// No cubre el botón «atrás» del navegador (la app usa BrowserRouter, sin bloqueo de navegación).
// Devuelve `leaving` (hay que preguntar), `stay` (seguir aquí) y `leave` (salir y perder los cambios).
export default function useUnsavedGuard(dirty) {
  const navigate = useNavigate();
  const [target, setTarget] = useState(null);

  useEffect(() => {
    if (!dirty) return undefined;
    const beforeUnload = (event) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [dirty]);

  useEffect(() => {
    if (!dirty) return undefined;
    const onClick = (event) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!link || (link.target && link.target !== "_self") || link.hasAttribute("download")) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      event.preventDefault();
      event.stopPropagation();
      setTarget(`${url.pathname}${url.search}${url.hash}`);
    };
    // En la fase de captura: antes de que el enlace de la app navegue por su cuenta.
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [dirty]);

  return {
    leaving: target !== null,
    stay: () => setTarget(null),
    leave: () => {
      const destination = target;
      setTarget(null);
      navigate(destination);
    },
  };
}
