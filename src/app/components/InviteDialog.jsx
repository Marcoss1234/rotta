import { useState } from "react";
import { Copy, Share2 } from "lucide-react";
import { inviteLink } from "@/app/invite.js";
import { Button, Dialog, Field, Input, Notice } from "@/app/ui/index.js";

// Invitar a un equipo con un enlace (A4). Quien entra por él pide acceso con el equipo ya puesto; la solicitud la
// sigue aceptando un responsable o un entrenador (nadie entra solo, importante con menores).
export default function InviteDialog({ team, onClose }) {
  const link = inviteLink(team.id);
  const [copied, setCopied] = useState(false);
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  const share = () => navigator.share({ title: `Únete a ${team.name}`, text: `Entra en la app del club con este enlace (${team.name}):`, url: link }).catch(() => {});

  return (
    <Dialog
      title={`Invitar a ${team.name}`}
      description="Manda este enlace por WhatsApp o donde quieras. Quien entre por él pedirá acceso a este equipo y tú solo tendrás que aceptarlo en Solicitudes."
      onClose={onClose}
      placement="auto"
      footer={
        <div className="flex w-full flex-wrap justify-end gap-2">
          <Button variant="secondary" icon={Copy} onClick={copy}>{copied ? "Copiado" : "Copiar enlace"}</Button>
          {canShare && <Button icon={Share2} onClick={share}>Compartir</Button>}
        </div>
      }
    >
      <Field id="invite-link" label="Enlace del equipo">
        <Input id="invite-link" readOnly value={link} onFocus={(event) => event.target.select()} />
      </Field>
      {copied && <Notice tone="success" inline>Enlace copiado.</Notice>}
    </Dialog>
  );
}
