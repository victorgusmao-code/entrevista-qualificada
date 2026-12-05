import { Suspense } from "react";
import { notFound } from "next/navigation";
import { exigirPerfil } from "@/lib/auth/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";
import { formatarDataHora } from "@/lib/formatacao/datas";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EditorDeclaracao, EditorRoteiro, EditorTermo } from "../../componentes";
import { Cabecalho } from "../../voltar";

type Versao = { versao: number; ativo: boolean; criado_em: string };
const historico = (l: Versao[] | null) =>
  (l ?? [])
    .sort((a, b) => b.versao - a.versao)
    .map((v) => `v${v.versao} (${formatarDataHora(v.criado_em)})${v.ativo ? " ativa" : ""}`)
    .join(" · ");

async function Editores({ id }: { id: string }) {
  const supabase = await criarClienteServidor();
  const { data: o } = await supabase.from("operadora").select("id, nome").eq("id", id).maybeSingle();
  if (!o) notFound();
  const [{ data: decl }, { data: termo }, { data: rot }] = await Promise.all([
    supabase.from("modelo_declaracao").select("versao, ativo, criado_em, perguntas").eq("operadora_id", id),
    supabase.from("modelo_termo_cpt").select("versao, ativo, criado_em, texto").eq("operadora_id", id),
    supabase.from("roteiro").select("versao, ativo, criado_em, itens").eq("operadora_id", id),
  ]);
  const atual = <T extends Versao>(l: T[] | null) => (l ?? []).filter((x) => x.ativo).sort((a, b) => b.versao - a.versao)[0];
  return (
    <>
      <Cabecalho titulo={o.nome} voltar="/configuracoes/operadoras" rotuloVoltar="Operadoras" />
      <Card>
        <CardHeader><CardTitle>Modelo de declaração de saúde</CardTitle></CardHeader>
        <CardContent className="flex flex-col gap-3">
          <p className="text-xs text-muted-foreground">{historico(decl) || "Nenhuma versão publicada."}</p>
          <EditorDeclaracao operadoraId={id} inicial={atual(decl)?.perguntas ?? []} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Modelo do Termo de CPT</CardTitle></CardHeader>
        <CardContent className="flex flex-col gap-3">
          <p className="text-xs text-muted-foreground">{historico(termo) || "Nenhuma versão publicada."}</p>
          <EditorTermo operadoraId={id} operadora={o.nome} inicial={atual(termo)?.texto ?? "TERMO DE COBERTURA PARCIAL TEMPORÁRIA (CPT)\n\nEu, {{nome}}, CPF {{cpf}}, ...\n\n{{lista_dlp}}"} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Roteiro da entrevista</CardTitle></CardHeader>
        <CardContent className="flex flex-col gap-3">
          <p className="text-xs text-muted-foreground">{historico(rot) || "Nenhuma versão publicada."}</p>
          <EditorRoteiro operadoraId={id} inicial={(atual(rot)?.itens as string[]) ?? []} />
        </CardContent>
      </Card>
    </>
  );
}

export default async function PaginaOperadora({ params }: PageProps<"/configuracoes/operadoras/[id]">) {
  await exigirPerfil("gestao");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  return (
    <div className="flex flex-col gap-6">
      <Suspense fallback={<p className="text-sm text-muted-foreground">Carregando...</p>}>
        <Editores id={id} />
      </Suspense>
    </div>
  );
}
