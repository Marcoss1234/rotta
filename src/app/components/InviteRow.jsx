import { useState } from "react";
import { Copy, Share2 } from "lucide-react";
import { inviteLink } from "@/app/invite.js";
import { Button } from "@/app/ui/index.js";

// El enlace de invitación de un equipo, con Copiar y Compartir (asistente de alta y lista de inicio).
// onShared se llama cuando se copia o se comparte (para apuntar que ya se ha invitado).
export default function InviteRow({ item, onShared }) {
  const link = inviteLink(item.id);
  const [copied, setCopied] = useState(false);
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      onShared?.();
    } catch {
      setCopied(false);
    }
  };
  const share = () => navigator.share({ title: `Únete a ${item.name}`, text: `Entra en la app del club con este enlace (${item.name}):`, url: link }).then(() => onShared?.()).catch(() => {});
  return (
    <li className="space-y-2 rounded-inner bg-raised p-3.5">
      <p className="font-semibold text-ink">{item.name}</p>
      <p className="break-all text-xs text-ink-muted" data-testid={`invite-link-${item.id}`}>{link}</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" icon={Copy} onClick={copy} aria-label={`Copiar enlace de ${item.name}`}>{copied ? "Copiado" : "Copiar enlace"}</Button>
        {canShare && <Button size="sm" icon={Share2} onClick={share} aria-label={`Compartir enlace de ${item.name}`}>Compartir</Button>}
      </div>
    </li>
  );
}
