"use client";

import { startTransition, useActionState, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { assinar, confirmarCodigo, enviarCodigo, type EstadoPublico } from "./actions";

type Props = {
  token: string;
  nome: string;
  expiraEm: string;
  codigoConfirmado: boolean;
  codigoEnviado: boolean;
  documentos: { nome: string; href: string }[];
  perguntas: { texto: string; resposta: string }[];
  dlps: string[];
  termo: string | null;
};

function Mensagem({ estado }: { estado: EstadoPublico }) {
  if (estado.erro) return <Alert variant="destructive">{estado.erro}</Alert>;
  if (estado.ok) return <Alert>{estado.ok}</Alert>;
  return null;
}

/** Pede a localização ao navegador; se o beneficiário negar ou demorar, segue sem ela. */
function localizacao(): Promise<string> {
  return new Promise((resolver) => {
    if (!("geolocation" in navigator)) return resolver("");
    navigator.geolocation.getCurrentPosition(
      (p) => resolver(JSON.stringify({ latitude: p.coords.latitude, longitude: p.coords.longitude, precisao: p.coords.accuracy })),
      () => resolver(""),
      { timeout: 8000, maximumAge: 60000 },
    );
  });
}

export function Assinatura(p: Props) {
  const [estadoEnvio, pedirCodigo, enviandoCodigo] = useActionState(enviarCodigo, p.codigoEnviado ? { etapa: "codigo_enviado" } : {});
  const [estadoCodigo, confirmar, confirmando] = useActionState(confirmarCodigo, p.codigoConfirmado ? { etapa: "confirmado" } : {});
  const [estadoAssinatura, executarAssinatura, assinando] = useActionState(assinar, {});
  const [localizando, setLocalizando] = useState(false);

  const indisponivel = [estadoEnvio, estadoCodigo, estadoAssinatura].find((e) => e.etapa === "indisponivel");
  const confirmado = estadoCodigo.etapa === "confirmado" && estadoAssinatura.etapa !== "assinado";

  if (indisponivel) {
    return (
      <div className="rounded-lg border bg-background p-6 text-center">
        <h1 className="text-lg font-semibold">Link indisponível</h1>
        <p className="text-sm text-muted-foreground">{indisponivel.erro}</p>
      </div>
    );
  }

  if (estadoAssinatura.etapa === "assinado") {
    return (
      <div className="rounded-lg border bg-background p-6 text-center" role="status">
        <h1 className="text-lg font-semibold">Assinatura registrada</h1>
        <p className="text-sm text-muted-foreground">{estadoAssinatura.ok}</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-lg border bg-background p-5">
        <h1 className="text-xl font-semibold">Assinatura de documentos</h1>
        <p className="text-sm text-muted-foreground">
          Olá, {p.nome}. Para assinar, confirme sua identidade com o código que enviaremos ao seu celular. Link válido até {p.expiraEm}.
        </p>
      </div>

      {!confirmado && (
        <div className="flex flex-col gap-4 rounded-lg border bg-background p-5">
          <h2 className="font-semibold">1. Confirme sua identidade</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const fd = new FormData(e.currentTarget);
              startTransition(() => pedirCodigo(fd));
            }}
            className="flex flex-col gap-3"
          >
            <input type="hidden" name="token" value={p.token} />
            <Mensagem estado={estadoEnvio} />
            <Button type="submit" variant={estadoEnvio.etapa === "codigo_enviado" ? "outline" : "default"} disabled={enviandoCodigo}>
              {enviandoCodigo ? "Enviando..." : estadoEnvio.etapa === "codigo_enviado" ? "Enviar outro código" : "Enviar código para o meu celular"}
            </Button>
          </form>
          {estadoEnvio.etapa === "codigo_enviado" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const fd = new FormData(e.currentTarget);
                startTransition(() => confirmar(fd));
              }}
              className="flex flex-col gap-3"
            >
              <input type="hidden" name="token" value={p.token} />
              <Mensagem estado={estadoCodigo} />
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="codigo">Código recebido</Label>
                <Input id="codigo" name="codigo" inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="\d{6}" required className="text-lg tracking-widest" />
              </div>
              <Button type="submit" disabled={confirmando}>{confirmando ? "Confirmando..." : "Confirmar código"}</Button>
            </form>
          )}
        </div>
      )}

      {confirmado && (
        <>
          <div className="flex flex-col gap-3 rounded-lg border bg-background p-5">
            <h2 className="font-semibold">2. Leia a declaração de saúde</h2>
            <ol className="flex flex-col divide-y text-sm">
              {p.perguntas.map((q, i) => (
                <li key={i} className="flex flex-col gap-0.5 py-2 sm:flex-row sm:justify-between sm:gap-4">
                  <span>{i + 1}. {q.texto}</span>
                  <span className="font-medium sm:text-right">{q.resposta}</span>
                </li>
              ))}
            </ol>
            <div className="text-sm">
              <span className="font-medium">Doenças e lesões preexistentes declaradas: </span>
              {p.dlps.length ? p.dlps.join("; ") : "nenhuma."}
            </div>
          </div>

          {p.termo && (
            <div className="flex flex-col gap-3 rounded-lg border bg-background p-5">
              <h2 className="font-semibold">3. Leia o Termo de Cobertura Parcial Temporária</h2>
              <div className="whitespace-pre-wrap text-sm">{p.termo}</div>
            </div>
          )}

          <div className="flex flex-col gap-2 rounded-lg border bg-background p-5 text-sm">
            <h2 className="font-semibold">Documentos em PDF</h2>
            {p.documentos.map((d) => (
              <a key={d.href} className="text-primary hover:underline" href={d.href} target="_blank" rel="noopener noreferrer">
                {d.nome}
              </a>
            ))}
          </div>

          <form
            className="flex flex-col gap-3 rounded-lg border bg-background p-5"
            onSubmit={async (e) => {
              e.preventDefault();
              const fd = new FormData(e.currentTarget);
              setLocalizando(true);
              fd.set("geolocalizacao", await localizacao());
              setLocalizando(false);
              startTransition(() => executarAssinatura(fd));
            }}
          >
            <input type="hidden" name="token" value={p.token} />
            <Mensagem estado={estadoAssinatura} />
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="aceite" className="mt-1" required />
              <span>Li a declaração de saúde{p.termo ? " e o Termo de CPT" : ""}, confirmo que as informações são verdadeiras e concordo com o conteúdo.</span>
            </label>
            <p className="text-xs text-muted-foreground">
              Ao assinar, registramos data e hora, endereço IP, navegador e, se você permitir, a localização do aparelho.
            </p>
            <Button type="submit" size="lg" disabled={assinando || localizando}>
              {localizando ? "Obtendo localização..." : assinando ? "Assinando..." : "Assinar documentos"}
            </Button>
          </form>
        </>
      )}
    </div>
  );
}
