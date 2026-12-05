import { Suspense } from "react";
import { exigirPerfil } from "@/lib/auth/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";
import { formatarDataHora } from "@/lib/formatacao/datas";
import { Ativar, Desativar } from "./componentes";

async function Situacao() {
  const usuario = await exigirPerfil();
  const supabase = await criarClienteServidor();
  const { data } = await supabase.auth.mfa.listFactors();
  const fator = data?.totp[0];
  if (fator) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-sm">
          <span className="font-medium text-green-700">Ativa</span> desde {formatarDataHora(fator.created_at)}. O sistema pede o código do aplicativo a cada login.
        </p>
        <Desativar />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm">
        <span className="font-medium">Desativada.</span>{" "}
        {usuario.perfil === "gestao"
          ? "Recomendada para o perfil Gestão, que vê todos os dados de saúde e configura o sistema."
          : "Além da senha, o login passa a pedir um código do aplicativo autenticador do celular."}
      </p>
      <Ativar />
    </div>
  );
}

export default function PaginaSeguranca() {
  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Segurança da conta</h1>
        <p className="text-sm text-muted-foreground">Verificação em duas etapas com aplicativo autenticador.</p>
      </div>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Carregando...</p>}>
        <Situacao />
      </Suspense>
    </div>
  );
}
