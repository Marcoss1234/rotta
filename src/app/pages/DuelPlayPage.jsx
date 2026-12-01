import { Component } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { getCoins } from "@/app/api.js";
import DuelGame from "@/app/components/DuelGame.jsx";
import { publishCoins } from "@/app/coins.js";
import { Button, Notice } from "@/app/ui/index.js";

// El duelo en directo a pantalla completa y solo él: se monta fuera de AppLayout (sin menú, avisos ni consultas de las demás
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
        <Notice tone="error">El duelo se ha parado por un fallo. Si vuelves a entrar enseguida, sigues donde ibas.</Notice>
        <Button onClick={this.props.onExit}>Volver a los duelos</Button>
      </div>
    );
  }
}

export default function DuelPlayPage() {
  const { duelId } = useParams();
  const navigate = useNavigate();
  const leave = (end) => {
    if (end?.coins > 0) getCoins().then(publishCoins).catch(() => {});
    navigate(BACK, { replace: true });
  };
  return (
    <GameBoundary onExit={() => leave(null)}>
      <DuelGame key={duelId} matchId={duelId} onExit={leave} onRematch={(id) => navigate(`/app/duelos/jugar/${id}`, { replace: true })} />
    </GameBoundary>
  );
}
