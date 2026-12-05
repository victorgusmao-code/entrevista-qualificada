import { Suspense } from "react";
import { exigirPerfil } from "@/lib/auth/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FormNovoStatus, LinhaStatus, MatrizTransicoes } from "../componentes";
import { Cabecalho } from "../voltar";

async function Conteudo() {
  const supabase = await criarClienteServidor();
  const [{ data: status }, { data: transicoes }] = await Promise.all([
    supabase.from("status").select("id, codigo, nome, ordem, final, visivel_comercial").order("ordem"),
    supabase.from("transicao_status").select("status_origem_id, status_destino_id"),
  ]);
  return (
    <>
      <Card>
        <CardHeader><CardTitle>Status</CardTitle></CardHeader>
        <CardContent className="flex flex-col gap-4">
          <p className="text-xs text-muted-foreground">
            O código e a natureza (final, com ou sem CPT) dos status do sistema não mudam, porque as regras dependem deles. Nome, ordem e visibilidade são livres.
          </p>
          <div>{status?.map((s) => <LinhaStatus key={s.id} s={s} />)}</div>
          <h3 className="font-medium">Novo status</h3>
          <FormNovoStatus />
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Transições permitidas</CardTitle></CardHeader>
        <CardContent>
          <MatrizTransicoes status={status ?? []} marcadas={(transicoes ?? []).map((t) => `${t.status_origem_id}>${t.status_destino_id}`)} />
        </CardContent>
      </Card>
    </>
  );
}

export default async function PaginaStatus() {
  await exigirPerfil("gestao");
  return (
    <div className="flex flex-col gap-6">
      <Cabecalho titulo="Status e transições" />
      <Suspense fallback={<p className="text-sm text-muted-foreground">Carregando...</p>}>
        <Conteudo />
      </Suspense>
    </div>
  );
}
