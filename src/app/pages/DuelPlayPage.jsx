import { Component, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { getCoins, listDuels } from "@/app/api.js";
import DuelGame from "@/app/components/DuelGame.jsx";
import { publishCoins } from "@/app/coins.js";
import { Button, Notice } from "@/app/ui/index.js";

// El minijuego a pantalla completa y solo él: se monta fuera de AppLayout (sin menú, avisos ni consultas de las demás
// pantallas) y se descarga aparte al entrar (PrivateApp lo pide con lazy). Al salir se vuelve a la lista de duelos.
const BACK = "/app/duelos";

// Si el juego falla por dentro, se ve un aviso con salida (nunca una pantalla en blanco).
class GameBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error) {
    console.error("Duelo:", error);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="force-dark fixed inset-0 z-[70] flex flex-col items-center justify-center gap-4 bg-canvas p-6 text-ink" role="alert">
        <Notice tone="error">El duelo se ha parado por un fallo. No se ha perdido nada: tu turno no se ha guardado hasta el final.</Notice>
        <Button onClick={this.props.onExit}>Volver a los duelos</Button>
      </div>
    );
  }
}

export default function DuelPlayPage({ onAccessLost }) {
  const { duelId } = useParams();
  const navigate = useNavigate();
  const [state, setState] = useState(null);

  useEffect(() => {
    let alive = true;
    listDuels()
      .then((data) => {
        if (!alive) return;
        const duel = data.duels.find((item) => item.id === duelId);
        // Si no existe o ya no te toca (lo jugaste en otro móvil), a la lista.
        if (!duel?.my_turn) navigate(BACK, { replace: true });
        else setState({ duel, me: data.me });
      })
      .catch((error) => {
        if (error.status === 401) onAccessLost();
        if (alive) navigate(BACK, { replace: true });
      });
    return () => {
      alive = false;
    };
  }, [duelId, navigate, onAccessLost]);

  if (!state) return <p role="status" className="fixed inset-0 z-[70] flex items-center justify-center bg-canvas text-ink-muted">Preparando el duelo…</p>;

  const leave = (result) => {
    if (result?.coins > 0) getCoins().then(publishCoins).catch(() => {});
    navigate(BACK, { replace: true });
  };
  return (
    <GameBoundary onExit={() => leave(null)}>
      <DuelGame duel={state.duel} me={state.me} onDone={leave} onClose={() => leave(null)} />
    </GameBoundary>
  );
}
